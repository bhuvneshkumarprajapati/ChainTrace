"use strict";
const {performance}=require("node:perf_hooks");
const routes=["root","auth","users","products","verification","supply-chain","audit-logs","notifications","signed-operations","health","other"];
const bounds=[25,100,250,1000,5000];
const inc=n=>Math.min(Number.MAX_SAFE_INTEGER,n+1);
function createMetrics(){
 const groups=Object.fromEntries(routes.map(r=>[r,{requests:0,serverErrors:0,clientErrors:0,aborted:0,latency:Array(bounds.length+1).fill(0)}]));
 return {record(e){
  if(!e||!Number.isFinite(e.durationMs)||e.durationMs<0)return;
  const r=groups[routes.includes(e.route)?e.route:"other"];r.requests=inc(r.requests);
  if(!e.completed)r.aborted=inc(r.aborted);
  else if(Number.isInteger(e.status)&&e.status>=500&&e.status<=599)r.serverErrors=inc(r.serverErrors);
  else if(Number.isInteger(e.status)&&e.status>=400&&e.status<=499)r.clientErrors=inc(r.clientErrors);
  const i=bounds.findIndex(b=>e.durationMs<=b),j=i<0?bounds.length:i;r.latency[j]=inc(r.latency[j]);
 },snapshot:()=>({latencyBoundsMs:[...bounds],routes:JSON.parse(JSON.stringify(groups))})};
}
function createIncidents(emit=()=>{},threshold=2){
 const states={database:{failures:0,open:false},rpc:{failures:0,open:false}};
 return {observe(name,status){
  if(!Object.hasOwn(states,name)||!["healthy","unavailable"].includes(status))return;
  const s=states[name];let event;
  if(status==="unavailable"){s.failures=Math.min(threshold,s.failures+1);if(s.failures>=threshold&&!s.open){s.open=true;event="dependency_incident_open";}}
  else{s.failures=0;if(s.open){s.open=false;event="dependency_incident_resolved";}}
  if(event)try{emit({event,dependency:name,delivery:"local_log_only"});}catch{}
 }};
}
// Single flight, including non-cancellable underlying work. A deadline publishes
// failure but does not start another probe until the original operation settles.
function createProbe(run,{timeoutMs=1500,ttlMs=10000,clock=()=>performance.now(),observe=()=>{}}={}){
 if(!run)return {check:async()=>"disabled",stop(){}};
 let flight=null,cached=null,expires=0,stopped=false,controller=null,publicResult=null;
 function check(){
  if(stopped)return Promise.resolve("unavailable");
  if(flight)return publicResult;
  if(cached!==null&&clock()<expires)return Promise.resolve(cached);
  controller=new AbortController();
  let timer;
  const operation=Promise.resolve().then(()=>run(controller.signal)).then(v=>v===true?"healthy":"unavailable",()=>"unavailable");
  publicResult=Promise.race([operation,new Promise(resolve=>{timer=setTimeout(()=>{controller.abort();resolve("unavailable");},timeoutMs);})]).then(status=>{
   clearTimeout(timer);if(stopped)return "unavailable";cached=status;expires=clock()+ttlMs;try{observe(status);}catch{}return status;
  });
  flight=Promise.all([operation,publicResult]).finally(()=>{flight=null;controller=null;});
  return publicResult;
 }
 return {check,stop(){stopped=true;controller?.abort();}};
}
function createHealth({database,rpc,observe=()=>{},timeoutMs=1500,ttlMs=10000,clock}){
 const db=createProbe(database,{timeoutMs,ttlMs,clock,observe:s=>observe("database",s)});
 const chain=createProbe(rpc,{timeoutMs,ttlMs,clock,observe:s=>observe("rpc",s)});
 return {async check(){const [database,rpc]=await Promise.all([db.check(),chain.check()]);return {database,rpc};},stop(){db.stop();chain.stop();}};
}
async function mongoPing(connection,probeSignal){
 if(connection.readyState!==1||!connection.db)return false;
 // Driver 7.9 ignores timeoutMS. Cancel the command itself so a stalled
 // ping releases the single-flight slot before the next health check.
 const deadline=AbortSignal.timeout(1000);
 const signal=probeSignal?AbortSignal.any([probeSignal,deadline]):deadline;
 signal.throwIfAborted();
 const result=await connection.db.command({ping:1},{signal});
 return result?.ok===1&&connection.readyState===1;
}
async function readLimited(response){
 if(!response.body)throw Error("missing response");
 const reader=response.body.getReader(),parts=[];let bytes=0;
 try{for(;;){const {done,value}=await reader.read();if(done)break;bytes+=value.byteLength;if(bytes>8192)throw Error("response too large");parts.push(Buffer.from(value));}
 return JSON.parse(Buffer.concat(parts).toString("utf8"));
 }finally{void reader.cancel().catch(()=>{});reader.releaseLock();}
}
function configuredRpcProbe(env=process.env){
 if(env.CHAINTRACE_RPC_HEALTH_ENABLED!=="true")return null;
 let url;try{url=new URL(env.SEPOLIA_RPC_URL||env.BLOCKCHAIN_RPC_URL);}catch{return async()=>false;}
 const fixture=env.NODE_ENV==="test"&&env.CHAINTRACE_DISPOSABLE_FIXTURE==="1"&&!env.RENDER&&!env.RENDER_SERVICE_ID&&!env.VERCEL&&!env.VERCEL_ENV;
 const local=url.protocol==="http:"&&url.hostname==="127.0.0.1"&&url.port;
 // No caller URL, redirects, credentials in URL authority, or signing methods.
 if(url.username||url.password||url.hash||(fixture?!local:url.protocol!=="https:"))return async()=>false;
 const expected=fixture?"0x7a69":"0xaa36a7";
 return async signal=>{
  const response=await fetch(url,{method:"POST",redirect:"error",credentials:"omit",cache:"no-store",headers:{"content-type":"application/json",accept:"application/json"},body:JSON.stringify({jsonrpc:"2.0",id:1,method:"eth_chainId",params:[]}),signal});
  if(!response.ok){void response.body?.cancel().catch(()=>{});return false;}
  const j=await readLimited(response);return j?.jsonrpc==="2.0"&&j.id===1&&!Object.hasOwn(j,"error")&&j.result===expected;
 };
}
function createShutdown({server,disconnect,onDrain=()=>{},emit=()=>{},exit,deadlineMs=10000}){
 let pending,finished=false;
 const log=event=>{try{emit({event});}catch{}};
 const done=code=>{if(finished)return;finished=true;clearTimeout(timer);clearInterval(idleSweep);exit(code);};
 let timer,idleSweep;
 return function shutdown(){
  if(pending)return pending;
  pending=Promise.resolve().then(async()=>{
   log("shutdown_started");timer=setTimeout(()=>{log("shutdown_deadline");try{server.closeAllConnections();}finally{done(1);}},deadlineMs);
   try{onDrain();await new Promise((resolve,reject)=>{server.close(error=>error?reject(error):resolve());server.closeIdleConnections?.();
    // An in-flight keepalive socket can become idle only after close() starts.
    // Reap newly idle connections without destroying active requests.
    idleSweep=setInterval(()=>server.closeIdleConnections?.(),25);
   });clearInterval(idleSweep);
    if(finished)return;await disconnect();if(finished)return;log("shutdown_complete");done(0);
   }catch{log("shutdown_failed");done(1);}
  });
  return pending;
 };
}
module.exports={createMetrics,createIncidents,createProbe,createHealth,mongoPing,configuredRpcProbe,createShutdown};
