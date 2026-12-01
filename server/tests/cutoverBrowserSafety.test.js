const assert=require("node:assert/strict"),{pathToFileURL}=require("node:url"),path=require("node:path");
const {Wallet,id,randomBytes,hexlify}=require("ethers"),p=require("../src/services/cutoverPermit");
(async()=>{
 const {cutoverId,sendPreparedTransaction}=await import(pathToFileURL(path.resolve(__dirname,"../../src/services/signedWallet.js")));
 for(const s of ["PILOT-A","X".repeat(100),"registerAuthorized(bytes32,bytes32,bytes32,uint64,uint64,bytes[3])"])assert.equal(cutoverId(s),id(s));
 const source=Wallet.createRandom().address.toLowerCase(),contract=Wallet.createRandom().address.toLowerCase(),genesisHash=id("genesis"),preparedBlockHash=id("block"),productHash=id("product"),releaseId=id("release"),now=Math.floor(Date.now()/1000),reviewers=Array.from({length:3},()=>Wallet.createRandom());
 const value={releaseId,productIdHash:id("PILOT-A"),productHash,wallet:source,nonce:hexlify(randomBytes(32)),validAfter:now-1,expiresAt:now+120};
 const cutoverPermit={...value,signatures:await Promise.all(reviewers.map(w=>w.signTypedData(p.domain(contract),p.types,value)))};
 const intent={state:"PREPARED",kind:"REGISTER_PRODUCT",productId:"PILOT-A",source,contract,productHash,chainId:31337,genesisHash,preparedBlockHash,preparedBlock:1,nonce:0,signingExpiresAt:new Date(value.expiresAt*1000).toISOString(),cutoverPermit};
 const tx={from:source,to:contract,chainId:"0x7a69",nonce:"0x0",value:"0x0",data:p.dataFor(intent)};
 const cap={pilot:true,cutover:true,releaseId,enabled:true,chainId:31337,contract,genesisHash,runtimeCode:"0x1234",productionExecutionAuthorized:false,canSign:true,products:["PILOT-A"],expiresAt:intent.signingExpiresAt};
 let sent=0,halted=false,changed=false;
 const provider={request:async({method,params})=>{switch(method){case "eth_requestAccounts":case "eth_accounts":return [source];case "eth_chainId":return changed?"0x1":"0x7a69";case "eth_getBlockByNumber":return {hash:params[0]==="0x0"?genesisHash:preparedBlockHash};case "eth_getCode":return "0x1234";case "eth_getTransactionCount":return "0x0";case "eth_call":if(halted)throw Error("halted");return "0x";case "eth_sendTransaction":sent++;return id("tx");default:throw Error("unexpected method");}}};
 const run=(t=tx,c=cap,i=intent,cb=async()=>{})=>sendPreparedTransaction(t,c,i,provider,"http://127.0.0.1:5173",cb);
 await assert.rejects(run({...tx,data:tx.data+"00"}));await assert.rejects(run(tx,cap,{...intent,cutoverPermit:{...cutoverPermit,productIdHash:id("OTHER")}}));await assert.rejects(run(tx,{...cap,releaseId:id("OTHER")}));await assert.rejects(run(tx,cap,intent,async()=>{halted=true;}));halted=false;await assert.rejects(run(tx,cap,intent,async()=>{changed=true;}));changed=false;assert.equal(sent,0);assert.equal(await run(),id("tx"));assert.equal(sent,1);
 console.log("PASS: mocked browser cutover exact calldata, product ID hash, release, halt preflight and network change");
})().catch(e=>{console.error(e);process.exitCode=1;});
