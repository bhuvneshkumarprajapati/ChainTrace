const assert = require("node:assert/strict");
const { spawn,execFileSync } = require("node:child_process");
const { once } = require("node:events");
const { randomBytes,generateKeyPairSync,sign } = require("node:crypto");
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
const cutover=process.env.CHAINTRACE_CUTOVER_FIXTURE==="1";
const artifact = cutover?require("../../blockchain/artifacts/contracts/DisposableCutoverRegistry.sol/DisposableCutoverRegistry.json"):require("../../blockchain/artifacts/contracts/ProductVerification.sol/ProductVerification.json");
const permit=require("../src/services/cutoverPermit");
const http=require("node:http");
const {sha,ROLES}=require("../src/services/pilotExecutionPolicy");
const {generateProductHash}=require("../src/services/productHashService");
let proxy,disagree=false,browserFixture,browserDetails;
const actualBrowser=process.env.CHAINTRACE_DISPOSABLE_BROWSER==="1";
if(actualBrowser&&(!cutover||process.env.CHAINTRACE_BROWSER_ISOLATION_REVIEWED!=="1"))throw Error("Browser cutover fixture denied");
const RPC = "http://127.0.0.1:18545/";
const DB = "mongodb://127.0.0.1:27027/chaintrace_migration_test_signedpilot" + (cutover?"cutover":"") + randomBytes(6).toString("hex") + "?directConnection=true&replicaSet=rs0";
const BASE = "http://127.0.0.1:15080";
const prefix = "/api/signed-operations";
const password = randomBytes(24).toString("hex");
const jwtSecret = randomBytes(32).toString("hex");
const provider = new JsonRpcProvider(RPC, undefined, { cacheTimeout: -1 });
let child, secondChild, logs = "", env;
const sleep = ms => new Promise(r => setTimeout(r, ms));
const lower = s => s.toLowerCase();

