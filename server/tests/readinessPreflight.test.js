const test=require("node:test"),assert=require("node:assert/strict");
const {inspectEvidence}=require("../src/services/readinessPreflight");
const {REQUIRED,CHECKS,observation,assemble,sha}=require("../src/services/operationalEvidence");
const commit="a".repeat(40),now=Date.UTC(2026,0,1),encode=x=>Buffer.from(JSON.stringify(x));
// These objects are synthetic unit-test inputs, never operational evidence.
function fixture(overrides={}){
 const raw={...observation("ci",commit,Object.fromEntries(CHECKS.ci.map(k=>[k,"PASS"])),{now,details:{mode:"MAIN_PUSH",runId:"123",testedCommit:commit,jobCount:12,gateCandidate:commit,gateResult:"PASS",productionExecutionAuthorized:false}}),...overrides};
 const bytes=encode(raw),review={rawSha256:sha(bytes),reference:"synthetic unit test only",manualChecks:{}};
 let artifact={};try{artifact=assemble("ci",bytes,review,{commit,now});}catch{}
 return {"ci.raw.json":bytes,"ci.review.json":encode(review),"ci.json":encode(artifact)};
}
function inspect(files){return inspectEvidence(commit,(name)=>{if(!Object.hasOwn(files,name))throw Object.assign(Error("missing"),{code:"ENOENT"});return files[name];},now);}
test("all nine missing evidence types block; no authorization",()=>{
 const r=inspect({});assert.deepEqual(Object.keys(r.items),Object.keys(REQUIRED));assert.ok(Object.values(r.items).every(x=>x.state==="MISSING"));assert.equal(r.state,"BLOCKED");assert.equal(r.productionExecutionAuthorized,false);
});
test("matching local artifact is not approval",()=>{
 const r=inspect(fixture());assert.equal(r.items.ci.state,"MATCHES_LOCAL_REVIEW_UNTRUSTED");assert.equal(r.allLocalArtifactsMatch,false);assert.equal(r.state,"BLOCKED");assert.equal(r.productionExecutionAuthorized,false);
});
test("mixed commit, stale, future and synthetic observations fail closed",()=>{
 for(const [override,state] of [[{commit:"b".repeat(40)},"COMMIT_MISMATCH"],[{observedAt:new Date(now-7*86400000).toISOString()},"STALE_OR_FUTURE"],[{observedAt:new Date(now+1).toISOString()},"STALE_OR_FUTURE"],[{source:"SIMULATED"},"INVALID_OBSERVATION"],[{productionExecutionAuthorized:true},"INVALID_OBSERVATION"]])assert.equal(inspect(fixture(override)).items.ci.state,state);
});
test("failed machine checks cannot be reviewed into success",()=>{
 const files=fixture({checks:{...Object.fromEntries(CHECKS.ci.map(k=>[k,"PASS"])),eleven_checks:"FAIL"},result:"FAIL"});
 assert.equal(inspect(files).items.ci.state,"FAILED_OBSERVATION");
});
test("tampered raw, review, and artifact stay blocked",()=>{
 for(const key of ["ci.raw.json","ci.review.json","ci.json"]){const files=fixture();const obj=JSON.parse(files[key]);obj.extra="tampered";files[key]=encode(obj);assert.notEqual(inspect(files).items.ci.state,"MATCHES_LOCAL_REVIEW_UNTRUSTED");}
});
test("unreadable and oversized bytes are not accepted",()=>{
 const r=inspectEvidence(commit,()=>{throw Object.assign(Error("unsafe"),{code:"ELOOP"});},now);assert.ok(Object.values(r.items).every(x=>x.state==="UNREADABLE"));
 assert.equal(inspectEvidence(commit,()=>Buffer.alloc(4*1024*1024+1),now).items.ci.state,"UNREADABLE");
 assert.throws(()=>inspectEvidence("main",()=>Buffer.from("{}"),now));
});
