// Offline report assembly; never opens a database or activates production.
const {createHash,createPublicKey,verify}=require("node:crypto");
const {REQUIRED,CHECKS}=require("./activationReadiness");
const SHA=/^[a-f0-9]{40}$/,DIGEST=/^[a-f0-9]{64}$/;
const sha=b=>createHash("sha256").update(b).digest("hex");
const exact=(o,k)=>o&&typeof o==="object"&&!Array.isArray(o)&&Object.keys(o).length===k.length&&k.every(x=>Object.hasOwn(o,x));
const commitValid=s=>typeof s==="string"&&SHA.test(s);
function timestamp(s){if(typeof s!=="string"||!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(s))throw Error("Invalid timestamp");const n=Date.parse(s);if(!Number.isFinite(n)||new Date(n).toISOString()!==s)throw Error("Invalid timestamp");return n;}
function offline(e=process.env){if(e.NODE_ENV!=="test"||e.RENDER||e.RENDER_SERVICE_ID||e.VERCEL||e.VERCEL_ENV||e.USER_SIGNED_OPERATIONS_ENABLED==="true"||e.WALLET_MIGRATION_EXECUTION_ENABLED==="true"||e.SECURITY_HARDENING_FIXTURE==="true")throw Error("Standalone offline operation only");}
const MANUAL=Object.freeze({ci:[],browser:["reviewed_extension","network_isolation","wrong_network","account_network_change","replacement"],cutoverBrowser:["extension_provenance","network_isolation","tooling_provenance"],sepolia:["provider_independence"],wallet:["export_authorization","complete_inventory","ownership_history"],backup:[],rollback:["incident_runbook"],smoke:[],legacy:CHECKS.legacy});
const sourceKinds=Object.freeze({ci:"AUTOMATED_CI",browser:"ACTUAL_METAMASK",cutoverBrowser:"ACTUAL_CUTOVER_METAMASK",sepolia:"LIVE_INDEPENDENT_RPC",wallet:"AUTHORIZED_OFFLINE_EXPORT",backup:"ACTUAL_DISPOSABLE_RESTORE",rollback:"ACTUAL_DISPOSABLE_REHEARSAL",smoke:"LIVE_READ_ONLY_HTTP",legacy:"MANUAL_SIGNING_RETIREMENT_PLAN"});
function deploymentAttestation(rawSha256,deploymentBinding){return {scope:"CHAINTRACE_DEPLOYMENT_OBSERVATION_V1",rawSha256,deploymentBinding};}
// Reports are observations, not signed approvals. Preserve failures and unknowns.
function observation(id,commit,checks,{source=sourceKinds[id],now=Date.now(),details={}}={}){
 if(!Object.hasOwn(REQUIRED,id)||!commitValid(commit)||!Number.isSafeInteger(now)||!exact(checks,CHECKS[id])||!Object.values(checks).every(x=>["PASS","FAIL","NOT_RUN","UNVERIFIED"].includes(x))||![sourceKinds[id],"SIMULATED","SYNTHETIC"].includes(source))throw Error("Invalid observation");
 return {schema:1,id,source,commit,observedAt:new Date(now).toISOString(),checks,result:Object.values(checks).every(x=>x==="PASS")?"PASS":Object.values(checks).includes("FAIL")?"FAIL":"BLOCKED",details,productionExecutionAuthorized:false};
}
function assemble(id,rawBytes,review,{commit,now=Date.now()}){
 if(!Buffer.isBuffer(rawBytes)||!rawBytes.length||rawBytes.length>4*1024*1024||!commitValid(commit))throw Error("Invalid observation bytes");
 const raw=JSON.parse(rawBytes.toString("utf8"));
 if(!exact(raw,["schema","id","source","commit","observedAt","checks","result","details","productionExecutionAuthorized"])||raw.schema!==1||raw.id!==id||raw.source!==REQUIRED[id]||raw.commit!==commit||raw.productionExecutionAuthorized!==false||!exact(raw.checks,CHECKS[id])||!Object.values(raw.checks).every(v=>["PASS","NOT_RUN","UNVERIFIED"].includes(v))||raw.result!==(Object.values(raw.checks).every(v=>v==="PASS")?"PASS":"BLOCKED"))throw Error("Wrong or simulated observation");
 const when=timestamp(raw.observedAt);if(when>now||now-when>7*86400000)throw Error("Stale observation");
 if(!exact(review,id==="smoke"?["rawSha256","reference","manualChecks","deploymentBinding","deploymentProvenance"]:["rawSha256","reference","manualChecks"])||review.rawSha256!==sha(rawBytes)||typeof review.reference!=="string"||review.reference.trim().length<12||review.reference.length>1024||!review.manualChecks||typeof review.manualChecks!=="object"||Array.isArray(review.manualChecks))throw Error("Review missing");
 if(id==="ci"){
  const d=raw.details;
  if(!exact(d,["mode","runId","testedCommit","jobCount","gateCandidate","gateResult","productionExecutionAuthorized"])||d.mode!=="MAIN_PUSH"||typeof d.runId!=="string"||!/^\d{1,20}$/.test(d.runId)||d.testedCommit!==commit||d.jobCount!==12||d.gateCandidate!==commit||d.gateResult!=="PASS"||d.productionExecutionAuthorized!==false)throw Error("Main-push aggregate CI evidence required");
 }
 if(id==="browser"&&(!raw.details||raw.details.fixtureOnly!==true||raw.details.harnessCompleted!==true||typeof raw.details.extensionVersion!=="string"||!DIGEST.test(raw.details.extensionTreeSha256||"")))throw Error("Incomplete browser execution");
 if(id==="cutoverBrowser"){
  const d=raw.details;
  if(!exact(d,["fixtureOnly","chainId","cleanupCompleted","extensionVersion","extensionTreeSha256","playwrightTreeSha256","chromiumSha256","isolationEvidenceSha256","registrationHash","haltHash"])||d.fixtureOnly!==true||d.chainId!==31337||d.cleanupCompleted!==true||typeof d.extensionVersion!=="string"||!d.extensionVersion.length||d.extensionVersion.length>100||!["extensionTreeSha256","playwrightTreeSha256","chromiumSha256","isolationEvidenceSha256"].every(k=>DIGEST.test(d[k]||""))||!["registrationHash","haltHash"].every(k=>/^0x[a-f0-9]{64}$/.test(d[k]||"")&&!/^0x0{64}$/.test(d[k]))||d.registrationHash===d.haltHash)throw Error("Incomplete cutover browser evidence");
 }
 if(id==="rollback")require("./rollbackEvidence").validateRollback(raw,true);
 if(id==="backup"&&(!raw.details||raw.details.fixtureOnly!==true||raw.details.distinctMongoInstances!==true||raw.details.productionRecoveryCertified!==false||raw.details.cleanupCompleted!==true||!DIGEST.test(raw.details.archiveSha256||"")||!Number.isSafeInteger(raw.details.archiveBytes)||raw.details.archiveBytes<1))throw Error("Incomplete recovery evidence");
 if(id==="wallet"){
  const d=raw.details;
  if(!d||d.scope!=="AUTHORIZED_OFFLINE_EXPORT"||d.allAccountsEligible!==true||d.migrationAuthorized!==false||d.productionExecutionAuthorized!==false||!DIGEST.test(d.exportSha256||"")||!DIGEST.test(d.approvalSha256||"")||!Number.isSafeInteger(d.total)||d.total<1||d.total>10000||d.eligible!==d.total||!["unbound","invalid","publicTest","duplicate","unverified","staleProof","pendingOperations","ownershipReview","incompleteEvidence"].every(k=>d[k]===0))throw Error("Incomplete approved inventory");
  const exported=timestamp(d.exportedAt),expires=timestamp(d.approvalExpiresAt);
  if(exported>when||when-exported>7*86400000||expires<=now||expires<=when||expires-exported>7*86400000)throw Error("Expired or inconsistent wallet export approval");
 }
 if(id==="sepolia"&&(!raw.details||raw.details.chainId!==11155111||!/^0x[a-f0-9]{40}$/.test(raw.details.contract||"")||!["genesisHash","codeHash","transactionHash","blockHash"].every(k=>/^0x[a-f0-9]{64}$/.test(raw.details[k]||""))||!DIGEST.test(raw.details.operationSha256||"")||!Number.isSafeInteger(raw.details.blockNumber)||raw.details.blockNumber<1||!Number.isSafeInteger(raw.details.logIndex)||raw.details.logIndex<0||!Number.isSafeInteger(raw.details.transactionIndex)||raw.details.transactionIndex<0))throw Error("Incomplete live finality evidence");
 if(id==="smoke"){
  const d=raw.details;const binding=review.deploymentBinding;
  if(!d||!exact(binding,["before","after"])||d.commitBinding!=="EXTERNAL_DEPLOYMENT_REVIEW_REQUIRED")throw Error("Deployment review missing");
  const start=timestamp(d.startedAt),finish=timestamp(d.finishedAt);
  if(start!==when||start>finish||finish-start>120000||finish>now)throw Error("Invalid smoke interval");
  const expected={frontend_200:200,health_200:200,migration_403:403,signed_capability_403:403,signed_active_403:403};
  if(!exact(d,[...Object.keys(expected),"startedAt","finishedAt","commitBinding"])||!Object.entries(expected).every(([k,status])=>exact(d[k],["httpStatus"])&&d[k].httpStatus===status))throw Error("Smoke HTTP observation inconsistent");
  for(const [name,b] of Object.entries(binding)){
   if(!exact(b,["observedAt","githubCommit","renderCommit","renderDeployId","renderStatus","vercelCommit","vercelDeploymentId","vercelAliasDeploymentId","vercelState","renderServiceId","vercelProjectId","vercelAlias","renderLiveAt","vercelAliasUpdatedAt","source","githubResponseSha256","renderResponseSha256","vercelAliasResponseSha256","vercelDeploymentResponseSha256"])||b.githubCommit!==commit||b.renderCommit!==commit||b.vercelCommit!==commit||b.renderStatus!=="live"||b.vercelState!=="READY"||!/^dep-[a-z0-9]+$/.test(b.renderDeployId)||!/^dpl_[A-Za-z0-9]+$/.test(b.vercelDeploymentId)||b.vercelAliasDeploymentId!==b.vercelDeploymentId)throw Error("Deployment mismatch");
   if(b.source!=="AUTHENTICATED_PROVIDER_GET"||!["githubResponseSha256","renderResponseSha256","vercelAliasResponseSha256","vercelDeploymentResponseSha256"].every(k=>DIGEST.test(b[k]||"")))throw Error("Deployment provenance missing");
   const t=timestamp(b.observedAt);if(t>now||(name==="before"?(t>start||start-t>300000):(t<finish||t-finish>300000)))throw Error("Deployment observation timing");
  }
  if(binding.before.renderDeployId!==binding.after.renderDeployId||binding.before.vercelDeploymentId!==binding.after.vercelDeploymentId)throw Error("Deployment changed");
  for(const b of [binding.before,binding.after]){if(b.renderServiceId!=="srv-dbeftqom7kps73dp36f0"||b.vercelProjectId!=="prj_Aqr9b4GVxos5x7BOClVSAxDccsG9"||b.vercelAlias!=="chain-trace-red.vercel.app"||timestamp(b.renderLiveAt)>timestamp(binding.before.observedAt)||timestamp(b.vercelAliasUpdatedAt)>timestamp(binding.before.observedAt))throw Error("Deployment target or activation time mismatch");}
  for(const k of ["renderLiveAt","vercelAliasUpdatedAt"])if(binding.before[k]!==binding.after[k])throw Error("Deployment activation changed");
  const provenance=review.deploymentProvenance,pin=process.env.CHAINTRACE_DEPLOYMENT_REVIEWER_SHA256;
  if(!exact(provenance,["publicKey","signature"])||!DIGEST.test(pin||"")||typeof provenance.publicKey!=="string"||!/^-----BEGIN PUBLIC KEY-----\r?\n/.test(provenance.publicKey)||typeof provenance.signature!=="string"||!/^[A-Za-z0-9+/]{86}==$/.test(provenance.signature))throw Error("Independent deployment attestation missing");
  const key=createPublicKey(provenance.publicKey);if(key.asymmetricKeyType!=="ed25519"||sha(key.export({type:"spki",format:"der"}))!==pin||!verify(null,Buffer.from(JSON.stringify(deploymentAttestation(review.rawSha256,binding),null,2)+"\n"),key,Buffer.from(provenance.signature,"base64")))throw Error("Deployment attestation invalid");
 }
 const checks={...raw.checks};
 for(const [key,value] of Object.entries(review.manualChecks)){if(!MANUAL[id].includes(key)||!["NOT_RUN","UNVERIFIED"].includes(checks[key])||value!=="PASS")throw Error("Cannot override observed result");checks[key]=value;}
 if(!CHECKS[id].every(k=>checks[k]==="PASS"))throw Error("Unresolved observations");
 // Reference binds the raw bytes; reviewers must inspect that exact retained report and manual evidence.
 return {schema:1,kind:REQUIRED[id],result:"PASS",commit,observedAt:raw.observedAt,checks,reference:"sha256:"+sha(rawBytes)+" review-sha256:"+sha(JSON.stringify(review))+" "+review.reference};
}
function verifyBundle(artifacts,rawReports,reviews,commit,now=Date.now()){
 if(!exact(artifacts,Object.keys(REQUIRED))||!exact(rawReports,Object.keys(REQUIRED))||!exact(reviews,Object.keys(REQUIRED)))throw Error("Missing underlying evidence");
 for(const id of Object.keys(REQUIRED)){
  const rebuilt=assemble(id,rawReports[id],reviews[id],{commit,now});
  const supplied=JSON.parse(artifacts[id].toString("utf8"));
  if(!exact(supplied,Object.keys(rebuilt))||!Object.keys(rebuilt).every(k=>JSON.stringify(supplied[k])===JSON.stringify(rebuilt[k])))throw Error("Artifact does not match raw report and review: "+id);
 }
}
function manifest(artifacts,commit,now=Date.now()){
 if(!commitValid(commit)||!exact(artifacts,Object.keys(REQUIRED)))throw Error("Missing artifacts");
 const evidence={};let expiry=now+7*86400000;
 for(const [id,kind] of Object.entries(REQUIRED)){
  const b=artifacts[id];if(!Buffer.isBuffer(b)||!b.length||b.length>4*1024*1024)throw Error("Invalid artifact");
  const a=JSON.parse(b.toString("utf8")),t=timestamp(a.observedAt);
  if(!exact(a,["schema","kind","result","commit","observedAt","checks","reference"])||a.schema!==1||a.kind!==kind||a.commit!==commit||a.result!=="PASS"||!exact(a.checks,CHECKS[id])||!CHECKS[id].every(k=>a.checks[k]==="PASS")||typeof a.reference!=="string"||a.reference.length<12||a.reference.length>2048||t>now||now-t>=7*86400000)throw Error("Blocked artifact: "+id);
  expiry=Math.min(expiry,t+7*86400000);evidence[id]={kind,result:"PASS",commit,observedAt:a.observedAt,sha256:sha(b)};
 }
 return {schema:1,scope:"READINESS_REVIEW_ONLY",commit,createdAt:new Date(now).toISOString(),expiresAt:new Date(expiry).toISOString(),evidence};
}
module.exports={deploymentAttestation,verifyBundle,MANUAL,sha,exact,commitValid,timestamp,offline,observation,assemble,manifest,CHECKS,REQUIRED,DIGEST};
