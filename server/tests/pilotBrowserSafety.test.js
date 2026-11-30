const assert=require("node:assert/strict"),{pathToFileURL}=require("node:url"),path=require("node:path");
const {iface}=require("../src/services/signedTransactionService");
(async()=>{
 const {sendPreparedTransaction}=await import(pathToFileURL(path.resolve(__dirname,"../../src/services/signedWallet.js")));
 const from="0x"+"1".repeat(40),to="0x"+"2".repeat(40),genesis="0x"+"a".repeat(64),block="0x"+"b".repeat(64),hash="0x"+"c".repeat(64),now=Date.now();
 const intent={kind:"REGISTER_PRODUCT",productId:"PILOT-A",productHash:hash,state:"PREPARED",chainId:31337,source:from,contract:to,genesisHash:genesis,preparedBlock:1,preparedBlockHash:block,nonce:0,signingExpiresAt:new Date(now+60000).toISOString()};
 const cap={pilot:true,enabled:true,chainId:31337,contract:to,genesisHash:genesis,runtimeCode:"0x1234",productionExecutionAuthorized:false,canSign:true,products:[intent.productId],expiresAt:new Date(now+60000).toISOString()};
 const tx={from,to,chainId:"0x7a69",nonce:"0x0",value:"0x0",data:iface.encodeFunctionData("registerProduct",[intent.productId,hash])};let sent=0,checks=0,changed=false;
 const provider={request:async({method,params})=>{switch(method){case "eth_requestAccounts":case "eth_accounts":return [from];case "eth_chainId":return "0x7a69";case "eth_getBlockByNumber":return {hash:params[0]==="0x0"?genesis:block};case "eth_getCode":return changed?"0xabcd":"0x1234";case "eth_getTransactionCount":return "0x0";case "eth_sendTransaction":sent++;return hash;default:throw Error("unexpected method");}}};
 const run=(t=tx,c=cap,i=intent,origin="http://127.0.0.1:5173",cb=async()=>{checks++;})=>sendPreparedTransaction(t,c,i,provider,origin,cb);
 await assert.rejects(run({...tx,data:iface.encodeFunctionData("registerProduct",["OTHER",hash])}));await assert.rejects(run(tx,{...cap,canSign:false}));await assert.rejects(run(tx,cap,intent,"https://chain-trace-red.vercel.app"));await assert.rejects(run(tx,cap,intent,undefined,async()=>{throw Error("halted");}));await assert.rejects(run(tx,cap,intent,undefined,async()=>{changed=true;}));changed=false;assert.equal(sent,0);assert.equal(await run(),hash);assert.equal(sent,1);assert.equal(checks,1);console.log("PASS: mocked wallet rejects altered calldata, hosted origin, halt, and changed chain code after final server check");
})().catch(e=>{console.error(e);process.exitCode=1;});
