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
const Migration = require("../src/models/WalletMigration");
const Reservation = require("../src/models/WalletReservation");
const Audit = require("../src/models/AuditLog");
const artifact = require("../../blockchain/artifacts/contracts/ProductVerification.sol/ProductVerification.json");
const RPC = "http://127.0.0.1:18545/";
const DB = "mongodb://127.0.0.1:27027/chaintrace_migration_test_" + randomBytes(6).toString("hex") + "?directConnection=true&replicaSet=rs0";
const BASE = "http://127.0.0.1:15080";
const prefix = "/api/users/wallet/migration/execution";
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
async function signatures(plan, source, destination) {
  return {password,sourceSignature:await source.signMessage(plan.sourceMessage),
    destinationSignature:await destination.signMessage(plan.destinationMessage)};
}
async function fund(wallet) { await provider.send("hardhat_setBalance",[wallet.address,"0x56bc75e2d63100000"]); }
async function seed(wallet, ids, contract, tag) {
  await fund(wallet);
  const user=await User.create({name:"Fixture "+tag,email:tag+"@example.invalid",password:await bcrypt.hash(password,4),
    role:"MANUFACTURER",walletAddress:lower(wallet.address)});
  const signer=new NonceManager(wallet);
  for(const id of ids) {
    const productHash=keccak256(toUtf8Bytes(id));
    const tx=await contract.connect(signer).registerProduct(id,productHash);
    await tx.wait();
    await Product.create({productId:id,productHash,name:id,category:"Fixture",manufacturer:user._id,currentOwner:user._id,
      registrationLocation:"Fixture",location:"Fixture",status:"REGISTERED",blockchainTxHash:tx.hash});
  }
  return user;
}
async function sendPrepared(wallet, transaction, gasLimit=500000n) {
  // Only generated, funded fixture keys sign; no server signing or public test keys.
  assert.equal(BigInt(transaction.chainId),31337n);
  assert.equal(lower(transaction.from),lower(wallet.address));
  assert.equal(lower(transaction.to),lower(env.WALLET_MIGRATION_TEST_CONTRACT));
  return wallet.sendTransaction({chainId:31337,to:transaction.to,data:transaction.data,value:0n,
    nonce:Number(BigInt(transaction.nonce)),gasLimit});
}
async function main() {
  assert.equal(process.env.CHAINTRACE_DISPOSABLE_FIXTURE,"1","Run only via the disposable fixture script");
  assert.equal((await provider.getNetwork()).chainId,31337n);
  assert.equal(await provider.getBlockNumber(),0,"Hardhat fixture must be fresh");
  const deployer=Wallet.createRandom().connect(provider);
  await fund(deployer);
  const contract=await new ContractFactory(artifact.abi,artifact.bytecode,deployer).deploy();
  await contract.waitForDeployment();
  const address=await contract.getAddress();
  const codeHash=keccak256(await provider.getCode(address));
  env={PATH:process.env.PATH,HOME:process.env.HOME,NODE_ENV:"test",PORT:"15080",JWT_SECRET:jwtSecret,
    MONGO_URI:DB,WALLET_MIGRATION_EXECUTION_ENABLED:"true",WALLET_MIGRATION_TEST_RPC:RPC,
    WALLET_MIGRATION_TEST_CONTRACT:address,WALLET_MIGRATION_TEST_CODE_HASH:codeHash,
    SEPOLIA_RPC_URL:RPC,BLOCKCHAIN_RPC_URL:RPC,BLOCKCHAIN_CONTRACT_ADDRESS:address,
    BLOCKCHAIN_PRIVATE_KEY:Wallet.createRandom().privateKey};
  // Check freshness before Mongoose can auto-create model collections.
  const client = new mongoose.mongo.MongoClient(DB);
  try {
    await client.connect();
    const hello=await client.db().admin().command({hello:1});
    assert(hello.isWritablePrimary&&hello.setName==="rs0");
    assert.equal((await client.db().listCollections().toArray()).length,0,"Fixture DB must be fresh");
  } finally { await client.close(); }
  await mongoose.connect(DB);
  // Explicit collection initialization before any multi-document transaction.
  for(const model of [User,Product,Migration,Reservation,Audit]) await model.createCollection();
  await User.init(); await Product.init();
  const source=Wallet.createRandom().connect(provider), destination=Wallet.createRandom().connect(provider);
  const other=Wallet.createRandom().connect(provider);
  const user=await seed(source,["FIXTURE-A","FIXTURE-B"],contract,"owner");
  const user2=await seed(other,["FIXTURE-C"],contract,"other");
  await start();
  const token=await login(user), token2=await login(user2);
  await api("/prepare",{destination:destination.address,password},null,401);
  await api("/prepare",{destination:destination.address,password:"incorrect"},token,403);
  await api("/",{},token,423,"/api/products");
  const attempts=await Promise.all([api("/prepare",{destination:destination.address,password},token,null),
    api("/prepare",{destination:destination.address,password},token2,null)]);
  assert.deepEqual(attempts.map(x=>x.status).sort((a,b)=>a-b),[200,409],JSON.stringify(attempts));
  assert.equal(await Migration.countDocuments(),1);
  assert.equal(await Reservation.countDocuments({kind:"LOCK"}),1);
  assert.equal(await Reservation.countDocuments({kind:"DESTINATION"}),1);
  // Whichever won, cancel safely before any calldata is issued, then exercise two products.
  const winner=attempts[0].status===200?token:token2;
  await api("/"+attempts.find(x=>x.status===200).migration.id+"/cancel",{},winner);
  assert.equal(await Reservation.countDocuments({kind:"LOCK"}),0);
  const plan=await api("/prepare",{destination:destination.address,password},token);
  const id=plan.migration.id;
  await api("/"+id,undefined,token2,404);
  assert.equal((await api("/active",undefined,token2)).migration,null);
  await api("/"+id+"/transaction/prepare",{productId:"FIXTURE-A"},token,409);
  const sig=await signatures(plan,source,destination);
  await api("/"+id+"/authorize",{...sig,sourceSignature:sig.destinationSignature},token,403);
  await api("/"+id+"/authorize",{...sig,password:"wrong"},token,403);
  const results=await Promise.all([api("/"+id+"/authorize",sig,token,null),api("/"+id+"/authorize",sig,token,null)]);
  assert.deepEqual(results.map(x=>x.status).sort((a,b)=>a-b),[200,409],JSON.stringify(results));
  await api("/"+id+"/authorize",sig,token,409);
  const first=await api("/"+id+"/transaction/prepare",{productId:"FIXTURE-A"},token);
  await stop(); await start();
  const active=await api("/active",undefined,token);
  assert.equal(active.migration.id,id);
  const retry=await api("/"+id+"/transaction/prepare",{productId:"FIXTURE-A"},token);
  assert.deepEqual(retry.transaction,first.transaction);
  await api("/"+id+"/cancel",{},token,409);
  await api("/"+id+"/transaction/prepare",{productId:"FIXTURE-B"},token,409);
  const tx=await sendPrepared(source,first.transaction);
  await tx.wait(1);
  const pending=await api("/"+id+"/transaction",{productId:"FIXTURE-A",transactionHash:tx.hash},token);
  assert.equal(pending.transactionState,"SUBMITTED");
  await api("/"+id+"/finalize",{password},token,409);
  await stop(); await start();
  assert.equal((await api("/active",undefined,token)).migration.products[0].state,"SUBMITTED");
  await provider.send("evm_mine",[]);
  const confirmed=await api("/"+id+"/transaction",{productId:"FIXTURE-A",transactionHash:tx.hash},token);
  assert.equal(confirmed.transactionState,"CONFIRMED");
  const count=await Audit.countDocuments({action:"WALLET_MIGRATION_TX_CONFIRMED","metadata.migrationId":id});
  await api("/"+id+"/transaction",{productId:"FIXTURE-A",transactionHash:tx.hash},token);
  assert.equal(await Audit.countDocuments({action:"WALLET_MIGRATION_TX_CONFIRMED","metadata.migrationId":id}),count);
  assert.equal((await User.findById(user._id)).walletAddress,lower(source.address));
  await api("/"+id+"/finalize",{password},token,409);
  // Fixture-only clock simulation: expire authorization without sleeping five minutes.
  await Migration.updateOne({_id:id},{$set:{authorizationExpiresAt:new Date(Date.now()-1000)}});
  await api("/"+id+"/transaction/prepare",{productId:"FIXTURE-B"},token,409);
  const renewed=await api("/"+id+"/renew",{password},token);
  await api("/"+id+"/authorize",sig,token,403);
  await api("/"+id+"/authorize",await signatures(renewed,source,destination),token);
  const second=await api("/"+id+"/transaction/prepare",{productId:"FIXTURE-B"},token);
  await api("/"+id+"/transaction",{productId:"FIXTURE-B",transactionHash:tx.hash},token,409);
  // Mine a deliberately out-of-gas fixture transaction. Its calldata and nonce are correct.
  await provider.send("evm_setAutomine",[false]);
  let reverted;
  try {
    reverted=await sendPrepared(source,second.transaction,45000n);
    await provider.send("evm_mine",[]);
  } finally { await provider.send("evm_setAutomine",[true]); }
  const failed=await provider.getTransactionReceipt(reverted.hash);
  assert.equal(failed?.status,0,"Expected fixture transaction to revert");
  await provider.send("evm_mine",[]);
  assert.equal((await api("/"+id+"/transaction",{productId:"FIXTURE-B",transactionHash:reverted.hash},token)).transactionState,"REVERTED");
  assert.equal((await api("/active",undefined,token)).migration.state,"RECOVERY_REQUIRED");
  assert.equal(await Reservation.countDocuments({kind:"LOCK"}),1);
  await stop(); await start();
  const recovered=await api("/"+id+"/renew",{password},token);
  await api("/"+id+"/authorize",await signatures(recovered,source,destination),token);
  const finalAttempt=await api("/"+id+"/transaction/prepare",{productId:"FIXTURE-B"},token);
  assert.notEqual(finalAttempt.transaction.data,second.transaction.data);
  assert.notEqual(finalAttempt.transaction.nonce,second.transaction.nonce);
  await api("/"+id+"/transaction",{productId:"FIXTURE-B",transactionHash:reverted.hash},token,409);
  const finalTx=await sendPrepared(source,finalAttempt.transaction);
  await finalTx.wait(1); await provider.send("evm_mine",[]);
  assert.equal((await api("/"+id+"/transaction",{productId:"FIXTURE-B",transactionHash:finalTx.hash},token)).transactionState,"CONFIRMED");
  await api("/"+id+"/finalize",{password:"wrong"},token,403);
  const done=await api("/"+id+"/finalize",{password},token);
  assert.equal(done.state,"COMPLETED");
  assert.equal((await User.findById(user._id)).walletAddress,lower(destination.address));
  assert.equal(await Reservation.countDocuments({kind:"LOCK"}),0);
  assert.equal(await Reservation.countDocuments({kind:"ACTIVE",user:user._id}),1);
  assert.equal(await Reservation.countDocuments({kind:"TRANSACTION",migration:id}),3);
  assert.equal(await Audit.countDocuments({action:"WALLET_MIGRATION_COMPLETED","metadata.migrationId":id}),1);
  for(const productId of ["FIXTURE-A","FIXTURE-B"]){
    const chain=await contract.getProduct(productId), row=await Product.findOne({productId});
    assert.equal(lower(chain.currentOwner),lower(destination.address));
    assert.equal(lower(chain.manufacturer),lower(source.address));
    assert.equal(String(row.currentOwner),String(user._id));
    assert.equal(row.productHash,chain.productHash);
    assert.equal(row.status,"REGISTERED");
  }
  await api("/"+id+"/finalize",{password},token,409);
  assert.equal((await api("/active",undefined,token)).migration,null);
  await api("/prepare",{destination:destination.address,password},token2,409);
  console.log("PASS: real replica-set reservations, dual authorization, confirmations, restart recovery, reverted attempt, replay and atomic finalization");
}
main().catch(err=>{console.error(err.message);console.error(logs);process.exitCode=1;})
  .finally(async()=>{await stop(); await mongoose.disconnect(); provider.destroy();});
