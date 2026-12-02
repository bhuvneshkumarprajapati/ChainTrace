const assert=require("node:assert/strict");
const {Wallet,keccak256,toUtf8Bytes,zeroPadValue}=require("ethers");
const policy=require("../src/services/signedOperationPolicy");
const {dataFor,matches,receiptMatches,iface}=require("../src/services/signedTransactionService");
async function main(){
 const source=Wallet.createRandom().address.toLowerCase(),destination=Wallet.createRandom().address.toLowerCase(),contract=Wallet.createRandom().address.toLowerCase();
 const i={_id:"fixture",kind:"TRANSFER_PRODUCT",chainId:31337,source,destination,contract,nonce:2,productId:"A",details:{location:"",description:"test"},preparedBlock:10};
 i.data=dataFor(i);
 const tx={chainId:31337n,from:source,to:contract,nonce:2,value:0n,data:i.data,hash:"0x"+"a".repeat(64),blockNumber:11,blockHash:"0x"+"b".repeat(64)};
 assert(matches(i,tx));assert(!matches(i,{...tx,nonce:3}));assert(!matches(i,{...tx,from:destination}));assert(!matches(i,{...tx,chainId:1n}));
 const block={number:11,hash:tx.blockHash,timestamp:123}, encoded=iface.encodeEventLog(iface.getEvent("ProductTransferred"),["A",source,destination,123]);
 const log={address:contract,...encoded,removed:false,transactionHash:tx.hash,blockHash:block.hash,blockNumber:11,index:0},r={status:1,hash:tx.hash,blockNumber:11,blockHash:block.hash,logs:[log]};
 assert(receiptMatches(i,tx,r,block,12));assert(!receiptMatches(i,tx,r,block,11));assert(!receiptMatches(i,tx,{...r,status:0},block,12));assert(!receiptMatches(i,tx,r,{...block,hash:"changed"},12));
 for(const bad of [{...log,removed:true},{...log,removed:null},{...log,removed:"false"},{...log,transactionHash:"0x"+"d".repeat(64)},{...log,blockHash:"0x"+"d".repeat(64)},{...log,blockNumber:10},{...log,index:-1},{...log,data:"0x"},{...log,topics:[...log.topics.slice(0,3),zeroPadValue(source,32)]}])assert(!receiptMatches(i,tx,{...r,logs:[bad]},block,12));
 const {removed,...formattedLog}=log;assert(receiptMatches(i,tx,{...r,logs:[formattedLog]},block,12));
 assert(!receiptMatches(i,tx,{...r,logs:[formattedLog]}, {...block,hash:"0x"+"d".repeat(64)},12));
 assert(!receiptMatches(i,tx,{...r,logs:[log,log]},block,12));assert(!receiptMatches(i,{...tx,blockNumber:10},r,block,12));assert(!receiptMatches(i,tx,r,{...block,timestamp:124},12));
 console.log("PASS: receipt provenance, wrong owner, duplicate event and canonical transaction regressions");
 assert(policy.allowed("REGISTER_PRODUCT","MANUFACTURER"));assert(!policy.allowed("REGISTER_PRODUCT","SUPPLIER"));assert(!policy.allowed("TRANSFER_PRODUCT","MANUFACTURER","CUSTOMER"));
 assert(!policy.enabled({NODE_ENV:"production",USER_SIGNED_OPERATIONS_ENABLED:"true"}));assert(!policy.enabled({NODE_ENV:"test",USER_SIGNED_OPERATIONS_ENABLED:"true",WALLET_MIGRATION_EXECUTION_ENABLED:"true"}));
 assert(!policy.enabled({NODE_ENV:"test",USER_SIGNED_OPERATIONS_ENABLED:"true",RENDER:"true"}));
 assert(!policy.allowed("TRANSFER_PRODUCT","CUSTOMER",undefined));
 assert(!policy.allowed("TRANSFER_PRODUCT","ADMIN",undefined));
 const {sendPreparedTransaction}=await import("../../src/services/signedWallet.js");
 const genesisHash="0x"+"1".repeat(64),preparedBlockHash="0x"+"2".repeat(64),runtimeCode="0x6000";
 const intent={...i,state:"PREPARED",genesisHash,preparedBlockHash,signingExpiresAt:new Date(Date.now()+300000)};
 const cap={enabled:true,chainId:31337,contract,genesisHash,runtimeCode};
 const unsigned={from:source,to:contract,chainId:"0x7a69",nonce:"0x2",value:"0x0",data:i.data};
 let sends=0;
 function mock(overrides={}){return {request:async({method,params})=>{
  if(method==="eth_sendTransaction"){sends++;assert.deepEqual(params,[unsigned]);return tx.hash;}
  if(method==="eth_requestAccounts"||method==="eth_accounts")return overrides.accounts||[source];
  if(method==="eth_chainId")return overrides.chainId||"0x7a69";
  if(method==="eth_getBlockByNumber")return {hash:params[0]==="0x0"?overrides.genesis||genesisHash:overrides.prepared||preparedBlockHash};
  if(method==="eth_getCode")return overrides.code||runtimeCode;
  if(method==="eth_getTransactionCount")return overrides.nonce||"0x2";
  throw Error("Unexpected RPC");
 }};}
 const origin="http://localhost:5173";
 for(const overrides of [{accounts:[destination]},{chainId:"0x1"},{genesis:"0x"+"3".repeat(64)},{prepared:"0x"+"4".repeat(64)},{code:"0x6001"},{nonce:"0x3"}]) await assert.rejects(sendPreparedTransaction(unsigned,cap,intent,mock(overrides),origin));
 await assert.rejects(sendPreparedTransaction(unsigned,cap,intent,mock(),"https://chain-trace-red.vercel.app"));
 await assert.rejects(sendPreparedTransaction(unsigned,cap,{...intent,signingExpiresAt:new Date(0)},mock(),origin));
 assert.equal(sends,0);assert.equal(await sendPreparedTransaction(unsigned,cap,intent,mock(),origin),tx.hash);assert.equal(sends,1);
 const express=require("express"),app=express();app.use("/signed",require("../src/routes/signedOperationRoutes"));
 process.env.NODE_ENV="production";process.env.USER_SIGNED_OPERATIONS_ENABLED="true";
 const server=app.listen(0,"127.0.0.1");
 try{await new Promise(resolve=>server.once("listening",resolve));
  for(const [method,path] of [["GET","capability"],["GET","active"],["GET","abc"],["POST","prepare"],["POST","abc/resume"],["POST","abc/submit"],["POST","abc/recover"]]){
   const r=await fetch("http://127.0.0.1:"+server.address().port+"/signed/"+path,{method});assert.equal(r.status,403);assert.equal((await r.json()).enabled,false);
  }
 }finally{await new Promise(resolve=>server.close(resolve));}
 console.log("Signed-operation policy, receipt and production gate tests passed");
}
main().catch(e=>{console.error(e);process.exitCode=1;});
