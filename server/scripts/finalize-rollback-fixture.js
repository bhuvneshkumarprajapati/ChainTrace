// Invoked by the disposable runner ONLY after successful verified resource cleanup.
const {read}=require("./evidence-files");
const {offline,commitValid,CHECKS,exact}=require("../src/services/operationalEvidence");
const {finalize}=require("../src/services/rollbackEvidence");
try{
 offline();if(process.argv.length!==5)throw Error("Usage");
 const [commit,backupPath,rollbackPath]=process.argv.slice(2);
 const backup=JSON.parse(read(backupPath).toString("utf8")),rollback=JSON.parse(read(rollbackPath).toString("utf8"));
 if(!commitValid(commit)||backup.commit!==commit||backup.schema!==1||backup.id!=="backup"||backup.source!=="ACTUAL_DISPOSABLE_RESTORE"||backup.result!=="PASS"||backup.productionExecutionAuthorized!==false||
 !exact(backup.checks,CHECKS.backup)||!Object.values(backup.checks).every(x=>x==="PASS")||backup.details?.fixtureOnly!==true||backup.details?.distinctMongoInstances!==true||backup.details?.productionRecoveryCertified!==false||backup.details?.cleanupCompleted!==false)throw Error("Incomplete backup report");
 const result=finalize(rollback,commit);
 console.log("CHAINTRACE_OBSERVATION "+JSON.stringify({...backup,details:{...backup.details,cleanupCompleted:true}}));
 console.log("CHAINTRACE_OBSERVATION "+JSON.stringify(result));
}catch{console.error("ROLLBACK_REPORT_FINALIZATION_FAILED");process.exitCode=1;}
