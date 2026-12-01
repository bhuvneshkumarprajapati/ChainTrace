const {observation,assemble,sha,CHECKS,REQUIRED}=require("../src/services/operationalEvidence");
const bytes=o=>Buffer.from(JSON.stringify(o)),checks=id=>Object.fromEntries(CHECKS[id].map(k=>[k,"PASS"]));
function details(id,now){const h="a".repeat(64),hash="0x"+h;return ({
 browser:{fixtureOnly:true,harnessCompleted:true,extensionVersion:"fixture",extensionTreeSha256:h},
 backup:{fixtureOnly:true,distinctMongoInstances:true,productionRecoveryCertified:false,archiveSha256:h,archiveBytes:100},
 wallet:{scope:"AUTHORIZED_OFFLINE_EXPORT",allAccountsEligible:true,migrationAuthorized:false,productionExecutionAuthorized:false,total:2,eligible:2,unbound:0,invalid:0,publicTest:0,duplicate:0,unverified:0,staleProof:0,pendingOperations:0,ownershipReview:0,incompleteEvidence:0,exportSha256:h,approvalSha256:h,exportedAt:new Date(now-3000).toISOString(),approvalExpiresAt:new Date(now+120000).toISOString()},
 sepolia:{chainId:11155111,contract:"0x"+"a".repeat(40),genesisHash:hash,codeHash:hash,transactionHash:hash,blockHash:hash,operationSha256:h,blockNumber:123,logIndex:1},
 smoke:{frontend_200:{httpStatus:200},health_200:{httpStatus:200},migration_403:{httpStatus:403},signed_capability_403:{httpStatus:403},signed_active_403:{httpStatus:403},startedAt:new Date(now-1000).toISOString(),finishedAt:new Date(now-500).toISOString(),commitBinding:"EXTERNAL_DEPLOYMENT_REVIEW_REQUIRED"}
 })[id]||{};}
function raw(id,commit,now,overrides={}){return bytes(observation(id,commit,{...checks(id),...overrides},{now:now-1000,details:details(id,now)}));}
function review(b,manualChecks={},commit,now,id){const r={rawSha256:sha(b),reference:"synthetic regression fixture only",manualChecks};if(id==="smoke"){const d={githubCommit:commit,renderCommit:commit,renderDeployId:"dep-fixture",renderStatus:"live",vercelCommit:commit,vercelDeploymentId:"dpl_fixture",vercelAliasDeploymentId:"dpl_fixture",vercelState:"READY"};r.deploymentBinding={before:{...d,observedAt:new Date(now-3000).toISOString()},after:{...d,observedAt:new Date(now).toISOString()}};}return r;}
function bundle(commit,now){const rawReports=Object.fromEntries(Object.keys(REQUIRED).map(id=>[id,raw(id,commit,now)])),reviews=Object.fromEntries(Object.keys(REQUIRED).map(id=>[id,review(rawReports[id],{},commit,now,id)])),artifacts=Object.fromEntries(Object.keys(REQUIRED).map(id=>[id,bytes(assemble(id,rawReports[id],reviews[id],{commit,now}))]));return {rawReports,reviews,artifacts};}
module.exports={raw,review,bundle,checks,bytes};
