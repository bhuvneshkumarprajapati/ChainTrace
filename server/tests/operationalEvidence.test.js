const assert=require("node:assert/strict");
const {observation,assemble,manifest,sha,CHECKS,REQUIRED,verifyBundle}=require("../src/services/operationalEvidence");
const {smoke,routes}=require("../src/services/productionSmoke");
const commit="a".repeat(40),now=Date.now();
const {raw,review,bundle,checks,bytes,attest}=require("./operationalFixture");
async function main(){
 const transport=async(url,options)=>{
  assert.equal(options.method,"GET");assert.equal(options.credentials,"omit");assert.equal(options.redirect,"error");assert(!options.headers.Authorization);
  const [id,,status,type]=routes.find(x=>x[1]===url);
  const body=type==="html"?'<title>chaintrace</title><div id="root"></div><script type="module"></script>':JSON.stringify(type==="health"?{success:true,database:"connected",message:"ChainTrace backend is healthy"}:type==="migration"?{success:false,migrationAuthorized:false,message:"Migration execution disabled outside isolated test mode"}:{success:false,enabled:false,message:"User-signed operations disabled outside isolated test mode"});
  return new Response(body,{status,headers:{"content-type":type==="html"?"text/html":"application/json"}});
 };
 const s=await smoke(commit,{transport,now});assert.equal(s.result,"PASS");assert.equal(s.source,"SIMULATED");
 const b=bytes(s);assert.throws(()=>assemble("smoke",b,review(b),{commit,now}));
 const bad=await smoke(commit,{transport:async()=>new Response("forbidden",{status:403}),now});assert.notEqual(bad.result,"PASS");
 await assert.rejects(smoke(commit,{transport:async()=>{throw Error("offline");},now,source:"LIVE_READ_ONLY_HTTP"}));
 const network=await smoke(commit,{transport:async()=>{throw Error("offline");},now});assert.equal(network.result,"BLOCKED");const n=bytes(network);assert.throws(()=>assemble("smoke",n,review(n,checks("smoke")),{commit,now}));
 const huge=await smoke(commit,{transport:async()=>new Response("x".repeat(262145),{status:200}),now});assert.notEqual(huge.result,"PASS");
 const incomplete=raw("browser",commit,now,{wrong_network:"NOT_RUN",registration:"NOT_RUN"});assert.throws(()=>assemble("browser",incomplete,review(incomplete,{wrong_network:"PASS",registration:"PASS"}),{commit,now}));
 const partial=raw("browser",commit,now,{wrong_network:"NOT_RUN"});assert.throws(()=>assemble("browser",partial,review(partial),{commit,now}));assert.equal(assemble("browser",partial,review(partial,{wrong_network:"PASS"}),{commit,now}).checks.wrong_network,"PASS");
 const failed=raw("browser",commit,now,{wrong_network:"FAIL"});assert.throws(()=>assemble("browser",failed,review(failed,{wrong_network:"PASS"}),{commit,now}));
 assert.throws(()=>assemble("browser",partial,{...review(partial),rawSha256:"0".repeat(64)},{commit,now}));
 const {artifacts,rawReports,reviews}=bundle(commit,now);verifyBundle(artifacts,rawReports,reviews,commit,now);
 assert.throws(()=>verifyBundle(artifacts,{...rawReports,browser:Buffer.from("{}")},reviews,commit,now));
 const forged={...reviews.smoke,deploymentBinding:{...reviews.smoke.deploymentBinding,after:{...reviews.smoke.deploymentBinding.after,renderCommit:"b".repeat(40)}}};assert.throws(()=>assemble("smoke",rawReports.smoke,forged,{commit,now}));
 assert.throws(()=>assemble("smoke",rawReports.smoke,review(rawReports.smoke),{commit,now}));
 const missingCutover={...artifacts};delete missingCutover.cutoverBrowser;assert.throws(()=>manifest(missingCutover,commit,now));
 const simulated=bytes(observation("cutoverBrowser",commit,checks("cutoverBrowser"),{source:"SIMULATED",now}));assert.throws(()=>assemble("cutoverBrowser",simulated,review(simulated),{commit,now}));
 const unclean=bytes({...JSON.parse(rawReports.cutoverBrowser),details:{...JSON.parse(rawReports.cutoverBrowser).details,cleanupCompleted:false}});assert.throws(()=>assemble("cutoverBrowser",unclean,review(unclean),{commit,now}));
 const missingIndex=bytes({...JSON.parse(rawReports.sepolia),details:{...JSON.parse(rawReports.sepolia).details,transactionIndex:undefined}});assert.throws(()=>assemble("sepolia",missingIndex,review(missingIndex),{commit,now}));
 const tampered={...reviews.smoke,deploymentBinding:{...reviews.smoke.deploymentBinding,after:{...reviews.smoke.deploymentBinding.after,githubResponseSha256:"e".repeat(64)}}};assert.throws(()=>assemble("smoke",rawReports.smoke,tampered,{commit,now}));
 const pin=process.env.CHAINTRACE_DEPLOYMENT_REVIEWER_SHA256;process.env.CHAINTRACE_DEPLOYMENT_REVIEWER_SHA256="0".repeat(64);assert.throws(()=>assemble("smoke",rawReports.smoke,reviews.smoke,{commit,now}));process.env.CHAINTRACE_DEPLOYMENT_REVIEWER_SHA256=pin;
 for(const patch of [{vercelAlias:"other.vercel.app"},{renderServiceId:"srv-other"},{vercelProjectId:"prj_other"},{renderLiveAt:new Date(now).toISOString()},{vercelAliasUpdatedAt:new Date(now-3500).toISOString()}])assert.throws(()=>assemble("smoke",rawReports.smoke,attest({...reviews.smoke,deploymentBinding:{...reviews.smoke.deploymentBinding,after:{...reviews.smoke.deploymentBinding.after,...patch}}}),{commit,now}));
 for(const [id,patch] of [["smoke",{health_200:{httpStatus:503}}],["smoke",{startedAt:new Date(now-2000).toISOString()}],["wallet",{approvalExpiresAt:new Date(now-1).toISOString()}],["wallet",{pendingOperations:1}],["wallet",{eligible:1}],["wallet",{approvalExpiresAt:undefined}]]){
  const original=JSON.parse(rawReports[id]);const changed=bytes({...original,details:{...original.details,...patch}});
  const modified={...reviews[id],rawSha256:sha(changed)};
  assert.throws(()=>assemble(id,changed,modified,{commit,now}));
 }
 // A raw machine observation must never self-approve the incident runbook.
 const rollback=JSON.parse(rawReports.rollback);
 assert.equal(rollback.result,"BLOCKED");
 assert.throws(()=>assemble("rollback",rawReports.rollback,review(rawReports.rollback),{commit,now}));
 for(const patch of [{cleanupCompleted:false},{restartRecovery:false},{rpcFailure:"TIMEOUT"},{checkpointNumber:0},{replacementBlockHash:rollback.details.originalBlockHash},{productionRecoveryCertified:true}]){
  const changed=bytes({...rollback,details:{...rollback.details,...patch}});
  assert.throws(()=>assemble("rollback",changed,review(changed,{incident_runbook:"PASS"}),{commit,now}));
 }
 for(const name of ["rpc_outage","reorg_halt","reservation_retention","stale_ownership"]){
  const changed=bytes({...rollback,checks:{...rollback.checks,[name]:"NOT_RUN"}});
  assert.throws(()=>assemble("rollback",changed,review(changed,{[name]:"PASS",incident_runbook:"PASS"}),{commit,now}));
 }
 const selfApproved=bytes({...rollback,checks:{...rollback.checks,incident_runbook:"PASS"},result:"PASS"});
 assert.throws(()=>assemble("rollback",selfApproved,review(selfApproved),{commit,now}));
 const {finalize}=require("../src/services/rollbackEvidence");
 const unfinished={...rollback,details:{...rollback.details,cleanupCompleted:false}};
 assert.equal(finalize(unfinished,commit).details.cleanupCompleted,true);
 assert.throws(()=>finalize(rollback,commit));
 assert.throws(()=>finalize(unfinished,"b".repeat(40)));
 const incompleteBackup=bytes({...JSON.parse(rawReports.backup),details:{...JSON.parse(rawReports.backup).details,cleanupCompleted:false}});
 assert.throws(()=>assemble("backup",incompleteBackup,review(incompleteBackup),{commit,now}));
 for(const patch of [{mode:"STACKED_PROSPECTIVE_MERGE"},{mode:"PROSPECTIVE_MERGE"},{jobCount:11},{gateCandidate:"b".repeat(40)},{gateResult:"FAIL"},{productionExecutionAuthorized:true},{runId:123}]){const ci=JSON.parse(rawReports.ci);const changed=bytes({...ci,details:{...ci.details,...patch}});assert.throws(()=>assemble("ci",changed,review(changed),{commit,now}));}
 const m=manifest(artifacts,commit,now);assert.equal(m.commit,commit);assert.equal(Date.parse(m.expiresAt),now-1000+7*86400000);
 assert.throws(()=>manifest(artifacts,"b".repeat(40),now));assert.throws(()=>manifest(artifacts,commit,now+8*86400000));
 console.log("PASS: mocked fixed GET-only smoke checks, strict disabled responses, bounded response, simulation and missing/failed observation refusal, evidence digest and manifest expiry");
}
main().catch(e=>{console.error(e);process.exitCode=1;});
