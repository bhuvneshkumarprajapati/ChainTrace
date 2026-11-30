// Offline aggregate assessment; no database connection, migration or authorization.
const {normalize,validDestination}=require("./walletMigrationService");
const {isAddress,ZeroAddress}=require("ethers");
function assess(input,{now=Date.now(),maxProofAgeMs=90*86400000}={}){
 if(!input||input.schema!==1||!["SYNTHETIC","AUTHORIZED_OFFLINE_EXPORT"].includes(input.scope)||!Array.isArray(input.accounts)||input.accounts.length===0||input.accounts.length>10000)throw Error("Invalid bounded readiness inventory");
 if(!Number.isSafeInteger(now)||!Number.isSafeInteger(maxProofAgeMs)||maxProofAgeMs<=0)throw Error("Invalid assessment clock");
 const rows=input.accounts,ids=new Set(),counts=new Map();
 for(const r of rows){
  if(!r||typeof r.accountId!=="string"||!/^([a-f0-9]{24})$/i.test(r.accountId)||ids.has(r.accountId.toLowerCase()))throw Error("Invalid or duplicate account");
  ids.add(r.accountId.toLowerCase());const a=normalize(r.walletAddress);
  if(isAddress(a)&&a!==ZeroAddress)counts.set(a,(counts.get(a)||0)+1);
 }
 const result={total:rows.length,eligible:0,unbound:0,invalid:0,publicTest:0,duplicate:0,unverified:0,staleProof:0,pendingOperations:0,ownershipReview:0,incompleteEvidence:0};
 for(const r of rows){
  const a=normalize(r.walletAddress),rawDate=r.walletProof?.verifiedAt;
  const date=typeof rawDate==="string"&&/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(rawDate)?Date.parse(rawDate):NaN;
  const validDate=Number.isFinite(date)&&new Date(date).toISOString()===rawDate;
  let eligible=true;
  const flag=k=>{result[k]++;eligible=false;};
  if(r.walletAddress!=null&&typeof r.walletAddress!=="string")flag("invalid");
  else if(!a)flag("unbound");
  else if(!isAddress(a)||a===ZeroAddress)flag("invalid");
  else{
   if(!validDestination(a))flag("publicTest");
   if(counts.get(a)>1)flag("duplicate");
   if(normalize(r.walletProof?.address)!==a||!validDate||date>now)flag("unverified");
   else if(now-date>maxProofAgeMs)flag("staleProof");
  }
  // Unknown evidence never treated as no pending operation or matched ownership.
  if(!Number.isSafeInteger(r.pendingOperations)||r.pendingOperations<0||!["MATCHED","NO_LINKS","REVIEW"].includes(r.ownership))flag("incompleteEvidence");
  if(Number.isSafeInteger(r.pendingOperations)&&r.pendingOperations>0)flag("pendingOperations");
  if(r.ownership==="REVIEW")flag("ownershipReview");
  if(eligible)result.eligible++;
 }
 return Object.freeze({...result,scope:input.scope,allAccountsEligible:result.eligible===result.total,migrationAuthorized:false,productionExecutionAuthorized:false});
}
module.exports={assess};
