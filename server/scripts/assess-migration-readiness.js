const fs=require("node:fs");
const {assess}=require("../src/services/preproductionWalletReadiness");
try{
 if(process.argv.length!==3||process.env.NODE_ENV!=="test"||process.env.RENDER||process.env.VERCEL||process.env.RENDER_SERVICE_ID||process.env.VERCEL_ENV)throw Error("Offline assessment only");
 const fd=fs.openSync(process.argv[2],fs.constants.O_RDONLY|fs.constants.O_NOFOLLOW);
 try{const stat=fs.fstatSync(fd);if(!stat.isFile()||stat.size>10*1024*1024)throw Error("Invalid inventory file");
 const input=JSON.parse(fs.readFileSync(fd,"utf8"));
 if(input.scope!=="SYNTHETIC"&&process.env.CHAINTRACE_AUTHORIZED_OFFLINE_EXPORT!=="1")throw Error("Explicit separately approved export required");
 const result=assess(input);console.log(JSON.stringify(result));if(!result.allAccountsEligible)process.exitCode=1;
 }finally{fs.closeSync(fd);}
}catch{console.error("Offline assessment rejected; verify approved input and scope.");process.exitCode=2;}
