"use strict";
const assert=require("node:assert/strict"),http=require("node:http"),mongoose=require("mongoose"),{execFileSync}=require("node:child_process"),{randomBytes}=require("node:crypto"),{performance}=require("node:perf_hooks");
const {createHealth,mongoPing,configuredRpcProbe,createIncidents}=require("../src/services/operationalMonitoring");
const docker=args=>execFileSync("docker",args,{encoding:"utf8",timeout:10000,maxBuffer:1024*1024,stdio:["ignore","pipe","pipe"]}).trim();
function identity(){
 const e=process.env,id=e.CHAINTRACE_RELIABILITY_CONTAINER;
 assert.equal(e.NODE_ENV,"test");assert.equal(e.CHAINTRACE_DISPOSABLE_FIXTURE,"1");assert(!e.RENDER&&!e.RENDER_SERVICE_ID&&!e.VERCEL&&!e.VERCEL_ENV&&!e.DOCKER_HOST&&!e.DOCKER_CONTEXT&&!e.MONGO_URI&&!e.MONGODB_URI&&!e.DATABASE_URL);
 assert.match(id||"",/^[a-f0-9]{64}$/);assert.match(e.CHAINTRACE_RELIABILITY_NONCE||"",/^[a-f0-9]{48}$/);assert.match(e.CHAINTRACE_EVIDENCE_COMMIT||"",/^[a-f0-9]{40}$/);assert.equal(execFileSync("git",["rev-parse","HEAD"],{encoding:"utf8",timeout:5000}).trim(),e.CHAINTRACE_EVIDENCE_COMMIT);assert.equal(docker(["context","show"]),"default");
 const [info]=JSON.parse(docker(["inspect",id]));assert.equal(info.Id,id);assert.equal(info.Config.Image,"mongo:7.0");assert.equal(info.Config.Labels["org.chaintrace.fixture"],e.CHAINTRACE_RELIABILITY_NONCE);assert.match(info.Name,/^\/chaintrace-migration-ci-\d+$/);assert(info.State.Running);assert.equal(info.HostConfig.Privileged,false);
 assert((info.Mounts||[]).length>0&&(info.Mounts||[]).every(m=>m.Type==="volume"&&["/data/db","/data/configdb"].includes(m.Destination)));
 assert.deepEqual(info.NetworkSettings.Ports["27017/tcp"],[{HostIp:"127.0.0.1",HostPort:"27027"}]);return {id,processId:docker(["exec",id,"mongosh","--quiet","--eval","db.hello().topologyVersion.processId.toHexString()"])};
}
async function main(){
 const fixture=identity(),conn=mongoose.createConnection("mongodb://127.0.0.1:27027/chaintrace_migration_test_reliability"+randomBytes(8).toString("hex")+"?directConnection=true&replicaSet=rs0",{autoCreate:false,autoIndex:false,serverSelectionTimeoutMS:1500});
 let paused=false,server,health,mode="ok",calls=0;
 try{
  await conn.asPromise();const h=await conn.db.admin().command({hello:1});assert.equal(h.topologyVersion.processId.toHexString(),fixture.processId);assert(h.isWritablePrimary&&h.setName==="rs0");assert.equal((await conn.db.listCollections().toArray()).length,0);
  server=http.createServer(async(req,res)=>{calls++;let raw="";for await(const c of req)raw+=c;assert.deepEqual(JSON.parse(raw),{jsonrpc:"2.0",id:1,method:"eth_chainId",params:[]});if(mode==="hang")return;if(mode==="outage"){res.statusCode=503;res.end("fixture failure");return;}if(mode==="redirect"){res.writeHead(302,{Location:"http://127.0.0.1:1/"});res.end();return;}if(mode==="oversize"){res.end("x".repeat(9000));return;}res.setHeader("content-type","application/json");res.end(JSON.stringify({jsonrpc:"2.0",id:1,result:mode==="wrong"?"0x1":"0x7a69"}));});
  await new Promise(r=>server.listen(0,"127.0.0.1",r));
  const rpc=configuredRpcProbe({...process.env,CHAINTRACE_RPC_HEALTH_ENABLED:"true",SEPOLIA_RPC_URL:"http://127.0.0.1:"+server.address().port+"/"}),events=[],inc=createIncidents(e=>events.push(e));
  health=createHealth({database:signal=>mongoPing(conn,signal),rpc,observe:inc.observe,timeoutMs:1500,ttlMs:0});
  const delay=ms=>new Promise(r=>setTimeout(r,ms)),sample=async()=>{const t=performance.now(),result=await health.check();assert(performance.now()-t<3500);await delay(20);return result;};
  assert.deepEqual(await sample(),{database:"healthy",rpc:"healthy"});
  mode="outage";assert.equal((await sample()).rpc,"unavailable");assert.equal((await sample()).rpc,"unavailable");assert.equal(events.filter(e=>e.event==="dependency_incident_open"&&e.dependency==="rpc").length,1);
  for(const m of ["wrong","redirect","oversize","hang"]){mode=m;assert.equal((await sample()).rpc,"unavailable");}
  mode="ok";assert.equal((await sample()).rpc,"healthy");assert.equal(events.filter(e=>e.event==="dependency_incident_resolved"&&e.dependency==="rpc").length,1);
  assert.equal(identity().processId,fixture.processId);docker(["pause",fixture.id]);paused=true;
  assert.equal((await sample()).database,"unavailable");assert.equal((await sample()).database,"unavailable");assert.equal(events.filter(e=>e.event==="dependency_incident_open"&&e.dependency==="database").length,1);
  docker(["unpause",fixture.id]);paused=false;let recovered=false;for(let i=0;i<8;i++){if((await sample()).database==="healthy"){recovered=true;break;}await delay(250);}assert(recovered);assert.equal(events.filter(e=>e.event==="dependency_incident_resolved"&&e.dependency==="database").length,1);
  assert.equal(identity().processId,fixture.processId);assert.equal((await conn.db.listCollections().toArray()).length,0);assert(events.every(e=>e.delivery==="local_log_only"));
  console.log("CHAINTRACE_RELIABILITY "+JSON.stringify({result:"PASS",commit:process.env.CHAINTRACE_EVIDENCE_COMMIT,fixtureOnly:true,mongoPauseRecovery:"PASS",rpcOutageRecovery:"PASS",rpcTimeout:"PASS",wrongChain:"PASS",redirect:"PASS",oversize:"PASS",localIncidentTransitions:events.length,rpcRequests:calls,productionDataModified:false,liveAlertsSent:false,productionExecutionAuthorized:false}));
 }finally{health?.stop();if(paused)docker(["unpause",fixture.id]);if(server){server.closeAllConnections();await new Promise(r=>server.close(r));}await conn.close();}
}
main().catch(e=>{console.error("Reliability fixture failed:",e.stack);process.exitCode=1;});
