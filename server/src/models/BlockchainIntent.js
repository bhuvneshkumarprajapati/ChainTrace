const mongoose=require("mongoose");
const schema=new mongoose.Schema({
  actor:{type:mongoose.Schema.Types.ObjectId,required:true},recipient:mongoose.Schema.Types.ObjectId,
  actorRole:String,recipientRole:String,kind:{type:String,enum:["REGISTER_PRODUCT","TRANSFER_PRODUCT"],required:true},
  productId:{type:String,required:true},productHash:String,productRecord:mongoose.Schema.Types.ObjectId,
  details:mongoose.Schema.Types.Mixed,source:String,destination:String,manufacturerAddress:String,chainId:Number,contract:String,
  genesisHash:String,codeHash:String,data:String,cutoverPermit:mongoose.Schema.Types.Mixed,nonce:Number,preparedBlock:Number,preparedBlockHash:String,
  state:{type:String,enum:["PREPARED","SUBMITTED","RECOVERY_REQUIRED","COMPLETED"],required:true},
  transactionHash:String,blockHash:String,blockNumber:Number,signingExpiresAt:Date,pilotPreparedAt:Date,pilotSignIssuedAt:Date,pilotObservedBlockHash:String,pilotObservedAt:Date,revision:{type:Number,default:0},
}, {timestamps:true,autoCreate:false,autoIndex:false});
module.exports=mongoose.model("BlockchainIntent",schema);
