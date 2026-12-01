// Plan review only. No route, worker, signer, database or feature flag integration.
const {createPublicKey,verify}=require("node:crypto");
const {validate}=require("./activationReadiness");
const {sha,exact,timestamp,DIGEST,verifyBundle}=require("./operationalEvidence");
const ROLES=["SECURITY_REVIEWER","OPERATIONS_REVIEWER","PROJECT_OWNER"];
const STOPS=Object.freeze(["UNEXPECTED_TRANSACTION","OWNERSHIP_MISMATCH","PROVIDER_DISAGREEMENT","DUPLICATE_RESERVATION","RECONCILIATION_FAILURE","EVIDENCE_EXPIRY","AUTHORIZATION_EXPIRY","RPC_UNAVAILABLE","RECOVERY_UNAVAILABLE","SCOPE_VIOLATION"]);
const deny=reason=>({state:"BLOCKED",reason,productionExecutionAuthorized:false});
function evaluate({readiness,proposalBytes,proposalSignatures,rawReports,reviews,cohortBytes,productScopeBytes,ownerPublicKey,expectedOwnerFingerprint,now=Date.now()}){
 try{
  const ready=validate({...readiness,now});if(ready.state!=="READY_FOR_SEPARATE_APPROVAL")return deny("READINESS_BLOCKED");
  verifyBundle(readiness.artifacts,rawReports,reviews,ready.commit,now);
  if(!Buffer.isBuffer(proposalBytes)||proposalBytes.length>65536||!proposalBytes.length)return deny("INVALID_PROPOSAL");
  const p=JSON.parse(proposalBytes.toString("utf8"));
  if(!exact(p,["schema","scope","commit","manifestSha256","cohortSha256","productScopeSha256","accounts","products","concurrentOperations","operation","walletMigrationEnabled","transfersEnabled","legacyKeyRemoval","productionExecutionAuthorized","startsAt","expiresAt","stopConditions","incidentReference","recoveryReference"])||p.schema!==1||p.scope!=="PILOT_PLAN_ONLY"||p.commit!==ready.commit||p.manifestSha256!==ready.manifestSha256||typeof p.cohortSha256!=="string"||!DIGEST.test(p.cohortSha256)||typeof p.productScopeSha256!=="string"||!DIGEST.test(p.productScopeSha256))return deny("PROPOSAL_BINDING");
  if(!Number.isSafeInteger(p.accounts)||p.accounts<1||p.accounts>2||!Number.isSafeInteger(p.products)||p.products<1||p.products>5||p.concurrentOperations!==1||p.operation!=="REGISTER_PRODUCT"||p.walletMigrationEnabled!==false||p.transfersEnabled!==false||p.legacyKeyRemoval!==false||p.productionExecutionAuthorized!==false)return deny("SCOPE_VIOLATION");
  if(!Buffer.isBuffer(cohortBytes)||cohortBytes.length>65536||!Buffer.isBuffer(productScopeBytes)||productScopeBytes.length>65536||sha(cohortBytes)!==p.cohortSha256||sha(productScopeBytes)!==p.productScopeSha256)return deny("SCOPE_DIGEST_MISMATCH");
  const cohort=JSON.parse(cohortBytes.toString("utf8")),products=JSON.parse(productScopeBytes.toString("utf8"));
  if(!exact(cohort,["schema","commit","accountRefs"])||cohort.schema!==1||cohort.commit!==ready.commit||!Array.isArray(cohort.accountRefs)||cohort.accountRefs.length!==p.accounts||!cohort.accountRefs.every(x=>typeof x==="string"&&DIGEST.test(x))||new Set(cohort.accountRefs).size!==p.accounts||!exact(products,["schema","commit","productRefs"])||products.schema!==1||products.commit!==ready.commit||!Array.isArray(products.productRefs)||products.productRefs.length!==p.products||!products.productRefs.every(x=>typeof x==="string"&&DIGEST.test(x))||new Set(products.productRefs).size!==p.products)return deny("INVALID_SCOPE_DOCUMENTS");
  const start=timestamp(p.startsAt),end=timestamp(p.expiresAt),manifestExpiry=timestamp(JSON.parse(readiness.manifestBytes.toString("utf8")).expiresAt);
  const walletExpiry=timestamp(JSON.parse(rawReports.wallet.toString("utf8")).details.approvalExpiresAt);
  if(start<now||end<=start||end-start>24*3600000||end>manifestExpiry||end>walletExpiry)return deny("WINDOW_INVALID");
  if(!Array.isArray(p.stopConditions)||p.stopConditions.length!==STOPS.length||new Set(p.stopConditions).size!==STOPS.length||!STOPS.every(s=>p.stopConditions.includes(s))||![p.incidentReference,p.recoveryReference].every(s=>typeof s==="string"&&s.trim().length>=12&&s.length<=512))return deny("STOP_OR_RECOVERY_MISSING");
  if(!exact(proposalSignatures,ROLES)||typeof expectedOwnerFingerprint!=="string"||!DIGEST.test(expectedOwnerFingerprint))return deny("APPROVAL_MISSING");
  const keys={...readiness.trust,PROJECT_OWNER:ownerPublicKey},fingerprints=new Set();
  for(const role of ROLES){
   if(typeof keys[role]!=="string"||!/^-----BEGIN PUBLIC KEY-----\r?\n/.test(keys[role]))return deny("INVALID_KEY");
   const key=createPublicKey(keys[role]);if(key.asymmetricKeyType!=="ed25519")return deny("INVALID_KEY");
   const fp=sha(key.export({type:"spki",format:"der"}));fingerprints.add(fp);
   if(role==="PROJECT_OWNER"&&fp!==expectedOwnerFingerprint)return deny("OWNER_TRUST_MISMATCH");
   const sig=proposalSignatures[role];if(typeof sig!=="string"||!/^[A-Za-z0-9+/]{86}==$/.test(sig)||!verify(null,proposalBytes,key,Buffer.from(sig,"base64")))return deny("INVALID_APPROVAL");
  }
  if(fingerprints.size!==3)return deny("REVIEWERS_NOT_DISTINCT");
  return {state:"PILOT_PLAN_REVIEWED_ONLY",commit:ready.commit,manifestSha256:ready.manifestSha256,proposalSha256:sha(proposalBytes),productionExecutionAuthorized:false};
 }catch{return deny("INVALID_INPUT");}
}
module.exports={evaluate,STOPS};
