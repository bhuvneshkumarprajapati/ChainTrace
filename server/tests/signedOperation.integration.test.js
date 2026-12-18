const assert = require("node:assert/strict");
const { spawn } = require("node:child_process");
const { once } = require("node:events");
const { randomBytes } = require("node:crypto");
const path = require("node:path");
const mongoose = require("mongoose");
const bcrypt = require("bcryptjs");
const { JsonRpcProvider, Wallet, NonceManager, ContractFactory, keccak256, toUtf8Bytes } = require("ethers");
const User = require("../src/models/User");
const Product = require("../src/models/Product");
const Intent = require("../src/models/BlockchainIntent");
const Reservation = require("../src/models/OperationReservation");
const Event = require("../src/models/SupplyChainEvent");
const Transaction = require("../src/models/Transaction");
const Audit = require("../src/models/AuditLog");
const artifact = require("../../blockchain/artifacts/contracts/ProductVerification.sol/ProductVerification.json");
const RPC = "http://127.0.0.1:18545/";
const DB = "mongodb://127.0.0.1:27027/chaintrace_migration_test_signed" + randomBytes(6).toString("hex") + "?directConnection=true&replicaSet=rs0";
const BASE = "http://127.0.0.1:15080";
const prefix = "/api/signed-operations";
const password = randomBytes(24).toString("hex");
const jwtSecret = randomBytes(32).toString("hex");
const provider = new JsonRpcProvider(RPC, undefined, { cacheTimeout: -1 });
let child, logs = "", env;
const sleep = ms => new Promise(r => setTimeout(r, ms));
const lower = s => s.toLowerCase();

