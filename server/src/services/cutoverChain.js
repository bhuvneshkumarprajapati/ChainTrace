// Local read-only provider. No signing methods or keys are reachable here.
const {JsonRpcProvider,FetchRequest,Contract,keccak256,id,zeroPadValue,ZeroAddress,ZeroHash,TypedDataEncoder}=require("ethers");
const {ABI,iface,domain,dataFor}=require("./cutoverPermit");
const {matches}=require("./signedTransactionService");
const lower=x=>String(x).toLowerCase();
const methods=new Set(["eth_chainId","eth_getBlockByNumber","eth_getCode","eth_getTransactionCount","eth_call","eth_getTransactionByHash","eth_getTransactionReceipt","eth_blockNumber"]);
async function openCutoverChain(c){
 if(!c.cutover||!c.pilot||c.chainId!==31337||!["http://127.0.0.1:18545/","http://127.0.0.1:18546/"].includes(c.url)||!c.plan)throw Error("Cutover fixture denied");
 const req=new FetchRequest(c.url);req.timeout=10000;const fetch=FetchRequest.createGetUrlFunc();
 req.getUrlFunc=async(r,s)=>{if(r.url!==c.url)throw Error("RPC URL changed");const raw=JSON.parse(Buffer.from(r.body).toString("utf8")),items=Array.isArray(raw)?raw:[raw];if(!items.length||items.length>100||items.some(x=>!methods.has(x.method)))throw Error("RPC method denied");const response=await fetch(r,s);if(response.statusCode>=300&&response.statusCode<400)throw Error("Redirect denied");return response;};
 const provider=new JsonRpcProvider(req,undefined,{cacheTimeout:-1});
 try{
 const registry=new Contract(c.contract,ABI,provider),plan=c.plan,x=plan.cutover;
 const genesisHash=(await provider.getBlock(0))?.hash,runtimeCode=await provider.getCode(c.contract);
 async function pin(block){if(!block||!Number.isSafeInteger(block.timestamp)||block.timestamp<0||(await provider.getNetwork()).chainId!==31337n||(await provider.getBlock(0))?.hash!==c.genesisHash||keccak256(await provider.getCode(c.contract,block.number))!==c.codeHash)throw Error("Chain identity mismatch");}
 const latest=()=>provider.getBlock("latest");
 const stable=async b=>{if((await latest())?.hash!==b.hash)throw Error("Chain changed");};
 async function identity(b){
  await pin(b);const at={blockTag:b.number};
  const [release,review1,review2,review3,operator,start,end,separator]=await Promise.all([registry.releaseId(at),registry.securityReviewer(at),registry.operationsReviewer(at),registry.projectOwner(at),registry.haltOperator(at),registry.startsAt(at),registry.endsAt(at),registry.DOMAIN_SEPARATOR(at)]);
  if(release!==x.releaseId||[review1,review2,review3].map(lower).join()!==x.reviewers.join()||lower(operator)!==x.operatorWallet||Number(start)*1000!==Date.parse(plan.startsAt)||Number(end)*1000!==Date.parse(plan.expiresAt)||separator!==TypedDataEncoder.hashDomain(domain(c.contract)))throw Error("Registry authority mismatch");
  for(const p of plan.products){const row=await registry.scope(id(p.id),at);if(lower(row.wallet)!==plan.accounts.find(a=>a.id===p.account).wallet||row.productHash!==p.hash)throw Error("Registry scope mismatch");}
 }
 await identity(await latest());
 async function checkBefore(i){
  const b=await latest();await identity(b);const at={blockTag:b.number},p=x.permits[i.productId];
  if(!p||p.wallet!==i.source||p.productHash!==i.productHash||await registry.halted(at)||b.timestamp>=p.expiresAt||Date.now()>=p.expiresAt*1000||await registry.usedNonce(p.nonce,at)||await provider.getCode(i.source,b.number)!=="0x")throw Error("Cutover signing unavailable");
  const row=await registry.products(p.productIdHash,at);if(row.owner!==ZeroAddress||row.productHash!==ZeroHash||row.registeredAt!==0n)throw Error("Existing product");
  const nonce=await provider.getTransactionCount(i.source,b.number);if(nonce!==await provider.getTransactionCount(i.source,"pending"))throw Error("Pending nonce");
  await stable(b);return {nonce,preparedBlock:b.number,preparedBlockHash:b.hash};
 }
 async function originalBlock(i){return (await provider.getBlock(i.preparedBlock))?.hash===i.preparedBlockHash;}
 async function inspect(i,hash){
  if(!i.cutoverPermit||JSON.stringify(i.cutoverPermit)!==JSON.stringify(x.permits[i.productId])||i.data!==dataFor(i)||!await originalBlock(i))throw Error("Intent changed");
  const tx=await provider.getTransaction(hash);if(!matches(i,tx)||tx.hash!==hash)throw Error("Unrelated transaction");
  const receipt=await provider.getTransactionReceipt(hash);if(!receipt)return {state:"SUBMITTED"};
  const tip=await latest(),b=await provider.getBlock(receipt.blockNumber,true);await identity(tip);await pin(b);await pin(await provider.getBlock(i.preparedBlock));
  if(receipt.hash!==hash||receipt.blockHash!==b.hash||receipt.blockNumber!==b.number||tx.blockHash!==b.hash||tx.blockNumber!==b.number||b.number<=i.preparedBlock||tip.number<b.number||b.transactions.filter(x=>x===hash).length!==1||![0,1].includes(receipt.status)||lower(receipt.from)!==i.source||lower(receipt.to)!==i.contract)throw Error("Receipt mismatch");
  const p=i.cutoverPermit;let eventIndex=null,eventData=null,eventTopics=null;
  if(receipt.status===1){
   const logs=receipt.logs.filter(l=>lower(l.address)===i.contract);if(logs.length!==1)throw Error("Unexpected registry events");const l=logs[0];
   if(l.removed||l.transactionHash!==hash||l.blockHash!==b.hash||l.blockNumber!==b.number||!Number.isSafeInteger(l.index)||l.index<0||l.topics.length!==4||l.topics[0]!==iface.getEvent("PilotRegistered").topicHash||l.topics[1]!==p.productIdHash||l.topics[2]!==zeroPadValue(i.source,32)||l.topics[3]!==p.nonce)throw Error("Event provenance");
   const parsed=iface.parseLog(l);if(parsed.args.productHash!==i.productHash||parsed.args.releaseId!==p.releaseId||Number(parsed.args.expiresAt)!==p.expiresAt||Number(parsed.args.registeredAt)!==b.timestamp||b.timestamp<p.validAfter||b.timestamp>=p.expiresAt)throw Error("Event scope or expiry");
   for(const block of [b,tip]){const at={blockTag:block.number},row=await registry.products(p.productIdHash,at);if(lower(row.owner)!==i.source||row.productHash!==i.productHash||Number(row.registeredAt)!==b.timestamp||!await registry.usedNonce(p.nonce,at))throw Error("Canonical ownership mismatch");}
   eventIndex=l.index;eventData=l.data;eventTopics=[...l.topics];
  }
  await stable(tip);const e={minedAt:b.timestamp*1000,transactionHash:hash,eventIndex,eventData,eventTopics,blockHash:b.hash,blockNumber:b.number,receiptStatus:receipt.status};
  if(tip.number-b.number+1<2)return {state:"SUBMITTED",...e};
  return {state:receipt.status===1?"COMPLETED":"RECOVERY_REQUIRED",gasUsed:receipt.gasUsed.toString(),...e};
 }
 async function recoverHash(i){if(!await originalBlock(i))throw Error("Preparation changed");const tip=await latest();await identity(tip);if(tip.number-i.preparedBlock>256)throw Error("Recovery scan limit");let found=null;for(let n=i.preparedBlock+1;n<=tip.number;n++){const b=await provider.getBlock(n,true);if(!b)throw Error("Missing block");for(const t of b.prefetchedTransactions){if(lower(t.from)===i.source&&t.nonce===i.nonce){if(found||!matches(i,t))throw Error("Unrelated nonce");found=t.hash;}}}await stable(tip);return found;}
 async function halted(){const b=await latest();await identity(b);const result=await registry.halted({blockTag:b.number});await stable(b);return result;}
 return {genesisHash,runtimeCode,checkBefore,originalBlock,inspect,recoverHash,halted,close:()=>provider.destroy()};
 }catch(e){provider.destroy();throw e;}
}
module.exports={openCutoverChain};
