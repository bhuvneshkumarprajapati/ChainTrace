// Exact lockfile audit with a release gate; candidate mode is diagnostic only.
const {spawnSync}=require("node:child_process");
const fs=require("node:fs"),path=require("node:path"),crypto=require("node:crypto");
const cwd=path.resolve(process.argv[2]||".");
const lock=fs.readFileSync(path.join(cwd,"package-lock.json"));
const digest=crypto.createHash("sha256").update(lock).digest("hex");
const pkg=JSON.parse(lock);
const gate=process.argv[3]==="--gate";
const project=process.argv[2];
if(gate&&!["server",".","blockchain"].includes(project))throw Error("Unknown audit gate project");
if(process.argv[3]&&!gate){
 const old=JSON.parse(fs.readFileSync(process.argv[3])).packages;
 const next=pkg.packages;
 const changes={};
 for(const k of new Set([...Object.keys(old),...Object.keys(next)]))if(JSON.stringify(old[k])!==JSON.stringify(next[k]))changes[k]=next[k]??null;
 console.log("LOCK_ALIGNMENT "+JSON.stringify({sha256:digest,changes}));
}
let blocked=false;
// Only the known Zod 3 advisory and its Hardhat dev-only parents may remain for the disabled foundation.
const knownTooling=new Set(["@nomicfoundation/hardhat-ethers","@nomicfoundation/hardhat-ethers-chai-matchers","@nomicfoundation/hardhat-ignition","@nomicfoundation/hardhat-ignition-ethers","@nomicfoundation/hardhat-keystore","@nomicfoundation/hardhat-mocha","@nomicfoundation/hardhat-network-helpers","@nomicfoundation/hardhat-toolbox-mocha-ethers","@nomicfoundation/hardhat-typechain","@nomicfoundation/hardhat-verify","@nomicfoundation/hardhat-zod-utils","hardhat","zod"]);
for(const mode of ["all","runtime"]){
 const result=spawnSync("npm",["audit","--json","--audit-level=high",...(mode==="runtime"?["--omit=dev"]:[])],{cwd,encoding:"utf8",timeout:90000,maxBuffer:16*1024*1024});
 if(result.error)throw result.error;
 let report;try{report=JSON.parse(result.stdout)}catch{throw Error("Missing npm audit JSON");}
 if(report.error||!report.metadata?.vulnerabilities||!report.vulnerabilities||![0,1].includes(result.status))throw Error("npm audit unavailable");
 const findings=Object.values(report.vulnerabilities).map(v=>({name:v.name,severity:v.severity,isDirect:v.isDirect,range:v.range,nodes:v.nodes,via:v.via.map(a=>typeof a==="string"?a:{source:a.source,name:a.name,severity:a.severity,title:a.title,url:a.url,range:a.range}),fixAvailable:v.fixAvailable}));
 console.log("DEPENDENCY_AUDIT "+JSON.stringify({directory:path.basename(cwd),mode,sha256:digest,counts:report.metadata.vulnerabilities,findings}));
 const counts=report.metadata.vulnerabilities;if(!["high","critical","total"].every(k=>Number.isSafeInteger(counts[k])&&counts[k]>=0))throw Error("Invalid audit counts");
 if(gate){if(mode==="runtime"||project==="."){if(counts.total!==0)blocked=true;}else if(project==="server"){if(counts.high||counts.critical)blocked=true;}else{if(counts.critical)blocked=true;const high=findings.filter(x=>x.severity==="high");if(high.length!==counts.high||high.some(x=>!knownTooling.has(x.name)||!x.nodes.length||x.nodes.some(n=>pkg.packages[n]?.dev!==true)||x.via.some(v=>typeof v==="string"?!findings.some(f=>f.name===v):v.url!=="https://github.com/advisories/GHSA-mrhx-c7xc-m3w5")))blocked=true;}}

}

if(gate){if(blocked){console.error("DEPENDENCY_RELEASE_GATE BLOCKED");process.exitCode=1;}else console.log("DEPENDENCY_RELEASE_GATE PASS "+project+" "+digest);}