async function stop(second=false) {
  const c=second?secondChild:child;if(!c)return;if(second)secondChild=null;else child=null;
  if (c.exitCode === null && c.signalCode === null) {
    const exited = once(c, "exit");
    c.kill("SIGTERM");
    const timer = setTimeout(() => c.kill("SIGKILL"), 5000);
    try { await exited; } finally { clearTimeout(timer); }
  }
}
async function start(second=false) {
  logs = "";
  const c = spawn(process.execPath, ["src/server.js"], {
    cwd:path.resolve(__dirname,".."), env:{...env,PORT:second?"15081":"15080"}, stdio:["ignore","pipe","pipe"]
  });
  if(second)secondChild=c;else child=c;
  for (const stream of [c.stdout,c.stderr]) stream.on("data", b => { logs=(logs+b.toString()).slice(-12000); });
  for (let i=0;i<80;i++) {
    if (c.exitCode !== null || c.signalCode !== null) throw Error("Fixture API exited: "+logs);
    try { const r=await fetch((second?"http://127.0.0.1:15081":BASE)+"/api/health",{signal:AbortSignal.timeout(1000)}); if(r.ok) return; } catch {}
    await sleep(250);
  }
  throw Error("Fixture API did not start: "+logs);
}
async function api(route, body, token, expected=200, base=prefix, second=false) {
  const response=await fetch((second?"http://127.0.0.1:15081":BASE)+base+route,{method:body===undefined?"GET":"POST",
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
 assert.equal(process.env.NODE_ENV,"test");assert.equal(process.env.CHAINTRACE_DISPOSABLE_FIXTURE,"1");assert(!process.env.RENDER&&!process.env.VERCEL);
 const id=process.env.CHAINTRACE_PILOT_CONTAINER,nonce=process.env.CHAINTRACE_BACKUP_NONCE;
 assert.match(id,/^[a-f0-9]{64}$/);assert.match(nonce,/^[a-f0-9]{48}$/);
 const info=JSON.parse(execFileSync("docker",["inspect",id],{timeout:10000}))[0];assert.equal(info.Id,id);assert.equal(info.Config.Labels["org.chaintrace.fixture"],nonce);assert.equal(info.Config.Image,"mongo:7.0");assert.equal(info.HostConfig.Privileged,false);assert.deepEqual(info.NetworkSettings.Ports["27017/tcp"],[{HostIp:"127.0.0.1",HostPort:"27027"}]);
 let mongoProcessId;const client=new mongoose.mongo.MongoClient(DB);try{await client.connect();const h=await client.db().admin().command({hello:1});mongoProcessId=h.topologyVersion.processId.toHexString();assert.equal(mongoProcessId,execFileSync("docker",["exec",id,"mongosh","--quiet","--eval","db.hello().topologyVersion.processId.toHexString()"],{timeout:10000}).toString().trim());assert.equal((await client.db().listCollections().toArray()).length,0);}finally{await client.close();}
 assert.equal((await provider.getNetwork()).chainId,31337n);assert.equal(await provider.getBlockNumber(),0);
 const deployer=Wallet.createRandom().connect(provider);await fund(deployer);
 const genesisHash=(await provider.getBlock(0)).hash;
 const methods=new Set(["eth_chainId","eth_getBlockByNumber","eth_getCode","eth_getTransactionCount","eth_call","eth_getTransactionByHash","eth_getTransactionReceipt","eth_blockNumber"]);
 proxy=http.createServer(async(req,res)=>{try{assert.equal(req.method,"POST");assert.equal(req.url,"/");let b="";for await(const chunk of req){b+=chunk;if(b.length>1048576)throw Error("oversized");}const raw=JSON.parse(b),items=Array.isArray(raw)?raw:[raw];assert(items.every(x=>methods.has(x.method)));const reply=await fetch(RPC,{method:"POST",headers:{"content-type":"application/json"},body:b,signal:AbortSignal.timeout(10000)});let output=await reply.json();if(disagree){for(const x of Array.isArray(output)?output:[output]){const method=items.find(y=>y.id===x.id)?.method;if(method==="eth_chainId")x.result="0x1";}}res.writeHead(200,{"content-type":"application/json"});res.end(JSON.stringify(output));}catch{res.writeHead(503);res.end();}});
 await new Promise((ok,fail)=>{proxy.once("error",fail);proxy.listen(18546,"127.0.0.1",ok);});
 await mongoose.connect(DB);for(const m of [User,Product,Intent,Reservation,Audit,Event,Transaction])await m.createCollection();await User.init();await Product.init();await Transaction.init();await mongoose.connection.db.createCollection("pilotfixturestate");
 if(actualBrowser)browserFixture=await require("./helpers/cutoverBrowserFixture").open(genesisHash);
 const source=actualBrowser?{address:browserFixture.source}:Wallet.createRandom().connect(provider),other=Wallet.createRandom().connect(provider),outsider=Wallet.createRandom().connect(provider);
 const u=await seedUser(source,"MANUFACTURER","pilot-owner"),v=await seedUser(other,"MANUFACTURER","pilot-second"),w=await seedUser(outsider,"MANUFACTURER","outside"),operatorWallet=actualBrowser?{address:browserFixture.operator}:Wallet.createRandom().connect(provider),operator=await seedUser(operatorWallet,"ADMIN","operator");
 const reg={kind:"REGISTER_PRODUCT",productId:"PILOT-A",name:"Fixture",category:"Test",location:"Local",description:"Test item",password};
 const regB={...reg,productId:"PILOT-B"},regC={...reg,productId:"PILOT-C"};
 const commit=process.env.CHAINTRACE_EVIDENCE_COMMIT;const reviewerWallets=Array.from({length:3},()=>Wallet.createRandom());
 const scopeProducts=[[reg,u],[regB,v],[regC,u]].map(([r,a])=>({id:r.productId,account:String(a._id),wallet:a.walletAddress,hash:generateProductHash(r)}));
 const windowStart=Math.max(Math.ceil(Date.now()/1000)+3,(await provider.getBlock("latest")).timestamp+3),end=windowStart+240,releaseId=permit.releaseFor(commit,genesisHash,mongoose.connection.name);
 const args=cutover?[reviewerWallets.map(w=>w.address),operatorWallet.address,releaseId,windowStart,end,scopeProducts.map(p=>require("ethers").id(p.id)),scopeProducts.map(p=>p.hash),scopeProducts.map(p=>p.wallet)]:[];
 const contract=await new ContractFactory(artifact.abi,artifact.bytecode,deployer).deploy(...args);await contract.waitForDeployment();
 const address=lower(await contract.getAddress()),codeHash=keccak256(await provider.getCode(address));
 if(cutover){await provider.send("evm_setNextBlockTimestamp",[windowStart]);await provider.send("evm_mine",[]);while(Date.now()<windowStart*1000)await sleep(100);}
 const now=Date.now();
 const plan={schema:1,scope:"DISPOSABLE_PILOT_ONLY",commit,dbName:mongoose.connection.name,chainId:31337,contract:address,genesisHash,codeHash,operator:String(operator._id),accounts:[{id:String(u._id),wallet:lower(source.address)},{id:String(v._id),wallet:lower(other.address)}],products:[[reg,u],[regB,v],[regC,u]].map(([r,a])=>({id:r.productId,account:String(a._id),hash:generateProductHash(r)})),startsAt:new Date(cutover?windowStart*1000:now-1000).toISOString(),expiresAt:new Date(cutover?end*1000:now+600000).toISOString(),evidenceExpiresAt:new Date(now+600000).toISOString(),walletApprovalExpiresAt:new Date(now+600000).toISOString(),productionExecutionAuthorized:false};
 if(cutover){const permits={};for(const product of scopeProducts){const value={releaseId,productIdHash:require("ethers").id(product.id),productHash:product.hash,wallet:product.wallet,nonce:"0x"+randomBytes(32).toString("hex"),validAfter:windowStart,expiresAt:end};permits[product.id]={...value,signatures:await Promise.all(reviewerWallets.map(w=>w.signTypedData(permit.domain(address),permit.types,value)))};}plan.cutover={releaseId,reviewers:reviewerWallets.map(w=>lower(w.address)),operatorWallet:lower(operatorWallet.address),permits};}
 const raw=JSON.stringify(plan),trust={},signatures={},fingerprints={};
 for(const role of ROLES){const k=generateKeyPairSync("ed25519");trust[role]=k.publicKey.export({format:"pem",type:"spki"});signatures[role]=sign(null,Buffer.from(raw),k.privateKey).toString("base64");fingerprints[role]=sha(k.publicKey.export({format:"der",type:"spki"}));}
 const state=mongoose.connection.db.collection("pilotfixturestate");await state.insertOne({_id:"pilot",plan:raw,trust,signatures,state:"READY",revision:0,activeIntent:null});
 env={...(cutover?{CHAINTRACE_CUTOVER_FIXTURE:"1"}:{}),PATH:process.env.PATH,HOME:process.env.HOME,NODE_ENV:"test",PORT:"15080",JWT_SECRET:jwtSecret,MONGO_URI:DB,CHAINTRACE_DISPOSABLE_FIXTURE:"1",CHAINTRACE_PILOT_FIXTURE:"true",USER_SIGNED_OPERATIONS_ENABLED:"true",WALLET_MIGRATION_EXECUTION_ENABLED:"false",SIGNED_TEST_RPC:RPC,SIGNED_TEST_CONTRACT:address,SIGNED_TEST_CODE_HASH:codeHash,PILOT_SECOND_RPC:"http://127.0.0.1:18546/",PILOT_EXPECTED_COMMIT:commit,PILOT_PLAN_SHA256:sha(raw),PILOT_TRUST_SHA256:sha(JSON.stringify(fingerprints)),PILOT_GENESIS_HASH:genesisHash,PILOT_MONGO_PROCESS_ID:mongoProcessId,SEPOLIA_RPC_URL:RPC,BLOCKCHAIN_RPC_URL:RPC,BLOCKCHAIN_CONTRACT_ADDRESS:address,BLOCKCHAIN_PRIVATE_KEY:Wallet.createRandom().privateKey};
 if(actualBrowser)env.FRONTEND_URL=browserFixture.origin;
 await start();await start(true);const token=await login(u),token2=await login(v),token3=await login(w),admin=await login(operator);
 const cap=await api("/capability",undefined,token);assert.equal(cap.pilot,true);assert.equal(cap.productionExecutionAuthorized,false);assert.deepEqual(cap.products,["PILOT-A","PILOT-C"]);if(cutover){assert.equal(cap.cutover,true);assert.equal(cap.releaseId,releaseId);}
 await api("/capability",undefined,token3,403);await api("/prepare",reg,token3,403);await api("/prepare",reg,token2,403);await api("/prepare",{...reg,name:"changed"},token,403);await api("/prepare",{...reg,productId:"OUTSIDE"},token,403);await api("/prepare",{...reg,kind:"TRANSFER_PRODUCT"},token,403);
 await api("/active",undefined,token,423,"/api/users/wallet/migration/execution");await api("/",{},token,423,"/api/products");await api("/transfer",{},token,423,"/api/supply-chain");await api("/pilot/halt",{password},token,403);
 if(actualBrowser){
  const prepared=await api("/prepare",reg,token);const intentId=prepared.intent.id;
  assert.equal(prepared.transaction,null);assert.equal(prepared.intent.cutoverPermit,undefined);
  const resumed=await api("/"+intentId+"/resume",{password},token);assert.equal(resumed.transaction,null);assert.equal(resumed.intent.cutoverPermit,undefined);
  const review=()=>api("/"+intentId+"/sign-check",{},token);
  const reviewed=await review();assert.equal(reviewed.intent.cutoverPermit.releaseId,releaseId);
  const before=await provider.getTransactionCount(source.address,"latest");
  await browserFixture.register(reviewed,cap,review,true);assert.equal(await provider.getTransactionCount(source.address,"latest"),before);assert.equal(await provider.getTransactionCount(source.address,"pending"),before);assert.equal(await Product.countDocuments(),0);
  const txHash=await browserFixture.register(await review(),cap,review,false);
  const mined=await provider.waitForTransaction(txHash,1,30000);assert.equal(mined.status,1);await provider.send("evm_mine",[]);
  await stop();await start();assert.equal((await api("/"+intentId+"/recover",{},token)).intent.state,"COMPLETED");
  assert.equal((await api("/"+intentId+"/submit",{transactionHash:txHash},token)).intent.state,"COMPLETED");
  const row=await contract.products(require("ethers").id(reg.productId));assert.equal(lower(row.owner),lower(source.address));assert.equal(row.productHash,prepared.intent.productHash);assert.equal(await contract.usedNonce(reviewed.intent.cutoverPermit.nonce),true);
  assert.equal(await Product.countDocuments(),1);assert.equal(await Event.countDocuments(),1);assert.equal(await Transaction.countDocuments(),1);
  const halted=await api("/pilot/halt",{password},admin,200,prefix,true);assert.equal(halted.onChainHaltRequired,true);assert.equal(await contract.halted(),false);
  const haltHash=await browserFixture.halt(halted.transaction,{contract:address,genesisHash,runtimeCode:await provider.getCode(address),operator:lower(operatorWallet.address)});
  const receipt=await provider.waitForTransaction(haltHash,1,30000);assert.equal(receipt.status,1);const haltTx=await provider.getTransaction(haltHash);assert.equal(lower(haltTx.from),lower(operatorWallet.address));assert.equal(lower(haltTx.to),address);assert.equal(haltTx.data,permit.iface.encodeFunctionData("halt"));assert.equal(await contract.halted(),true);
  await api("/prepare",regC,token,423);assert.equal((await state.findOne({_id:"pilot"})).state,"HALTED");
  browserDetails={fixtureOnly:true,chainId:31337,extensionVersion:browserFixture.version,extensionTreeSha256:process.env.CHAINTRACE_EXTENSION_TREE_SHA256,playwrightTreeSha256:process.env.CHAINTRACE_PLAYWRIGHT_TREE_SHA256,chromiumSha256:process.env.CHAINTRACE_CHROMIUM_SHA256,isolationEvidenceSha256:process.env.CHAINTRACE_ISOLATION_EVIDENCE_SHA256,registrationHash:txHash,haltHash};return;
 }
 const race=await Promise.all([api("/prepare",reg,token,null),api("/prepare",regB,token2,null,prefix,true)]);assert.deepEqual(race.map(x=>x.status).sort((a,b)=>a-b),[200,409],JSON.stringify(race));
 const index=race[0].status===200?0:1,winner=[{token,wallet:source},{token:token2,wallet:other}][index],prepared=race[index],intentId=prepared.intent.id;
 assert.equal(await Intent.countDocuments(),1);assert.equal((await state.findOne({_id:"pilot"})).activeIntent,intentId);
 await stop();await start();assert.equal((await api("/active",undefined,winner.token)).intents[0].id,intentId);
 const beforeResume=await Intent.findById(intentId).lean();const resumed=await api("/"+intentId+"/resume",{password},winner.token);assert.equal(resumed.intent.signingExpiresAt,beforeResume.signingExpiresAt.toISOString());const reviewed=await api("/"+intentId+"/sign-check",{},winner.token);if(cutover){assert.equal(prepared.transaction,null);assert.equal(resumed.transaction,null);assert.equal(prepared.intent.cutoverPermit,undefined);assert.equal(reviewed.intent.cutoverPermit.releaseId,releaseId);assert.equal(reviewed.transaction.data,permit.dataFor({...reviewed.intent,cutoverPermit:reviewed.intent.cutoverPermit}));}else assert.deepEqual(reviewed.transaction,prepared.transaction);
 const snapshot=await provider.send("evm_snapshot",[]);const issued=await Intent.findById(intentId).lean();assert(issued.pilotSignIssuedAt);const tip=await provider.getBlock("latest");const minedAt=Math.max(tip.timestamp+1,Math.floor(issued.pilotSignIssuedAt.getTime()/1000)+1);assert(minedAt*1000<Math.floor(issued.signingExpiresAt.getTime()/1000)*1000);await provider.send("evm_setNextBlockTimestamp",[minedAt]);const tx=await sendPrepared(winner.wallet,reviewed.transaction);await tx.wait(1);const recovered=await api("/"+intentId+"/recover",{},winner.token);assert.equal(recovered.intent.state,"SUBMITTED",JSON.stringify({state:recovered.intent.state,preparedAt:issued.pilotPreparedAt,issuedAt:issued.pilotSignIssuedAt,expiresAt:issued.signingExpiresAt,minedAt}));
 assert((await Intent.findById(intentId)).pilotObservedAt);const halt=await api("/pilot/halt",{password},admin,200,prefix,true);if(cutover){assert.equal(halt.onChainHaltRequired,true);assert.equal(halt.transaction.data,permit.iface.encodeFunctionData("halt"));await (await operatorWallet.sendTransaction({to:address,data:halt.transaction.data})).wait();assert.equal(await contract.halted(),true);}await api("/"+intentId+"/resume",{password},winner.token,409);await api("/"+intentId+"/sign-check",{},winner.token,423);
 await stop();await start();await provider.send("evm_mine",[]);
 assert.equal((await api("/"+intentId+"/recover",{},winner.token)).intent.state,"COMPLETED");
 assert.equal((await api("/"+intentId+"/submit",{transactionHash:tx.hash},winner.token)).intent.state,"COMPLETED");
 assert.equal(await Product.countDocuments(),1);assert.equal(await Event.countDocuments(),1);assert.equal(await Transaction.countDocuments(),1);assert.equal((await state.findOne({_id:"pilot"})).activeIntent,null);
 assert.equal((await state.findOne({_id:"pilot"})).state,"HALTED");await api("/prepare",regC,token,423,prefix,true);
 if(cutover){const row=await contract.products(require("ethers").id(prepared.intent.productId));assert.equal(lower(row.owner),lower(winner.wallet.address));assert.equal(row.productHash,prepared.intent.productHash);assert.equal(await contract.usedNonce(reviewed.intent.cutoverPermit.nonce),true);
 const unused=plan.cutover.permits["PILOT-C"];await assert.rejects(contract.connect(source).registerAuthorized(unused.productIdHash,unused.productHash,unused.nonce,unused.validAfter,unused.expiresAt,unused.signatures),/Pilot disabled/);assert.equal(await contract.usedNonce(unused.nonce),false);
 disagree=true;await api("/capability",undefined,token,409);disagree=false;assert.equal((await state.findOne({_id:"pilot"})).state,"HALTED");
 assert.equal(await provider.send("evm_revert",[snapshot]),true);await api("/"+intentId+"/submit",{transactionHash:tx.hash},winner.token,409);assert.equal(await Product.countDocuments(),1);assert.equal(await Reservation.countDocuments({kind:"TRANSACTION"}),1);
 console.log("CUTOVER_INTEGRATION_PASS: two API processes, exact permit, concealed until sign-check, user-signed registry receipt, durable reservation, wallet-signed permanent halt, restart recovery, canonical reorg and RPC disagreement; disposable only");return;}
 // Fixture-only fault injection: do not reset a real pilot. Verify provider disagreement latches before another prepare.
 await state.updateOne({_id:"pilot"},{$set:{state:"READY"},$unset:{haltedAt:"",haltReason:""},$inc:{revision:1}});
 disagree=true;await api("/capability",undefined,token,409);disagree=false;assert.equal((await state.findOne({_id:"pilot"})).state,"HALTED");assert.equal(await Product.countDocuments(),1);
 await state.updateOne({_id:"pilot"},{$set:{state:"READY"},$unset:{haltedAt:"",haltReason:""},$inc:{revision:1}});
 const late=await api("/prepare",regC,token);const lateId=late.intent.id;
 await api("/"+lateId+"/sign-check",{},token);
 // Race a repeat sign-check with the separate operator process. Either it serializes before halt or is denied.
 const haltRace=await Promise.all([api("/"+lateId+"/sign-check",{},token,null),api("/pilot/halt",{password},admin,200,prefix,true)]);
 assert([200,409,423].includes(haltRace[0].status));const halted=await state.findOne({_id:"pilot"});assert.equal(halted.state,"HALTED");await api("/"+lateId+"/sign-check",{},token,423);
 const lateTip=await provider.getBlock("latest");await provider.send("evm_setNextBlockTimestamp",[Math.max(lateTip.timestamp+1,Math.floor(halted.haltedAt.getTime()/1000)+1)]);
 const lateTx=await sendPrepared(source,late.transaction);await lateTx.wait(1);await provider.send("evm_mine",[]);
 assert.equal((await api("/"+lateId+"/submit",{transactionHash:lateTx.hash},token)).intent.state,"RECOVERY_REQUIRED");assert.equal((await state.findOne({_id:"pilot"})).activeIntent,lateId);assert.equal(await Product.countDocuments(),1);assert.equal(await Reservation.countDocuments({intent:lateId,kind:{$in:["PRODUCT","SIGNER"]}}),2);
 // Canonical reorg of the earlier completed receipt: no silent DB ownership rewrite.
 assert.equal(await provider.send("evm_revert",[snapshot]),true);await api("/"+intentId+"/submit",{transactionHash:tx.hash},winner.token,409);assert.equal((await state.findOne({_id:"pilot"})).state,"HALTED");assert.equal(await Product.countDocuments(),1);assert.equal(await Reservation.countDocuments({kind:"TRANSACTION"}),2);
 await stop(true);console.log("PASS: two API processes, immutable expiry, halt race, post-halt quarantine, durable mined observation before halt, disposable signed pilot, exact account/product/hash scope, legacy exclusion, global concurrent reservation, restart and lost-hash recovery after halt, idempotence and RPC disagreement latch; no production activation");
}
main().catch(err=>{console.error(err.message);console.error(logs);process.exitCode=1;}).then(async()=>{
 let cleanupError=false;for(const action of [()=>browserFixture?.close(),()=>stop(true),()=>stop(),()=>mongoose.disconnect(),()=>provider.destroy(),()=>{if(proxy){proxy.closeAllConnections();return new Promise((ok,fail)=>proxy.close(err=>err?fail(err):ok()));}}]){try{await action();}catch{cleanupError=true;}}
 if(cleanupError)process.exitCode=1;
 if(actualBrowser&&browserDetails&&!process.exitCode){const {observation}=require("../src/services/operationalEvidence");const report=observation("cutoverBrowser",process.env.CHAINTRACE_EVIDENCE_COMMIT,{extension_provenance:"UNVERIFIED",network_isolation:"UNVERIFIED",tooling_provenance:"UNVERIFIED",concealment:"PASS",rejection:"PASS",registration:"PASS",restart_recovery:"PASS",wallet_halt:"PASS",post_halt_denial:"PASS",cleanup:"PASS"},{details:{...browserDetails,cleanupCompleted:true}});require("../scripts/evidence-files").write(process.env.CHAINTRACE_BROWSER_REPORT,report);}
}).catch(()=>{console.error("Fixture cleanup or report failed");process.exitCode=1;});
