const assert=require("node:assert/strict");
const {Wallet,keccak256,Interface}=require("ethers");
const {plan}=require("../src/services/walletBackfillRehearsal");
const {assess,config}=require("../src/services/ethereumFinalityAdapter");
const H=n=>"0x"+n.toString(16).padStart(64,"0");
const a=Wallet.createRandom().address.toLowerCase(),contract=Wallet.createRandom().address.toLowerCase(),code="0x6000",hash=H(777);
const env={NODE_ENV:"test",SEPOLIA_READONLY_REHEARSAL:"true",SEPOLIA_PROVIDER_INDEPENDENCE_REVIEWED:"true",SEPOLIA_READ_RPC_A:"https://rpc-a.example.com/",SEPOLIA_READ_RPC_B:"https://rpc-b.example.org/",SEPOLIA_REHEARSAL_CONTRACT:contract,SEPOLIA_REHEARSAL_GENESIS:H(0),SEPOLIA_REHEARSAL_CODE_HASH:keccak256(code)};
const calls=[];
const iface=new Interface(["event ProductRegistered(string indexed productId,address indexed manufacturer,string productHash,uint256 timestamp)"]);
const encoded=iface.encodeEventLog(iface.getEvent("ProductRegistered"),["FIXTURE",a,H(123),1234]);
const operation={from:a,topics:encoded.topics,data:encoded.data};
function mock(mode="ok"){return async(url,req)=>{
 const q=JSON.parse(req.body);calls.push(q.method);assert.equal(req.redirect,"error");assert.equal(req.method,"POST");
 let result;
 const b=url.includes("rpc-b");
 switch(q.method){
 case "eth_chainId":result=mode==="wrongchain"&&b?"0x1":"0xaa36a7";break;
 case "eth_getBlockByNumber":{const n=q.params[0]==="finalized"?(b?9:10):Number(BigInt(q.params[0]));result={number:"0x"+n.toString(16),hash:H(mode==="diverge"&&b&&n===9?99:n),parentHash:H(Math.max(0,n-1)),transactions:n===8&&!(mode==="absenttx"&&b)?(mode==="wrongposition"?[H(123),hash]:[hash]):[]};break;}
 case "eth_getCode":result=(mode==="wrongcode"&&b||mode==="historicalcode"&&q.params[1]==="0x8")?"0x6001":code;break;
 case "eth_getTransactionReceipt":result=mode==="missing"&&b?null:{transactionHash:hash,blockHash:H(8),blockNumber:"0x8",status:"0x1",transactionIndex:"0x0",from:a,to:contract,logs:[{address:mode==="eventaddress"&&b?a:contract,transactionHash:hash,blockHash:H(8),blockNumber:"0x8",transactionIndex:"0x0",logIndex:mode==="eventindex"&&b?"0x2":"0x1",topics:operation.topics,data:mode==="eventdata"&&b?"0xabcd":operation.data,removed:mode==="removed"&&b}]};break;
 case "eth_getTransactionByHash":result={hash,blockHash:H(8),blockNumber:"0x8",transactionIndex:mode==="txindex"&&b?"0x1":"0x0",from:mode==="txsender"&&b?contract:a,to:contract};break;
 default:throw Error("Unexpected RPC "+q.method);
 }
 if(mode==="timeout"&&b)throw Error("Timeout");
 return new Response(mode==="oversize"?" ".repeat(2*1024*1024+1):JSON.stringify({jsonrpc:"2.0",id:q.id,result}),{status:200});
};}
async function main(){
 const rows=[{_id:"1".padStart(24,"0"),walletAddress:a,walletProof:{address:a,verifiedAt:new Date()}},{_id:"2".padStart(24,"0"),walletAddress:a.toUpperCase()},{_id:"3".padStart(24,"0"),walletAddress:""}];
 assert.deepEqual(plan(rows).map(x=>x.status),["CONFLICT","CONFLICT","UNBOUND"]);
 assert.throws(()=>plan([rows[0],rows[0]]));assert.throws(()=>config({...env,NODE_ENV:"production"}));assert.throws(()=>config({...env,RENDER:"true"}));assert.throws(()=>config({...env,SEPOLIA_READ_RPC_B:env.SEPOLIA_READ_RPC_A}));assert.throws(()=>config({...env,SEPOLIA_READ_RPC_A:"http://127.0.0.1:8545"}));assert.throws(()=>config({...env,SEPOLIA_READ_RPC_B:"https://rpc-a.example.com./"}));
 assert.equal((await assess(hash,{env,transport:mock()})).status,"FINALIZED");
 const verified=await assess(hash,{env,transport:mock(),operation});assert.equal(verified.eventVerified,true);assert.equal(verified.transactionIndex,0);
 for(const mode of ["eventaddress","eventindex","eventdata","absenttx","removed","txindex","txsender","wrongposition"])await assert.rejects(assess(hash,{env,transport:mock(mode),operation}));
 await assert.rejects(assess(hash,{env,transport:mock(),operation:{...operation,from:contract}}));
 await assert.rejects(assess(hash,{env,transport:mock(),operation:{...operation,topics:[H(123),...operation.topics.slice(1)]}}));
 for(const mode of ["wrongchain","wrongcode","historicalcode","diverge","missing","timeout","oversize"])await assert.rejects(assess(hash,{env,transport:mock(mode)}));
 assert(calls.every(m=>["eth_chainId","eth_getBlockByNumber","eth_getCode","eth_getTransactionReceipt","eth_getTransactionByHash"].includes(m)));
 console.log("PASS: synthetic wallet plan, read-only RPC allowlist, independent endpoint configuration, chain/code pins, provider disagreement and exact historical event provenance");
}
main().catch(e=>{console.error(e);process.exitCode=1;});
