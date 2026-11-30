const {assess}=require("../src/services/ethereumFinalityAdapter");
if(process.argv.length!==3){console.error("Supply an existing transaction hash only.");process.exitCode=2;}
else assess(process.argv[2]).then(r=>{console.log(JSON.stringify(r));if(r.status!=="FINALIZED")process.exitCode=1;}).catch(()=>{console.error("Read-only Sepolia verification halted; check reviewed configuration and provider agreement.");process.exitCode=1;});
