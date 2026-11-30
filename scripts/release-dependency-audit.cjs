// Diagnostic only, no deployment or source changes. Run against exact committed lockfiles.
const {spawnSync}=require("node:child_process");
const fs=require("node:fs"),path=require("node:path"),crypto=require("node:crypto");
const cwd=path.resolve(process.argv[2]||".");
const lock=fs.readFileSync(path.join(cwd,"package-lock.json"));
const digest=crypto.createHash("sha256").update(lock).digest("hex");
const pkg=JSON.parse(lock);
if(process.argv[3]){
 const old=JSON.parse(fs.readFileSync(process.argv[3])).packages;
 const next=pkg.packages;
 const changes={};
 for(const k of new Set([...Object.keys(old),...Object.keys(next)]))if(JSON.stringify(old[k])!==JSON.stringify(next[k]))changes[k]=next[k]??null;
 console.log("LOCK_ALIGNMENT "+JSON.stringify({sha256:digest,changes}));
}
for(const mode of ["all","runtime"]){
 const result=spawnSync("npm",["audit","--json","--audit-level=high",...(mode==="runtime"?["--omit=dev"]:[])],{cwd,encoding:"utf8",timeout:90000,maxBuffer:16*1024*1024});
 if(result.error)throw result.error;
 let report;try{report=JSON.parse(result.stdout)}catch{throw Error("Missing npm audit JSON");}
 if(report.error||!report.metadata?.vulnerabilities||!report.vulnerabilities||![0,1].includes(result.status))throw Error("npm audit unavailable");
 const findings=Object.values(report.vulnerabilities).map(v=>({name:v.name,severity:v.severity,isDirect:v.isDirect,range:v.range,nodes:v.nodes,via:v.via.map(a=>typeof a==="string"?a:{source:a.source,name:a.name,severity:a.severity,title:a.title,url:a.url,range:a.range}),fixAvailable:v.fixAvailable}));
 console.log("DEPENDENCY_AUDIT "+JSON.stringify({directory:path.basename(cwd),mode,sha256:digest,counts:report.metadata.vulnerabilities,findings}));
}
