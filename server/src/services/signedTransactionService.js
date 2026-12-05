const {JsonRpcProvider,FetchRequest,Contract,Interface,keccak256,toUtf8Bytes,zeroPadValue}=require("ethers");
const {normalize}=require("./walletMigrationService");
const ABI=[
 "function registerProduct(string,string)",
 "function transferProduct(string,address,string,string)",
 "function getProduct(string) view returns (string,string,address,address,bool,uint256)",
 "event ProductRegistered(string indexed productId,address indexed manufacturer,string productHash,uint256 timestamp)",
 "event ProductTransferred(string indexed productId,address indexed from,address indexed to,uint256 timestamp)"
];
const iface=new Interface(ABI);
const dataFor=i=>i.cutoverPermit?require("./cutoverPermit").dataFor(i):i.kind==="REGISTER_PRODUCT"?iface.encodeFunctionData("registerProduct",[i.productId,i.productHash]):
 iface.encodeFunctionData("transferProduct",[i.productId,i.destination,i.details.location,i.details.description+" [ChainTrace intent "+i._id+"]"]);
const unsigned=i=>({from:i.source,to:i.contract,chainId:"0x"+i.chainId.toString(16),nonce:"0x"+i.nonce.toString(16),value:"0x0",data:i.data});
function matches(i,tx) {
 try{return Boolean(tx && BigInt(tx.chainId)===BigInt(i.chainId) && normalize(tx.from)===i.source &&
 normalize(tx.to)===i.contract && tx.nonce===i.nonce && tx.value===0n && tx.data===i.data && i.data===dataFor(i));}catch{return false;}
}
function receiptMatches(i,tx,r,block,tip) {
 try {
  if(!["REGISTER_PRODUCT","TRANSFER_PRODUCT"].includes(i.kind)||!matches(i,tx)||!r||r.status!==1||
   !/^0x[0-9a-f]{64}$/i.test(tx.hash)||r.hash!==tx.hash||r.blockHash!==block?.hash||
   !/^0x[0-9a-f]{64}$/i.test(block?.hash)||r.blockNumber!==block?.number||
   tx.blockHash!==r.blockHash||tx.blockNumber!==r.blockNumber||
   !Number.isSafeInteger(r.blockNumber)||!Number.isSafeInteger(i.preparedBlock)||
   !Number.isSafeInteger(tip)||!Number.isSafeInteger(block.timestamp)||block.timestamp<0||
   r.blockNumber<=i.preparedBlock||tip-r.blockNumber+1<2||!Array.isArray(r.logs))return false;
  const name=i.kind==="TRANSFER_PRODUCT"?"ProductTransferred":"ProductRegistered";
  const relevant=r.logs.filter(l=>normalize(l.address)===i.contract&&l.topics?.[0]===iface.getEvent(name).topicHash);
  if(relevant.length!==1)return false;
  const l=relevant[0];
  // ethers 6.17.0 formatReceiptLog omits removed (unlike formatLog).
  // Accept its absent field only with independently checked receipt/block provenance;
  // any explicit non-false value is rejected.
  if((l.removed!==undefined&&l.removed!==false)||l.transactionHash!==tx.hash||l.blockHash!==r.blockHash||l.blockNumber!==r.blockNumber||
   !Number.isSafeInteger(l.index)||l.index<0||l.topics.length!==(i.kind==="TRANSFER_PRODUCT"?4:3)||
   l.topics[1]!==keccak256(toUtf8Bytes(i.productId))||l.topics[2]!==zeroPadValue(i.source,32))return false;
  const parsed=iface.parseLog(l);
  if(!parsed||parsed.name!==name||parsed.args.timestamp!==BigInt(block.timestamp))return false;
  return i.kind==="TRANSFER_PRODUCT"?l.topics[3]===zeroPadValue(i.destination,32):parsed.args.productHash===i.productHash;
 }catch{return false;}
}
async function openChain(c){
 const req=new FetchRequest(c.url);req.timeout=10000;
 const getUrl=FetchRequest.createGetUrlFunc();
 req.getUrlFunc=async(r,s)=>{if(r.url!==c.url)throw Error("RPC URL changed");if(c.pilot){const payload=JSON.parse(Buffer.from(r.body).toString("utf8")),items=Array.isArray(payload)?payload:[payload];if(!items.length||items.length>100||items.some(x=>!["eth_chainId","eth_getBlockByNumber","eth_getCode","eth_getTransactionCount","eth_call","eth_getTransactionByHash","eth_getTransactionReceipt","eth_blockNumber"].includes(x.method)))throw Error("Pilot RPC method denied");}const x=await getUrl(r,s);if(x.statusCode>=300&&x.statusCode<400)throw Error("Redirect blocked");return x;};
 const provider=new JsonRpcProvider(req,undefined,{cacheTimeout:-1});
 try{
  const code=await provider.getCode(c.contract);
  const genesisHash=(await provider.getBlock(0))?.hash;
  if((await provider.getNetwork()).chainId!==31337n||!genesisHash||code==="0x"||keccak256(code)!==c.codeHash)throw Error("Fixture chain mismatch");
  const contract=new Contract(c.contract,ABI,provider);
  const read=async(i,block)=>contract.getProduct(i.productId,{blockTag:block});
  async function checkBefore(i){
   const block=await provider.getBlock("latest");
   if(c.pilot&&((await provider.getBlock(0))?.hash!==c.genesisHash||!block||keccak256(await provider.getCode(c.contract,block.number))!==c.codeHash))throw Error("Pilot chain identity changed");
   if(!block||await provider.getCode(i.source,block.number)!=="0x"||(i.destination&&await provider.getCode(i.destination,block.number)!=="0x"))throw Error("EOA required");
   const p=await read(i,block.number);
   if(i.kind==="REGISTER_PRODUCT"?p[4]:!p[4]||p[1]!==i.productHash||normalize(p[3])!==i.source||normalize(p[2])!==i.manufacturerAddress)throw Error("Product state conflict");
   const nonce=await provider.getTransactionCount(i.source,block.number);
   if(nonce!==await provider.getTransactionCount(i.source,"pending")||(await provider.getBlock("latest"))?.hash!==block.hash)throw Error("Pending transaction or chain changed");
   return {nonce,preparedBlock:block.number,preparedBlockHash:block.hash};
  }
  async function inspect(i,hash,{historical=false}={}){
   if((await provider.getBlock(i.preparedBlock))?.hash!==i.preparedBlockHash)throw Error("Preparation block changed");
   const tx=await provider.getTransaction(hash);
   if(!matches(i,tx)||tx.hash!==hash)throw Error("Unrelated transaction");
   const r=await provider.getTransactionReceipt(hash);
   if(!r)return {state:"SUBMITTED"};
   const tip=await provider.getBlock("latest");
   if(!tip||(!c.pilot&&tip.number-r.blockNumber+1<2))return {state:"SUBMITTED"};
   const b=await provider.getBlock(r.blockNumber);
   if(r.hash!==hash||r.blockHash!==b?.hash||r.blockNumber!==b?.number||r.blockNumber<=i.preparedBlock||tx.blockHash!==r.blockHash||tx.blockNumber!==r.blockNumber||![0,1].includes(r.status))throw Error("Noncanonical receipt");
   const canonicalBlock=await provider.getBlock(r.blockNumber,true);
   if(!canonicalBlock||canonicalBlock.hash!==r.blockHash||canonicalBlock.transactions.filter(x=>x===hash).length!==1||keccak256(await provider.getCode(c.contract,r.blockNumber))!==c.codeHash)throw Error("Receipt inclusion or contract identity mismatch");
   let pilotEvidence={};
   if(c.pilot){
    if(!Number.isSafeInteger(b.timestamp)||b.timestamp<0||tip.number<r.blockNumber||tx.blockHash!==r.blockHash||tx.blockNumber!==r.blockNumber||keccak256(await provider.getCode(c.contract,i.preparedBlock))!==c.codeHash||keccak256(await provider.getCode(c.contract,tip.number))!==c.codeHash)throw Error("Pilot chain pin changed");
    const full=await provider.getBlock(r.blockNumber,true);if(!full||full.hash!==r.blockHash||full.transactions.filter(x=>x===hash).length!==1||keccak256(await provider.getCode(c.contract,r.blockNumber))!==c.codeHash)throw Error("Pilot historical chain mismatch");
    if(![0,1].includes(r.status))throw Error("Invalid receipt status");let eventIndex=null,eventData=null,eventTopics=null;
    if(r.status===1){const relevant=r.logs.filter(l=>normalize(l.address)===i.contract&&l.topics[0]===iface.getEvent("ProductRegistered").topicHash);if(relevant.length!==1||relevant[0].removed||relevant[0].transactionHash!==hash||relevant[0].blockHash!==r.blockHash||relevant[0].blockNumber!==r.blockNumber||!Number.isSafeInteger(relevant[0].index)||relevant[0].index<0||relevant[0].topics.length!==3)throw Error("Pilot event provenance mismatch");const parsed=iface.parseLog(relevant[0]);if(!parsed||parsed.args.productHash!==i.productHash||Number(parsed.args.timestamp)!==b.timestamp||relevant[0].topics[1]!==keccak256(toUtf8Bytes(i.productId))||relevant[0].topics[2]!==zeroPadValue(i.source,32))throw Error("Pilot event mismatch");eventIndex=relevant[0].index;eventData=relevant[0].data;eventTopics=[...relevant[0].topics];}
    pilotEvidence={minedAt:b.timestamp*1000,transactionHash:hash,eventIndex,eventData,eventTopics,blockHash:r.blockHash,blockNumber:r.blockNumber,receiptStatus:r.status};
    if((await provider.getBlock("latest"))?.hash!==tip.hash)throw Error("Chain changed during verification");
    if(tip.number-r.blockNumber+1<2)return {state:"SUBMITTED",...pilotEvidence};
   }
   if(r.status===0){if((await provider.getBlock("latest"))?.hash!==tip.hash)throw Error("Chain changed during verification");return {state:"RECOVERY_REQUIRED",blockHash:r.blockHash,blockNumber:r.blockNumber,...pilotEvidence};}
   if(!receiptMatches(i,tx,r,b,tip.number))throw Error("Invalid receipt");
   const p=await read(i,historical?r.blockNumber:tip.number);
   if(!p[4]||p[1]!==i.productHash||normalize(p[3])!==(i.destination||i.source)||
    (i.kind==="REGISTER_PRODUCT"&&normalize(p[2])!==i.source)||
    (i.manufacturerAddress&&normalize(p[2])!==i.manufacturerAddress))throw Error("Confirmed ownership mismatch");
   if((await provider.getBlock("latest"))?.hash!==tip.hash)throw Error("Chain changed during verification");
   return {state:"COMPLETED",blockHash:r.blockHash,blockNumber:r.blockNumber,gasUsed:r.gasUsed.toString(),...pilotEvidence};
  }
  return {genesisHash,runtimeCode:code,close:()=>provider.destroy(),checkBefore,inspect,
   async originalBlock(i){return (await provider.getBlock(i.preparedBlock))?.hash===i.preparedBlockHash;},
   async recoverHash(i){
    if((await provider.getBlock(i.preparedBlock))?.hash!==i.preparedBlockHash)throw Error("Preparation block changed");
    const tip=await provider.getBlock("latest");
    if(!tip||tip.number-i.preparedBlock>256)throw Error("Recovery scan limit; wallet history required");
    for(let n=i.preparedBlock+1;n<=tip.number;n++){
     const block=await provider.getBlock(n,true);
     if(!block)throw Error("Missing block");
     for(const tx of block.prefetchedTransactions){
      if(normalize(tx.from)===i.source&&tx.nonce===i.nonce){
       if(!matches(i,tx))throw Error("Nonce consumed by unrelated transaction");
       if((await provider.getBlock(tip.number))?.hash!==tip.hash)throw Error("Recovery chain changed");
       return tx.hash;
      }
     }
    }
    return null;
   }
  };
 }catch(e){provider.destroy();throw e;}
}
module.exports={dataFor,unsigned,matches,receiptMatches,openChain,iface};
