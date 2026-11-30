const {normalize,validDestination,publicTestWallets}=require("./walletMigrationService");
const {isAddress,ZeroAddress}=require("ethers");
// Consume a read-only cursor or exported fixture records; never update or report raw addresses/identities.
async function assess(rows,{maxRows=100000}={}){
 const result={total:0,unbound:0,invalid:0,publicTest:0,unverified:0,eligible:0,duplicateGroups:0,duplicateAccounts:0};
 const counts=new Map();
 for await(const row of rows){
  if(++result.total>maxRows)throw Error("Assessment limit exceeded; no partial result");
  if(row.walletAddress!==undefined&&row.walletAddress!==null&&typeof row.walletAddress!=="string"){result.invalid++;continue;}
  const address=normalize(row.walletAddress);
  if(!address){result.unbound++;continue;}
  if(!isAddress(address)||address===ZeroAddress){result.invalid++;continue;}
  counts.set(address,(counts.get(address)||0)+1);
  if(!validDestination(address)){result.publicTest++;continue;}
  const date=row.walletProof?.verifiedAt;
  if(normalize(row.walletProof?.address)!==address||!date||!Number.isFinite(new Date(date).getTime())||new Date(date).getTime()>Date.now())result.unverified++;
  else result.eligible++;
 }
 for(const n of counts.values())if(n>1){result.duplicateGroups++;result.duplicateAccounts+=n;}
 return {...result,ready:result.invalid===0&&result.publicTest===0&&result.unverified===0&&result.duplicateGroups===0};
}
module.exports={assess};
