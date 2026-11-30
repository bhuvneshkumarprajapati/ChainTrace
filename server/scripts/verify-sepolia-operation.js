const fs=require("node:fs");
const {assess}=require("../src/services/ethereumFinalityAdapter");
async function main(){
 if(process.argv.length!==3)throw Error("Provide reviewed historical operation JSON");
 const fd=fs.openSync(process.argv[2],fs.constants.O_RDONLY|fs.constants.O_NOFOLLOW);
 let input;try{const stat=fs.fstatSync(fd);if(!stat.isFile()||stat.size>65536)throw Error("Invalid operation file");input=JSON.parse(fs.readFileSync(fd,"utf8"));}finally{fs.closeSync(fd);}
 if(!input||Object.keys(input).sort().join(",")!=="hash,operation")throw Error("Invalid operation file");
 const result=await assess(input.hash,{operation:input.operation});
 if(result.status!=="FINALIZED"||!result.eventVerified)throw Error("Unverified operation");
 console.log(JSON.stringify({evidenceKind:"LIVE_RPC_OPERATOR_REVIEW_REQUIRED",...result}));
}
main().catch(()=>{console.error("Read-only historical operation verification halted.");process.exitCode=1;});
