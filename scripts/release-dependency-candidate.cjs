// Candidate only. No --force, no lifecycle scripts, no changes to source or deployed services.
const fs=require("node:fs"),os=require("node:os"),path=require("node:path"),{spawnSync}=require("node:child_process");
const source=path.resolve(process.argv[2]||"."),tmp=fs.mkdtempSync(path.join(os.tmpdir(),"chaintrace-deps-"));
const audit=path.resolve(__dirname,"release-dependency-audit.cjs");
try{
 for(const name of ["package.json","package-lock.json"])fs.copyFileSync(path.join(source,name),path.join(tmp,name));
 const result=spawnSync("npm",["audit","fix","--package-lock-only","--ignore-scripts","--no-fund","--json"],{cwd:tmp,encoding:"utf8",timeout:120000,maxBuffer:16*1024*1024});
 if(result.error||![0,1].includes(result.status))throw Error("Candidate resolution failed");
 const before=JSON.parse(fs.readFileSync(path.join(source,"package.json"))),after=JSON.parse(fs.readFileSync(path.join(tmp,"package.json")));
 if(JSON.stringify(before)!==JSON.stringify(after))console.log("CANDIDATE_MANIFEST "+JSON.stringify(after));
 const check=spawnSync(process.execPath,[audit,tmp,path.join(source,"package-lock.json")],{stdio:"inherit",timeout:200000});
 if(check.status!==0)throw Error("Candidate audit failed");
}finally{fs.rmSync(tmp,{recursive:true,force:true});}
