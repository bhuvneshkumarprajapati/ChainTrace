// Fixed public endpoints; no auth, cookies, caller-selected URL or write method.
const {observation,commitValid}=require("./operationalEvidence");
const backend="https://chaintrace-backend.onrender.com";
const routes=Object.freeze([
 ["frontend_200","https://chain-trace-red.vercel.app/",200,"html"],
 ["health_200",backend+"/api/health",200,"health"],
 ["migration_403",backend+"/api/users/wallet/migration/execution/active",403,"migration"],
 ["signed_capability_403",backend+"/api/signed-operations/capability",403,"signed"],
 ["signed_active_403",backend+"/api/signed-operations/active",403,"signed"]
].map(Object.freeze));
async function boundedBody(r){if(!r.body)throw Error("Missing response");const reader=r.body.getReader(),chunks=[];let n=0;try{for(;;){const {done,value}=await reader.read();if(done)break;n+=value.byteLength;if(n>256*1024)throw Error("Response limit");chunks.push(Buffer.from(value));}return Buffer.concat(chunks).toString("utf8");}finally{await reader.cancel().catch(()=>{});reader.releaseLock();}}
function valid(body,type,ct){
 if(type==="html")return /^text\/html(?:;|$)/i.test(ct)&&/<title>\s*chaintrace\s*<\/title>/i.test(body)&&/<div\s+id=["']root["']\s*>/i.test(body)&&/<script\b[^>]*type=["']module["']/i.test(body);
 if(!/^application\/json(?:;|$)/i.test(ct))return false;const j=JSON.parse(body);
 if(type==="health")return j.success===true&&j.database==="connected"&&j.message==="ChainTrace backend is healthy";
 if(type==="migration")return j.success===false&&j.migrationAuthorized===false&&j.message==="Migration execution disabled outside isolated test mode";
 return j.success===false&&j.enabled===false&&j.message==="User-signed operations disabled outside isolated test mode";
}
async function smoke(commit,{transport=fetch,now=Date.now(),source="SIMULATED"}={}){
 if(!commitValid(commit))throw Error("Invalid expected commit");
 const checks={},details={};const startedAt=new Date(now).toISOString();
 if(transport!==fetch&&source!=="SIMULATED")throw Error("Injected transport must be simulated");
 for(const [id,url,status,type] of routes){try{const r=await transport(url,{method:"GET",redirect:"error",credentials:"omit",cache:"no-store",headers:{Accept:type==="html"?"text/html":"application/json"},signal:AbortSignal.timeout(10000)});
 const body=await boundedBody(r);const pass=r.status===status&&!r.redirected&&(source==="SIMULATED"?!r.url||r.url===url:r.url===url)&&valid(body,type,r.headers.get("content-type")||"");
 checks[id]=pass?"PASS":"FAIL";details[id]={httpStatus:r.status};
 }catch{checks[id]="UNVERIFIED";details[id]={httpStatus:null};}}
 // HTTP bodies lack a runtime commit identity. Independently verify deployment metadata before review.
 return observation("smoke",commit,checks,{source,now,details:{...details,startedAt,finishedAt:new Date(Math.max(now,Date.now())).toISOString(),commitBinding:"EXTERNAL_DEPLOYMENT_REVIEW_REQUIRED"}});
}
module.exports={smoke,routes};
