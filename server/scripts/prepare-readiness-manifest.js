const path=require("node:path");
const {offline,manifest,REQUIRED}=require("../src/services/operationalEvidence");
const {read,write}=require("./evidence-files");
try{offline();if(process.argv.length!==4)throw Error("Usage");const [dir,commit]=process.argv.slice(2);const artifacts=Object.fromEntries(Object.keys(REQUIRED).map(id=>[id,read(path.join(dir,id+".json"))]));write(path.join(dir,"manifest.json"),manifest(artifacts,commit));console.log("Unsigned manifest created; separate independent signatures required.");}catch{console.error("Manifest preparation blocked.");process.exitCode=1;}
