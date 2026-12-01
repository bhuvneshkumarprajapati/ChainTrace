// Raw disposable rollback evidence is deliberately BLOCKED pending human runbook review.
const HASH=/^0x[a-f0-9]{64}$/;
const keys=(o,k)=>o&&typeof o==="object"&&!Array.isArray(o)&&Object.keys(o).length===k.length&&k.every(x=>Object.hasOwn(o,x));
function validateRollback(raw,cleaned){
 const d=raw?.details,c=raw?.checks;
 if(raw?.schema!==1||raw.id!=="rollback"||raw.source!=="ACTUAL_DISPOSABLE_REHEARSAL"||raw.result!=="BLOCKED"||raw.productionExecutionAuthorized!==false||
 !keys(c,["stale_ownership","reservation_retention","reorg_halt","rpc_outage","incident_runbook"])||c.incident_runbook!=="NOT_RUN"||
 !["stale_ownership","reservation_retention","reorg_halt","rpc_outage"].every(k=>c[k]==="PASS")||
 !keys(d,["fixtureOnly","distinctMongoInstances","productionRecoveryCertified","chainId","restartRecovery","cleanupCompleted","rpcFailure","checkpointNumber","originalBlockHash","replacementBlockHash"])||
 d.fixtureOnly!==true||d.distinctMongoInstances!==true||d.productionRecoveryCertified!==false||d.chainId!==31337||d.restartRecovery!==true||d.cleanupCompleted!==cleaned||d.rpcFailure!=="ECONNREFUSED"||
 !Number.isSafeInteger(d.checkpointNumber)||d.checkpointNumber<1||![d.originalBlockHash,d.replacementBlockHash].every(h=>typeof h==="string"&&HASH.test(h)&&h!=="0x"+"0".repeat(64))||d.originalBlockHash===d.replacementBlockHash)throw Error("Incomplete disposable rollback evidence");
}
function finalize(raw,commit){
 if(typeof commit!=="string"||!/^[a-f0-9]{40}$/.test(commit)||raw?.commit!==commit)throw Error("Rollback commit mismatch");
 validateRollback(raw,false);
 return {...raw,details:{...raw.details,cleanupCompleted:true}};
}
module.exports={validateRollback,finalize};
