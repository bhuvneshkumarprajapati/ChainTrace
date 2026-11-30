const mongoose=require("mongoose");
const {setTimeout:delay}=require("node:timers/promises");
const policy=require("../services/hardeningPolicy");
const {runBatch}=require("../services/reconciliationService");
// Explicit standalone fixture command only; never imported or started by server.js.
async function main(){
 const c=policy.localConfig();
 await mongoose.connect(process.env.MONGO_URI,{autoCreate:false,autoIndex:false});
 try{
  policy.connected();
  const hello=await mongoose.connection.db.admin().command({hello:1});
  if(hello.setName!==c.replicaSet||hello.isWritablePrimary!==true)throw Error("Fixture primary required");
  const abort=new AbortController();
  process.once("SIGTERM",()=>abort.abort());process.once("SIGINT",()=>abort.abort());
  do{
   const result=await runBatch();console.log(JSON.stringify(result));
   if(result.state!=="ACTIVE"||process.argv.includes("--once")||abort.signal.aborted)break;
   try{await delay(5000,undefined,{signal:abort.signal});}catch(e){if(e.name!=="AbortError")throw e;}
  }while(!abort.signal.aborted);
 }finally{await mongoose.disconnect();}
}
if(require.main===module)main().catch(()=>{console.error("Reconciliation halted; review fixture evidence.");process.exitCode=1;});
