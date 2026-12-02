// Offline evidence verifier only. It cannot authorize or enable production execution.
const {createHash,createPublicKey,verify}=require("node:crypto");
const SHA=/^[a-f0-9]{40}$/,DIGEST=/^[a-f0-9]{64}$/;
const REQUIRED=Object.freeze({ci:"AUTOMATED_CI",browser:"ACTUAL_METAMASK",cutoverBrowser:"ACTUAL_CUTOVER_METAMASK",sepolia:"LIVE_INDEPENDENT_RPC",wallet:"AUTHORIZED_OFFLINE_EXPORT",backup:"ACTUAL_DISPOSABLE_RESTORE",rollback:"ACTUAL_DISPOSABLE_REHEARSAL",smoke:"LIVE_READ_ONLY_HTTP",legacy:"MANUAL_SIGNING_RETIREMENT_PLAN"});
const sha256=b=>createHash("sha256").update(b).digest("hex");
const exact=(obj,keys)=>obj&&typeof obj==="object"&&!Array.isArray(obj)&&Object.keys(obj).length===keys.length&&keys.every(k=>Object.hasOwn(obj,k));
const CHECKS=Object.freeze({
 ci:["eleven_checks","exact_commit","dependency_release_gate","aggregate_gate"],
 browser:["reviewed_extension","network_isolation","connection_proof","registration","transfer","rejection","wrong_account","wrong_network","account_network_change","reload_restart","replacement","duplicate_submission","expired_authorization","dashboard","hosted_denial"],
 cutoverBrowser:["extension_provenance","network_isolation","tooling_provenance","concealment","rejection","registration","restart_recovery","wallet_halt","post_halt_denial","cleanup"],
 sepolia:["provider_independence","chain_identity","historical_code","finality","event_provenance"],
 wallet:["export_authorization","complete_inventory","proof_freshness","conflict_resolution","pending_operations","ownership_history"],
 backup:["actual_dump_restore","checksum","isolated_target","documents_indexes","source_unchanged"],
 rollback:["stale_ownership","reservation_retention","reorg_halt","rpc_outage","incident_runbook"],
 smoke:["frontend_200","health_200","migration_403","signed_capability_403","signed_active_403"],
 legacy:["signing_path_inventory","ownership_reconciliation","retirement_plan","keys_preserved"]
});
function evidenceMatches(blob,item,id){
 const a=JSON.parse(blob.toString("utf8"));
 if(!exact(a,["schema","kind","result","commit","observedAt","checks","reference"])||a.schema!==1||a.kind!==item.kind||a.result!=="PASS"||a.commit!==item.commit||a.observedAt!==item.observedAt||!exact(a.checks,CHECKS[id])||!CHECKS[id].every(k=>a.checks[k]==="PASS")||typeof a.reference!=="string"||a.reference.trim().length<12||a.reference.length>2048)return false;
 return true;
}
function time(s){if(typeof s!=="string"||!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(s))throw Error("Invalid evidence timestamp");const n=Date.parse(s);if(!Number.isFinite(n)||new Date(n).toISOString()!==s)throw Error("Invalid evidence timestamp");return n;}
function validate({manifestBytes,artifacts,signatures,trust,expectedTrustSha256,expectedCommit,now=Date.now()}){
 const reject=reason=>({state:"BLOCKED",reason,productionExecutionAuthorized:false});
 try{
  if(!Buffer.isBuffer(manifestBytes)||manifestBytes.length>65536||typeof expectedCommit!=="string"||!SHA.test(expectedCommit)||!Number.isSafeInteger(now))return reject("INVALID_INPUT");
  const m=JSON.parse(manifestBytes.toString("utf8"));
  if(!exact(m,["schema","scope","commit","createdAt","expiresAt","evidence"])||m.schema!==1||m.scope!=="READINESS_REVIEW_ONLY"||m.commit!==expectedCommit)return reject("MANIFEST_MISMATCH");
  const created=time(m.createdAt),expiry=time(m.expiresAt),maxAge=7*86400000;
  if(created>now||now-created>maxAge||expiry<=now||expiry-created>maxAge)return reject("STALE_MANIFEST");
  if(!exact(m.evidence,Object.keys(REQUIRED))||!exact(artifacts,Object.keys(REQUIRED)))return reject("MISSING_EVIDENCE");
  for(const [id,kind] of Object.entries(REQUIRED)){
   const item=m.evidence[id],blob=artifacts[id];
   if(!exact(item,["kind","result","commit","observedAt","sha256"])||item.kind!==kind||item.result!=="PASS"||item.commit!==expectedCommit||!DIGEST.test(item.sha256)||!Buffer.isBuffer(blob)||!blob.length||blob.length>4*1024*1024||sha256(blob)!==item.sha256)return reject("EVIDENCE_MISMATCH:"+id);
   if(!evidenceMatches(blob,item,id))return reject("EVIDENCE_CONTENT:"+id);
   const observed=time(item.observedAt);if(observed>created||now-observed>maxAge||expiry>observed+maxAge)return reject("STALE_EVIDENCE:"+id);
  }
  // Two independently trusted reviewers attest the EXACT bytes, not mutable checkbox state.
  const roles=["SECURITY_REVIEWER","OPERATIONS_REVIEWER"];
  if(!exact(trust,roles)||!exact(signatures,roles)||typeof expectedTrustSha256!=="string"||!DIGEST.test(expectedTrustSha256))return reject("MISSING_REVIEW");
  const fingerprints=new Set(),pinned={};
  for(const role of roles){
   if(typeof trust[role]!=="string"||!/^-----BEGIN PUBLIC KEY-----\r?\n/.test(trust[role]))return reject("INVALID_REVIEW_KEY");
   const key=createPublicKey(trust[role]);if(key.asymmetricKeyType!=="ed25519")return reject("INVALID_REVIEW_KEY");
   const fingerprint=sha256(key.export({format:"der",type:"spki"}));fingerprints.add(fingerprint);pinned[role]=fingerprint;
   const signature=signatures[role];
   if(typeof signature!=="string"||!/^[A-Za-z0-9+/]{86}==$/.test(signature)||!verify(null,manifestBytes,key,Buffer.from(signature,"base64")))return reject("INVALID_REVIEW_SIGNATURE");
  }
  if(fingerprints.size!==2)return reject("REVIEWERS_NOT_DISTINCT");
  if(sha256(JSON.stringify(pinned))!==expectedTrustSha256)return reject("TRUST_PIN_MISMATCH");
  return {state:"READY_FOR_SEPARATE_APPROVAL",manifestSha256:sha256(manifestBytes),commit:expectedCommit,productionExecutionAuthorized:false};
 }catch{return reject("INVALID_EVIDENCE");}
}
module.exports={validate,REQUIRED,CHECKS};
