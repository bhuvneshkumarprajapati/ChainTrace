const assert=require("node:assert/strict");
const {generateKeyPairSync,sign}=require("node:crypto");
const {sha,CHECKS,REQUIRED,manifest}=require("../src/services/operationalEvidence");
const {evaluate,STOPS}=require("../src/services/pilotReadinessPolicy");
const now=Date.now(),commit="a".repeat(40),roles=["SECURITY_REVIEWER","OPERATIONS_REVIEWER","PROJECT_OWNER"],keys=Object.fromEntries(roles.map(r=>[r,generateKeyPairSync("ed25519")]));
const pem=r=>keys[r].publicKey.export({type:"spki",format:"pem"});
const fp=r=>sha(keys[r].publicKey.export({type:"spki",format:"der"}));
const sig=(r,b)=>sign(null,b,keys[r].privateKey).toString("base64");
const artifacts=Object.fromEntries(Object.entries(REQUIRED).map(([id,kind])=>[id,Buffer.from(JSON.stringify({schema:1,kind,result:"PASS",commit,observedAt:new Date(now-1000).toISOString(),checks:Object.fromEntries(CHECKS[id].map(k=>[k,"PASS"])),reference:"synthetic test fixture only"}))]));
const manifestBytes=Buffer.from(JSON.stringify(manifest(artifacts,commit,now)));
const readiness={manifestBytes,artifacts,trust:Object.fromEntries(roles.slice(0,2).map(r=>[r,pem(r)])),expectedTrustSha256:sha(JSON.stringify(Object.fromEntries(roles.slice(0,2).map(r=>[r,fp(r)])))),expectedCommit:commit,signatures:Object.fromEntries(roles.slice(0,2).map(r=>[r,sig(r,manifestBytes)]))};
const plan={schema:1,scope:"PILOT_PLAN_ONLY",commit,manifestSha256:sha(manifestBytes),cohortSha256:"b".repeat(64),productScopeSha256:"c".repeat(64),accounts:2,products:5,concurrentOperations:1,operation:"REGISTER_PRODUCT",walletMigrationEnabled:false,transfersEnabled:false,legacyKeyRemoval:false,productionExecutionAuthorized:false,startsAt:new Date(now+1000).toISOString(),expiresAt:new Date(now+60000).toISOString(),stopConditions:STOPS,incidentReference:"synthetic incident reference",recoveryReference:"synthetic recovery reference"};
function input(p=plan){const proposalBytes=Buffer.from(JSON.stringify(p));return {readiness,proposalBytes,proposalSignatures:Object.fromEntries(roles.map(r=>[r,sig(r,proposalBytes)])),ownerPublicKey:pem("PROJECT_OWNER"),expectedOwnerFingerprint:fp("PROJECT_OWNER"),now};}
assert.equal(evaluate(input()).state,"PILOT_PLAN_REVIEWED_ONLY");assert.equal(evaluate(input()).productionExecutionAuthorized,false);
const blocked=x=>{const r=evaluate(x);assert.equal(r.state,"BLOCKED");assert.equal(r.productionExecutionAuthorized,false);};
for(const patch of [{accounts:3},{products:6},{concurrentOperations:2},{operation:"TRANSFER_PRODUCT"},{transfersEnabled:true},{walletMigrationEnabled:true},{legacyKeyRemoval:true},{productionExecutionAuthorized:true},{stopConditions:[]},{manifestSha256:"0".repeat(64)},{expiresAt:new Date(now+2*86400000).toISOString()}])blocked(input({...plan,...patch}));
blocked({...input(),expectedOwnerFingerprint:"0".repeat(64)});blocked({...input(),proposalSignatures:{}});blocked({...input(),now:now+2000});
blocked({...input(),readiness:{...readiness,signatures:{}}});const same=input();same.ownerPublicKey=pem("SECURITY_REVIEWER");same.expectedOwnerFingerprint=fp("SECURITY_REVIEWER");same.proposalSignatures.PROJECT_OWNER=same.proposalSignatures.SECURITY_REVIEWER;blocked(same);
console.log("PASS: exact signed pilot proposal, three distinct pinned roles, scope/window/stop conditions and readiness gates fail closed; no activation");
