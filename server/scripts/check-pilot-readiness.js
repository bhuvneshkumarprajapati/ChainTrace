const path=require("node:path");
const {offline,REQUIRED}=require("../src/services/operationalEvidence");
const {evaluate}=require("../src/services/pilotReadinessPolicy");
const {read,json}=require("./evidence-files");
try{
 offline();if(process.argv.length!==8)throw Error("Usage");const [dir,trustPath,commit,trustPin,ownerPath,ownerPin]=process.argv.slice(2);
 const readiness={manifestBytes:read(path.join(dir,"manifest.json"),65536),artifacts:Object.fromEntries(Object.keys(REQUIRED).map(id=>[id,read(path.join(dir,id+".json"))])),signatures:json(path.join(dir,"signatures.json"),16384),trust:json(trustPath,16384),expectedCommit:commit,expectedTrustSha256:trustPin};
 const rawReports=Object.fromEntries(Object.keys(REQUIRED).map(id=>[id,read(path.join(dir,id+".raw.json"))])),reviews=Object.fromEntries(Object.keys(REQUIRED).map(id=>[id,json(path.join(dir,id+".review.json"),65536)]));
 const r=evaluate({readiness,rawReports,reviews,cohortBytes:read(path.join(dir,"cohort.json"),65536),productScopeBytes:read(path.join(dir,"product-scope.json"),65536),proposalBytes:read(path.join(dir,"pilot.json"),65536),proposalSignatures:json(path.join(dir,"pilot-signatures.json"),16384),ownerPublicKey:read(ownerPath,16384).toString("utf8"),expectedOwnerFingerprint:ownerPin});console.log(JSON.stringify(r));if(r.state!=="PILOT_PLAN_REVIEWED_ONLY")process.exitCode=1;
}catch{console.log(JSON.stringify({state:"BLOCKED",reason:"MISSING_OR_INVALID_LOCAL_EVIDENCE",productionExecutionAuthorized:false}));process.exitCode=1;}
