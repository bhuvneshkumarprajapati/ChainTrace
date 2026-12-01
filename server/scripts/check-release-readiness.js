const fs=require("node:fs"),path=require("node:path");
const {validate,REQUIRED}=require("../src/services/activationReadiness");
const {verifyBundle,offline}=require("../src/services/operationalEvidence");
function read(p,limit){const fd=fs.openSync(p,fs.constants.O_RDONLY|fs.constants.O_NOFOLLOW);try{const s=fs.fstatSync(fd);if(!s.isFile()||s.size>limit)throw Error("Invalid local evidence file");return fs.readFileSync(fd);}finally{fs.closeSync(fd);}}
try{
 if(process.argv.length!==6||process.env.NODE_ENV!=="test"||process.env.RENDER||process.env.RENDER_SERVICE_ID||process.env.VERCEL||process.env.VERCEL_ENV)throw Error("Offline review only");
 const [dir,trustPath,expectedCommit,expectedTrustSha256]=process.argv.slice(2);
 const manifestBytes=read(path.join(dir,"manifest.json"),65536),signatures=JSON.parse(read(path.join(dir,"signatures.json"),16384)),trust=JSON.parse(read(trustPath,16384));
 const artifacts=Object.fromEntries(Object.keys(REQUIRED).map(id=>[id,read(path.join(dir,id+".json"),4*1024*1024)]));
 offline();const rawReports=Object.fromEntries(Object.keys(REQUIRED).map(id=>[id,read(path.join(dir,id+".raw.json"),4*1024*1024)])),reviews=Object.fromEntries(Object.keys(REQUIRED).map(id=>[id,JSON.parse(read(path.join(dir,id+".review.json"),65536))]));verifyBundle(artifacts,rawReports,reviews,expectedCommit);
 const result=validate({manifestBytes,artifacts,signatures,trust,expectedCommit,expectedTrustSha256});console.log(JSON.stringify(result));
 if(result.state!=="READY_FOR_SEPARATE_APPROVAL")process.exitCode=1;
}catch{console.log(JSON.stringify({state:"BLOCKED",reason:"MISSING_OR_INVALID_LOCAL_EVIDENCE",productionExecutionAuthorized:false}));process.exitCode=1;}
