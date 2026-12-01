const fs=require("node:fs"),path=require("node:path"),{execFileSync}=require("node:child_process");
const {offline,commitValid}=require("../src/services/operationalEvidence");
const {inspectEvidence}=require("../src/services/readinessPreflight");
const {read}=require("./evidence-files");
try{
 offline();
 // Reject inherited Git overrides that can redirect checkout/index verification.
 if(Object.keys(process.env).some(k=>k.startsWith("GIT_")))throw Error("Git environment overrides forbidden");
 if(process.argv.length!==4)throw Error("Usage");
 const [commit,input]=process.argv.slice(2);
 if(!commitValid(commit))throw Error("Invalid commit");
 const root=fs.realpathSync(path.resolve(__dirname,"../.."));
 const git=(...args)=>execFileSync("git",["--no-optional-locks","-c","core.fsmonitor=false","-C",root,...args],{encoding:"utf8",timeout:10000}).trim();
 if(git("rev-parse","HEAD")!==commit||git("status","--porcelain","--untracked-files=all"))throw Error("Clean exact checkout required");
 const requested=path.resolve(input),dir=fs.realpathSync(requested);
 if(dir!==requested)throw Error("Evidence directory must be canonical, not a symbolic link");
 const relative=path.relative(root,dir),st=fs.statSync(dir);
 if(!st.isDirectory()||(st.mode&0o077)!==0||typeof process.getuid!=="function"||st.uid!==process.getuid()||relative===""||(!relative.startsWith(".."+path.sep)&&relative!==".."&&!path.isAbsolute(relative)))throw Error("Private operator-owned directory outside checkout required");
 const load=(name,limit)=>read(path.join(dir,name),limit);
 console.log(JSON.stringify(inspectEvidence(commit,load),null,2));
 // A diagnostic never authorizes continuation, even if all local files match.
 process.exitCode=1;
}catch{console.log(JSON.stringify({state:"BLOCKED",reason:"PREFLIGHT_INPUT_OR_ENVIRONMENT_INVALID",productionExecutionAuthorized:false}));process.exitCode=1;}
