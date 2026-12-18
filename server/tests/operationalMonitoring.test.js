"use strict";
const {test}=require("node:test"),assert=require("node:assert/strict"),http=require("node:http");
const {createMetrics,createIncidents,createProbe,createHealth,mongoPing,configuredRpcProbe,createShutdown}=require("../src/services/operationalMonitoring");
const wait=ms=>new Promise(r=>setTimeout(r,ms));
test("metrics use fixed categories, bounded buckets and no identifying fields",()=>{
 const m=createMetrics();for(let i=0;i<1000;i++)m.record({route:"private-"+i,requestId:"secret",status:503,completed:true,durationMs:300});
 m.record({route:"products",status:null,completed:false,durationMs:9000});m.record({route:"products",status:429,completed:true,durationMs:10});
 const s=m.snapshot();assert.equal(Object.keys(s.routes).length,11);assert.equal(s.routes.other.requests,1000);assert.equal(s.routes.other.serverErrors,1000);assert.equal(s.routes.products.aborted,1);assert.equal(s.routes.products.clientErrors,1);assert.equal(s.routes.products.latency.at(-1),1);assert(!JSON.stringify(s).includes("secret"));assert(!JSON.stringify(s).includes("private-"));s.routes.other.requests=0;assert.equal(m.snapshot().routes.other.requests,1000);
});
test("single flight and timeout retain outstanding slot; cached samples do not inflate incidents",async()=>{
 let now=0,calls=0,release;const events=[],inc=createIncidents(e=>events.push(e));
 const p=createProbe(()=>{calls++;return new Promise(r=>release=r);},{timeoutMs:20,ttlMs:10,clock:()=>now,observe:s=>inc.observe("rpc",s)});
 assert.deepEqual(await Promise.all(Array.from({length:20},()=>p.check())),Array(20).fill("unavailable"));assert.equal(calls,1);now=100;assert.equal(await p.check(),"unavailable");assert.equal(calls,1);release(false);await wait(0);
 const second=p.check();await wait(0);release(false);assert.equal(await second,"unavailable");await wait(0);assert.equal(events.length,1);assert.equal(events[0].event,"dependency_incident_open");
 now=200;const third=p.check();await wait(0);release(true);assert.equal(await third,"healthy");await wait(0);assert.equal(events[1].event,"dependency_incident_resolved");p.stop();assert.equal(await p.check(),"unavailable");
});
test("a stalled MongoDB ping is cancelled before the outer deadline and the next probe can run",async()=>{
 const events=[],incidents=createIncidents(e=>events.push(e));
 const signals=[];
 const conn={readyState:1,db:{command:async(command,{signal})=>{
  assert.deepEqual(command,{ping:1});
  signals.push(signal);
  if(signals.length>2)return {ok:1};
  return new Promise((_,reject)=>signal.addEventListener("abort",()=>reject(signal.reason),{once:true}));
 }}};
 const health=createHealth({database:signal=>mongoPing(conn,signal),observe:incidents.observe,ttlMs:0,timeoutMs:3000});
 try{
  for(let i=0;i<2;i++){
   assert.equal((await health.check()).database,"unavailable");
   assert.equal(signals.length,i+1);
   assert.equal(signals[i].reason.name,"TimeoutError");
   await wait(0);
  }
  assert.equal((await health.check()).database,"healthy");
  assert.deepEqual(events.map(e=>[e.dependency,e.event]),[
   ["database","dependency_incident_open"],["database","dependency_incident_resolved"]
  ]);
 }finally{health.stop();}
});
test("stopping health checks cancels the MongoDB command without reporting an incident",async()=>{
 const seen=[];
 let signal;
 const conn={readyState:1,db:{command:(_,options)=>{
  signal=options.signal;
  return new Promise((_,reject)=>signal.addEventListener("abort",()=>reject(signal.reason),{once:true}));
 }}};
 const health=createHealth({database:s=>mongoPing(conn,s),observe:(...args)=>seen.push(args)});
 const pending=health.check();
 await wait(0);
 assert.equal(signal.aborted,false);
 health.stop();
 assert.equal(signal.aborted,true);
 assert.equal((await pending).database,"unavailable");
 assert.deepEqual(seen,[]);
});
test("RPC disabled by default and fails closed on non-loopback fixture configuration",async()=>{
 assert.equal(configuredRpcProbe({}),null);
 const bad=configuredRpcProbe({NODE_ENV:"test",CHAINTRACE_DISPOSABLE_FIXTURE:"1",CHAINTRACE_RPC_HEALTH_ENABLED:"true",SEPOLIA_RPC_URL:"https://example.invalid"});assert.equal(await bad(),false);
 assert.deepEqual(await createHealth({database:async()=>true}).check(),{database:"healthy",rpc:"disabled"});
});
test("graceful shutdown drains actual HTTP before disconnect, duplicate signals coalesce",async()=>{
 let entered,release;const ready=new Promise(r=>entered=r),hold=new Promise(r=>release=r),order=[];
 const server=http.createServer(async(req,res)=>{entered();await hold;res.end("done");});
 await new Promise(r=>server.listen(0,"127.0.0.1",r));
 const request=fetch("http://127.0.0.1:"+server.address().port);await ready;
 const stop=createShutdown({server,disconnect:async()=>order.push("db"),onDrain:()=>order.push("drain"),emit:e=>order.push(e.event),exit:c=>order.push(c),deadlineMs:1000});
 const first=stop();assert.equal(first,stop());await wait(10);assert(!order.includes("db"));release();assert.equal(await (await request).text(),"done");await first;assert.deepEqual(order,["shutdown_started","drain","db","shutdown_complete",0]);
});
test("forced deadline exits nonzero and never reports successful drain",async()=>{
 let code,disconnected=false,forced=false;const events=[];
 const stop=createShutdown({server:{close(){},closeAllConnections(){forced=true;}},disconnect:async()=>{disconnected=true;},emit:e=>events.push(e.event),exit:c=>{code=c;},deadlineMs:20});
 void stop();await wait(60);assert.equal(code,1);assert(forced);assert(!disconnected);assert.deepEqual(events,["shutdown_started","shutdown_deadline"]);
});
