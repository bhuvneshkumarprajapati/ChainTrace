const mongoose=require("mongoose");
const schema=new mongoose.Schema({_id:String,intent:{type:mongoose.Schema.Types.ObjectId,required:true},actor:mongoose.Schema.Types.ObjectId,
  kind:{type:String,enum:["PRODUCT","SIGNER","TRANSACTION"],required:true}},{timestamps:true,autoCreate:false,autoIndex:false});
module.exports=mongoose.model("OperationReservation",schema);
