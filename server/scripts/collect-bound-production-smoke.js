const path=require("node:path"),{execFileSync}=require("node:child_process");
const {offline,sha,deploymentAttestation,commitValid}=require("../src/services/operationalEvidence"),{snapshot}=require("../src/services/deploymentObservation"),{smoke}=require("../src/services/productionSmoke"),{read,write}=require("./evidence-files");
(async()=>{
 offline();if(process.argv.length!==4)throw Error("Provide exact deployed main commit and private output directory");const [commit,dir]=process.argv.slice(2);
 if(!commitValid(commit))throw Error("Invalid commit");const root=path.resolve(__dirname,"../..");
 const git=(...args)=>execFileSync("git",["-C",root,...args],{encoding:"utf8",timeout:10000}).trim();
 if(git("rev-parse","HEAD")!==commit||git("status","--porcelain","--untracked-files=all"))throw Error("Clean exact checkout required");
 const before=await snapshot(commit);const report=await smoke(commit,{source:"LIVE_READ_ONLY_HTTP"});write(path.join(dir,"smoke.raw.json"),report);
 if(report.result!=="PASS")throw Error("Smoke failed");
 const after=await snapshot(commit);
 if(before.renderDeployId!==after.renderDeployId||before.vercelDeploymentId!==after.vercelDeploymentId||before.renderLiveAt!==after.renderLiveAt||before.vercelAliasUpdatedAt!==after.vercelAliasUpdatedAt||Date.parse(before.observedAt)>Date.parse(report.details.startedAt)||Date.parse(after.observedAt)<Date.parse(report.details.finishedAt)||Date.parse(report.details.startedAt)-Date.parse(before.observedAt)>300000||Date.parse(after.observedAt)-Date.parse(report.details.finishedAt)>300000)throw Error("Deployment changed or observation interval invalid");
 const rawSha256=sha(read(path.join(dir,"smoke.raw.json"))),deploymentBinding={before,after};
 write(path.join(dir,"deployment-attestation.json"),deploymentAttestation(rawSha256,deploymentBinding));
 write(path.join(dir,"smoke.review.draft.json"),{rawSha256,reference:"",manualChecks:{},deploymentBinding});
 console.log("Read-only observations collected; independent pinned Ed25519 deployment attestation required before review.");
})().catch(()=>{console.error("Bound production smoke collection blocked.");process.exitCode=1;});
