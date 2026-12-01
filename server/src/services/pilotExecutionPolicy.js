// Test-only rehearsal. No production enable flag exists.
const {createPublicKey,verify,createHash}=require("node:crypto");
const {exact,timestamp,commitValid,DIGEST}=require("./operationalEvidence");
const {validDestination}=require("./walletMigrationService");
const ROLES=Object.freeze(["SECURITY_REVIEWER","OPERATIONS_REVIEWER","PROJECT_OWNER"]);
const sha=b=>createHash("sha256").update(b).digest("hex");
const id=s=>typeof s==="string"&&/^[a-f0-9]{24}$/.test(s);
const hash=s=>typeof s==="string"&&/^0x[a-f0-9]{64}$/.test(s);
const addr=s=>typeof s==="string"&&/^0x[a-f0-9]{40}$/.test(s)&&validDestination(s);
const pid=s=>typeof s==="string"&&/^[A-Z0-9][A-Z0-9_-]{0,99}$/.test(s);
const fail=(message,status=403)=>Object.assign(Error(message),{status});
function enabled(e=process.env){
 return e.NODE_ENV==="test"&&e.CHAINTRACE_DISPOSABLE_FIXTURE==="1"&&e.CHAINTRACE_PILOT_FIXTURE==="true"&&e.USER_SIGNED_OPERATIONS_ENABLED==="true"&&e.WALLET_MIGRATION_EXECUTION_ENABLED!=="true"&&e.SECURITY_HARDENING_FIXTURE!=="true"&&!e.RENDER&&!e.RENDER_SERVICE_ID&&!e.VERCEL&&!e.VERCEL_ENV;
}
function config(base,e=process.env){
 const cutover=base.dbName.startsWith("chaintrace_migration_test_signedpilotcutover");
 if(cutover!==(e.CHAINTRACE_CUTOVER_FIXTURE==="1")||!enabled(e)||!/^chaintrace_migration_test_signedpilot(?:cutover)?[a-f0-9]{12}$/.test(base.dbName)||base.chainId!==31337||base.url!=="http://127.0.0.1:18545/"||base.replicaSet!=="rs0"||e.MONGO_URI!=="mongodb://127.0.0.1:27027/"+base.dbName+"?directConnection=true&replicaSet=rs0"||e.PILOT_SECOND_RPC!=="http://127.0.0.1:18546/"||!commitValid(e.PILOT_EXPECTED_COMMIT)||!DIGEST.test(e.PILOT_PLAN_SHA256||"")||!DIGEST.test(e.PILOT_TRUST_SHA256||"")||!hash(e.PILOT_GENESIS_HASH)||!id(e.PILOT_MONGO_PROCESS_ID))throw fail("Disposable pilot configuration denied");
 return {...base,pilot:true,cutover,secondUrl:e.PILOT_SECOND_RPC,commit:e.PILOT_EXPECTED_COMMIT,planSha256:e.PILOT_PLAN_SHA256,trustSha256:e.PILOT_TRUST_SHA256,genesisHash:e.PILOT_GENESIS_HASH,mongoProcessId:e.PILOT_MONGO_PROCESS_ID};
}
function validateEnvelope(doc,c){
 if(!c?.pilot||c.chainId!==31337||!doc||doc._id!=="pilot"||typeof doc.plan!=="string"||Buffer.byteLength(doc.plan)>65536||sha(doc.plan)!==c.planSha256||!exact(doc.signatures,ROLES)||!exact(doc.trust,ROLES)||!Number.isSafeInteger(doc.revision)||doc.revision<0||!["READY","HALTED"].includes(doc.state)||!(doc.activeIntent===null||id(doc.activeIntent)))throw fail("Pilot authorization unavailable");
 if(doc.state==="HALTED"&&(!(doc.haltedAt instanceof Date)||!Number.isFinite(doc.haltedAt.getTime())||typeof doc.haltReason!=="string"||!doc.haltReason)||doc.state==="READY"&&(doc.haltedAt!=null||doc.haltReason!=null))throw fail("Pilot halt state inconsistent");
 const p=JSON.parse(doc.plan),fingerprints={};
 if(!exact(p,["schema","scope","commit","dbName","chainId","contract","genesisHash","codeHash","operator","accounts","products","startsAt","expiresAt","evidenceExpiresAt","walletApprovalExpiresAt","productionExecutionAuthorized",...(c.cutover?["cutover"]:[])])||p.schema!==1||p.scope!=="DISPOSABLE_PILOT_ONLY"||p.commit!==c.commit||p.dbName!==c.dbName||p.chainId!==31337||p.contract!==c.contract||p.genesisHash!==c.genesisHash||p.codeHash!==c.codeHash||p.productionExecutionAuthorized!==false||!id(p.operator))throw fail("Pilot authorization identity mismatch");
 if(!Array.isArray(p.accounts)||p.accounts.length<1||p.accounts.length>2||!p.accounts.every(a=>exact(a,["id","wallet"])&&id(a.id)&&addr(a.wallet)&&a.id!==p.operator)||new Set(p.accounts.map(a=>a.id)).size!==p.accounts.length||new Set(p.accounts.map(a=>a.wallet)).size!==p.accounts.length)throw fail("Pilot account scope denied");
 if(!Array.isArray(p.products)||p.products.length<1||p.products.length>5||!p.products.every(x=>exact(x,["id","account","hash"])&&pid(x.id)&&p.accounts.some(a=>a.id===x.account)&&hash(x.hash))||new Set(p.products.map(x=>x.id)).size!==p.products.length||new Set(p.products.map(x=>x.hash)).size!==p.products.length)throw fail("Pilot product scope denied");
 const start=timestamp(p.startsAt),end=timestamp(p.expiresAt);
 if(end<=start||end-start>86400000||end>timestamp(p.evidenceExpiresAt)||end>timestamp(p.walletApprovalExpiresAt))throw fail("Pilot authorization window denied");
 for(const role of ROLES){
  const pem=doc.trust[role],sig=doc.signatures[role];if(typeof pem!=="string"||pem.length>2048||!pem.startsWith("-----BEGIN PUBLIC KEY-----")||typeof sig!=="string"||!/^[A-Za-z0-9+/]{86}==$/.test(sig))throw fail("Pilot reviewer denied");
  const key=createPublicKey(pem);if(key.asymmetricKeyType!=="ed25519"||!verify(null,Buffer.from(doc.plan),key,Buffer.from(sig,"base64")))throw fail("Pilot signature denied");
  fingerprints[role]=sha(key.export({format:"der",type:"spki"}));
 }
 if(new Set(Object.values(fingerprints)).size!==3||sha(JSON.stringify(fingerprints))!==c.trustSha256)throw fail("Pilot trust pin mismatch");
 if(c.cutover)require("./cutoverPermit").validatePlan(p,c);
 return p;
}
function scope(p,i){
 if(i.kind!=="REGISTER_PRODUCT"||i.recipient||i.destination||!p.accounts.some(a=>a.id===String(i.actor)&&a.wallet===i.source)||!p.products.some(x=>x.id===i.productId&&x.account===String(i.actor)&&x.hash===i.productHash)||i.actorRole!=="MANUFACTURER")throw fail("Pilot account/product scope denied");
}
function immutableExpiry(i,p,now=Date.now()){const expiry=new Date(i.signingExpiresAt).getTime(),created=new Date(i.pilotPreparedAt).getTime();if(!Number.isFinite(expiry)||!Number.isFinite(created)||created<timestamp(p.startsAt)||created>now||expiry<=created||expiry>created+300000||expiry>timestamp(p.expiresAt)||expiry<=now)throw fail("Original pilot signing window expired",423);return expiry;}
function canPrepare(doc,p,now=Date.now()){
 if(doc.state!=="READY"||!Number.isSafeInteger(now)||now<timestamp(p.startsAt)||now>=timestamp(p.expiresAt))throw fail("Pilot halted or expired",423);
 return Math.min(now+300000,timestamp(p.expiresAt));
}
module.exports={enabled,config,validateEnvelope,scope,canPrepare,immutableExpiry,ROLES,sha,fail};
