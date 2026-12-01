// Standalone read-only collector. Credentials never enter smoke requests or output.
const {sha,commitValid,offline}=require("./operationalEvidence");
const service="srv-dbeftqom7kps73dp36f0",project="prj_Aqr9b4GVxos5x7BOClVSAxDccsG9",team="team_6eoaX6GYxrC6QyLY97j0BWNQ",alias="chain-trace-red.vercel.app";
const urls=Object.freeze({github:"https://api.github.com/repos/bhuvneshkumarprajapati/ChainTrace/git/ref/heads/main",render:"https://api.render.com/v1/services/"+service+"/deploys?limit=20",alias:"https://api.vercel.com/v4/aliases/"+alias+"?teamId="+team});
const iso=v=>{if(typeof v!=="string"&&typeof v!=="number")throw Error("Missing provider timestamp");return new Date(v).toISOString();};
async function snapshot(commit,{transport=fetch,env=process.env}={}){
 offline(env);if(!commitValid(commit))throw Error("Exact commit required");
 const start=Date.now();
 async function get(url,token){
  if(typeof token!=="string"||token.length<1||/[\s\x00-\x1f]/.test(token))throw Error("Read-only API credential required");
  const response=await transport(url,{method:"GET",redirect:"error",credentials:"omit",cache:"no-store",headers:{Accept:"application/json",Authorization:"Bearer "+token},signal:AbortSignal.timeout(10000)});
  if(!response.ok||response.redirected||(transport===fetch&&response.url!==url)||!/^application\/json(?:;|$)/i.test(response.headers.get("content-type")||"")||!response.body)throw Error("Provider metadata unavailable");
  const reader=response.body.getReader(),chunks=[];let total=0;
  try{for(;;){const {done,value}=await reader.read();if(done)break;total+=value.byteLength;if(total>2*1024*1024)throw Error("Metadata too large");chunks.push(Buffer.from(value));}}finally{await reader.cancel().catch(()=>{});reader.releaseLock();}
  const bytes=Buffer.concat(chunks);return {data:JSON.parse(bytes),digest:sha(bytes)};
 }
 const [g,r,a]=await Promise.all([get(urls.github,env.CHAINTRACE_GITHUB_READ_TOKEN),get(urls.render,env.CHAINTRACE_RENDER_READ_TOKEN),get(urls.alias,env.CHAINTRACE_VERCEL_READ_TOKEN)]);
 if(g.data.ref!=="refs/heads/main"||g.data.object?.sha!==commit||g.data.object?.type!=="commit")throw Error("GitHub main mismatch");
 if(!Array.isArray(r.data)||!r.data.length)throw Error("Missing deployment history");
 const deployments=r.data.map(x=>x.deploy);const live=deployments.filter(x=>x?.status==="live");
 if(live.length!==1||deployments[0]!==live[0]||live[0].commit?.id!==commit||!/^dep-[a-z0-9]+$/.test(live[0].id))throw Error("Render latest live deployment mismatch");
 const id=a.data.deploymentId;if(a.data.alias!==alias||!/^dpl_[A-Za-z0-9]+$/.test(id||""))throw Error("Vercel alias mismatch");
 const v=await get("https://api.vercel.com/v13/deployments/"+id+"?teamId="+team,env.CHAINTRACE_VERCEL_READ_TOKEN);
 if(v.data.id!==id||v.data.projectId!==project||v.data.target!=="production"||v.data.readyState!=="READY"||v.data.meta?.githubCommitSha!==commit)throw Error("Vercel production identity mismatch");
 const observedAt=new Date().toISOString(),renderLiveAt=iso(live[0].finishedAt),vercelAliasUpdatedAt=iso(a.data.updatedAt);
 if(Date.now()-start>60000||Date.parse(renderLiveAt)>start||Date.parse(vercelAliasUpdatedAt)>start)throw Error("Deployment changed during observation");
 return {observedAt,githubCommit:commit,renderCommit:commit,renderDeployId:live[0].id,renderStatus:"live",vercelCommit:commit,vercelDeploymentId:id,vercelAliasDeploymentId:id,vercelState:"READY",renderServiceId:service,vercelProjectId:project,vercelAlias:alias,renderLiveAt,vercelAliasUpdatedAt,source:transport===fetch?"AUTHENTICATED_PROVIDER_GET":"SIMULATED",githubResponseSha256:g.digest,renderResponseSha256:r.digest,vercelAliasResponseSha256:a.digest,vercelDeploymentResponseSha256:v.digest};
}
module.exports={snapshot,urls};