async function stop() {
  if (!child) return;
  const c = child;
  child = null;
  if (c.exitCode === null && c.signalCode === null) {
    const exited = once(c, "exit");
    c.kill("SIGTERM");
    const timer = setTimeout(() => c.kill("SIGKILL"), 5000);
    try { await exited; } finally { clearTimeout(timer); }
  }
}
async function start() {
  logs = "";
  child = spawn(process.execPath, ["src/server.js"], {
    cwd:path.resolve(__dirname,".."), env, stdio:["ignore","pipe","pipe"]
  });
  for (const stream of [child.stdout,child.stderr]) stream.on("data", b => { logs=(logs+b.toString()).slice(-12000); });
  for (let i=0;i<80;i++) {
    if (child.exitCode !== null || child.signalCode !== null) throw Error("Fixture API exited: "+logs);
    try { const r=await fetch(BASE+"/api/health",{signal:AbortSignal.timeout(1000)}); if(r.ok) return; } catch {}
    await sleep(250);
  }
  throw Error("Fixture API did not start: "+logs);
}
async function api(route, body, token, expected=200, base=prefix) {
  const response=await fetch(BASE+base+route,{method:body===undefined?"GET":"POST",
    headers:{"Content-Type":"application/json",...(token?{Authorization:"Bearer "+token}:{})},
    ...(body===undefined?{}:{body:JSON.stringify(body)}),signal:AbortSignal.timeout(25000)});
  const data=await response.json();
  if (expected!==null) assert.equal(response.status,expected,route+": "+JSON.stringify(data));
  return {status:response.status,...data};
}
async function login(user) {
  const r=await api("/login",{email:user.email,password},null,200,"/api/auth");
  assert(r.token); return r.token;
}
async function fund(wallet) { await provider.send("hardhat_setBalance",[wallet.address,"0x56bc75e2d63100000"]); }
async function sendPrepared(wallet, transaction, gasLimit=500000n) {
  // Only generated, funded fixture keys sign; no server signing or public test keys.
  assert.equal(BigInt(transaction.chainId),31337n);
  assert.equal(lower(transaction.from),lower(wallet.address));
  assert.equal(lower(transaction.to),lower(env.SIGNED_TEST_CONTRACT));
  return wallet.sendTransaction({chainId:31337,to:transaction.to,data:transaction.data,value:0n,
    nonce:Number(BigInt(transaction.nonce)),gasLimit});
}
async function seedUser(wallet,role,name){
 await fund(wallet);
 return User.create({name,email:name+"@example.invalid",password:await bcrypt.hash(password,4),role,
  walletAddress:lower(wallet.address),walletProof:{address:lower(wallet.address),verifiedAt:new Date()}});
}
async function main(){
 assert.equal(process.env.CHAINTRACE_DISPOSABLE_FIXTURE,"1");
 assert.equal((await provider.getNetwork()).chainId,31337n);
 assert.equal(await provider.getBlockNumber(),0);
 const deployer=Wallet.createRandom().connect(provider);await fund(deployer);
 const contract=await new ContractFactory(artifact.abi,artifact.bytecode,deployer).deploy();await contract.waitForDeployment();
 const address=await contract.getAddress(),codeHash=keccak256(await provider.getCode(address));
 env={PATH:process.env.PATH,HOME:process.env.HOME,NODE_ENV:"test",PORT:"15080",JWT_SECRET:jwtSecret,MONGO_URI:DB,
  USER_SIGNED_OPERATIONS_ENABLED:"true",WALLET_MIGRATION_EXECUTION_ENABLED:"false",SIGNED_TEST_RPC:RPC,
  SIGNED_TEST_CONTRACT:address,SIGNED_TEST_CODE_HASH:codeHash,SEPOLIA_RPC_URL:RPC,BLOCKCHAIN_RPC_URL:RPC,
  BLOCKCHAIN_CONTRACT_ADDRESS:address,BLOCKCHAIN_PRIVATE_KEY:Wallet.createRandom().privateKey};
 const client=new mongoose.mongo.MongoClient(DB);
 try{await client.connect();assert.equal((await client.db().listCollections().toArray()).length,0);}finally{await client.close();}
 await mongoose.connect(DB);
 const hello=await mongoose.connection.db.admin().command({hello:1});assert(hello.isWritablePrimary&&hello.setName==="rs0");
 for(const model of [User,Product,Intent,Reservation,Audit,Event,Transaction])await model.createCollection();
 await User.init();await Product.init();await Transaction.init();
 const source=Wallet.createRandom().connect(provider),receiver=Wallet.createRandom().connect(provider),other=Wallet.createRandom().connect(provider);
 const u=await seedUser(source,"MANUFACTURER","owner"),v=await seedUser(receiver,"SUPPLIER","recipient"),w=await seedUser(other,"MANUFACTURER","other");
 await start();
 const token=await login(u),token2=await login(v),token3=await login(w);
 assert.equal((await api("/capability",undefined,token)).enabled,true);
 await api("/active",undefined,null,401);
 await api("/active",undefined,token,423,"/api/users/wallet/migration/execution");
 await api("/",{},token,423,"/api/products");
 await api("/transfer",{},token,423,"/api/supply-chain");
 const reg={kind:"REGISTER_PRODUCT",productId:"SIGNED-A",name:"Fixture",category:"Test",location:"Local",description:"Test item",password};
 await api("/prepare",reg,token2,403);
 await api("/prepare",{...reg,password:"wrong"},token,403);
 const race=await Promise.all([api("/prepare",reg,token,null),api("/prepare",reg,token3,null)]);
 assert.deepEqual(race.map(x=>x.status).sort((a,b)=>a-b),[200,409],JSON.stringify(race));
 const winner=race[0].status===200?{token,wallet:source,user:u}:{token:token3,wallet:other,user:w};
 const plan=race.find(x=>x.status===200),id=plan.intent.id;
 assert.equal(await Intent.countDocuments(),1);assert.equal(await Reservation.countDocuments(),2);
 await api("/"+id,undefined,token2,404);
 await stop();await start();
 assert.equal((await api("/active",undefined,winner.token)).intents[0].id,id);
 const registry=mongoose.connection.db.collection("walletbindings");
 const key="account:"+String(winner.user._id),binding=await registry.findOne({_id:key});assert(binding);
 await registry.deleteOne({_id:key});await api("/"+id+"/resume",{password},winner.token,409);await registry.insertOne(binding);
 const restored=await api("/"+id+"/resume",{password},winner.token);assert.deepEqual(restored.transaction,plan.transaction);
 const tx=await sendPrepared(winner.wallet,plan.transaction);await tx.wait(1);
 assert.equal((await api("/"+id+"/recover",{},winner.token)).intent.state,"SUBMITTED");
 assert.equal(await Product.countDocuments(),0);
 await stop();await start();await provider.send("evm_mine",[]);
 await registry.deleteOne({_id:key});await api("/"+id+"/submit",{transactionHash:tx.hash},winner.token,409);assert.equal(await Product.countDocuments(),0);await registry.insertOne(binding);
 assert.equal((await api("/"+id+"/submit",{transactionHash:tx.hash},winner.token)).intent.state,"COMPLETED");
 assert.equal((await api("/"+id+"/submit",{transactionHash:tx.hash},winner.token)).intent.state,"COMPLETED");
 assert.equal(await Product.countDocuments(),1);assert.equal(await Event.countDocuments(),1);assert.equal(await Transaction.countDocuments(),1);
 const row=await Product.findOne({productId:"SIGNED-A"}),chain=await contract.getProduct("SIGNED-A");
 assert.equal(String(row.currentOwner),String(winner.user._id));assert.equal(lower(chain.manufacturer),lower(winner.wallet.address));assert.equal(row.productHash,chain.productHash);
 const transfer={kind:"TRANSFER_PRODUCT",productId:"SIGNED-A",toUser:String(v._id),location:"Warehouse",password};
 // A numeric recipient must not be cast into a valid BSON ObjectId.
 await api("/prepare",{...transfer,toUser:42},winner.token,400);
 await api("/prepare",transfer,token2,400); // recipient cannot transfer to itself
 await api("/prepare",transfer,winner.token===token?token3:token,409); // non-owner manufacturer
 await api("/prepare",{...transfer,toUser:String(winner.user._id)},winner.token,400);
 const t=await api("/prepare",transfer,winner.token);
 const snapshot=await provider.send("evm_snapshot",[]);
 await api("/prepare",transfer,winner.token,409);
 await api("/"+t.intent.id+"/submit",{transactionHash:tx.hash},winner.token,409);
 const moved=await sendPrepared(winner.wallet,t.transaction);await moved.wait(1);await provider.send("evm_mine",[]);
 assert.equal((await api("/"+t.intent.id+"/submit",{transactionHash:moved.hash},winner.token)).intent.state,"COMPLETED");
 const result=await Product.findOne({productId:"SIGNED-A"}),state=await contract.getProduct("SIGNED-A");
 assert.equal(String(result.currentOwner),String(v._id));assert.equal(String(result.manufacturer),String(winner.user._id));
 assert.equal(result.status,"IN_TRANSIT");assert.equal(lower(state.currentOwner),lower(receiver.address));
 assert.equal(result.location,transfer.location);
 assert.equal(result.registrationLocation,reg.location);
 assert.equal(result.productHash,row.productHash);
 const handoff=await Event.findOne({product:result._id,eventType:"TRANSFERRED",blockchainTxHash:moved.hash}).lean();
 assert.ok(handoff,"Transfer must reference the original product and confirmed transaction");
 assert.ok(handoff.fromUser.equals(winner.user._id));
 assert.ok(handoff.toUser.equals(v._id));
 assert.equal(handoff.location,result.location);
 assert.equal(await Event.countDocuments(),2);assert.equal(await Transaction.countDocuments(),2);
 assert.equal(await Audit.countDocuments({action:{$in:["PRODUCT_REGISTERED","PRODUCT_TRANSFERRED"]}}),2);
 assert.equal(await Reservation.countDocuments({kind:{$in:["PRODUCT","SIGNER"]}}),0);
 assert.equal(await Reservation.countDocuments({kind:"TRANSACTION"}),2);
 // Historical registration must remain valid after a legitimate later transfer.
 assert.equal((await api("/"+id+"/submit",{transactionHash:tx.hash},winner.token)).intent.state,"COMPLETED");
 // Remove the confirmed transfer from the canonical chain; never rewrite DB ownership automatically.
 assert.equal(await provider.send("evm_revert",[snapshot]),true);
 await api("/"+t.intent.id+"/submit",{transactionHash:moved.hash},winner.token,409);
 const distributor=Wallet.createRandom().connect(provider),d=await seedUser(distributor,"DISTRIBUTOR","distributor");
 await api("/prepare",{...transfer,toUser:String(d._id)},token2,409);
 assert.equal(String((await Product.findOne({productId:"SIGNED-A"})).currentOwner),String(v._id));
 assert.equal(await Event.countDocuments(),2);assert.equal(await Transaction.countDocuments(),2);
 // A genuinely reverted registration keeps both reservations after restart.
 const failedPlan=await api("/prepare",{...reg,productId:"SIGNED-FAIL"},winner.token);
 await provider.send("evm_setAutomine",[false]);let failed;
 try{failed=await sendPrepared(winner.wallet,failedPlan.transaction,45000n);await provider.send("evm_mine",[]);}finally{await provider.send("evm_setAutomine",[true]);}
 assert.equal((await provider.getTransactionReceipt(failed.hash))?.status,0);
 await provider.send("evm_mine",[]);
 assert.equal((await api("/"+failedPlan.intent.id+"/recover",{},winner.token)).intent.state,"RECOVERY_REQUIRED");
 await stop();await start();
 assert.equal((await api("/active",undefined,winner.token)).intents[0].state,"RECOVERY_REQUIRED");
 assert.equal(await Reservation.countDocuments({intent:failedPlan.intent.id,kind:{$in:["PRODUCT","SIGNER"]}}),2);
 assert.equal(await Product.countDocuments({productId:"SIGNED-FAIL"}),0);
 console.log("PASS: signed registration and transfer, reservations, restart and lost-hash recovery, confirmations, replay, canonical reorg rejection and reverted receipt recovery");
}
main().catch(err=>{console.error(err.message);console.error(logs);process.exitCode=1;}).finally(async()=>{await stop();await mongoose.disconnect();provider.destroy();});
