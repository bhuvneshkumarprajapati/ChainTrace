// Native singleton in a dedicated local database; all execution state is fixture-only.
const mongoose=require("mongoose");
const policy=require("./pilotExecutionPolicy");
const {connected}=require("./hardeningPolicy");
const Intent=require("../models/BlockchainIntent"),Product=require("../models/Product");
const User=require("../models/User");
const {normalize}=require("./walletMigrationService");
const {generateProductHash}=require("./productHashService");
const Reservation=require("../models/OperationReservation"),Event=require("../models/SupplyChainEvent"),Transaction=require("../models/Transaction");
const integrity=()=>Object.assign(Error("Pilot inventory or reservation inconsistent"),{status:409,pilotHalt:"INTEGRITY_MISMATCH"});
const detailsKeys=["name","category","description","location","ipfsHash"];
function intentIntegrity(c,p,i){policy.scope(p,i);if(c.cutover&&((i.data&&!i.cutoverPermit)||(i.cutoverPermit&&JSON.stringify(i.cutoverPermit)!==JSON.stringify(p.cutover.permits[i.productId]))))throw integrity();if(i.chainId!==c.chainId||i.contract!==c.contract||i.codeHash!==c.codeHash||i.genesisHash!==c.genesisHash||i.manufacturerAddress!==i.source||!i.details||Object.keys(i.details).length!==detailsKeys.length||!detailsKeys.every(k=>typeof i.details[k]==="string")||generateProductHash({productId:i.productId,...i.details})!==i.productHash)throw integrity();}
function collection(c){const actual=connected({binding:true});if(!actual.pilot||actual.dbName!==c.dbName||actual.planSha256!==c.planSha256||actual.mongoProcessId!==c.mongoProcessId||mongoose.connection.getClient().options.hosts[0].port!==27027)throw policy.fail("Pilot database denied");return mongoose.connection.db.collection("pilotfixturestate");}
async function load(c,session){const doc=await collection(c).findOne({_id:"pilot"},{session:session||undefined});return {doc,p:policy.validateEnvelope(doc,c)};}
async function actorCheck(p,i,session){
 policy.scope(p,i);
 const u=await User.findById(i.actor).session(session||null).lean();
 const proof=new Date(u?.walletProof?.verifiedAt).getTime();
 if(!u||u.role!=="MANUFACTURER"||normalize(u.walletAddress)!==i.source||normalize(u.walletProof?.address)!==i.source||!Number.isFinite(proof)||proof>Date.now()||Date.now()-proof>90*86400000)throw policy.fail("Pilot wallet proof denied");
}
async function status(c,user){const {doc,p}=await load(c);const a=p.accounts.find(x=>x.id===String(user._id)&&x.wallet===normalize(user.walletAddress));if(!a||user.role!=="MANUFACTURER")throw policy.fail("Pilot account denied");return {pilot:true,...(c.cutover?{cutover:true,releaseId:p.cutover.releaseId,reviewers:p.cutover.reviewers}:{}),canPrepare:doc.state==="READY"&&Date.now()>=Date.parse(p.startsAt)&&Date.now()<Date.parse(p.expiresAt)&&doc.activeIntent===null,canSign:doc.state==="READY"&&Date.now()>=Date.parse(p.startsAt)&&Date.now()<Date.parse(p.expiresAt),halted:doc.state==="HALTED",expiresAt:p.expiresAt,products:p.products.filter(x=>x.account===a.id).map(x=>x.id),productionExecutionAuthorized:false};}
async function touch(c,i,session,action){
 if(!session?.inTransaction())throw policy.fail("Pilot state requires transaction");
 const {doc,p}=await load(c,session);intentIntegrity(c,p,i);
 if(c.cutover&&action!=="prepare"&&(!i.cutoverPermit||i.data!==require("./cutoverPermit").dataFor(i)))throw integrity();
 if(action==="prepare"||action==="resume"||action==="sign"){
  await actorCheck(p,i,session);
  const now=Date.now(),expiry=policy.canPrepare(doc,p,now);if(action==="prepare"?(doc.activeIntent!==null):doc.activeIntent!==String(i._id))throw policy.fail("Global pilot slot reserved",409);
  if(action==="prepare"&&await Intent.exists({productId:i.productId}).session(session))throw policy.fail("Pilot product already attempted",409);
  if(action==="prepare"){i.pilotPreparedAt=new Date(now);if(c.cutover){i.cutoverPermit=p.cutover.permits[i.productId];if(now<i.cutoverPermit.validAfter*1000||now>=i.cutoverPermit.expiresAt*1000)throw policy.fail("Cutover permit expired or not yet valid",423);}i.signingExpiresAt=new Date(c.cutover?Math.min(expiry,i.cutoverPermit.expiresAt*1000):expiry);}else{policy.immutableExpiry(i,p,now);if(action==="sign"&&!i.pilotSignIssuedAt)i.pilotSignIssuedAt=new Date(now);}
 }else if(doc.activeIntent!==String(i._id))throw policy.fail("Global pilot reservation lost",409);
 const patch={activeIntent:action==="complete"?null:String(i._id)};if(action==="quarantine"&&doc.state==="READY")Object.assign(patch,{state:"HALTED",haltReason:"REVERTED_LATE_OR_UNAUTHORIZED",haltedAt:new Date()});
 const r=await collection(c).updateOne({_id:"pilot",revision:doc.revision,state:doc.state,activeIntent:doc.activeIntent},{$set:patch,$inc:{revision:1}},{session});if(r.modifiedCount!==1)throw policy.fail("Concurrent pilot change",409);
}
async function assertScope(c,i){const {p}=await load(c);intentIntegrity(c,p,i);if(c.cutover&&i.data&&(!i.cutoverPermit||i.data!==require("./cutoverPermit").dataFor(i)))throw integrity();}
// Only exact canonical mined observations persisted before halt can resolve same-second ambiguity.
async function classify(c,i,e,session){const {doc,p}=await load(c,session);intentIntegrity(c,p,i);if(!e.blockHash)return e;const issued=new Date(i.pilotSignIssuedAt).getTime(),created=new Date(i.pilotPreparedAt).getTime(),expiry=new Date(i.signingExpiresAt).getTime(),mined=e.minedAt;
 const observedBeforeHalt=i.pilotObservedBlockHash===e.blockHash&&i.transactionHash===e.transactionHash&&i.pilotObservedAt instanceof Date&&doc.haltedAt instanceof Date&&i.pilotObservedAt.getTime()<doc.haltedAt.getTime();
 const unauthorized=!i.pilotSignIssuedAt||!Number.isFinite(issued)||!Number.isFinite(created)||!Number.isFinite(expiry)||issued<created||issued>=expiry||created<timestampSafe(p.startsAt)||expiry>created+300000||expiry>timestampSafe(p.expiresAt)||!Number.isSafeInteger(mined)||mined<Math.floor(issued/1000)*1000||mined>=Math.floor(expiry/1000)*1000||doc.state==="HALTED"&&!observedBeforeHalt&&mined>=Math.floor(doc.haltedAt.getTime()/1000)*1000;
 return unauthorized?{...e,state:"RECOVERY_REQUIRED"}:e;}
