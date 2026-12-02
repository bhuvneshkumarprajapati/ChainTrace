const test=require("node:test"),assert=require("node:assert/strict");
const fs=require("node:fs"),os=require("node:os"),path=require("node:path");
const {spawnSync,execFileSync}=require("node:child_process");
const {inspectEvidence}=require("../src/services/readinessPreflight");
const {REQUIRED}=require("../src/services/operationalEvidence");
const {bundle,bytes}=require("./operationalFixture");
const ids=Object.keys(REQUIRED),suffixes=[".raw.json",".review.json",".json"];
const linux={skip:process.platform!=="linux"};
// Synthetic fixtures and ephemeral Ed25519 keys only. Never operational evidence.
function filesFor(commit,now){
 const {rawReports,reviews,artifacts}=bundle(commit,now);
 return Object.fromEntries(ids.flatMap(id=>[[id+".raw.json",rawReports[id]],[id+".review.json",bytes(reviews[id])],[id+".json",artifacts[id]]]));
}
function inspect(files,commit,now){
 return inspectEvidence(commit,name=>{if(!Object.hasOwn(files,name))throw Object.assign(Error("missing"),{code:"ENOENT"});return files[name];},now);
}
function blocked(r){assert.equal(r.state,"BLOCKED");assert.equal(r.productionExecutionAuthorized,false);}
test("complete nine-artifact bundle remains blocked despite all local matches",()=>{
 const commit="a".repeat(40),now=Date.now(),files=filesFor(commit,now),r=inspect(files,commit,now);
 assert.equal(ids.length,9);assert.equal(Object.keys(files).length,27);
 assert.deepEqual(Object.keys(r.items),ids);
 assert.ok(Object.values(r.items).every(x=>x.state==="MATCHES_LOCAL_REVIEW_UNTRUSTED"));
 assert.equal(r.allLocalArtifactsMatch,true);blocked(r);
 assert.deepEqual(r.remainingGates,["SIGNED_MANIFEST_AND_INDEPENDENT_TRUST","PILOT_SCOPE_AND_OWNER_APPROVAL","SEPARATE_ACTIVATION_AUTHORIZATION"]);
});
test("each of 27 absent files and each of nine tampered artifacts fail closed",()=>{
 const commit="a".repeat(40),now=Date.now(),files=filesFor(commit,now);
 for(const id of ids){
  for(const suffix of suffixes){
   const changed={...files};delete changed[id+suffix];
   const r=inspect(changed,commit,now);assert.deepEqual(r.items[id],{state:"MISSING",file:id+suffix});assert.equal(r.allLocalArtifactsMatch,false);blocked(r);
  }
  const changed={...files,[id+".json"]:bytes({...JSON.parse(files[id+".json"]),reference:"tampered artifact"})};
  const r=inspect(changed,commit,now);assert.equal(r.items[id].state,"ARTIFACT_MISMATCH");assert.equal(r.allLocalArtifactsMatch,false);blocked(r);
 }
});
test("complete bundle cannot substitute an untrusted deployment reviewer pin",()=>{
 const commit="a".repeat(40),now=Date.now(),files=filesFor(commit,now);
 const pin=process.env.CHAINTRACE_DEPLOYMENT_REVIEWER_SHA256;
 try{
  process.env.CHAINTRACE_DEPLOYMENT_REVIEWER_SHA256="0".repeat(64);
  const r=inspect(files,commit,now);assert.equal(r.items.smoke.state,"INVALID_OR_UNRESOLVED");assert.equal(r.allLocalArtifactsMatch,false);blocked(r);
 }finally{process.env.CHAINTRACE_DEPLOYMENT_REVIEWER_SHA256=pin;}
});
function sandbox(t){
 const temp=fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(),"chaintrace-preflight-test-")));
 t.after(()=>fs.rmSync(temp,{recursive:true,force:true}));
 const root=path.join(temp,"repo"),dir=path.join(temp,"evidence"),home=path.join(temp,"home");
 for(const p of [root,dir,home])fs.mkdirSync(p,{mode:0o700});
 fs.chmodSync(dir,0o700);
 const paths=["scripts/preflight-final-readiness.js","scripts/evidence-files.js","src/services/readinessPreflight.js","src/services/operationalEvidence.js","src/services/activationReadiness.js","src/services/rollbackEvidence.js"];
 for(const file of paths){
  const dest=path.join(root,"server",file);
  fs.mkdirSync(path.dirname(dest),{recursive:true});fs.copyFileSync(path.join(__dirname,"..",file),dest);
 }
 const env={PATH:process.env.PATH,HOME:home,LANG:"C",NODE_ENV:"test",CHAINTRACE_DEPLOYMENT_REVIEWER_SHA256:process.env.CHAINTRACE_DEPLOYMENT_REVIEWER_SHA256};
 const git=(...args)=>execFileSync("git",["-C",root,...args],{env,encoding:"utf8",timeout:10000}).trim();
 git("init","--quiet","--template=");git("add",".");git("-c","user.name=Fixture","-c","user.email=fixture@example.invalid","-c","core.hooksPath=/dev/null","commit","--quiet","-m","Synthetic preflight fixture");
 const commit=git("rev-parse","HEAD"),script=path.join(root,"server/scripts/preflight-final-readiness.js");
 const run=(sha=commit,input=dir,extra={})=>{
  const r=spawnSync(process.execPath,[script,sha,input],{cwd:root,env:{...env,...extra},encoding:"utf8",timeout:10000});
  assert.ifError(r.error);assert.equal(r.signal,null);assert.equal(r.status,1);const out=JSON.parse(r.stdout);blocked(out);return out;
 };
 const populate=()=>{for(const [name,b] of Object.entries(filesFor(commit,Date.now()-1000)))fs.writeFileSync(path.join(dir,name),b,{mode:0o600,flag:"wx"});};
 const invalid=r=>assert.equal(r.reason,"PREFLIGHT_INPUT_OR_ENVIRONMENT_INVALID");
 return {temp,root,dir,git,commit,run,populate,invalid};
}
test("real CLI accepts clean exact checkout but never authorizes or writes evidence",linux,t=>{
 const s=sandbox(t),empty=s.run();assert.equal(empty.allLocalArtifactsMatch,false);assert.ok(Object.values(empty.items).every(x=>x.state==="MISSING"));
 s.populate();
 const snapshot=()=>Object.fromEntries(fs.readdirSync(s.dir).sort().map(name=>[name,fs.readFileSync(path.join(s.dir,name))]));
 const before=snapshot(),r=s.run();assert.equal(r.allLocalArtifactsMatch,true);assert.equal(Object.keys(r.items).length,9);assert.ok(Object.values(r.items).every(x=>x.state==="MATCHES_LOCAL_REVIEW_UNTRUSTED"));assert.deepEqual(snapshot(),before);assert.equal(s.git("status","--porcelain","--untracked-files=all"),"");
});
test("real CLI rejects wrong SHA, untracked, modified and staged checkout",linux,t=>{
 const s=sandbox(t);
 s.invalid(s.run("b".repeat(40)));
 const extra=path.join(s.root,"untracked.txt");fs.writeFileSync(extra,"synthetic");s.invalid(s.run());fs.unlinkSync(extra);
 const tracked=path.join(s.root,"server/scripts/evidence-files.js"),original=fs.readFileSync(tracked);
 fs.appendFileSync(tracked,"\n// dirty fixture\n");s.invalid(s.run());s.git("add","server/scripts/evidence-files.js");s.invalid(s.run());
 fs.writeFileSync(tracked,original);s.git("add","server/scripts/evidence-files.js");assert.equal(s.git("status","--porcelain"),"");assert.equal(s.run().allLocalArtifactsMatch,false);
});
test("real CLI rejects public, in-checkout and symlink evidence directories",linux,t=>{
 const s=sandbox(t);
 fs.chmodSync(s.dir,0o755);s.invalid(s.run());fs.chmodSync(s.dir,0o700);
 const inside=path.join(s.root,".git","private-evidence");fs.mkdirSync(inside,{mode:0o700});s.invalid(s.run(s.commit,inside));
 const alias=path.join(s.temp,"evidence-link");fs.symlinkSync(s.dir,alias,"dir");s.invalid(s.run(s.commit,alias));
});
test("real CLI refuses a symlink evidence file without exposing target contents",linux,t=>{
 const s=sandbox(t);s.populate();
 const victim=path.join(s.dir,"ci.raw.json"),target=path.join(s.temp,"target.json");
 fs.renameSync(victim,target);const original=fs.readFileSync(target);fs.symlinkSync(target,victim);
 const r=s.run();assert.deepEqual(r.items.ci,{state:"UNREADABLE",file:"ci.raw.json"});assert.equal(r.allLocalArtifactsMatch,false);assert.deepEqual(fs.readFileSync(target),original);assert.equal(fs.lstatSync(victim).isSymbolicLink(),true);
});
test("real CLI refuses hosted, enabled-execution and redirected Git environments",linux,t=>{
 const s=sandbox(t);
 for(const extra of [{NODE_ENV:"production"},{RENDER:"true"},{VERCEL:"1"},{USER_SIGNED_OPERATIONS_ENABLED:"true"},{WALLET_MIGRATION_EXECUTION_ENABLED:"true"},{GIT_DIR:path.join(s.root,".git")},{GIT_INDEX_FILE:path.join(s.root,".git","index")}])s.invalid(s.run(s.commit,s.dir,extra));
});
