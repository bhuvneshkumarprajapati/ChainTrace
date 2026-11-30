// Offline evidence verifier only. It cannot authorize or enable production execution.
const {createHash,createPublicKey,verify}=require("node:crypto");
const SHA=/^[a-f0-9]{40}$/,DIGEST=/^[a-f0-9]{64}$/;
const REQUIRED=Object.freeze({ci:"AUTOMATED_CI",browser:"ACTUAL_METAMASK",sepolia:"LIVE_INDEPENDENT_RPC",wallet:"AUTHORIZED_OFFLINE_EXPORT",backup:"ACTUAL_DISPOSABLE_RESTORE",rollback:"ACTUAL_DISPOSABLE_REHEARSAL",smoke:"LIVE_READ_ONLY_HTTP",legacy:"MANUAL_SIGNING_RETIREMENT_PLAN"});
const sha256=b=>createHash("sha256").update(b).digest("hex");
const exact=(obj,keys)=>obj&&typeof obj==="object"&&!Array.isArray(obj)&&Object.keys(obj).sort().join("|")===keys.slice().sort().join("|");
function time(s){if(typeof s!=="string"||!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(s))throw Error("Invalid evidence timestamp");const n=Date.parse(s);if(!Number.isFinite(n)||new Date(n).toISOString()!==s)throw Error("Invalid evidence timestamp");return n;}
function validate({manifestBytes,artifacts,signatures,trust,expectedCommit,now=Date.now()}){
 const reject=reason=>({state:"BLOCKED",reason,productionExecutionAuthorized:false});
 try{
  if(!Buffer.isBuffer(manifestBytes)||manifestBytes.length>65536||!SHA.test(expectedCommit)||!Number.isSafeInteger(now))return reject("INVALID_INPUT");
  const m=JSON.parse(manifestBytes.toString("utf8"));
  if(!exact(m,["schema","scope","commit","createdAt","expiresAt","evidence"])||m.schema!==1||m.scope!=="READINESS_REVIEW_ONLY"||m.commit!==expectedCommit)return reject("MANIFEST_MISMATCH");
  const created=time(m.createdAt),expiry=time(m.expiresAt),maxAge=7*86400000;
  if(created>now||now-created>maxAge||expiry<=now||expiry-created>maxAge)return reject("STALE_MANIFEST");
  if(!exact(m.evidence,Object.keys(REQUIRED))||!exact(artifacts,Object.keys(REQUIRED)))return reject("MISSING_EVIDENCE");
  for(const [id,kind] of Object.entries(REQUIRED)){
   const item=m.evidence[id],blob=artifacts[id];
   if(!exact(item,["kind","result","commit","observedAt","sha256"])||item.kind!==kind||item.result!=="PASS"||item.commit!==expectedCommit||!DIGEST.test(item.sha256)||!Buffer.isBuffer(blob)||!blob.length||blob.length>4*1024*1024||sha256(blob)!==item.sha256)return reject("EVIDENCE_MISMATCH:"+id);
   const observed=time(item.observedAt);if(observed>created||now-observed>maxAge)return reject("STALE_EVIDENCE:"+id);
  }
  // Two independently trusted reviewers attest the EXACT bytes, not mutable checkbox state.
  const roles=["SECURITY_REVIEWER","OPERATIONS_REVIEWER"];
  if(!exact(trust,roles)||!exact(signatures,roles))return reject("MISSING_REVIEW");
  const fingerprints=new Set();
  for(const role of roles){
   const key=createPublicKey(trust[role]);if(key.asymmetricKeyType!=="ed25519")return reject("INVALID_REVIEW_KEY");
   fingerprints.add(sha256(key.export({format:"der",type:"spki"})));
   const signature=signatures[role];
   if(typeof signature!=="string"||!/^[A-Za-z0-9+/]{86}==$/.test(signature)||!verify(null,manifestBytes,key,Buffer.from(signature,"base64")))return reject("INVALID_REVIEW_SIGNATURE");
  }
  if(fingerprints.size!==2)return reject("REVIEWERS_NOT_DISTINCT");
  return {state:"READY_FOR_SEPARATE_APPROVAL",manifestSha256:sha256(manifestBytes),commit:expectedCommit,productionExecutionAuthorized:false};
 }catch{return reject("INVALID_EVIDENCE");}
}
module.exports={validate,REQUIRED};
