const assert=require("node:assert/strict");
const mongoose=require("mongoose");
const {randomBytes}=require("node:crypto");
const {JsonRpcProvider,Wallet,ContractFactory,keccak256,toUtf8Bytes}=require("ethers");
const artifact=require("../../blockchain/artifacts/contracts/ProductVerification.sol/ProductVerification.json");
const bindings=require("../src/services/walletBindingService");
const backfill=require("../src/services/walletBackfillRehearsal");
const reconciliation=require("../src/services/reconciliationService");
const {openReadOnly}=require("../src/services/readOnlyBlockchainService");
const {verifyFinalizedReceipt}=require("../src/services/finalityService");
const Product=require("../src/models/Product"),User=require("../src/models/User"),Event=require("../src/models/SupplyChainEvent"),Transaction=require("../src/models/Transaction");
const RPC="http://127.0.0.1:18545/";
const URI="mongodb://127.0.0.1:27027/chaintrace_migration_test_hardeningstaging"+randomBytes(6).toString("hex")+"?directConnection=true&replicaSet=rs0";
const provider=new JsonRpcProvider(RPC,undefined,{cacheTimeout:-1});
const lower=s=>s.toLowerCase();
async function fund(w){await provider.send("hardhat_setBalance",[w.address,"0x56bc75e2d63100000"]);}
async function main(){
 assert.equal(process.env.CHAINTRACE_DISPOSABLE_FIXTURE,"1");
 assert.equal((await provider.getNetwork()).chainId,31337n);assert.equal(await provider.getBlockNumber(),0);
 const owner=Wallet.createRandom().connect(provider),receiver=Wallet.createRandom().connect(provider),other=Wallet.createRandom().connect(provider);
 for(const w of [owner,receiver,other])await fund(w);
 const contract=await new ContractFactory(artifact.abi,artifact.bytecode,owner).deploy();await contract.waitForDeployment();
 Object.assign(process.env,{NODE_ENV:"test",SECURITY_HARDENING_FIXTURE:"true",USER_SIGNED_OPERATIONS_ENABLED:"false",WALLET_MIGRATION_EXECUTION_ENABLED:"false",MONGO_URI:URI,HARDENING_TEST_RPC:RPC,HARDENING_TEST_CONTRACT:lower(await contract.getAddress()),HARDENING_TEST_CODE_HASH:keccak256(await provider.getCode(await contract.getAddress()))});
 const client=new mongoose.mongo.MongoClient(URI);try{await client.connect();assert.equal((await client.db().listCollections().toArray()).length,0);}finally{await client.close();}
 await mongoose.connect(URI);
 const hello=await mongoose.connection.db.admin().command({hello:1});assert(hello.isWritablePrimary&&hello.setName==="rs0");
 for(const Model of [Product,User,Event,Transaction])await Model.createCollection();
 await Product.init();await User.init();await Transaction.init();
 await bindings.init();await reconciliation.init();
 const account1=new mongoose.Types.ObjectId(),account2=new mongoose.Types.ObjectId();
 const seed=async(id,address,name,verified=true)=>User.create({_id:id,name,email:name+"@example.invalid",password:"fixture-only",role:"MANUFACTURER",walletAddress:address,walletProof:verified?{address,verifiedAt:new Date()}:undefined});
 const extra=Wallet.createRandom().address.toLowerCase(),dup=Wallet.createRandom().address.toLowerCase();
 const e=await seed(new mongoose.Types.ObjectId(),extra,"eligible");
 await seed(new mongoose.Types.ObjectId(),dup,"duplicate1");await seed(new mongoose.Types.ObjectId(),dup,"duplicate2");
 await seed(new mongoose.Types.ObjectId(),"invalid","invalid");await seed(new mongoose.Types.ObjectId(),"","unbound",false);
 const dry=await backfill.rehearsal();assert.deepEqual(dry.counts,{ELIGIBLE:1,UNBOUND:1,CONFLICT:2,INELIGIBLE:1});
 const registry=mongoose.connection.db.collection("walletbindings");
 assert.equal(await registry.countDocuments(),0);
 const stray={_id:"account:"+String(account1),kind:"ACCOUNT",account:String(account1),address:extra};await registry.insertOne(stray);
 await assert.rejects(backfill.rehearsal({apply:true}),/Unexpected or conflicting/);assert.equal(await registry.countDocuments(),1);await registry.deleteOne({_id:stray._id});
 // Abort a real transaction after reserving a wallet; no partial bindings.
 await assert.rejects(bindings.atomic(async session=>{await bindings.claimVerified(e._id,session);throw Error("fixture injected failure");}));
 assert.equal(await registry.countDocuments(),0);
 await backfill.rehearsal({apply:true});await backfill.rehearsal({apply:true});
 assert.equal(await registry.countDocuments(),2);await bindings.assertBound(e._id,extra);
 // Explicit restoration of the empty fixture registry before any product/intent/transaction exists.
 // Never restore ownership after an on-chain transaction.
 assert.equal(await provider.getBlockNumber(),1);assert.equal(await Product.countDocuments(),0);assert.equal(await Transaction.countDocuments(),0);
 await bindings.atomic(async session=>{const removed=await registry.deleteMany({account:String(e._id),address:extra},{session});assert.equal(removed.deletedCount,2);});
 assert.equal(await registry.countDocuments(),0);
 await backfill.rehearsal({apply:true});assert.equal(await registry.countDocuments(),2);
 // Dispose only synthetic accounts and registry before starting independent uniqueness race.
 await registry.deleteMany({account:String(e._id),address:extra});await User.deleteMany({});
 assert.equal(await registry.countDocuments(),0);

 const reserve=(id,address)=>bindings.atomic(session=>bindings.reserve(id,address,session));
 const race=await Promise.allSettled([reserve(account1,owner.address),reserve(account2,owner.address.toLowerCase())]);
 assert.equal(race.filter(x=>x.status==="fulfilled").length,1);
 const winner=race[0].status==="fulfilled"?account1:account2;
 const loser=race[0].status==="fulfilled"?account2:account1;
 assert.equal(await mongoose.connection.db.collection("walletbindings").countDocuments(),2);
 await assert.rejects(reserve(winner,receiver.address));
 await assert.rejects(reserve(String(winner).toUpperCase(),receiver.address));
 await reserve(String(winner).toUpperCase(),owner.address);
 await bindings.assertBound(winner,owner.address);
 assert.equal(await mongoose.connection.db.collection("walletbindings").countDocuments(),2);
 await reserve(loser,receiver.address);
 assert.equal(await mongoose.connection.db.collection("walletbindings").countDocuments(),4);
 const u=await User.create({_id:winner,name:"Fixture owner",email:"owner@example.invalid",password:"fixture-only",role:"MANUFACTURER",walletAddress:lower(owner.address),walletProof:{address:lower(owner.address),verifiedAt:new Date()}});
 const v=await User.create({_id:loser,name:"Fixture receiver",email:"receiver@example.invalid",password:"fixture-only",role:"SUPPLIER",walletAddress:lower(receiver.address),walletProof:{address:lower(receiver.address),verifiedAt:new Date()}});
 await bindings.atomic(session=>bindings.claimVerified(u._id,session));
 const id="HARDENING-A",hash=keccak256(toUtf8Bytes(id));
 const tx=await contract.registerProduct(id,hash);const receipt=await tx.wait(1);
 let ro=await openReadOnly();
 try{
  assert.equal(typeof ro.sendTransaction,"undefined");assert.equal(typeof ro.send,"undefined");assert.equal(typeof ro.signer,"undefined");
  assert.equal((await verifyFinalizedReceipt(ro,null,tx.hash,{fixture:true})).status,"PENDING_FINALITY");
  assert.equal((await ro.block("latest")).provider,undefined);assert.equal((await ro.receipt(tx.hash)).provider,undefined);
  assert((await ro.logs(receipt.blockNumber,receipt.blockNumber)).every(l=>l.provider===undefined));
 }finally{ro.close();}
 await provider.send("evm_mine",[]);
 const row=await Product.create({productId:id,name:"Fixture",category:"Test",manufacturer:u._id,currentOwner:u._id,productHash:hash,blockchainTxHash:tx.hash});
 await Event.create({product:row._id,eventType:"MANUFACTURED",fromUser:u._id,blockchainTxHash:tx.hash,blockNumber:receipt.blockNumber});
 await Transaction.create({product:row._id,user:u._id,transactionHash:tx.hash,transactionType:"REGISTER_PRODUCT",blockNumber:receipt.blockNumber,status:"CONFIRMED"});
 const first=await reconciliation.runBatch();assert.equal(first.state,"ACTIVE");assert.equal(first.issues,0);
 const event=await Event.findOne({product:row._id});
 assert.equal((await reconciliation.runBatch()).number,first.number);
 await mongoose.disconnect();await mongoose.connect(URI);
 assert.equal((await reconciliation.runBatch()).number,first.number);
 const snapshot=await provider.send("evm_snapshot",[]);
 // An out-of-band owner-signed transfer has no DB intent or event.
 const external=await contract.transferProduct(id,receiver.address,"","external fixture");await external.wait(1);await provider.send("evm_mine",[]);
 const checkpoints=mongoose.connection.db.collection("reconciliationcheckpoints");
 const cp=await checkpoints.findOne({_id:{$ne:"fixture-identity"}});
 // Force a real Mongo validation failure while committing findings. Checkpoint and issue writes must roll back together.
 await mongoose.connection.db.command({collMod:"reconciliationissues",validator:{type:{$eq:"IMPOSSIBLE_FIXTURE_TYPE"}},validationLevel:"strict",validationAction:"error"});
 try{await assert.rejects(reconciliation.runBatch());const after=await checkpoints.findOne({_id:cp._id});assert.equal(after.revision,cp.revision);assert.equal(after.number,cp.number);assert.equal(after.hash,cp.hash);assert.equal(after.state,cp.state);assert.equal(await mongoose.connection.db.collection("reconciliationissues").countDocuments(),0);}
 finally{await mongoose.connection.db.command({collMod:"reconciliationissues",validator:{}});}
 const concurrent=await Promise.allSettled([reconciliation.runBatch(),reconciliation.runBatch()]);
 assert(concurrent.some(x=>x.status==="fulfilled"));
 for(const x of concurrent)if(x.status==="rejected")assert.match(String(x.reason),/Concurrent checkpoint update/);
 const committed=await checkpoints.findOne({_id:cp._id});assert.equal(committed.revision,cp.revision+concurrent.filter(x=>x.status==="fulfilled").length);
 const second=await reconciliation.runBatch();assert(second.number>first.number);
 const issues=mongoose.connection.db.collection("reconciliationissues");
 assert(await issues.findOne({type:"UNTRACKED_TRANSACTION"}));assert(await issues.findOne({type:"OWNERSHIP_MISMATCH"}));
 assert.equal(String((await Product.findById(row._id)).currentOwner),String(u._id));
 const count=await issues.countDocuments();await reconciliation.runBatch();assert.equal(await issues.countDocuments(),count);
 const stable=await checkpoints.findOne({_id:cp._id});const originalRPC=process.env.HARDENING_TEST_RPC;process.env.HARDENING_TEST_RPC="http://127.0.0.1:1/";
 try{await assert.rejects(reconciliation.runBatch());}finally{process.env.HARDENING_TEST_RPC=originalRPC;}
 assert.deepEqual(await checkpoints.findOne({_id:cp._id}),stable);
 // A pre-operation backfill cannot be replayed after real chain activity.
 await assert.rejects(backfill.rehearsal({apply:true}));
 // Simulate rolling back the software process, not the blockchain. Keep canonical evidence and stale ownership quarantined.
 await mongoose.disconnect();await mongoose.connect(URI);
 assert.equal((await reconciliation.runBatch()).number,second.number);
 assert.equal(lower((await contract.getProduct(id)).currentOwner),lower(receiver.address));
 assert.equal(String((await Product.findById(row._id)).currentOwner),String(u._id));
 assert(await mongoose.connection.db.collection("reconciliationissues").findOne({type:"OWNERSHIP_MISMATCH"}));
 // Revert the entire scanned branch, replace blocks, and require a durable halt.
 assert.equal(await provider.send("evm_revert",[snapshot]),true);
 await provider.send("evm_increaseTime",[60]);await provider.send("evm_mine",[]);await provider.send("evm_mine",[]);
 const halt=await reconciliation.runBatch();assert.equal(halt.state,"REORG_DETECTED");
 await mongoose.disconnect();await mongoose.connect(URI);
 assert.equal((await reconciliation.runBatch()).state,"REORG_DETECTED");
 assert(await mongoose.connection.db.collection("reconciliationissues").findOne({type:"REORG_DETECTED"}));
 // Changing contract identity cannot bypass the existing halted checkpoint.
 const replacement=await new ContractFactory(artifact.abi,artifact.bytecode,other).deploy();await replacement.waitForDeployment();
 const original=process.env.HARDENING_TEST_CONTRACT;process.env.HARDENING_TEST_CONTRACT=lower(await replacement.getAddress());
 await assert.rejects(reconciliation.runBatch(),/Fixture identity changed/);
 process.env.HARDENING_TEST_CONTRACT=original;
 assert.equal((await reconciliation.runBatch()).state,"REORG_DETECTED");
 assert.equal(await Product.countDocuments(),1);assert.equal(await Event.countDocuments(),1);assert.equal(await Transaction.countDocuments(),1);
 console.log("PASS: synthetic wallet backfill dry run, atomic abort, idempotency, pre-transaction restoration, concurrent reconciliation, checkpoint rollback on write failure, canonical ownership preserved and reorg halt");
}
main().catch(e=>{console.error(e);process.exitCode=1;}).finally(async()=>{await mongoose.disconnect();provider.destroy();});
