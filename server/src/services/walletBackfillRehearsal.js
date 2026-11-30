const mongoose=require("mongoose");
const {connected}=require("./hardeningPolicy");
const bindings=require("./walletBindingService");
const {normalize}=require("./walletMigrationService");
const {verified}=require("./signedOperationPolicy");
const User=require("../models/User");
const Product=require("../models/Product");
const Intent=require("../models/BlockchainIntent");
const Transaction=require("../models/Transaction");
const {openReadOnly}=require("./readOnlyBlockchainService");
function gate(){
 const c=connected();
 if(process.env.CHAINTRACE_DISPOSABLE_FIXTURE!=="1"||!/^chaintrace_migration_test_hardeningstaging[a-f0-9]{12}$/.test(c.dbName))throw Error("Dedicated staging fixture required");
 return c;
}
function plan(rows){
 if(!Array.isArray(rows)||rows.length>1000)throw Error("Bounded rehearsal only");
 const counts=new Map(),accounts=new Set();
 for(const r of rows){
  const id=String(r._id).toLowerCase();
  if(!/^[a-f0-9]{24}$/.test(id)||accounts.has(id))throw Error("Invalid or duplicate account");
  accounts.add(id);
  const a=normalize(r.walletAddress);if(a)counts.set(a,(counts.get(a)||0)+1);
 }
 return rows.map(r=>{const address=normalize(r.walletAddress);return {account:String(r._id).toLowerCase(),address,
 status:typeof r.walletAddress!=="string"&&r.walletAddress!=null?"INELIGIBLE":!address?"UNBOUND":counts.get(address)>1?"CONFLICT":verified(r)?"ELIGIBLE":"INELIGIBLE"};});
}
async function baseline(){
 const c=gate();
 if(await Product.exists({})||await Intent.exists({})||await Transaction.exists({}))throw Error("Backfill only before fixture operations");
 const chain=await openReadOnly();
 try{const tip=await chain.block("latest");if(!tip||tip.number!==1)throw Error("Backfill requires fresh deployed fixture at block one");return {db:c.dbName,genesis:chain.identity.genesisHash,block:tip.hash};}
 finally{chain.close();}
}
async function registryMatches(p,session,{complete=false}={}){
 const expected=new Map();
 for(const x of p)if(x.status==="ELIGIBLE")for(const [key,kind] of [["wallet:"+x.address,"WALLET"],["account:"+x.account,"ACCOUNT"]])expected.set(key,{kind,account:x.account,address:x.address});
 const docs=await mongoose.connection.db.collection("walletbindings").find({},{session}).limit(2001).toArray();
 if(docs.length>2000||complete&&docs.length!==expected.size)throw Error("Unexpected registry cardinality");
 for(const doc of docs){const e=expected.get(doc._id);if(!e||doc.kind!==e.kind||doc.account!==e.account||doc.address!==e.address)throw Error("Unexpected or conflicting fixture registry record");}
}
async function rehearsal({apply=false}={}){
 const before=await baseline();
 const rows=await User.find({}).select("walletAddress walletProof").sort({_id:1}).limit(1001).lean();
 const p=plan(rows);
 const counts={ELIGIBLE:0,UNBOUND:0,CONFLICT:0,INELIGIBLE:0};for(const x of p)counts[x.status]++;
 if(!apply)return {counts,applied:false};
 await bindings.init();
 await bindings.atomic(async session=>{
  const current=plan(await User.find({}).select("walletAddress walletProof").sort({_id:1}).limit(1001).session(session).lean());
  if(JSON.stringify(current)!==JSON.stringify(p))throw Error("Fixture inventory changed");
  await registryMatches(p,session);
  for(const x of p)if(x.status==="ELIGIBLE"){await bindings.claimVerified(x.account,session);await bindings.assertBound(x.account,x.address,session);}
  await registryMatches(p,session,{complete:true});
  // No concurrent user mutations are supported in this offline disposable rehearsal.
  if(JSON.stringify(plan(await User.find({}).select("walletAddress walletProof").sort({_id:1}).limit(1001).lean()))!==JSON.stringify(p))throw Error("Fixture inventory changed");
  if(JSON.stringify(await baseline())!==JSON.stringify(before))throw Error("Fixture chain changed");
 });
 return {counts,applied:true};
}
module.exports={plan,rehearsal};
