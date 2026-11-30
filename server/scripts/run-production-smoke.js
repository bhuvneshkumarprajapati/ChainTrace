const {offline}=require("../src/services/operationalEvidence");
const {smoke}=require("../src/services/productionSmoke");
const {write}=require("./evidence-files");
(async()=>{offline();if(process.argv.length!==4)throw Error("Usage");const report=await smoke(process.argv[2],{source:"LIVE_READ_ONLY_HTTP"});write(process.argv[3],report);console.log(JSON.stringify({result:report.result,checks:report.checks,productionExecutionAuthorized:false}));if(report.result!=="PASS")process.exitCode=1;})().catch(()=>{console.error("Smoke verification blocked.");process.exitCode=1;});
