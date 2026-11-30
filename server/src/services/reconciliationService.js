const mongoose=require("mongoose");
const {connected}=require("./hardeningPolicy");
const {finalizedBoundary,verifyFinalizedReceipt,equal}=require("./finalityService");
const {openReadOnly,iface}=require("./readOnlyBlockchainService");
const {keccak256,toUtf8Bytes}=require("ethers");
const {normalize}=require("./walletMigrationService");
const Product=require("../models/Product"),User=require("../models/User"),Event=require("../models/SupplyChainEvent"),Transaction=require("../models/Transaction");
const C="reconciliationcheckpoints",I="reconciliationissues";
function db(){connected();return mongoose.connection.db;}
async function init(){
 const d=db();for(const n of [C,I])try{await d.createCollection(n);}catch(e){if(e.code!==48)throw e;}
}
async function atomic(fn){
 const session=await mongoose.startSession();
 try{return await session.withTransaction(()=>fn(session),{readConcern:{level:"snapshot"},writeConcern:{w:"majority"}});}
 finally{await session.endSession();}
}
const key=id=>[id.chainId,id.contract,id.genesisHash,id.codeHash].join(":");
const issueId=(id,type,subject)=>keccak256(toUtf8Bytes(JSON.stringify([id,type,subject])));
async function finding(d,id,type,subject,detail,session){
 await d.collection(I).updateOne({_id:issueId(id,type,subject)},{$setOnInsert:{scope:id,type,subject,firstSeenAt:new Date()},$set:{detail,lastSeenAt:new Date(),state:"MANUAL_REVIEW"}},{upsert:true,session});
}
async function checkpoint(d,id,genesis){
 await d.collection(C).updateOne({_id:id},{$setOnInsert:{number:0,hash:genesis,revision:0,state:"ACTIVE",updatedAt:new Date()}},{upsert:true});
 return d.collection(C).findOne({_id:id});
}
async function latch(d,id,cp,reason){
 await atomic(async session=>{
  const r=await d.collection(C).updateOne({_id:id,revision:cp.revision,state:"ACTIVE"},{$set:{state:"REORG_DETECTED",updatedAt:new Date()},$inc:{revision:1}},{session});
  if(r.modifiedCount!==1)throw Error("Concurrent checkpoint update");
  await finding(d,id,"REORG_DETECTED",String(cp.number),{reason,expectedHash:cp.hash},session);
 });
 return {state:"REORG_DETECTED",number:cp.number};
}
// Single bounded batch. Concurrent workers compete through an atomic revision CAS.
// A reorganization latches the checkpoint; never rewinds, repairs or overwrites business data.
async function runBatch({batchSize=25}={}){
 if(!Number.isSafeInteger(batchSize)||batchSize<1||batchSize>100)throw Error("Invalid batch size");
 const d=db();await init();const chain=await openReadOnly();
 try{
  const id=key(chain.identity),cp=await checkpoint(d,id,chain.identity.genesisHash);
  if(cp.state!=="ACTIVE")return {state:cp.state,number:cp.number};
  const canonical=await chain.block(cp.number);
  if(!equal(cp,canonical))return latch(d,id,cp,"CHECKPOINT_CHANGED");
  const boundary=await finalizedBoundary(chain,null,{fixture:true});
  if(boundary.number<cp.number)throw Error("Finality boundary regressed");
  if(boundary.number===cp.number)return {state:"ACTIVE",number:cp.number,issues:0};
  const end=Math.min(cp.number+batchSize,boundary.number),last=await chain.block(end);
  if(!last||last.number!==end)throw Error("Missing batch boundary");
  const logs=await chain.logs(cp.number+1,end);
  if(logs.length>1000)throw Error("Event limit exceeded");
  const findings=[];
  const add=(type,subject,detail={})=>findings.push({type,subject,detail});
  for(const log of logs){
   const b=await chain.block(log.blockNumber);
   if(!b||b.hash!==log.blockHash)throw Error("Noncanonical event");
   const parsed=iface.parseLog(log);
   if(!parsed)throw Error("Unrecognized event");
   const evidence=await verifyFinalizedReceipt(chain,null,log.transactionHash,{fixture:true});
   if(evidence.status!=="FINALIZED"||evidence.blockHash!==log.blockHash)throw Error("Unfinalized event");
   const record=await Event.findOne({blockchainTxHash:log.transactionHash}).lean();
   const transaction=await Transaction.findOne({transactionHash:log.transactionHash,status:"CONFIRMED"}).lean();
   const product=record&&await Product.findById(record.product).lean();
   const topic=product&&keccak256(toUtf8Bytes(product.productId));
   const subject=log.transactionHash+":"+log.index;
   if(!record||!transaction||!product||topic!==log.topics[1]||String(transaction.product)!==String(product._id)){
    add("UNTRACKED_TRANSACTION",subject,{blockNumber:log.blockNumber,event:parsed.name});continue;
   }
   const expected=parsed.name==="ProductRegistered"?["MANUFACTURED","REGISTERED"]:parsed.name==="ProductTransferred"?["TRANSFERRED","DELIVERED"]: [String(parsed.args.eventType)];
   if(!expected.includes(record.eventType)||record.blockNumber!==log.blockNumber||transaction.blockNumber!==log.blockNumber)
    add("EVENT_MISMATCH",subject,{blockNumber:log.blockNumber,event:parsed.name});
  }
  // Fixture-only full DB inventory at the same finalized boundary. Fail closed on scale.
  const products=await Product.find({}).select("productId productHash currentOwner manufacturer blockchainTxHash").limit(101).lean();
  if(products.length>100)throw Error("Inventory limit exceeded");
  for(const p of products){
   const chainProduct=await chain.product(p.productId,boundary.number);
   const owner=p.currentOwner&&await User.findById(p.currentOwner).select("walletAddress").lean();
   const manufacturer=await User.findById(p.manufacturer).select("walletAddress").lean();
   if(!chainProduct[4])add("PRODUCT_MISSING",p.productId);
   else{
    if(chainProduct[1]!==p.productHash)add("HASH_MISMATCH",p.productId);
    if(!owner||normalize(owner.walletAddress)!==normalize(chainProduct[3]))add("OWNERSHIP_MISMATCH",p.productId);
    if(!manufacturer||normalize(manufacturer.walletAddress)!==normalize(chainProduct[2]))add("MANUFACTURER_HISTORY_REVIEW",p.productId);
   }
   if(p.blockchainTxHash){
    const receipt=await verifyFinalizedReceipt(chain,null,p.blockchainTxHash,{fixture:true});
    if(receipt.status!=="FINALIZED")add(receipt.status,p.productId,{transactionHash:p.blockchainTxHash});
   }
  }
  // Detect missing receipts for recorded transfers too (not only registration hashes).
  const transactions=await Transaction.find({status:"CONFIRMED"}).select("transactionHash blockNumber").limit(201).lean();
  if(transactions.length>200)throw Error("Receipt inventory limit exceeded");
  for(const tx of transactions){
   const receipt=await verifyFinalizedReceipt(chain,null,tx.transactionHash,{fixture:true});
   if(receipt.status!=="FINALIZED")add(receipt.status,tx.transactionHash);
   else if(receipt.blockNumber!==tx.blockNumber)add("RECEIPT_BLOCK_MISMATCH",tx.transactionHash);
  }
  if(!equal(cp,await chain.block(cp.number)))return latch(d,id,cp,"CHECKPOINT_CHANGED_DURING_SCAN");
  if(!equal(last,await chain.block(end))||!equal(boundary,await chain.block(boundary.number)))throw Error("Chain changed during scan");
  await atomic(async session=>{
   const result=await d.collection(C).updateOne({_id:id,revision:cp.revision,state:"ACTIVE"},{$set:{number:end,hash:last.hash,updatedAt:new Date()},$inc:{revision:1}},{session});
   if(result.modifiedCount!==1)throw Error("Concurrent checkpoint update");
   for(const x of findings)await finding(d,id,x.type,x.subject,x.detail,session);
   if(!equal(last,await chain.block(end))||!equal(boundary,await chain.block(boundary.number)))throw Error("Chain changed before checkpoint commit");
  });
  return {state:"ACTIVE",number:end,issues:findings.length};
 }finally{chain.close();}
}
module.exports={init,runBatch};
