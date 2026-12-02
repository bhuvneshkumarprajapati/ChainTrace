// CI only. Does not authorize production execution or deploy anything.
"use strict";
const fs=require("node:fs"), {execFileSync}=require("node:child_process");
const REQUIRED=Object.freeze(["backend-tests","frontend-build","blockchain-tests","migration-integration","signed-operations-integration","security-hardening-integration","staging-rehearsal","preproduction-validation","pilot-integration","docker-build","image-security-scan"]);
const SHA=/^[a-f0-9]{40}$/;
function requireCondition(ok,message){if(!ok)throw Error(message);}
function validSha(value){return typeof value==="string"&&SHA.test(value)&&!/^0+$/.test(value);}
function git(args,cwd=process.cwd()){
 return execFileSync("git",args,{cwd,encoding:"utf8",timeout:10000,maxBuffer:1024*1024}).trim();
}
function candidate(env,event,actual,parents){
 requireCondition(validSha(env.GITHUB_SHA)&&actual===env.GITHUB_SHA,"Checkout SHA does not match workflow candidate");
 requireCondition(event&&typeof event==="object","Missing event payload");
 if(env.GITHUB_EVENT_NAME==="pull_request"){
  const p=event.pull_request,n=event.number;
  requireCondition(Number.isSafeInteger(n)&&n>0&&env.GITHUB_REF==="refs/pull/"+n+"/merge","Not a prospective PR merge ref");
  const stacked=(p?.base?.ref==="feat/required-ci-merge-gate"&&p.base.sha==="46c48831d50f3a04d2d01549988b61d53367e5ce")||(p?.base?.ref==="feat/operational-api-hardening"&&p.base.sha==="03e88b6ff9fafd512e65c89e8f2cda0810f7d458")||(p?.base?.ref==="feat/api-authorization-event-integrity"&&p.base.sha==="63bc6e847a7169ee2526872a18ce95b25219a6fa")||(p?.base?.ref==="feat/database-cursor-pagination"&&p.base.sha==="fa4457c77f0d6784e5adb7cea33848aeaff4bb59")||(p?.base?.ref==="feat/operational-monitoring-reliability"&&p.base.sha==="fac9798d44e2d63d984805401b58c83a24f2c762")||(p?.base?.ref==="feat/final-isolated-recovery-certification"&&p.base.sha==="f461cc38c0d69a36edee5da1c0864429a1687e36");
  requireCondition(p&&(p.base?.ref==="main"||stacked)&&validSha(p.base.sha)&&validSha(p.head?.sha)&&p.base.sha!==p.head.sha,"Invalid PR base/head identity");
  requireCondition(parents.length===2&&parents[0]===p.base.sha&&parents[1]===p.head.sha,"Candidate parents do not match event base/head");
  requireCondition(actual!==p.base.sha&&actual!==p.head.sha,"Not a merge candidate");
  return {mode:stacked?"STACKED_PROSPECTIVE_MERGE":"PROSPECTIVE_MERGE",sha:actual,base:p.base.sha,head:p.head.sha};
 }
 if(env.GITHUB_EVENT_NAME==="push"){
  requireCondition(env.GITHUB_REF==="refs/heads/main"&&event.ref===env.GITHUB_REF&&event.after===actual&&event.deleted===false,"Not an exact main push");
  return {mode:"MAIN_PUSH",sha:actual};
 }
 throw Error("Unsupported CI event");
}
function readCheckout(env=process.env,cwd=process.cwd()){
 requireCondition(env.GITHUB_EVENT_PATH,"Missing GitHub event path");
 const actual=git(["rev-parse","HEAD"],cwd);
 const raw=git(["cat-file","-p",actual],cwd);
 const header=raw.split("\n\n",1)[0];
 const parents=header.split("\n").filter(l=>l.startsWith("parent ")).map(l=>l.slice(7));
 const event=JSON.parse(fs.readFileSync(env.GITHUB_EVENT_PATH,"utf8"));
 return candidate(env,event,actual,parents);
}
function aggregate(needs,sha){
 requireCondition(validSha(sha),"Invalid expected candidate SHA");
 requireCondition(needs&&typeof needs==="object"&&!Array.isArray(needs),"Missing job results");
 const keys=Object.keys(needs);
 requireCondition(keys.length===REQUIRED.length&&REQUIRED.every(k=>Object.hasOwn(needs,k)),"Mandatory job set mismatch");
 const blockers=REQUIRED.filter(k=>needs[k]?.result!=="success"||needs[k]?.outputs?.tested_sha!==sha);
 requireCondition(blockers.length===0,"Mandatory jobs unsuccessful or candidate mismatch: "+blockers.join(", "));
 return {result:"PASS",candidate:sha,requiredJobs:REQUIRED.length,productionExecutionAuthorized:false};
}
function main(){
 const mode=process.argv[2];
 requireCondition(process.argv.length===3&&["checkout","aggregate"].includes(mode),"Invalid CI gate command");
 const identity=readCheckout();
 if(mode==="checkout"){
  requireCondition(process.env.GITHUB_OUTPUT,"Missing GitHub output path");
  fs.appendFileSync(process.env.GITHUB_OUTPUT,"tested_sha="+identity.sha+"\n");
  console.log("CHAINTRACE_CI_CHECKOUT "+JSON.stringify(identity));
 }else{
  const result=aggregate(JSON.parse(process.env.CHAINTRACE_CI_NEEDS||"null"),identity.sha);
  console.log("CHAINTRACE_REQUIRED_CI_GATE "+JSON.stringify(result));
 }
}
if(require.main===module){try{main();}catch(e){console.error("CHAINTRACE_REQUIRED_CI_GATE_BLOCKED "+e.message);process.exitCode=1;}}
module.exports={REQUIRED,candidate,readCheckout,aggregate};
