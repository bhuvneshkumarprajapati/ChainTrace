const assert=require("node:assert/strict");
const {generateKeyPairSync,createHash,sign}=require("node:crypto");
const {validate,REQUIRED}=require("../src/services/activationReadiness");
const now=Date.now(),commit="a".repeat(40),roles=["SECURITY_REVIEWER","OPERATIONS_REVIEWER"];
const keys=Object.fromEntries(roles.map(r=>[r,generateKeyPairSync("ed25519")]));
const trust=Object.fromEntries(roles.map(r=>[r,keys[r].publicKey.export({type:"spki",format:"pem"})]));
const artifacts=Object.fromEntries(Object.keys(REQUIRED).map(id=>[id,Buffer.from(JSON.stringify({fixture:id}))]));
const m={schema:1,scope:"READINESS_REVIEW_ONLY",commit,createdAt:new Date(now-1000).toISOString(),expiresAt:new Date(now+60000).toISOString(),evidence:Object.fromEntries(Object.entries(REQUIRED).map(([id,kind])=>[id,{kind,result:"PASS",commit,observedAt:new Date(now-2000).toISOString(),sha256:createHash("sha256").update(artifacts[id]).digest("hex")}]))};
function input(manifest=m){const manifestBytes=Buffer.from(JSON.stringify(manifest));return {manifestBytes,artifacts,trust,expectedCommit:commit,now,signatures:Object.fromEntries(roles.map(r=>[r,sign(null,manifestBytes,keys[r].privateKey).toString("base64")]))};}
const ok=validate(input());assert.equal(ok.state,"READY_FOR_SEPARATE_APPROVAL");assert.equal(ok.productionExecutionAuthorized,false);
const blocked=x=>{const r=validate(x);assert.equal(r.state,"BLOCKED");assert.equal(r.productionExecutionAuthorized,false);};
blocked({...input(),expectedCommit:"b".repeat(40)});blocked({...input(),artifacts:{...artifacts,browser:Buffer.from("tampered")}});blocked({...input(),signatures:{}});blocked({...input(),now:now+60001});
blocked(input({...m,evidence:{...m.evidence,browser:{...m.evidence.browser,kind:"MOCKED"}}}));
blocked(input({...m,evidence:{...m.evidence,sepolia:{...m.evidence.sepolia,result:"NOT_RUN"}}}));
blocked(input({...m,evidence:{...m.evidence,wallet:{...m.evidence.wallet,observedAt:new Date(now-8*86400000).toISOString()}}}));
const same=input();same.trust={SECURITY_REVIEWER:trust.SECURITY_REVIEWER,OPERATIONS_REVIEWER:trust.SECURITY_REVIEWER};same.signatures.OPERATIONS_REVIEWER=same.signatures.SECURITY_REVIEWER;blocked(same);
blocked({...input(),manifestBytes:Buffer.from("{}")});
console.log("PASS: signed exact-commit readiness manifest, distinct reviewers, artifact integrity, expiry, missing/mocked evidence rejection; no activation authorization");
