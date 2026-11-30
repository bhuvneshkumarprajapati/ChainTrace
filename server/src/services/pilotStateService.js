// Native singleton in a dedicated local database; all execution state is fixture-only.
const mongoose=require("mongoose");
const policy=require("./pilotExecutionPolicy");
const {connected}=require("./hardeningPolicy");
const Intent=require("../models/BlockchainIntent"),Product=require("../models/Product");
const User=require("../models/User");
const {normalize}=require("./walletMigrationService");
function collection(c){const actual=connected({binding:true});if(!actual.pilot||actual.dbName!==c.dbName||actual.planSha256!==c.planSha256)throw policy.fail("Pilot database denied");return mongoose.connection.db.collection("pilotfixturestate");}
async function load(c,session){const doc=await collection(c).findOne({_id:"pilot"},{session:session||undefined});return {doc,p:policy.validateEnvelope(doc,c)};}
async function actorCheck(p,i,session){
 policy.scope(p,i);
 const u=await User.findById(i.actor).session(session||null).lean();
 const proof=new Date(u?.walletProof?.verifiedAt).getTime();
 if(!u||u.role!=="MANUFACTURER"||normalize(u.walletAddress)!==i.source||normalize(u.walletProof?.address)!==i.source||!Number.isFinite(proof)||proof>Date.now()||Date.now()-proof>90*86400000)throw policy.fail("Pilot wallet proof denied");
}
async function status(c,user){const {doc,p}=await load(c);const a=p.accounts.find(x=>x.id===String(user._id)&&x.wallet===normalize(user.walletAddress));if(!a||user.role!=="MANUFACTURER")throw policy.fail("Pilot account denied");return {pilot:true,canPrepare:doc.state==="READY"&&Date.now()>=Date.parse(p.startsAt)&&Date.now()<Date.parse(p.expiresAt)&&doc.activeIntent===null,canSign:doc.state==="READY"&&Date.now()>=Date.parse(p.startsAt)&&Date.now()<Date.parse(p.expiresAt),halted:doc.state==="HALTED",expiresAt:p.expiresAt,products:p.products.filter(x=>x.account===a.id).map(x=>x.id),productionExecutionAuthorized:false};}
async function touch(c,i,session,action){
 if(!session?.inTransaction())throw policy.fail("Pilot state requires transaction");
 const {doc,p}=await load(c,session);policy.scope(p,i);
 if(action==="prepare"||action==="resume"||action==="sign"){
  await actorCheck(p,i,session);
  const expiry=policy.canPrepare(doc,p);if(action==="prepare"?(doc.activeIntent!==null):doc.activeIntent!==String(i._id))throw policy.fail("Global pilot slot reserved",409);
  if(action==="prepare"&&await Intent.exists({productId:i.productId}).session(session))throw policy.fail("Pilot product already attempted",409);
  i.signingExpiresAt=new Date(expiry);
 }else if(doc.activeIntent!==String(i._id))throw policy.fail("Global pilot reservation lost",409);
 const patch={activeIntent:action==="complete"?null:String(i._id)};
 const r=await collection(c).updateOne({_id:"pilot",revision:doc.revision,state:doc.state,activeIntent:doc.activeIntent},{$set:patch,$inc:{revision:1}},{session});if(r.modifiedCount!==1)throw policy.fail("Concurrent pilot change",409);
}
async function assertScope(c,i){const {p}=await load(c);policy.scope(p,i);}
async function halt(c,reason){const {doc}=await load(c);if(doc.state==="HALTED")return;await collection(c).updateOne({_id:"pilot",state:"READY"},{$set:{state:"HALTED",haltReason:reason,haltedAt:new Date()},$inc:{revision:1}},{writeConcern:{w:"majority"}});}
async function operator(c,user){const {p}=await load(c);if(String(user._id)!==p.operator||user.role!=="ADMIN")throw policy.fail("Pilot operator denied");}
async function verifyHistory(c,chain){const {p}=await load(c);const rows=await Intent.find({state:"COMPLETED"}).limit(6).lean();if(rows.length>5)throw Error("Pilot history exceeds scope");for(const i of rows){policy.scope(p,i);const evidence=await chain.inspect(i,i.transactionHash);const product=await Product.findOne({productId:i.productId}).lean();if(evidence.state!=="COMPLETED"||evidence.blockHash!==i.blockHash||!product||product.productHash!==i.productHash||String(product.currentOwner)!==String(i.actor)||product.blockchainTxHash!==i.transactionHash)throw Error("Pilot canonical history changed");}
 const pending=await Intent.find({state:{$ne:"COMPLETED"}}).limit(6).lean();if(pending.length>1)throw Error("Unexpected pilot intents");for(const x of pending)policy.scope(p,x);
 for(const x of p.products){if(rows.some(i=>i.productId===x.id)||pending.some(i=>i.productId===x.id))continue;if(await Product.exists({productId:x.id}))throw Error("Unexpected database product");const account=p.accounts.find(a=>a.id===x.account);await chain.checkBefore({kind:"REGISTER_PRODUCT",productId:x.id,productHash:x.hash,source:account.wallet});}
}
module.exports={load,status,touch,assertScope,halt,operator,verifyHistory};
