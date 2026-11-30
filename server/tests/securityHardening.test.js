const assert=require("node:assert/strict");
const {Wallet}=require("ethers");
const policy=require("../src/services/hardeningPolicy");
const {assess}=require("../src/services/walletAssessmentService");
const {finalizedBoundary,verifyFinalizedReceipt}=require("../src/services/finalityService");
const {openReadOnly}=require("../src/services/readOnlyBlockchainService");
const {runBatch}=require("../src/services/reconciliationService");
const {atomic}=require("../src/services/walletBindingService");
const H=n=>"0x"+n.toString(16).padStart(64,"0");
async function main(){
 const a=Wallet.createRandom().address,b=Wallet.createRandom().address;
 const report=await assess([{walletAddress:a,walletProof:{address:a,verifiedAt:new Date()}},{walletAddress:a.toLowerCase()},{walletAddress:b},{walletAddress:"bad"},{walletAddress:""},{walletAddress:"0x70997970c51812dc3a010c7d01b50e0d17dc79c8"}]);
 assert.equal(report.duplicateGroups,1);assert.equal(report.duplicateAccounts,2);assert.equal(report.invalid,1);assert.equal(report.unbound,1);assert.equal(report.publicTest,1);assert.equal(report.eligible,1);assert.equal(report.ready,false);
 assert(!JSON.stringify(report).includes(a.toLowerCase()));
 assert(!policy.enabled({NODE_ENV:"production",SECURITY_HARDENING_FIXTURE:"true"}));
 assert(!policy.enabled({NODE_ENV:"test",SECURITY_HARDENING_FIXTURE:"true",USER_SIGNED_OPERATIONS_ENABLED:"true"}));
 assert(!policy.enabled({NODE_ENV:"test",SECURITY_HARDENING_FIXTURE:"true",RENDER:"true"}));
 await assert.rejects(openReadOnly());await assert.rejects(runBatch());await assert.rejects(atomic(()=>{}));
 const identity={chainId:11155111,contract:a,genesisHash:H(0),codeHash:H(9)};
 const hash=H(777),receipt={hash,blockHash:H(8),blockNumber:8,status:1};
 function adapter(height=10,overrides={}){
  return {identity,block:async tag=>{const n=tag==="finalized"?height:tag;return {number:n,hash:H(n)};},receipt:async()=>receipt,...overrides};
 }
 const p=adapter(),q=adapter(9);
 assert.equal((await finalizedBoundary(p,q)).number,9);
 assert.equal((await verifyFinalizedReceipt(p,q,hash)).status,"FINALIZED");
 assert.equal((await verifyFinalizedReceipt(p,adapter(7),hash)).status,"PENDING_FINALITY");
 assert.equal((await verifyFinalizedReceipt(adapter(10,{receipt:async()=>null}),q,hash)).status,"RECEIPT_MISSING");
 await assert.rejects(finalizedBoundary(p,p));
 await assert.rejects(finalizedBoundary(p,adapter(10,{block:async()=>null})));
 await assert.rejects(finalizedBoundary(p,adapter(10,{block:async tag=>({number:tag==="finalized"?10:tag,hash:H(999)})})));
 await assert.rejects(verifyFinalizedReceipt(p,adapter(10,{receipt:async()=>({...receipt,status:0})}),hash));
 const reorg=adapter(10,{block:async tag=>{const n=tag==="finalized"?10:tag;return {number:n,hash:H(n===8?99:n)};}});
 assert.equal((await verifyFinalizedReceipt(reorg,q,hash)).status,"REORG_DETECTED");
 console.log("PASS: wallet assessment, isolation gates, dual-provider finality disagreement and reorganization checks");
}
main().catch(e=>{console.error(e);process.exitCode=1;});
