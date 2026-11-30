const {offline,assemble,REQUIRED}=require("../src/services/operationalEvidence");
const {read,json,write}=require("./evidence-files");
try{offline();const [id,commit,raw,review,out]=process.argv.slice(2);if(process.argv.length!==7||!Object.hasOwn(REQUIRED,id))throw Error("Usage");write(out,assemble(id,read(raw),json(review,65536),{commit}));console.log("Unsigned reviewed artifact prepared; independent signatures still required.");}catch{console.error("Evidence collection blocked.");process.exitCode=1;}
