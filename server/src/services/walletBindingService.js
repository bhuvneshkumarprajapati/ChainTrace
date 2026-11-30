const mongoose=require("mongoose");
const {normalize,validDestination}=require("./walletMigrationService");
const {verified}=require("./signedOperationPolicy");
const {connected}=require("./hardeningPolicy");
const User=require("../models/User");
const collection=()=>{connected({binding:true});return mongoose.connection.db.collection("walletbindings");};
async function init(){
 const c=collection();
 try{await mongoose.connection.db.createCollection(c.collectionName);}catch(e){if(e.code!==48)throw e;}
}
async function atomic(fn){
 connected({binding:true});const session=await mongoose.startSession();
 try{return await session.withTransaction(()=>fn(session),{readConcern:{level:"snapshot"},writeConcern:{w:"majority"}});}
 finally{await session.endSession();}
}
// Two uniquely keyed documents reserve both address and account. Never replace an existing binding.
async function reserve(account,address,session){
 if(!session?.inTransaction())throw Error("Wallet binding requires a transaction");
 address=normalize(address);account=String(account);
 if(!mongoose.isValidObjectId(account)||!validDestination(address))throw Error("Ineligible wallet binding");
 const c=collection();
 for(const [id,kind] of [["wallet:"+address,"WALLET"],["account:"+account,"ACCOUNT"]]){
  const existing=await c.findOne({_id:id},{session});
  if(existing){if(existing.account!==account||existing.address!==address)throw Object.assign(Error("Wallet binding conflict"),{status:409});}
  else await c.insertOne({_id:id,kind,account,address,createdAt:new Date()},{session});
 }
}
async function claimVerified(account,session){
 if(!session?.inTransaction())throw Error("Verified wallet binding requires a transaction");
 const user=await User.findById(account).session(session).lean();
 if(!verified(user))throw Object.assign(Error("Verified wallet required"),{status:403});
 const address=normalize(user.walletAddress);
 if(await User.exists({_id:{$ne:user._id},walletAddress:new RegExp("^\\s*"+address+"\\s*$","i")}).session(session))throw Object.assign(Error("Legacy duplicate wallet"),{status:409});
 await reserve(user._id,address,session);
}
module.exports={init,atomic,reserve,claimVerified};
