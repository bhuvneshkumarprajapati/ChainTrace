const express=require("express");
const mongoose=require("mongoose");
const bcrypt=require("bcryptjs");
const {rateLimit}=require("express-rate-limit");
const protect=require("../middleware/authMiddleware");
const User=require("../models/User");
const Product=require("../models/Product");
const Event=require("../models/SupplyChainEvent");
const Transaction=require("../models/Transaction");
const Audit=require("../models/AuditLog");
const Intent=require("../models/BlockchainIntent");
const Reservation=require("../models/OperationReservation");
const policy=require("../services/signedOperationPolicy");
const bindings=require("../services/walletBindingService");
const {normalize}=require("../services/walletMigrationService");
const {generateProductHash}=require("../services/productHashService");
const {openChain,dataFor,unsigned}=require("../services/signedTransactionService");
const pilot=require("../services/pilotStateService");
const {openPilotChain}=require("../services/pilotTransactionService");
const router=express.Router();
const fail=(message,status=409)=>Object.assign(Error(message),{status});
const productKey=id=>"product:"+id;
const signerKey=i=>"signer:"+i.chainId+":"+i.source;
const hashKey=(i,hash)=>"tx:"+i.chainId+":"+hash;
const same=(a,b)=>String(a)===String(b);
function config(){
 const c=policy.localConfig(), o=mongoose.connection.getClient()?.options;
 if(mongoose.connection.name!==c.dbName||o?.directConnection!==true||o?.replicaSet!==c.replicaSet||
 !Array.isArray(o.hosts)||o.hosts.length!==1||!["127.0.0.1","::1","[::1]"].includes(o.hosts[0].host))throw Error("Invalid fixture connection");
 return c;
}
router.use((req,res,next)=>{
 res.set("Cache-Control","no-store");
 try{req.fixture=config();next();}catch{return res.status(403).json({success:false,enabled:false,message:"User-signed operations disabled outside isolated test mode"});}
});
router.use(protect,rateLimit({windowMs:300000,limit:100,keyGenerator:req=>String(req.user._id),standardHeaders:"draft-8",legacyHeaders:false}));
async function atomic(fn){
 const session=await mongoose.startSession();
 try{return await session.withTransaction(()=>fn(session),{readConcern:{level:"snapshot"},writeConcern:{w:"majority"}});}
 finally{await session.endSession();}
}
async function walletUnique(user,session){
 if(!policy.verified(user)||await User.exists({_id:{$ne:user._id},walletAddress:new RegExp("^"+normalize(user.walletAddress)+"$","i")}).session(session||null))throw fail("Verified, unique wallet required",403);
}
async function accounts(i,session){
 const actor=await User.findById(i.actor).session(session||null).lean();
 if(!actor||normalize(actor.walletAddress)!==i.source||actor.role!==i.actorRole)throw fail("Actor binding changed");
 await walletUnique(actor,session);
 let receiver;
 if(i.recipient){
  receiver=await User.findById(i.recipient).session(session||null).lean();
  if(!receiver||normalize(receiver.walletAddress)!==i.destination||receiver.role!==i.recipientRole)throw fail("Recipient binding changed");
  await walletUnique(receiver,session);
 }
 if(!policy.allowed(i.kind,actor.role,receiver?.role))throw fail("Operation role denied",403);
 const p=await Product.findOne({productId:i.productId}).session(session||null).lean();
 if(i.kind==="REGISTER_PRODUCT"?!!p:!p||!same(p._id,i.productRecord)||!same(p.currentOwner,i.actor)||p.productHash!==i.productHash||
    ["FLAGGED","UNDER_REVIEW","DELIVERED"].includes(p.status))throw fail("Database product state changed");
 return {actor,receiver,p};
}
async function locks(i,session){
 await bindings.assertBound(i.actor,i.source,session);
 if(i.recipient)await bindings.assertBound(i.recipient,i.destination,session);
 for(const key of [productKey(i.productId),signerKey(i)]){
  if(!await Reservation.exists({_id:key,intent:i._id,actor:i.actor}).session(session||null))throw fail("Operation reservation lost");
 }
}
async function audit(i,action,metadata,session){
 await Audit.create([{user:i.actor,action,description:action,metadata:{intentId:String(i._id),productId:i.productId,
  chainId:i.chainId,contract:i.contract,source:i.source,destination:i.destination,...metadata}}],{session});
}
async function cas(i,patch,session){
 const result=await Intent.updateOne({_id:i._id,actor:i.actor,state:i.state,revision:i.revision},{$set:patch,$inc:{revision:1}},{session});
 if(result.modifiedCount!==1)throw fail("Concurrent operation; reload");
}
const view=i=>({id:String(i._id),kind:i.kind,productId:i.productId,productHash:i.productHash,source:i.source,destination:i.destination,
 state:i.state,transactionHash:i.transactionHash,blockNumber:i.blockNumber,details:i.details,signingExpiresAt:i.signingExpiresAt,
 chainId:i.chainId,contract:i.contract,genesisHash:i.genesisHash,preparedBlock:i.preparedBlock,preparedBlockHash:i.preparedBlockHash,nonce:i.nonce});
