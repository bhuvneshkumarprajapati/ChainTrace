const assert=require("node:assert/strict"),{snapshot,urls}=require("../src/services/deploymentObservation");
const commit="a".repeat(40),env={NODE_ENV:"test",CHAINTRACE_GITHUB_READ_TOKEN:"fixture-g",CHAINTRACE_RENDER_READ_TOKEN:"fixture-r",CHAINTRACE_VERCEL_READ_TOKEN:"fixture-v"};
const ts=new Date(Date.now()-10000).toISOString();
function mock(mode="ok"){return async(url,req)=>{
 assert.equal(req.method,"GET");assert.equal(req.redirect,"error");assert.equal(req.credentials,"omit");
 let data,token;
 if(url===urls.github){token="fixture-g";data={ref:"refs/heads/main",object:{type:"commit",sha:mode==="commit"?"b".repeat(40):commit}};}
 else if(url===urls.render){token="fixture-r";data=[{deploy:{id:"dep-test",status:mode==="render"?"build_in_progress":"live",commit:{id:commit},finishedAt:ts}}];}
 else if(url===urls.alias){token="fixture-v";data={alias:mode==="alias"?"other.vercel.app":"chain-trace-red.vercel.app",deploymentId:"dpl_fixture",updatedAt:Date.parse(ts)};}
 else{assert.equal(url,"https://api.vercel.com/v13/deployments/dpl_fixture?teamId=team_6eoaX6GYxrC6QyLY97j0BWNQ");token="fixture-v";data={id:"dpl_fixture",projectId:mode==="project"?"other":"prj_Aqr9b4GVxos5x7BOClVSAxDccsG9",target:"production",readyState:"READY",meta:{githubCommitSha:commit}};}
 assert.equal(req.headers.Authorization,"Bearer "+token);return new Response(JSON.stringify(data),{status:200,headers:{"content-type":"application/json"}});
};}
(async()=>{const s=await snapshot(commit,{env,transport:mock()});assert.equal(s.source,"SIMULATED");assert.equal(s.githubCommit,commit);assert.equal(s.vercelDeploymentId,"dpl_fixture");assert(!JSON.stringify(s).includes("fixture-g"));for(const mode of ["commit","render","alias","project"])await assert.rejects(snapshot(commit,{env,transport:mock(mode)}));await assert.rejects(snapshot(commit,{env:{...env,NODE_ENV:"production"},transport:mock()}));await assert.rejects(snapshot(commit,{env:{...env,CHAINTRACE_RENDER_READ_TOKEN:""},transport:mock()}));console.log("PASS: authenticated fixed GET deployment collector, exact commit/target checks and simulated provenance isolation");})().catch(e=>{console.error(e);process.exitCode=1;});
