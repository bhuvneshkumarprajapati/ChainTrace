const {offline,observation,sha,DIGEST,timestamp,commitValid,exact}=require("../src/services/operationalEvidence");
const {assess}=require("../src/services/preproductionWalletReadiness");
const {read,json,write}=require("./evidence-files");
try{
 offline();if(process.argv.length!==7)throw Error("Usage");const [commit,inputPath,approvalPath,expectedApprovalDigest,out]=process.argv.slice(2);
 if(!commitValid(commit))throw Error("Commit required");const inputBytes=read(inputPath,10*1024*1024),input=JSON.parse(inputBytes.toString("utf8"));
 let source="SYNTHETIC",approval;
 if(input.scope==="AUTHORIZED_OFFLINE_EXPORT"){
  if(process.env.CHAINTRACE_AUTHORIZED_OFFLINE_EXPORT!=="1"||!DIGEST.test(expectedApprovalDigest))throw Error("Separate export approval required");
  const bytes=read(approvalPath,65536);if(sha(bytes)!==expectedApprovalDigest)throw Error("Approval pin mismatch");approval=JSON.parse(bytes.toString("utf8"));
  if(!exact(approval,["scope","commit","exportSha256","accountCount","exportedAt","expiresAt"])||approval.scope!=="OFFLINE_WALLET_ASSESSMENT_ONLY"||approval.commit!==commit||approval.exportSha256!==sha(inputBytes)||approval.accountCount!==input.accounts.length||timestamp(approval.exportedAt)>Date.now()||Date.now()-timestamp(approval.exportedAt)>7*86400000||timestamp(approval.expiresAt)<=Date.now()||timestamp(approval.expiresAt)-timestamp(approval.exportedAt)>7*86400000)throw Error("Approval invalid");
  source="AUTHORIZED_OFFLINE_EXPORT";
 }else if(input.scope!=="SYNTHETIC")throw Error("Invalid scope");
 const result=assess(input),checks={export_authorization:source==="SYNTHETIC"?"NOT_RUN":"UNVERIFIED",complete_inventory:"UNVERIFIED",proof_freshness:result.unverified+result.staleProof===0?"PASS":"FAIL",conflict_resolution:result.duplicate+result.invalid+result.publicTest+result.unbound===0?"PASS":"FAIL",pending_operations:result.pendingOperations+result.incompleteEvidence===0?"PASS":"FAIL",ownership_history:result.ownershipReview+result.incompleteEvidence===0?"UNVERIFIED":"FAIL"};
 const r=observation("wallet",commit,checks,{source,details:{...result,exportSha256:sha(inputBytes),...(approval?{approvalSha256:expectedApprovalDigest,approvalExpiresAt:approval.expiresAt,exportedAt:approval.exportedAt}:{})}});
 write(out,r);console.log(JSON.stringify({result:r.result,checks:r.checks,scope:source}));if(r.result!=="PASS")process.exitCode=1;
}catch{console.error("Offline wallet evidence blocked; no export was performed.");process.exitCode=1;}