function run(fn){
 return async(req,res)=>{
  let chain;
  try{chain=req.fixture.pilot?await openPilotChain(req.fixture):await openChain(req.fixture);return res.json({success:true,...await fn(req,chain)});}
  catch(e){if(req.fixture.pilot&&e.pilotHalt){try{await pilot.halt(req.fixture,e.pilotHalt);}catch{}}return res.status(e.status||(e.code===11000?409:503)).json({success:false,message:e.status?e.message:e.code===11000?"Operation or transaction already reserved":"Operation blocked; retain reservations and reconcile"});}
  finally{chain?.close();}
 };
}
async function load(req,chain){
 if(!mongoose.isValidObjectId(req.params.id))throw fail("Intent not found",404);
 const i=await Intent.findOne({_id:req.params.id,actor:req.user._id}).lean();
 if(!i)throw fail("Intent not found",404);
 if(req.fixture.pilot)await pilot.assertScope(req.fixture,i);
 if(i.chainId!==req.fixture.chainId||i.contract!==req.fixture.contract||i.codeHash!==req.fixture.codeHash||i.genesisHash!==chain.genesisHash)throw fail("Fixture chain changed");
 return i;
}
function field(value,max,required=false){
 if(value===undefined&&!required)return "";
 if(typeof value!=="string"||value.length>max||required&&!value.trim())throw fail("Invalid operation input",400);
 return value.trim();
}
async function passwordCheck(user,password){
 if(typeof password!=="string"||!password||password.length>1024||!await bcrypt.compare(password,user.password))throw fail("Reauthentication failed",403);
}
router.get("/capability",run(async(req,chain)=>{
 if(req.fixture.cutover&&await chain.halted())await pilot.halt(req.fixture,"ON_CHAIN_HALT");
 return {enabled:true,chainId:req.fixture.chainId,contract:req.fixture.contract,genesisHash:chain.genesisHash,runtimeCode:chain.runtimeCode,...(req.fixture.pilot?await pilot.status(req.fixture,req.user):{})};
}));
router.post("/pilot/halt",async(req,res)=>{
 try{if(!req.fixture.pilot)throw fail("Pilot disabled",403);const u=await User.findById(req.user._id).lean();if(!u)throw fail("Pilot operator denied",403);await pilot.operator(req.fixture,u);await passwordCheck(u,req.body?.password);await pilot.halt(req.fixture,"OPERATOR_HALT");const extra=req.fixture.cutover?{onChainHaltRequired:true,transaction:{from:(await pilot.load(req.fixture)).p.cutover.operatorWallet,to:req.fixture.contract,chainId:"0x7a69",value:"0x0",data:require("../services/cutoverPermit").iface.encodeFunctionData("halt")}}:{};return res.json({success:true,halted:true,productionExecutionAuthorized:false,...extra});}catch(e){return res.status(e.status||503).json({success:false,message:"Pilot halt request denied"});}
});
async function checkHistory(i,chain,session){
 const prior=await Intent.find({productId:i.productId,state:"COMPLETED"}).sort({blockNumber:1}).limit(101).session(session||null).lean();
 if(prior.length>100)throw fail("History limit; manual reconciliation required");
 for(const p of prior){
  if(p.genesisHash!==i.genesisHash||p.contract!==i.contract||p.codeHash!==i.codeHash)throw fail("Historical chain mismatch");
  try{const e=await chain.inspect(p,p.transactionHash,{historical:true});if(e.state!=="COMPLETED"||e.blockHash!==p.blockHash)throw Error("Receipt changed");}
  catch(e){if(e.pilotHalt)throw e;throw fail("Historical receipt invalid; manual reconciliation required");}
 }
}
router.get("/active",run(async(req)=>{if(req.fixture.pilot)await pilot.status(req.fixture,req.user);return {intents:(await Intent.find({actor:req.user._id,state:{$ne:"COMPLETED"}}).sort({createdAt:-1}).limit(20).lean()).map(view)};}));
router.get("/:id",run(async(req,chain)=>({intent:view(await load(req,chain))})));
router.post("/prepare",run(async(req,chain)=>{
 if(req.fixture.cutover&&await chain.halted()){await pilot.halt(req.fixture,"ON_CHAIN_HALT");throw fail("Pilot halted",423);}
 const body=req.body||{},kind=body.kind;
 if(req.fixture.pilot&&kind!=="REGISTER_PRODUCT")throw fail("Pilot registration only",403);
 if(!["REGISTER_PRODUCT","TRANSFER_PRODUCT"].includes(kind))throw fail("Invalid operation kind",400);
 const productId=field(body.productId,100,true).toUpperCase();
 if(!/^[A-Z0-9][A-Z0-9_-]*$/.test(productId))throw fail("Invalid product ID",400);
 const actor=await User.findById(req.user._id).lean();
 if(!actor)throw fail("Account unavailable",403);
 await passwordCheck(actor,body.password);await walletUnique(actor);
 const i={_id:new mongoose.Types.ObjectId(),actor:actor._id,actorRole:actor.role,kind,productId,
  source:normalize(actor.walletAddress),chainId:req.fixture.chainId,contract:req.fixture.contract,codeHash:req.fixture.codeHash,genesisHash:chain.genesisHash,
  state:"PREPARED",revision:0,signingExpiresAt:new Date(Date.now()+300000)};
 if(kind==="REGISTER_PRODUCT"){
  i.details={name:field(body.name,200,true),category:field(body.category,100,true),description:field(body.description,1000),
   location:field(body.location,300),ipfsHash:field(body.ipfsHash,200)};
  i.productHash=generateProductHash({productId,...i.details});i.manufacturerAddress=i.source;
 }else{
  if(!mongoose.isValidObjectId(body.toUser)||same(body.toUser,actor._id))throw fail("Invalid recipient",400);
  const receiver=await User.findById(body.toUser).lean(),p=await Product.findOne({productId}).lean();
  if(!receiver||!p)throw fail("Product or recipient not found",404);
  await walletUnique(receiver);
  i.recipient=receiver._id;i.recipientRole=receiver.role;i.destination=normalize(receiver.walletAddress);
  if(i.destination===i.source)throw fail("Same wallet cannot receive");
  i.productRecord=p._id;i.productHash=p.productHash;
  const original=await Intent.findOne({productId,kind:"REGISTER_PRODUCT",state:"COMPLETED"}).lean();
  if(!original||!same(original.actor,p.manufacturer)||original.productHash!==p.productHash)throw fail("Missing verified registration history");
  i.manufacturerAddress=original.source;
  i.details={location:field(body.location,300)||p.location||"",description:field(body.description,1000)||"ChainTrace ownership transfer"};
 }
 if(req.fixture.pilot){await pilot.assertScope(req.fixture,i);const status=await pilot.status(req.fixture,actor);if(status.halted||!status.canSign)throw fail("Pilot halted or expired",423);}
 await accounts(i);
 await checkHistory(i,chain);
 await atomic(async session=>{
  if(req.fixture.pilot){await pilot.touch(req.fixture,i,session,"prepare");try{await pilot.verifyHistory(req.fixture,chain,session);}catch(e){throw Object.assign(fail("Pilot history requires review"),{pilotHalt:"HISTORY_MISMATCH"});}}
  await Reservation.create([{_id:productKey(productId),intent:i._id,actor:i.actor,kind:"PRODUCT"},
   {_id:signerKey(i),intent:i._id,actor:i.actor,kind:"SIGNER"}],{session,ordered:true});
  const current=await accounts(i,session);
  await bindings.claimVerified(i.actor,session);
  if(i.recipient)await bindings.claimVerified(i.recipient,session);
  await bindings.assertBound(i.actor,i.source,session);
  if(i.recipient)await bindings.assertBound(i.recipient,i.destination,session);
  if(current.actor.password!==actor.password)throw fail("Credentials changed");
  await checkHistory(i,chain,session);
  Object.assign(i,await chain.checkBefore(i));i.data=dataFor(i);if(!req.fixture.pilot)i.signingExpiresAt=new Date(Date.now()+300000);
  if(req.fixture.pilot&&Date.now()>=i.signingExpiresAt.getTime())throw fail("Pilot preparation expired",423);
  await Intent.create([i],{session});
  await audit(i,"SIGNED_OPERATION_PREPARED",{nonce:i.nonce},session);
 });
 return {intent:view(i),transaction:req.fixture.cutover?null:unsigned(i)};
}));
router.post("/:id/resume",run(async(req,chain)=>{
 const i=await load(req,chain);
 if(i.state!=="PREPARED")throw fail("Submit or reconcile existing transaction");
 if(req.fixture.pilot){const state=await pilot.status(req.fixture,req.user);if(!state.canSign||!(i.signingExpiresAt.getTime()>Date.now()))throw fail("Pilot halted or expired",423);}
 const {actor}=await accounts(i);await passwordCheck(actor,req.body?.password);
 await locks(i);
 const current=await chain.checkBefore(i);
 if(!await chain.originalBlock(i)||current.nonce!==i.nonce||current.preparedBlock<i.preparedBlock)throw fail("Original nonce unavailable; recover transaction hash");
 await checkHistory(i,chain);
 let signingExpiresAt=new Date(Date.now()+300000);
 await atomic(async session=>{if(req.fixture.pilot){await pilot.touch(req.fixture,i,session,"resume");signingExpiresAt=i.signingExpiresAt;}await locks(i,session);const current=await accounts(i,session);if(current.actor.password!==actor.password)throw fail("Credentials changed");await cas(i,{signingExpiresAt},session);});
 return {intent:view({...i,signingExpiresAt}),transaction:req.fixture.cutover?null:unsigned(i)};
}));
router.post("/:id/sign-check",run(async(req,chain)=>{
 if(!req.fixture.pilot)throw fail("Pilot disabled",403);if(req.fixture.cutover&&await chain.halted()){await pilot.halt(req.fixture,"ON_CHAIN_HALT");throw fail("Pilot halted",423);}const i=await load(req,chain);if(i.state!=="PREPARED"||!(new Date(i.signingExpiresAt).getTime()>Date.now()))throw fail("Signing expired",423);await locks(i);await accounts(i);const b=await chain.checkBefore(i);if(b.nonce!==i.nonce||!await chain.originalBlock(i))throw fail("Original transaction unavailable");
 await atomic(async session=>{await pilot.touch(req.fixture,i,session,"sign");await locks(i,session);await accounts(i,session);await cas(i,{pilotSignIssuedAt:i.pilotSignIssuedAt},session);});return {intent:{...view(i),...(req.fixture.cutover?{cutoverPermit:i.cutoverPermit}:{})},transaction:unsigned(i)};
}));
async function reconcile(req,chain,recover=false){
 const i=await load(req,chain);
 if(req.fixture.pilot)await pilot.assertScope(req.fixture,i);
 let hash=normalize(req.body?.transactionHash);
 if(recover){if(i.state==="COMPLETED"||i.state==="RECOVERY_REQUIRED")throw fail("Resolved intent; manual review if necessary");try{hash=await chain.recoverHash(i);}catch(e){if(e.pilotHalt)throw e;throw fail("Automatic recovery unavailable; retain reservations");}if(!hash)throw fail("No mined matching transaction; check wallet history");}
 if(!/^0x[0-9a-f]{64}$/.test(hash))throw fail("Invalid transaction hash",400);
 if(i.state==="COMPLETED"){
  if(hash!==i.transactionHash)throw fail("Intent already completed");
  let evidence;try{evidence=await chain.inspect(i,hash,{historical:true});}catch(e){if(e.pilotHalt)throw e;throw fail("Completed receipt unavailable; manual recovery required");}
  if(evidence.state!=="COMPLETED"||evidence.blockHash!==i.blockHash){if(req.fixture.pilot)throw Object.assign(fail("Completed receipt changed; manual recovery required"),{pilotHalt:"HISTORY_MISMATCH"});throw fail("Completed receipt changed; manual recovery required");}
  return {intent:view(i)};
 }
 if(i.state==="RECOVERY_REQUIRED")throw fail("Resolved failed attempt; manual recovery required");
 let evidence;
 try{evidence=await chain.inspect(i,hash);}catch(e){if(e.pilotHalt)throw e;throw fail("Transaction not verified; reservations retained");}
 if(!req.fixture.pilot&&i.state===evidence.state&&hash===i.transactionHash)return {intent:view(i)};
 const rawEvidence=evidence;
 await atomic(async session=>{
  evidence=rawEvidence;
  await locks(i,session);await accounts(i,session);
  await checkHistory(i,chain,session);
  // Recheck evidence within the database transaction, including on transaction retry.
  const latest=await chain.inspect(i,hash);
  if(JSON.stringify(latest)!==JSON.stringify(evidence))throw fail("Receipt changed; retry reconciliation");
  if(req.fixture.pilot){const classified=await pilot.classify(req.fixture,i,latest,session);evidence=classified;await pilot.touch(req.fixture,i,session,evidence.state==="COMPLETED"?"complete":evidence.state==="RECOVERY_REQUIRED"?"quarantine":"reconcile");}
  const reserved=await Reservation.findById(hashKey(i,hash)).session(session);
  if(reserved&&!same(reserved.intent,i._id))throw fail("Transaction already claimed");
  if(!reserved)await Reservation.create([{_id:hashKey(i,hash),intent:i._id,actor:i.actor,kind:"TRANSACTION"}],{session});
  const patch={state:evidence.state,transactionHash:hash,...(evidence.blockHash?{blockHash:evidence.blockHash,blockNumber:evidence.blockNumber}:{})};
  if(req.fixture.pilot&&evidence.blockHash&&(!i.pilotObservedAt||i.pilotObservedBlockHash!==evidence.blockHash||i.transactionHash!==hash)){patch.pilotObservedBlockHash=evidence.blockHash;patch.pilotObservedAt=new Date();}
  await cas(i,patch,session);
  if(evidence.state!=="COMPLETED"){
   await audit(i,evidence.state==="RECOVERY_REQUIRED"?"SIGNED_OPERATION_RECOVERY_REQUIRED":"SIGNED_OPERATION_SUBMITTED",{hash,...evidence},session);
   return;
  }
  let p;
  const register=i.kind==="REGISTER_PRODUCT";
  if(register){
   [p]=await Product.create([{productId:i.productId,productHash:i.productHash,...i.details,manufacturer:i.actor,currentOwner:i.actor,
    registrationLocation:i.details.location,blockchainTxHash:hash,blockchainNetwork:"Hardhat",qrCode:i.productId}],{session});
  }else{
   p=await Product.findOneAndUpdate({_id:i.productRecord,currentOwner:i.actor,productHash:i.productHash},
    {$set:{currentOwner:i.recipient,location:i.details.location,status:i.recipientRole==="CUSTOMER"?"DELIVERED":"IN_TRANSIT"}},{session,returnDocument:"after"});
   if(!p)throw fail("Product changed");
  }
  await Event.create([{product:p._id,eventType:register?"MANUFACTURED":i.recipientRole==="CUSTOMER"?"DELIVERED":"TRANSFERRED",
   fromUser:i.actor,toUser:i.recipient,location:i.details.location,description:i.details.description,blockchainTxHash:hash,blockNumber:evidence.blockNumber}],{session});
  await Transaction.create([{product:p._id,user:i.actor,transactionHash:hash,blockchainNetwork:"Hardhat",transactionType:i.kind,
   blockNumber:evidence.blockNumber,status:"CONFIRMED",gasUsed:evidence.gasUsed,walletAddress:i.source}],{session});
  await audit(i,register?"PRODUCT_REGISTERED":"PRODUCT_TRANSFERRED",{hash,blockNumber:evidence.blockNumber,blockHash:evidence.blockHash},session);
  await Reservation.deleteMany({intent:i._id,kind:{$in:["PRODUCT","SIGNER"]}},{session});
 });
 
 return {intent:view({...i,...evidence,transactionHash:hash})};
}
router.post("/:id/submit",run((req,chain)=>reconcile(req,chain)));
router.post("/:id/recover",run((req,chain)=>reconcile(req,chain,true)));
module.exports=router;
