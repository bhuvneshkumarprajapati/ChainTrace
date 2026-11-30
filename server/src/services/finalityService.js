const HASH=/^0x[0-9a-f]{64}$/i;
function valid(b){return b&&Number.isSafeInteger(b.number)&&b.number>=0&&HASH.test(b.hash||"");}
function equal(a,b){return valid(a)&&valid(b)&&a.number===b.number&&a.hash===b.hash;}
function sameIdentity(a,b){return a&&b&&a.chainId===b.chainId&&a.contract===b.contract&&a.genesisHash===b.genesisHash&&a.codeHash===b.codeHash;}
// Ethereum finality requires independent pinned providers. This policy has no live production adapter.
async function finalizedBoundary(primary,secondary,{fixture=false}={}){
 const id=primary.identity;
 if(fixture){
  if(id?.chainId!==31337)throw Error("Fixture finality only on Hardhat");
  const tip=await primary.block("latest");
  if(!valid(tip)||tip.number<1)throw Error("Insufficient fixture confirmations");
  const b=await primary.block(tip.number-1);
  if(!valid(b)||b.number!==tip.number-1||!equal(tip,await primary.block(tip.number)))throw Error("Unstable fixture tip");
  return b;
 }
 if(![1,11155111].includes(id?.chainId)||!secondary||primary===secondary||!sameIdentity(id,secondary.identity))throw Error("Independent pinned Ethereum providers required");
 const [a,b]=await Promise.all([primary.block("finalized"),secondary.block("finalized")]);
 if(!valid(a)||!valid(b))throw Error("Finality unavailable");
 const n=Math.min(a.number,b.number);
 const [x,y,ac,bc]=await Promise.all([primary.block(n),secondary.block(n),primary.block(a.number),secondary.block(b.number)]);
 if(!equal(a,ac)||!equal(b,bc)||!equal(x,y)||x.number!==n)throw Error("Finalized providers disagree");
 return x;
}
async function verifyFinalizedReceipt(primary,secondary,hash,options={}){
 if(!HASH.test(hash))throw Error("Invalid transaction hash");
 const boundary=await finalizedBoundary(primary,secondary,options),r=await primary.receipt(hash);
 if(!r)return {status:"RECEIPT_MISSING"};
 if(r.hash!==hash||!Number.isSafeInteger(r.blockNumber)||r.blockNumber<0||!HASH.test(r.blockHash||"")||![0,1].includes(r.status))throw Error("Invalid receipt");
 if(r.blockNumber>boundary.number)return {status:"PENDING_FINALITY"};
 const canonical=await primary.block(r.blockNumber);
 if(!valid(canonical)||canonical.number!==r.blockNumber||canonical.hash!==r.blockHash)return {status:"REORG_DETECTED"};
 if(!options.fixture){
  const other=await secondary.receipt(hash),block=await secondary.block(r.blockNumber);
  if(!other||other.hash!==hash||other.blockHash!==r.blockHash||other.blockNumber!==r.blockNumber||other.status!==r.status||!equal(canonical,block))throw Error("Receipt providers disagree");
 }
 if(!equal(boundary,await primary.block(boundary.number))||(!options.fixture&&!equal(boundary,await secondary.block(boundary.number))))throw Error("Finality evidence changed");
 return {status:r.status===1?"FINALIZED":"REVERTED",blockNumber:r.blockNumber,blockHash:r.blockHash};
}
module.exports={finalizedBoundary,verifyFinalizedReceipt,equal,sameIdentity};
