const assert=require("node:assert/strict");
const {generateKeyPairSync,sign}=require("node:crypto");
const p=require("../src/services/pilotExecutionPolicy");
const {Wallet}=require("ethers");
const now=Date.now(),account="a".repeat(24),wallet=Wallet.createRandom().address.toLowerCase(),hash="0x"+"a".repeat(64);
const base={chainId:31337,dbName:"chaintrace_migration_test_signedpilot"+"a".repeat(12),replicaSet:"rs0",url:"http://127.0.0.1:18545/",contract:Wallet.createRandom().address.toLowerCase(),codeHash:hash};
const keys={},trust={},fp={};for(const r of p.ROLES){keys[r]=generateKeyPairSync("ed25519");trust[r]=keys[r].publicKey.export({type:"spki",format:"pem"});fp[r]=p.sha(keys[r].publicKey.export({type:"spki",format:"der"}));}
const commit="a".repeat(40);
const plan={schema:1,scope:"DISPOSABLE_PILOT_ONLY",commit,dbName:base.dbName,chainId:31337,contract:base.contract,genesisHash:hash,codeHash:hash,operator:"b".repeat(24),accounts:[{id:account,wallet}],products:[{id:"PILOT-A",account,hash}],startsAt:new Date(now-1000).toISOString(),expiresAt:new Date(now+60000).toISOString(),evidenceExpiresAt:new Date(now+60000).toISOString(),walletApprovalExpiresAt:new Date(now+60000).toISOString(),productionExecutionAuthorized:false};
const env={NODE_ENV:"test",CHAINTRACE_DISPOSABLE_FIXTURE:"1",CHAINTRACE_PILOT_FIXTURE:"true",USER_SIGNED_OPERATIONS_ENABLED:"true",MONGO_URI:"mongodb://127.0.0.1:27027/"+base.dbName+"?directConnection=true&replicaSet=rs0",PILOT_SECOND_RPC:"http://127.0.0.1:18546/",PILOT_EXPECTED_COMMIT:commit,PILOT_PLAN_SHA256:p.sha(JSON.stringify(plan)),PILOT_TRUST_SHA256:p.sha(JSON.stringify(fp)),PILOT_GENESIS_HASH:hash,PILOT_MONGO_PROCESS_ID:"d".repeat(24)};
function fixture(plan){const raw=JSON.stringify(plan),c=p.config(base,{...env,PILOT_PLAN_SHA256:p.sha(raw)}),doc={_id:"pilot",plan:raw,trust,signatures:Object.fromEntries(p.ROLES.map(r=>[r,sign(null,Buffer.from(raw),keys[r].privateKey).toString("base64")])),state:"READY",revision:0,activeIntent:null};return {doc,c};}
const {doc,c}=fixture(plan);assert.deepEqual(p.validateEnvelope(doc,c),plan);
for(const e of [{NODE_ENV:"production"},{RENDER:"true"},{VERCEL:"1"},{CHAINTRACE_PILOT_FIXTURE:"false"},{CHAINTRACE_DISPOSABLE_FIXTURE:"0"},{WALLET_MIGRATION_EXECUTION_ENABLED:"true"},{PILOT_SECOND_RPC:"https://example.com"}])assert.throws(()=>p.config(base,{...env,...e}));
for(const patch of [{productionExecutionAuthorized:true},{commit:"b".repeat(40)},{walletApprovalExpiresAt:new Date(now).toISOString()},{accounts:[plan.accounts[0],plan.accounts[0]]},{products:[plan.products[0],plan.products[0]]}]){const f=fixture({...plan,...patch});assert.throws(()=>p.validateEnvelope(f.doc,f.c));}
assert.throws(()=>p.validateEnvelope({...doc,plan:doc.plan+" "},c));assert.throws(()=>p.validateEnvelope({...doc,signatures:{}},c));assert.throws(()=>p.validateEnvelope(doc,{...c,trustSha256:"0".repeat(64)}));
const intent={kind:"REGISTER_PRODUCT",actor:account,actorRole:"MANUFACTURER",source:wallet,productId:"PILOT-A",productHash:hash};p.scope(plan,intent);
for(const patch of [{kind:"TRANSFER_PRODUCT"},{productId:"OTHER"},{productHash:"0x"+"b".repeat(64)},{actor:"c".repeat(24)},{actorRole:"ADMIN"}])assert.throws(()=>p.scope(plan,{...intent,...patch}));
assert.equal(p.canPrepare(doc,plan,now),now+60000);assert.throws(()=>p.canPrepare(doc,plan,now+60000));assert.throws(()=>p.canPrepare({...doc,state:"HALTED"},plan,now));
assert.equal(p.immutableExpiry({pilotPreparedAt:new Date(now),signingExpiresAt:new Date(now+1000)},plan,now),now+1000);assert.throws(()=>p.immutableExpiry({pilotPreparedAt:new Date(now-1000),signingExpiresAt:new Date(now)},plan,now));assert.throws(()=>p.immutableExpiry({pilotPreparedAt:new Date(now),signingExpiresAt:new Date(now+61000)},plan,now));assert.throws(()=>p.validateEnvelope({...doc,state:"HALTED"},c));
console.log("PASS: fixture-only signed pilot scope, trust pin, approval expiry, strict configuration, denied production activation and halt");
