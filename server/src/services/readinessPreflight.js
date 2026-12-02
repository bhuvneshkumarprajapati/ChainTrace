// Diagnostic only: never creates approvals, artifacts, manifests or transactions.
const {REQUIRED, CHECKS, assemble, exact, commitValid, timestamp, sha}=require("./operationalEvidence");
const MAX_AGE=7*86400000;
function inspectEvidence(commit, load, now=Date.now()){
 if(!commitValid(commit)||!Number.isSafeInteger(now))throw Error("Invalid candidate");
 const items={};
 for(const id of Object.keys(REQUIRED)){
  const files={};
  for(const suffix of [".raw.json",".review.json",".json"]){
   try{const b=load(id+suffix,suffix===".review.json"?65536:4*1024*1024);
    if(!Buffer.isBuffer(b)||!b.length||b.length>(suffix===".review.json"?65536:4*1024*1024))throw Error("Invalid bytes");
    files[suffix]=b;
   }catch(e){items[id]={state:e.code==="ENOENT"?"MISSING":"UNREADABLE",file:id+suffix};break;}
  }
  if(items[id])continue;
  try{
   const raw=JSON.parse(files[".raw.json"].toString("utf8"));
   if(raw.commit!==commit){items[id]={state:"COMMIT_MISMATCH"};continue;}
   const t=timestamp(raw.observedAt);
   if(t>now||now-t>=MAX_AGE){items[id]={state:"STALE_OR_FUTURE"};continue;}
   if(raw.source!==REQUIRED[id]||raw.productionExecutionAuthorized!==false||!exact(raw.checks,CHECKS[id])){items[id]={state:"INVALID_OBSERVATION"};continue;}
   if(Object.values(raw.checks).includes("FAIL")){items[id]={state:"FAILED_OBSERVATION"};continue;}
   const review=JSON.parse(files[".review.json"].toString("utf8"));
   const artifact=JSON.parse(files[".json"].toString("utf8"));
   const rebuilt=assemble(id,files[".raw.json"],review,{commit,now});
   if(!exact(artifact,Object.keys(rebuilt))||!Object.keys(rebuilt).every(k=>JSON.stringify(artifact[k])===JSON.stringify(rebuilt[k]))){items[id]={state:"ARTIFACT_MISMATCH"};continue;}
   items[id]={state:"MATCHES_LOCAL_REVIEW_UNTRUSTED",rawSha256:sha(files[".raw.json"])};
  }catch{items[id]={state:"INVALID_OR_UNRESOLVED"};}
 }
 return {schema:1,scope:"DIAGNOSTIC_ONLY",commit,state:"BLOCKED",items,allLocalArtifactsMatch:Object.values(items).every(x=>x.state==="MATCHES_LOCAL_REVIEW_UNTRUSTED"),remainingGates:["SIGNED_MANIFEST_AND_INDEPENDENT_TRUST","PILOT_SCOPE_AND_OWNER_APPROVAL","SEPARATE_ACTIVATION_AUTHORIZATION"],productionExecutionAuthorized:false};
}
module.exports={inspectEvidence};
