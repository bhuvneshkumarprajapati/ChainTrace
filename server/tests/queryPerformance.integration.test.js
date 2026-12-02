"use strict";
// Fixture-only index definitions and creation. Never imported by server startup.
const assert=require("node:assert/strict"),{execFileSync}=require("node:child_process"),{randomBytes}=require("node:crypto"),mongoose=require("mongoose");
const {pageList,parsePage,pageFilter,SORT}=require("../src/services/cursorPagination");
const {performance}=require("node:perf_hooks");
const {ObjectId}=mongoose.Types;
const plan=Object.freeze({
 products:[{createdAt:-1,_id:-1},{currentOwner:1},{manufacturer:1}],
 users:[{createdAt:-1,_id:-1},{role:1}],
 notifications:[{createdAt:-1,_id:-1},{user:1,createdAt:-1,_id:-1},{user:1,isRead:1}],
 auditlogs:[{createdAt:-1,_id:-1}],
 verifications:[{createdAt:-1,_id:-1},{product:1,createdAt:-1,_id:-1}],
 supplychainevents:[{product:1,timestamp:1,_id:1}]
});
const docker=args=>execFileSync("docker",args,{encoding:"utf8",timeout:10000,maxBuffer:1024*1024,stdio:["ignore","pipe","pipe"]}).trim();
function fixtureIdentity(){
 const e=process.env;
 assert.equal(e.NODE_ENV,"test");assert.equal(e.CHAINTRACE_DISPOSABLE_FIXTURE,"1");
 assert(!e.RENDER&&!e.RENDER_SERVICE_ID&&!e.VERCEL&&!e.VERCEL_ENV&&!e.DOCKER_HOST&&!e.DOCKER_CONTEXT);
 assert(!e.MONGO_URI&&!e.MONGODB_URI&&!e.DATABASE_URL);
 assert.match(e.CHAINTRACE_EVIDENCE_COMMIT||"",/^[a-f0-9]{40}$/);
 assert.equal(execFileSync("git",["rev-parse","HEAD"],{encoding:"utf8",timeout:5000}).trim(),e.CHAINTRACE_EVIDENCE_COMMIT);
 const id=e.CHAINTRACE_PERF_CONTAINER,nonce=e.CHAINTRACE_PERF_NONCE;
 assert.match(id||"",/^[a-f0-9]{64}$/);assert.match(nonce||"",/^[a-f0-9]{48}$/);
 assert.equal(docker(["context","show"]),"default");
 const [info]=JSON.parse(docker(["inspect",id]));
 assert.equal(info.Id,id);assert.equal(info.Config.Image,"mongo:7.0");assert.equal(info.Config.Labels["org.chaintrace.fixture"],nonce);
 assert.match(info.Name,/^\/chaintrace-migration-ci-\d+$/);assert(info.State.Running);assert.equal(info.HostConfig.Privileged,false);
 assert((info.Mounts||[]).length>0&&(info.Mounts||[]).every(m=>m.Type==="volume"&&["/data/db","/data/configdb"].includes(m.Destination)));
 assert.deepEqual(info.NetworkSettings.Ports["27017/tcp"],[{HostIp:"127.0.0.1",HostPort:"27027"}]);
 return {id,processId:docker(["exec",id,"mongosh","--quiet","--eval","db.hello().topologyVersion.processId.toHexString()"])};
}
const stages=(x,out=[])=>{if(x&&typeof x==="object"){if(typeof x.stage==="string")out.push(x.stage);for(const v of Object.values(x))stages(v,out);}return out;};
const ids=rows=>rows.map(x=>String(x._id));
async function main(){
 const fixture=fixtureIdentity(),dbName="chaintrace_migration_test_perf"+randomBytes(8).toString("hex");
 const uri="mongodb://127.0.0.1:27027/"+dbName+"?directConnection=true&replicaSet=rs0";
 const conn=mongoose.createConnection(uri,{autoCreate:false,autoIndex:false,serverSelectionTimeoutMS:3000});
 try{
  await conn.asPromise();const db=conn.db,hello=await db.admin().command({hello:1});
  assert.equal(db.databaseName,dbName);assert(hello.isWritablePrimary&&hello.setName==="rs0");
  assert.equal(hello.topologyVersion.processId.toHexString(),fixture.processId);assert.equal(fixtureIdentity().processId,fixture.processId);
  assert.equal((await db.listCollections().toArray()).length,0);
  const groups=Array.from({length:10},()=>new ObjectId()),scope=groups[3],n=3000;
  const rows=Array.from({length:n},(_,i)=>({_id:new ObjectId(),createdAt:new Date(1700000000000+Math.floor(i/40)*1000),timestamp:new Date(1700000000000+Math.floor(i/40)*1000),user:groups[i%10],product:groups[i%10],currentOwner:groups[i%10],manufacturer:groups[(i+1)%10],role:i%10===3?"SUPPLIER":"CUSTOMER",isRead:i%2===0}));
  const cases=[["products",{}],["users",{}],["notifications",{}],["notifications",{user:scope}],["auditlogs",{}],["verifications",{}],["verifications",{product:scope}]];
  for(const name of Object.keys(plan))await db.collection(name).insertMany(rows);
  const baselines=[];
  for(const [name,filter] of cases){
   const data=await db.collection(name).find(filter).sort(SORT).limit(51).toArray();
   const exp=await db.collection(name).find(filter).sort(SORT).limit(51).explain("executionStats");
   assert.equal(exp.executionStats.nReturned,51);assert(exp.executionStats.totalDocsExamined>=n);
   baselines.push({name,filter,ids:ids(data),docs:exp.executionStats.totalDocsExamined});
  }
  assert.equal(fixtureIdentity().processId,fixture.processId);
  for(const [name,keys] of Object.entries(plan))for(const key of keys)await db.collection(name).createIndex(key);
  const results=[];
  for(const [idx,c] of baselines.entries()){
   const coll=db.collection(c.name),key=c.name+":"+idx,Model=conn.model("Perf"+idx,new mongoose.Schema({createdAt:Date},{strict:false,autoCreate:false,autoIndex:false,collection:c.name}));
   const begin=performance.now(),first=await pageList(Model,{limit:"50"},key,c.filter);
   assert.deepEqual(ids(first.items),c.ids.slice(0,50));assert(first.page.hasMore);
   const next=await pageList(Model,{limit:"50",cursor:first.page.nextCursor},key,c.filter);
   const reference=await coll.find(c.filter).sort(SORT).limit(100).toArray();
   assert.deepEqual([...ids(first.items),...ids(next.items)],ids(reference));
   for(const cursor of [undefined,first.page.nextCursor]){
    const spec=parsePage(cursor?{limit:"50",cursor}:{limit:"50"},key);
    const exp=await coll.find(pageFilter(c.filter,spec.after)).sort(SORT).limit(51).explain("executionStats");
    const found=stages(exp.queryPlanner.winningPlan);
    assert(found.includes("IXSCAN"),JSON.stringify(found));assert(!found.includes("COLLSCAN")&&!found.includes("SORT"),JSON.stringify(found));
    assert(exp.executionStats.totalDocsExamined<=102,JSON.stringify({case:key,docs:exp.executionStats.totalDocsExamined}));
    assert(exp.executionStats.totalKeysExamined<=256,JSON.stringify({case:key,keys:exp.executionStats.totalKeysExamined}));
    results.push({case:key,page:cursor?"next":"first",baselineDocs:c.docs,docs:exp.executionStats.totalDocsExamined,keys:exp.executionStats.totalKeysExamined});
   }
   if(Object.keys(c.filter).length){
    let actual=ids(first.items),page=first.page;
    while(page.hasMore){const p=await pageList(Model,{limit:"50",cursor:page.nextCursor},key,c.filter);actual.push(...ids(p.items));page=p.page;assert(actual.length<=n);}
    assert.equal(actual.length,300);assert.equal(new Set(actual).size,300);assert.deepEqual(actual,ids(await coll.find(c.filter).sort(SORT).toArray()));
   }
   console.log("CHAINTRACE_QUERY_FIXTURE_CASE "+JSON.stringify({case:key,elapsedMs:Math.round(performance.now()-begin)}));
  }
  for(const [name,filter] of [["products",{currentOwner:scope}],["products",{manufacturer:scope}],["users",{role:"SUPPLIER"}],["notifications",{user:scope,isRead:false}]]){
   const e=await db.collection(name).find(filter).explain("executionStats");assert(stages(e.queryPlanner.winningPlan).includes("IXSCAN"));assert.equal(e.executionStats.nReturned,300);assert(e.executionStats.totalDocsExamined<=300);
  }
  const e=await db.collection("supplychainevents").find({product:scope}).sort({timestamp:1,_id:1}).limit(51).explain("executionStats");
  assert(stages(e.queryPlanner.winningPlan).includes("IXSCAN"));assert(!stages(e.queryPlanner.winningPlan).includes("SORT"));assert(e.executionStats.totalDocsExamined<=51);
  console.log("CHAINTRACE_DB_PERFORMANCE "+JSON.stringify({result:"PASS",commit:process.env.CHAINTRACE_EVIDENCE_COMMIT,fixtureOnly:true,documentsPerCollection:n,collections:Object.keys(plan).length,indexes:Object.values(plan).reduce((n,x)=>n+x.length,0),cases:results,productionIndexesCreated:false,productionExecutionAuthorized:false}));
 }finally{await conn.close();}
}
main().catch(e=>{console.error("Database performance fixture failed:",e.stack);process.exitCode=1;});
