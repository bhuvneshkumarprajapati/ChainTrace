// Real mongodump/mongorestore inside the container created by the disposable runner.
const assert=require("node:assert/strict");
const {execFileSync,execFile}=require("node:child_process");
const {promisify}=require("node:util");
const http=require("node:http");
const runFile=promisify(execFile);
const {randomBytes,createHash}=require("node:crypto");
const mongoose=require("mongoose");
const {JsonRpcProvider,Wallet,ContractFactory,keccak256,toUtf8Bytes}=require("ethers");
const artifact=require("../../blockchain/artifacts/contracts/ProductVerification.sol/ProductVerification.json");
const User=require("../src/models/User"),Product=require("../src/models/Product"),Event=require("../src/models/SupplyChainEvent"),Transaction=require("../src/models/Transaction"),Intent=require("../src/models/BlockchainIntent"),Reservation=require("../src/models/OperationReservation"),Audit=require("../src/models/AuditLog");
const bindings=require("../src/services/walletBindingService"),reconciliation=require("../src/services/reconciliationService");
const {openReadOnly}=require("../src/services/readOnlyBlockchainService");
const {verifyFinalizedReceipt}=require("../src/services/finalityService");
const rpc="http://127.0.0.1:18545/",provider=new JsonRpcProvider(rpc,undefined,{cacheTimeout:-1});
const suffix=randomBytes(6).toString("hex"),source="chaintrace_migration_test_hardeningbackup"+suffix,target="chaintrace_migration_test_hardeningrestore"+suffix;
const uri=db=>{assert([source,target].includes(db));return "mongodb://127.0.0.1:"+(db===source?27027:27028)+"/"+db+"?directConnection=true&replicaSet=rs0";};
const container=process.env.CHAINTRACE_BACKUP_CONTAINER,nonce=process.env.CHAINTRACE_BACKUP_NONCE;
const restoreContainer=process.env.CHAINTRACE_RESTORE_CONTAINER;
const {observation,commitValid}=require("../src/services/operationalEvidence");
const {performance}=require("node:perf_hooks");
const {write}=require("../scripts/evidence-files");
const path=require("node:path");
const proxyRpc="http://127.0.0.1:18546/";
let proxy;
const mongoUri="mongodb://127.0.0.1:27017/?directConnection=true&replicaSet=rs0";
const sha=b=>createHash("sha256").update(b).digest("hex");
function docker(args,input){return execFileSync("docker",args,{input,timeout:60000,maxBuffer:32*1024*1024,stdio:["pipe","pipe","pipe"]});}
function verifyContainer(id,port){
 assert.equal(process.env.NODE_ENV,"test");assert.equal(process.env.CHAINTRACE_DISPOSABLE_FIXTURE,"1");
 assert(!process.env.RENDER&&!process.env.RENDER_SERVICE_ID&&!process.env.VERCEL&&!process.env.VERCEL_ENV);
 assert(/^[a-f0-9]{64}$/.test(id||""));assert.notEqual(container,restoreContainer);assert(/^[a-f0-9]{48}$/.test(nonce||""));
 assert(!process.env.DOCKER_HOST&&!process.env.DOCKER_CONTEXT);assert.equal(docker(["context","show"]).toString().trim(),"default");
 const [info]=JSON.parse(docker(["inspect",id]).toString());
 assert.equal(info.Id,id);assert.equal(info.Config.Image,"mongo:7.0");assert.equal(info.Config.Labels["org.chaintrace.fixture"],nonce);
 assert.equal(info.HostConfig.Privileged,false);assert((info.Mounts||[]).every(m=>m.Type==="volume"&&["/data/db","/data/configdb"].includes(m.Destination)));
 assert.match(info.Name,port===27027?/^\/chaintrace-migration-ci-\d+$/:/^\/chaintrace-migration-ci-\d+-restore$/);assert.equal(info.State.Running,true);
 assert.deepEqual(info.NetworkSettings.Ports["27017/tcp"],[{HostIp:"127.0.0.1",HostPort:String(port)}]);
}
async function empty(db){const c=new mongoose.mongo.MongoClient(uri(db));try{await c.connect();assert.equal((await c.db().listCollections().toArray()).length,0);}finally{await c.close();}}
async function verifyEndpoint(db){
 const id=db===source?container:restoreContainer,port=db===source?27027:27028;
 verifyContainer(id,port);const c=new mongoose.mongo.MongoClient(uri(db));try{await c.connect();const hello=await c.db().admin().command({hello:1});const inside=docker(["exec",id,"mongosh","--quiet","--eval","db.hello().topologyVersion.processId.toHexString()"]).toString().trim();assert.equal(hello.topologyVersion.processId.toHexString(),inside);assert(hello.isWritablePrimary&&hello.setName==="rs0");return inside;}finally{await c.close();}
}
async function connect(db){await verifyEndpoint(db);process.env.MONGO_URI=uri(db);await mongoose.connect(uri(db),{autoCreate:false,autoIndex:false});const hello=await mongoose.connection.db.admin().command({hello:1});assert(hello.isWritablePrimary&&hello.setName==="rs0");}
async function inventory(db){
 const c=new mongoose.mongo.MongoClient(uri(db));try{await c.connect();const d=c.db();const all=(await d.listCollections().toArray()).sort((a,b)=>a.name.localeCompare(b.name)),out={};
 for(const entry of all){const n=entry.name;const coll=d.collection(n),docs=await coll.find({}).sort({_id:1}).limit(501).toArray();assert(docs.length<=500);
 const indexes=(await coll.indexes()).map(i=>{const {v,ns,...rest}=i;return rest;}).sort((a,b)=>a.name.localeCompare(b.name));
 out[n]={count:docs.length,digest:sha(mongoose.mongo.BSON.serialize({docs})),indexes:JSON.stringify(indexes),options:JSON.stringify(entry.options||{})};}
 return out;}finally{await c.close();}
}
async function restore(archive,digest,db){
 assert.equal(db,target);await verifyEndpoint(target);assert.notEqual(db,source);
 if(!Buffer.isBuffer(archive)||sha(archive)!==digest)throw Error("Backup checksum mismatch");
 await empty(target);await verifyEndpoint(target);
 docker(["exec","-i",restoreContainer,"mongorestore","--uri",mongoUri,"--archive","--stopOnError","--nsInclude",source+".*","--nsFrom",source+".*","--nsTo",target+".*"],archive);
}
// This proxy is a real loopback HTTP endpoint, never a public RPC or signer.
async function startProxy(){
 assert(!proxy);
 const methods=new Set(["eth_chainId","eth_getBlockByNumber","eth_getCode","eth_call","eth_getTransactionReceipt","eth_getLogs","eth_blockNumber"]);
 proxy=http.createServer(async(req,res)=>{
  try{
   assert.equal(req.method,"POST");assert.equal(req.url,"/");
   let body="";for await(const chunk of req){body+=chunk;if(body.length>1048576)throw Error("Oversized fixture RPC");}
   const raw=JSON.parse(body),calls=Array.isArray(raw)?raw:[raw];
   assert(calls.length&&calls.every(x=>methods.has(x.method)));
   const result=await fetch(rpc,{method:"POST",headers:{"content-type":"application/json"},body,redirect:"error",signal:AbortSignal.timeout(10000)});
   assert(result.ok);res.writeHead(200,{"content-type":"application/json"});res.end(await result.text());
  }catch{if(!res.headersSent)res.writeHead(503);res.end();}
 });
 await new Promise((resolve,reject)=>{proxy.once("error",reject);proxy.listen(18546,"127.0.0.1",resolve);});
}
async function stopProxy(){
 if(!proxy)return;
 const p=proxy;proxy=null;
 await new Promise((resolve,reject)=>{p.close(err=>err?reject(err):resolve());p.closeAllConnections();});
}
// A fresh OS process must reopen the same restored database and pinned chain.
async function restartBatch(mode){
 const script=`const assert=require("node:assert/strict"),mongoose=require("mongoose");
 const reconciliation=require("./src/services/reconciliationService");
 (async()=>{try{
 await mongoose.connect(process.env.MONGO_URI,{autoCreate:false,autoIndex:false});
 const mode=process.argv[1];
 if(mode==="outage"){await assert.rejects(reconciliation.runBatch(),e=>e.code==="ECONNREFUSED"||String(e.message).includes("ECONNREFUSED"));console.log("RPC_CONNECTION_REFUSED");}
 else{const result=await reconciliation.runBatch();assert.equal(result.state,mode);console.log(JSON.stringify(result));}
 }finally{await mongoose.disconnect();}})().catch(e=>{console.error(e.message);process.exitCode=1;});`;
 const {stdout}=await runFile(process.execPath,["-e",script,mode],{
  cwd:path.resolve(__dirname,".."),env:{PATH:process.env.PATH,HOME:process.env.HOME,NODE_ENV:"test",SECURITY_HARDENING_FIXTURE:"true",USER_SIGNED_OPERATIONS_ENABLED:"false",WALLET_MIGRATION_EXECUTION_ENABLED:"false",MONGO_URI:uri(target),HARDENING_TEST_RPC:proxyRpc,HARDENING_TEST_CONTRACT:process.env.HARDENING_TEST_CONTRACT,HARDENING_TEST_CODE_HASH:process.env.HARDENING_TEST_CODE_HASH},timeout:45000,maxBuffer:65536
 });
 const line=stdout.trim().split("\n").at(-1);
 return mode==="outage"?line:JSON.parse(line);
}
const businessInventory=x=>Object.fromEntries(Object.entries(x).filter(([name])=>!["reconciliationcheckpoints","reconciliationissues"].includes(name)));
async function main(){
 assert(commitValid(process.env.CHAINTRACE_EVIDENCE_COMMIT));assert.notEqual(await verifyEndpoint(source),await verifyEndpoint(target));
 const volumeNames=id=>JSON.parse(docker(["inspect",id]).toString())[0].Mounts.map(m=>m.Name);
 const sourceVolumes=volumeNames(container),targetVolumes=volumeNames(restoreContainer);assert(sourceVolumes.length&&targetVolumes.length);assert(!sourceVolumes.some(n=>targetVolumes.includes(n)));await empty(source);await empty(target);
 assert.equal((await provider.getNetwork()).chainId,31337n);assert.equal(await provider.getBlockNumber(),0);
 const owner=Wallet.createRandom().connect(provider),receiver=Wallet.createRandom().connect(provider);
 for(const w of [owner,receiver])await provider.send("hardhat_setBalance",[w.address,"0x56bc75e2d63100000"]);
 const contract=await new ContractFactory(artifact.abi,artifact.bytecode,owner).deploy();await contract.waitForDeployment();
 const address=(await contract.getAddress()).toLowerCase(),codeHash=keccak256(await provider.getCode(address)),genesis=(await provider.getBlock(0)).hash;
 Object.assign(process.env,{SECURITY_HARDENING_FIXTURE:"true",USER_SIGNED_OPERATIONS_ENABLED:"false",WALLET_MIGRATION_EXECUTION_ENABLED:"false",HARDENING_TEST_RPC:rpc,HARDENING_TEST_CONTRACT:address,HARDENING_TEST_CODE_HASH:codeHash});
 await connect(source);
 for(const model of [User,Product,Event,Transaction,Intent,Reservation,Audit])await model.createCollection();
 await User.createIndexes();await Product.createIndexes();await Transaction.createIndexes();await bindings.init();await reconciliation.init();
 const seed=(w,name,role)=>User.create({name,email:name+"@example.invalid",password:"synthetic-only",role,walletAddress:w.address.toLowerCase(),walletProof:{address:w.address.toLowerCase(),verifiedAt:new Date()}});
 const u=await seed(owner,"backup-owner","MANUFACTURER"),v=await seed(receiver,"backup-receiver","SUPPLIER");
 await bindings.atomic(async session=>{await bindings.claimVerified(u._id,session);await bindings.claimVerified(v._id,session);});
 const id="BACKUP-REHEARSAL",hash=keccak256(toUtf8Bytes(id));
 const tx=await contract.registerProduct(id,hash),receipt=await tx.wait(1);await provider.send("evm_mine",[]);
 const p=await Product.create({productId:id,name:"Fixture",category:"Test",manufacturer:u._id,currentOwner:u._id,productHash:hash,blockchainTxHash:tx.hash});
 await Event.create({product:p._id,eventType:"MANUFACTURED",fromUser:u._id,blockchainTxHash:tx.hash,blockNumber:receipt.blockNumber});
 await Transaction.create({product:p._id,user:u._id,transactionHash:tx.hash,transactionType:"REGISTER_PRODUCT",blockNumber:receipt.blockNumber,status:"CONFIRMED"});
 const intent=await Intent.create({actor:u._id,recipient:v._id,kind:"TRANSFER_PRODUCT",productId:id,state:"PREPARED",source:u.walletAddress,destination:v.walletAddress,chainId:31337,contract:address,genesisHash:genesis,codeHash});
 await Reservation.create([{_id:"product:"+id,intent:intent._id,actor:u._id,kind:"PRODUCT"},{_id:"signer:"+u.walletAddress,intent:intent._id,actor:u._id,kind:"SIGNER"}]);
 const checkpoint=await reconciliation.runBatch();assert.equal(checkpoint.issues,0);
 // No concurrent source writers. The source is disconnected before backup.
 await mongoose.disconnect();const baseline=await inventory(source);
 await verifyEndpoint(source);const started=performance.now(),backupCapturedAt=Date.now(),archive=docker(["exec",container,"mongodump","--uri",mongoUri,"--db",source,"--archive"]);
 assert(archive.length>0);const digest=sha(archive);await assert.rejects(restore(Buffer.concat([archive,Buffer.from("corrupt")]),digest,target),/checksum/);
 await assert.rejects(restore(archive,digest,source));await empty(target);
 // The canonical chain moves after backup; restoration must never rewrite ownership.
 const fork=await provider.send("evm_snapshot",[]);
 const moved=await contract.transferProduct(id,receiver.address,"","backup fixture external transfer");await moved.wait(1);await provider.send("evm_mine",[]);
 await restore(archive,digest,target);
 await assert.rejects(restore(archive,digest,target));
 assert.deepEqual(await inventory(target),baseline);assert.deepEqual(await inventory(source),baseline);
 const restoredMs=Math.round(performance.now()-started);await connect(target);
 const chain=await openReadOnly();try{assert.equal((await verifyFinalizedReceipt(chain,null,moved.hash,{fixture:true})).status,"FINALIZED");}finally{chain.close();}
 const result=await reconciliation.runBatch();assert(result.number>checkpoint.number);
 const issues=mongoose.connection.db.collection("reconciliationissues");assert(await issues.findOne({type:"OWNERSHIP_MISMATCH"}));assert(await issues.findOne({type:"UNTRACKED_TRANSACTION"}));
 assert.equal(String((await Product.findById(p._id)).currentOwner),String(u._id));assert.equal((await contract.getProduct(id)).currentOwner.toLowerCase(),receiver.address.toLowerCase());
 assert.equal(await Reservation.countDocuments(),2);assert.equal((await Intent.findById(intent._id)).state,"PREPARED");assert.equal(await Transaction.countDocuments(),1);
 // Establish the same proxy endpoint before and after an actual TCP outage.
 await startProxy();process.env.HARDENING_TEST_RPC=proxyRpc;
 const healthy=await reconciliation.runBatch();assert.equal(healthy.state,"ACTIVE");
 const preOutage=await inventory(target);
 await stopProxy();
 assert.equal(await restartBatch("outage"),"RPC_CONNECTION_REFUSED");
 assert.deepEqual(await inventory(target),preOutage);
 // Reopen the exact endpoint and confirm recovery in a fresh process.
 await startProxy();const resumed=await restartBatch("ACTIVE");assert.equal(resumed.number,healthy.number);
 const beforeReorg=await inventory(target),oldBlock=await provider.getBlock(resumed.number);
 assert(oldBlock?.hash);assert.equal(await provider.send("evm_revert",[fork]),true);
 assert.equal(await provider.getTransactionReceipt(moved.hash),null);
 await provider.send("evm_increaseTime",[60]);
 while(await provider.getBlockNumber()<=resumed.number)await provider.send("evm_mine",[]);
 const replacement=await provider.getBlock(resumed.number);assert(replacement?.hash);assert.notEqual(replacement.hash,oldBlock.hash);
 const halted=await reconciliation.runBatch();assert.equal(halted.state,"REORG_DETECTED");assert.equal(halted.number,resumed.number);
 const durable=await mongoose.connection.db.collection("reconciliationcheckpoints").findOne({state:"REORG_DETECTED"});
 assert.equal(durable.hash,oldBlock.hash);assert.equal(durable.number,resumed.number);
 assert(await issues.findOne({type:"REORG_DETECTED","detail.expectedHash":oldBlock.hash}));
 const afterHalt=await inventory(target);
 assert.deepEqual(businessInventory(afterHalt),businessInventory(beforeReorg));
 await mongoose.disconnect();
 const restarted=await restartBatch("REORG_DETECTED");assert.equal(restarted.number,resumed.number);
 assert.deepEqual(await inventory(target),afterHalt);
 assert.deepEqual(await inventory(source),baseline);
 await stopProxy();
 const elapsed=Math.round(performance.now()-started);
 const report=observation("backup",process.env.CHAINTRACE_EVIDENCE_COMMIT,{actual_dump_restore:"PASS",checksum:"PASS",isolated_target:"PASS",documents_indexes:"PASS",source_unchanged:"PASS"},{details:{fixtureOnly:true,distinctMongoInstances:true,archiveSha256:digest,archiveBytes:archive.length,collectionCount:Object.keys(baseline).length,documentCount:Object.values(baseline).reduce((n,x)=>n+x.count,0),backupCapturedAt:new Date(backupCapturedAt).toISOString(),restoreAndChecksMs:restoredMs,totalRehearsalMs:elapsed,productionRecoveryCertified:false}});
 const rollback=observation("rollback",process.env.CHAINTRACE_EVIDENCE_COMMIT,{stale_ownership:"PASS",reservation_retention:"PASS",reorg_halt:"PASS",rpc_outage:"PASS",incident_runbook:"NOT_RUN"},{details:{fixtureOnly:true,distinctMongoInstances:true,productionRecoveryCertified:false,chainId:31337,restartRecovery:true,cleanupCompleted:false,rpcFailure:"ECONNREFUSED",checkpointNumber:resumed.number,originalBlockHash:oldBlock.hash,replacementBlockHash:replacement.hash}});
 return {report,rollback};
 console.log("PASS: actual separate-instance disposable backup/restore, source unchanged, retained intents and stale ownership detected; elapsed_ms="+elapsed);
}
main().finally(async()=>{try{await stopProxy();}finally{try{await mongoose.disconnect();}finally{provider.destroy();}}}).then(({report,rollback})=>{write(process.env.CHAINTRACE_BACKUP_REPORT,report);write(process.env.CHAINTRACE_ROLLBACK_REPORT,rollback);}).catch(e=>{console.error("Backup/rollback rehearsal failed:",e.message);process.exitCode=1;});
