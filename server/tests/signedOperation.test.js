const assert=require("node:assert/strict");
const {Wallet,keccak256,toUtf8Bytes,zeroPadValue}=require("ethers");
const policy=require("../src/services/signedOperationPolicy");
const {dataFor,matches,receiptMatches,iface}=require("../src/services/signedTransactionService");
async function main(){
 const source=Wallet.createRandom().address.toLowerCase(),destination=Wallet.createRandom().address.toLowerCase(),contract=Wallet.createRandom().address.toLowerCase();
 const i={_id:"fixture",kind:"TRANSFER_PRODUCT",chainId:31337,source,destination,contract,nonce:2,productId:"A",details:{location:"",description:"test"},preparedBlock:10};
 i.data=dataFor(i);
 const tx={chainId:31337n,from:source,to:contract,nonce:2,value:0n,data:i.data,hash:"0x"+"a".repeat(64)};
 assert(matches(i,tx));assert(!matches(i,{...tx,nonce:3}));assert(!matches(i,{...tx,from:destination}));assert(!matches(i,{...tx,chainId:1n}));
 const block={number:11,hash:"0x"+"b".repeat(64)},r={status:1,hash:tx.hash,blockNumber:11,blockHash:block.hash,logs:[{address:contract,topics:[iface.getEvent("ProductTransferred").topicHash,keccak256(toUtf8Bytes("A")),zeroPadValue(source,32),zeroPadValue(destination,32)]}]};
 assert(receiptMatches(i,tx,r,block,12));assert(!receiptMatches(i,tx,r,block,11));assert(!receiptMatches(i,tx,{...r,status:0},block,12));assert(!receiptMatches(i,tx,r,{...block,hash:"changed"},12));
 assert(policy.allowed("REGISTER_PRODUCT","MANUFACTURER"));assert(!policy.allowed("REGISTER_PRODUCT","SUPPLIER"));assert(!policy.allowed("TRANSFER_PRODUCT","MANUFACTURER","CUSTOMER"));
 assert(!policy.enabled({NODE_ENV:"production",USER_SIGNED_OPERATIONS_ENABLED:"true"}));assert(!policy.enabled({NODE_ENV:"test",USER_SIGNED_OPERATIONS_ENABLED:"true",WALLET_MIGRATION_EXECUTION_ENABLED:"true"}));
 assert(!policy.enabled({NODE_ENV:"test",USER_SIGNED_OPERATIONS_ENABLED:"true",RENDER:"true"}));
 const express=require("express"),app=express();app.use("/signed",require("../src/routes/signedOperationRoutes"));
 process.env.NODE_ENV="production";process.env.USER_SIGNED_OPERATIONS_ENABLED="true";
 const server=app.listen(0,"127.0.0.1");
 try{await new Promise(resolve=>server.once("listening",resolve));
  for(const [method,path] of [["GET","capability"],["GET","active"],["GET","abc"],["POST","prepare"],["POST","abc/resume"],["POST","abc/submit"]]){
   const r=await fetch("http://127.0.0.1:"+server.address().port+"/signed/"+path,{method});assert.equal(r.status,403);assert.equal((await r.json()).enabled,false);
  }
 }finally{await new Promise(resolve=>server.close(resolve));}
 console.log("Signed-operation policy, receipt and production gate tests passed");
}
main().catch(e=>{console.error(e);process.exitCode=1;});