const timestampSafe=s=>Date.parse(s);
async function halt(c,reason){const {doc}=await load(c);if(doc.state==="HALTED")return;await collection(c).updateOne({_id:"pilot",state:"READY"},{$set:{state:"HALTED",haltReason:reason,haltedAt:new Date()},$inc:{revision:1}},{writeConcern:{w:"majority"}});}
async function operator(c,user){const {p}=await load(c);if(String(user._id)!==p.operator||user.role!=="ADMIN")throw policy.fail("Pilot operator denied");}
async function verifyHistory(c,chain,session){const {p}=await load(c,session);const rows=await Intent.find({state:"COMPLETED"}).limit(6).session(session||null).lean();if(rows.length>5)throw Error("Pilot history exceeds scope");for(const i of rows){intentIntegrity(c,p,i);const evidence=await chain.inspect(i,i.transactionHash);const product=await Product.findOne({productId:i.productId}).session(session||null).lean();if(evidence.state!=="COMPLETED"||evidence.blockHash!==i.blockHash||!product||product.productHash!==i.productHash||String(product.currentOwner)!==String(i.actor)||product.blockchainTxHash!==i.transactionHash||String(product.manufacturer)!==String(i.actor)||generateProductHash({productId:product.productId,name:product.name,category:product.category,description:product.description,location:product.registrationLocation,ipfsHash:product.ipfsHash})!==i.productHash)throw integrity();
 const event=await Event.find({product:product._id,blockchainTxHash:i.transactionHash}).limit(2).session(session||null).lean();const tx=await Transaction.find({product:product._id,transactionHash:i.transactionHash}).limit(2).session(session||null).lean();const lock=await Reservation.findById("tx:"+i.chainId+":"+i.transactionHash).session(session||null).lean();if(event.length!==1||event[0].eventType!=="MANUFACTURED"||String(event[0].fromUser)!==String(i.actor)||event[0].blockNumber!==i.blockNumber||tx.length!==1||tx[0].status!=="CONFIRMED"||tx[0].transactionType!==i.kind||tx[0].walletAddress!==i.source||tx[0].blockNumber!==i.blockNumber||String(tx[0].user)!==String(i.actor)||!lock||String(lock.intent)!==String(i._id)||lock.kind!=="TRANSACTION")throw integrity();}
 const pending=await Intent.find({state:{$ne:"COMPLETED"}}).limit(6).session(session||null).lean();if(pending.length!==0)throw integrity();if(await Product.countDocuments().session(session||null)!==rows.length||await Event.countDocuments().session(session||null)!==rows.length||await Transaction.countDocuments().session(session||null)!==rows.length||await Reservation.countDocuments({kind:{$in:["PRODUCT","SIGNER"]}}).session(session||null)!==0||await Reservation.countDocuments({kind:"TRANSACTION"}).session(session||null)!==rows.length)throw integrity();
 for(const x of p.products){if(rows.some(i=>i.productId===x.id)||pending.some(i=>i.productId===x.id))continue;if(await Product.exists({productId:x.id}).session(session||null))throw Error("Unexpected database product");const account=p.accounts.find(a=>a.id===x.account);await chain.checkBefore({kind:"REGISTER_PRODUCT",productId:x.id,productHash:x.hash,source:account.wallet});}
}
module.exports={load,status,touch,assertScope,halt,operator,verifyHistory,classify};
