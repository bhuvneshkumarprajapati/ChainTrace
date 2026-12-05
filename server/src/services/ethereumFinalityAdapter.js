// Standalone, read-only Sepolia assessment. Not imported by the HTTP server.
const {keccak256,Interface,zeroPadValue}=require("ethers");
const events=new Interface(["event ProductRegistered(string indexed productId,address indexed manufacturer,string productHash,uint256 timestamp)","event ProductTransferred(string indexed productId,address indexed from,address indexed to,uint256 timestamp)","event SupplyChainEventAdded(string indexed productId,string eventType,address indexed from,address indexed to,uint256 timestamp)"]);
const {verifyFinalizedReceipt}=require("./finalityService");
const HASH=/^0x[0-9a-f]{64}$/;
const ADDRESS=/^0x[0-9a-f]{40}$/;
const quantity=v=>{if(typeof v!=="string"||!/^0x(?:0|[1-9a-f][0-9a-f]*)$/i.test(v))throw Error("Invalid RPC quantity");const n=Number(BigInt(v));if(!Number.isSafeInteger(n)||n<0)throw Error("Invalid RPC quantity");return n;};
function config(e=process.env){
 if(e.NODE_ENV!=="test"||e.SEPOLIA_READONLY_REHEARSAL!=="true"||e.RENDER||e.RENDER_SERVICE_ID||e.VERCEL||e.VERCEL_ENV||e.USER_SIGNED_OPERATIONS_ENABLED==="true"||e.WALLET_MIGRATION_EXECUTION_ENABLED==="true"||e.SECURITY_HARDENING_FIXTURE==="true")throw Error("Read-only rehearsal disabled");
 const hosts=[e.SEPOLIA_READ_RPC_A,e.SEPOLIA_READ_RPC_B].map(s=>{
  const u=new URL(s||"");if(u.protocol!=="https:"||u.username||u.password||u.hash||u.port||!u.hostname.includes(".")||/^[\d.]+$/.test(u.hostname)||/\.(?:local|internal|localhost|test|invalid)$/.test(u.hostname))throw Error("Reviewed public HTTPS RPC required");if(u.hostname.endsWith("."))throw Error("Canonical RPC hostname required");return u;
 });
 if(hosts[0].hostname===hosts[1].hostname||e.SEPOLIA_PROVIDER_INDEPENDENCE_REVIEWED!=="true")throw Error("Independent provider review required");
 const contract=e.SEPOLIA_REHEARSAL_CONTRACT,genesisHash=e.SEPOLIA_REHEARSAL_GENESIS,codeHash=e.SEPOLIA_REHEARSAL_CODE_HASH;
 if(!ADDRESS.test(contract||"")||/^0x0{40}$/.test(contract)||!HASH.test(genesisHash||"")||!HASH.test(codeHash||""))throw Error("Explicit pinned chain identity required");
 return {hosts,identity:Object.freeze({chainId:11155111,contract,genesisHash,codeHash})};
}
const METHODS=new Set(["eth_chainId","eth_getBlockByNumber","eth_getCode","eth_getTransactionReceipt","eth_getTransactionByHash"]);
async function openAdapter(url,expected,transport=fetch){
 let id=0;
 async function rpc(method,params){
  if(!METHODS.has(method))throw Error("Read-only RPC method denied");
  const requestId=++id;
  const response=await transport(url.href,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({jsonrpc:"2.0",id:requestId,method,params}),redirect:"error",signal:AbortSignal.timeout(12000)});
  if(!response.ok||response.redirected||(transport===fetch&&response.url!==url.href))throw Error("RPC unavailable or redirected");
  if(!response.body)throw Error("RPC response body missing");
  const reader=response.body.getReader();let total=0;const chunks=[];
  try{for(;;){const {done,value}=await reader.read();if(done)break;total+=value.byteLength;if(total>2*1024*1024)throw Error("RPC response too large");chunks.push(Buffer.from(value));}}finally{await reader.cancel().catch(()=>{});reader.releaseLock();}
  const value=JSON.parse(Buffer.concat(chunks).toString("utf8"));if(value.jsonrpc!=="2.0"||value.id!==requestId||value.error||!Object.hasOwn(value,"result"))throw Error("Invalid RPC response");
  return value.result;
 }
 const block=async tag=>{
  if(tag!=="finalized"&&tag!=="latest"&&(!Number.isSafeInteger(tag)||tag<0))throw Error("Invalid block tag");
  const b=await rpc("eth_getBlockByNumber",[typeof tag==="number"?"0x"+tag.toString(16):tag,false]);
  if(!b)return null;if(!HASH.test(b.hash||"")||!HASH.test(b.parentHash||""))throw Error("Invalid block evidence");
  const number=quantity(b.number);if(typeof tag==="number"&&number!==tag)throw Error("RPC block number mismatch");
  return Object.freeze({number,hash:b.hash,parentHash:b.parentHash});
 };
 const receipt=async hash=>{if(!HASH.test(hash))throw Error("Invalid transaction hash");const r=await rpc("eth_getTransactionReceipt",[hash]);if(!r)return null;if(r.transactionHash!==hash||!HASH.test(r.blockHash||"")||![0,1].includes(quantity(r.status)))throw Error("Invalid receipt evidence");return Object.freeze({hash:r.transactionHash,blockHash:r.blockHash,blockNumber:quantity(r.blockNumber),status:quantity(r.status)});};
 const chainId=quantity(await rpc("eth_chainId",[])),genesis=await block(0),finalized=await block("finalized");
 if(chainId!==11155111||genesis?.number!==0||genesis.hash!==expected.genesisHash||!finalized)throw Error("Sepolia identity mismatch");
 const code=await rpc("eth_getCode",[expected.contract,"0x"+finalized.number.toString(16)]);
 if(typeof code!=="string"||!/^0x(?:[0-9a-f]{2})+$/i.test(code)||keccak256(code)!==expected.codeHash||(await block(finalized.number))?.hash!==finalized.hash)throw Error("Contract identity mismatch");
 async function checkContractAt(number,blockHash){
  const before=await block(number);
  if(!before||before.hash!==blockHash)throw Error("Historical block mismatch");
  const historical=await rpc("eth_getCode",[expected.contract,"0x"+number.toString(16)]);
  if(typeof historical!=="string"||!/^0x(?:[0-9a-f]{2})+$/i.test(historical)||keccak256(historical)!==expected.codeHash||(await block(number))?.hash!==blockHash)throw Error("Historical contract identity mismatch");
 }
 async function operationEvidence(hash,operation,final){
  const r=await rpc("eth_getTransactionReceipt",[hash]);
  if(!r||r.transactionHash!==hash||r.blockHash!==final.blockHash||quantity(r.blockNumber)!==final.blockNumber||quantity(r.status)!==1||r.from?.toLowerCase()!==operation.from||r.to?.toLowerCase()!==expected.contract||!Array.isArray(r.logs)||r.logs.length>1000)throw Error("Operation receipt mismatch");
  const tx=await rpc("eth_getTransactionByHash",[hash]);
  if(!tx||tx.hash!==hash||tx.blockHash!==final.blockHash||quantity(tx.blockNumber)!==final.blockNumber||tx.from?.toLowerCase()!==operation.from||tx.to?.toLowerCase()!==expected.contract||quantity(tx.transactionIndex)!==quantity(r.transactionIndex))throw Error("Canonical transaction mismatch");
  const matches=r.logs.filter(l=>l.address?.toLowerCase()===expected.contract&&l.transactionHash===hash&&l.blockHash===final.blockHash&&quantity(l.blockNumber)===final.blockNumber&&quantity(l.transactionIndex)===quantity(r.transactionIndex)&&l.removed===false&&JSON.stringify(l.topics)===JSON.stringify(operation.topics)&&l.data===operation.data);
  if(matches.length!==1)throw Error("Missing or ambiguous expected contract event");
  const index=quantity(matches[0].logIndex);
  if(r.logs.filter(l=>quantity(l.logIndex)===index).length!==1)throw Error("Duplicate receipt log index");
  const containing=await rpc("eth_getBlockByNumber",["0x"+final.blockNumber.toString(16),false]);
  if(!containing||containing.hash!==final.blockHash||quantity(containing.number)!==final.blockNumber||!Array.isArray(containing.transactions)||containing.transactions.filter(t=>t===hash).length!==1||containing.transactions[quantity(tx.transactionIndex)]!==hash)throw Error("Transaction absent from canonical block");
  if((await block(final.blockNumber))?.hash!==final.blockHash)throw Error("Operation block changed");
  return {index,blockHash:final.blockHash,transactionIndex:quantity(tx.transactionIndex)};
 }
 return Object.freeze({identity:expected,block,receipt,checkContractAt,operationEvidence});
}
function validateOperation(operation){
 if(!operation||Object.keys(operation).sort().join(",")!=="data,from,topics"||!ADDRESS.test(operation.from||"")||/^0x0{40}$/.test(operation.from)||!Array.isArray(operation.topics)||operation.topics.length<1||operation.topics.length>4||!operation.topics.every(t=>HASH.test(t))||typeof operation.data!=="string"||operation.data.length>32768||!/^0x(?:[a-f0-9]{2})*$/.test(operation.data))throw Error("Invalid reviewed operation evidence");
 const event=events.getEvent(operation.topics[0]);if(!event||operation.topics.length!==event.inputs.filter(x=>x.indexed).length+1||operation.topics[2]!==zeroPadValue(operation.from,32))throw Error("Unrecognized or inconsistent ChainTrace event");
 const decoded=events.decodeEventLog(event,operation.data,operation.topics);for(let i=0;i<decoded.length;i++)void decoded[i];
 return operation;
}
async function assess(hash,{env=process.env,transport=fetch,operation}={}){
 const {hosts,identity}=config(env);
 if(!HASH.test(hash||""))throw Error("Historical transaction hash required");
 if(operation!==undefined)validateOperation(operation);
 const [a,b]=await Promise.all(hosts.map(u=>openAdapter(u,identity,transport)));
 const result=await verifyFinalizedReceipt(a,b,hash);
 if(result.status==="FINALIZED"||result.status==="REVERTED"){
  await Promise.all([a.checkContractAt(result.blockNumber,result.blockHash),b.checkContractAt(result.blockNumber,result.blockHash)]);
  const again=await verifyFinalizedReceipt(a,b,hash);
  if(JSON.stringify(result)!==JSON.stringify(again))throw Error("Finality evidence changed during historical verification");
 }
 if(operation!==undefined){
  if(result.status!=="FINALIZED")throw Error("Expected operation not finalized");
  const [x,y]=await Promise.all([a.operationEvidence(hash,operation,result),b.operationEvidence(hash,operation,result)]);
  if(JSON.stringify(x)!==JSON.stringify(y))throw Error("Operation providers disagree");
  const final=await verifyFinalizedReceipt(a,b,hash);
  if(JSON.stringify(final)!==JSON.stringify(result))throw Error("Operation finality changed");
  const [againA,againB]=await Promise.all([a.operationEvidence(hash,operation,final),b.operationEvidence(hash,operation,final)]);
  if(JSON.stringify(againA)!==JSON.stringify(x)||JSON.stringify(againB)!==JSON.stringify(y))throw Error("Operation evidence changed");
  return {...result,eventVerified:true,logIndex:x.index,transactionIndex:x.transactionIndex};
 }
 return result;
}
module.exports={assess,config};
