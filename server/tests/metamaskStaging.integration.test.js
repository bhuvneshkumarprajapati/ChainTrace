const assert = require("node:assert/strict");
const { spawn,execFileSync } = require("node:child_process");
const { once } = require("node:events");
const { randomBytes,createHash } = require("node:crypto");
const path = require("node:path");
const mongoose = require("mongoose");
const bcrypt = require("bcryptjs");
const { JsonRpcProvider, Wallet, ContractFactory, keccak256, verifyMessage } = require("ethers");
const User = require("../src/models/User");
const Product = require("../src/models/Product");
const Intent = require("../src/models/BlockchainIntent");
const Reservation = require("../src/models/OperationReservation");
const Event = require("../src/models/SupplyChainEvent");
const Transaction = require("../src/models/Transaction");
const Audit = require("../src/models/AuditLog");
const artifact = require("../../blockchain/artifacts/contracts/ProductVerification.sol/ProductVerification.json");
const RPC = "http://127.0.0.1:18545/";
const DB = "mongodb://127.0.0.1:27027/chaintrace_migration_test_signed" + randomBytes(6).toString("hex") + "?directConnection=true&replicaSet=rs0";
const BASE = "http://127.0.0.1:15080";
const prefix = "/api/signed-operations";
const password = randomBytes(24).toString("hex");
const jwtSecret = randomBytes(32).toString("hex");
const provider = new JsonRpcProvider(RPC, undefined, { cacheTimeout: -1 });
let child, logs = "", env;
const sleep = ms => new Promise(r => setTimeout(r, ms));
const lower = s => s.toLowerCase();

async function stop() {
  if (!child) return;
  const c = child;
  child = null;
  if (c.exitCode === null && c.signalCode === null) {
    const exited = once(c, "exit");
    c.kill("SIGTERM");
    const timer = setTimeout(() => c.kill("SIGKILL"), 5000);
    try { await exited; } finally { clearTimeout(timer); }
  }
}
async function start() {
  logs = "";
  child = spawn(process.execPath, ["src/server.js"], {
    cwd:path.resolve(__dirname,".."), env, stdio:["ignore","pipe","pipe"]
  });
  for (const stream of [child.stdout,child.stderr]) stream.on("data", b => { logs=(logs+b.toString()).slice(-12000); });
  for (let i=0;i<80;i++) {
    if (child.exitCode !== null || child.signalCode !== null) throw Error("Fixture API exited: "+logs);
    try { const r=await fetch(BASE+"/api/health",{signal:AbortSignal.timeout(1000)}); if(r.ok) return; } catch {}
    await sleep(250);
  }
  throw Error("Fixture API did not start: "+logs);
}
async function api(route, body, token, expected=200, base=prefix) {
  const response=await fetch(BASE+base+route,{method:body===undefined?"GET":"POST",
    headers:{"Content-Type":"application/json",...(token?{Authorization:"Bearer "+token}:{})},
    ...(body===undefined?{}:{body:JSON.stringify(body)}),redirect:"error",signal:AbortSignal.timeout(25000)});
  const data=await response.json();
  if (expected!==null) assert.equal(response.status,expected,route+": "+JSON.stringify(data));
  return {status:response.status,...data};
}
async function login(user) {
  const r=await api("/login",{email:user.email,password},null,200,"/api/auth");
  assert(r.token); return r.token;
}
async function fund(wallet) { await provider.send("hardhat_setBalance",[wallet.address,"0x56bc75e2d63100000"]); }
async function seedUser(wallet,role,name){
 await fund(wallet);
 return User.create({name,email:name+"@example.invalid",password:await bcrypt.hash(password,4),role,
  walletAddress:lower(wallet.address),walletProof:{address:lower(wallet.address),verifiedAt:new Date()}});
}
// Operator-assisted real MetaMask integration. Fixture-only, no production credentials.
const fs=require("node:fs/promises"),os=require("node:os"),http=require("node:http");
const {pathToFileURL}=require("node:url"),{createInterface}=require("node:readline/promises");
let context,web,profile,rl,buildDir;
const {observation,CHECKS,commitValid}=require("../src/services/operationalEvidence");
const checks=Object.fromEntries(CHECKS.browser.map(k=>[k,"NOT_RUN"]));
let extensionVersion=null;
async function bounded(p,ms=120000){let timer;try{return await Promise.race([p,new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error("Browser fixture prompt timed out")),ms);})]);}finally{clearTimeout(timer);}}
async function extensionDigest(root){
 const digest=createHash("sha256");let total=0,count=0;
 async function walk(dir,prefix=""){
  for(const name of (await fs.readdir(dir)).sort()){
   const rel=prefix+name,p=path.join(dir,name),stat=await fs.lstat(p);
   if(stat.isSymbolicLink())throw Error("Extension symlinks forbidden");
   if(stat.isDirectory()){await walk(p,rel+"/");continue;}
   if(!stat.isFile()||++count>20000||(total+=stat.size)>512*1024*1024)throw Error("Extension tree limit");
   digest.update(JSON.stringify([rel,stat.size])+"\n");digest.update(await fs.readFile(p));
  }
 }
 await walk(root);return digest.digest("hex");
}
async function browser(genesis){
 const [extension,version,entry]=process.argv.slice(2);
 assert.equal(process.env.CHAINTRACE_DISPOSABLE_BROWSER,"1");
 assert.equal(process.env.NODE_ENV,"test");
 assert(!process.env.RENDER&&!process.env.VERCEL&&!process.env.RENDER_SERVICE_ID&&!process.env.VERCEL_ENV);
 if(!extension||!version||!entry)throw Error("Reviewed extension path, version and Playwright entry required");
 const dir=await fs.realpath(extension),manifest=JSON.parse(await fs.readFile(path.join(dir,"manifest.json"),"utf8"));
 assert.equal(manifest.version,version);const expectedDigest=process.env.CHAINTRACE_EXTENSION_TREE_SHA256;assert(/^[a-f0-9]{64}$/.test(expectedDigest||""));assert.equal(await extensionDigest(dir),expectedDigest);checks.reviewed_extension="UNVERIFIED";extensionVersion=version;assert(/MetaMask/i.test(manifest.name)||manifest.name==="__MSG_appName__");
 const {chromium}=await import(pathToFileURL(await fs.realpath(entry)).href);
 profile=await fs.mkdtemp(path.join(os.tmpdir(),"chaintrace-staging-browser-"));
 const root=path.resolve(__dirname,"../..");
 // Clean mode-specific Vite environment; never reuse a production-built frontend.
 for(const name of [".env",".env.local",".env.fixture",".env.fixture.local"]){try{await fs.lstat(path.join(root,name));throw Error("Frontend environment file forbidden");}catch(e){if(e.code!=="ENOENT")throw e;}}
 buildDir=await fs.mkdtemp(path.join(os.tmpdir(),"chaintrace-fixture-ui-"));
 execFileSync(process.execPath,[path.join(root,"node_modules/vite/bin/vite.js"),"build","--mode","fixture","--outDir",buildDir,"--emptyOutDir"],{cwd:root,env:{PATH:process.env.PATH,HOME:process.env.HOME,NODE_ENV:"test",VITE_API_URL:BASE+"/api"},timeout:120000,stdio:"ignore"});
 const index=await fs.readFile(path.join(buildDir,"index.html")),module=await fs.readFile(path.resolve(__dirname,"../../src/services/signedWallet.js"));
 const mime={".js":"text/javascript",".css":"text/css",".svg":"image/svg+xml",".png":"image/png",".webp":"image/webp",".woff2":"font/woff2",".woff":"font/woff",".jpg":"image/jpeg"};
 web=http.createServer(async(req,res)=>{
  res.setHeader("Cache-Control","no-store");res.setHeader("X-Content-Type-Options","nosniff");
  res.setHeader("Content-Security-Policy","default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self' "+BASE+"; object-src 'none'; base-uri 'none'; frame-ancestors 'none'");
  if(req.url==="/signedWallet.js"){res.setHeader("Content-Type","text/javascript");return res.end(module);}
  if(req.method!=="GET"){res.statusCode=405;return res.end();}
  if(req.url==="/"){res.setHeader("Content-Type","text/html");return res.end("<!doctype html><title>ChainTrace disposable staging</title><h1>Fixture only — no existing wallet or seed</h1>");}
  if(["/login","/dashboard","/dashboard/signed-operations"].includes(req.url)){res.setHeader("Content-Type","text/html");return res.end(index);}
  if(/^\/assets\/[a-zA-Z0-9_.-]+$/.test(req.url)&&mime[path.extname(req.url)]){
   try{const data=await fs.readFile(path.join(buildDir,req.url));res.setHeader("Content-Type",mime[path.extname(req.url)]);return res.end(data);}catch{}
  }
  res.statusCode=404;res.end();
 });
 await new Promise((resolve,reject)=>{web.once("error",reject);web.listen(0,"127.0.0.1",resolve);});
 const origin="http://127.0.0.1:"+web.address().port;
 context=await chromium.launchPersistentContext(profile,{channel:"chromium",headless:false,args:["--disable-extensions-except="+dir,"--load-extension="+dir,"--proxy-server=http://127.0.0.1:9","--proxy-bypass-list=localhost;127.0.0.1;[::1]"]});
 const page=await context.newPage();await page.route("**/*",route=>{const u=new URL(route.request().url());return [origin,BASE].includes(u.origin)?route.continue():route.abort();});await page.goto(origin);await page.waitForFunction(()=>window.ethereum?.isMetaMask===true,{},{timeout:30000});
 assert.deepEqual(await page.evaluate(()=>window.ethereum.request({method:"eth_accounts"})),[]);
 rl=createInterface({input:process.stdin,output:process.stdout});
 await rl.question("Create a NEW wallet in this disposable profile (never import an existing seed); add http://127.0.0.1:18545 chain 31337. Press Enter when ready: ",{signal:AbortSignal.timeout(600000)});
 console.log("Approve the account connection in MetaMask.");
 const accounts=await bounded(page.evaluate(()=>window.ethereum.request({method:"eth_requestAccounts"})));
 assert.equal(accounts.length,1);
 assert.equal(BigInt(await page.evaluate(()=>window.ethereum.request({method:"eth_chainId"}))),31337n);
 const actual=await page.evaluate(()=>window.ethereum.request({method:"eth_getBlockByNumber",params:["0x0",false]}));
 assert.equal(actual.hash,genesis);
 const challenge="ChainTrace disposable staging wallet proof; no transaction authorization; "+genesis+"; "+randomBytes(32).toString("hex");
 console.log("Approve the disposable wallet ownership proof in MetaMask.");
 const sig=await bounded(page.evaluate(({challenge,address})=>window.ethereum.request({method:"personal_sign",params:["0x"+Array.from(new TextEncoder().encode(challenge),b=>b.toString(16).padStart(2,"0")).join(""),address]}),{challenge,address:accounts[0]}));
 assert.equal(lower(verifyMessage(challenge,sig)),lower(accounts[0]));checks.connection_proof="PASS";
 return {page,address:accounts[0],origin};
}
async function prompt(page,plan,capability,mode){
 console.log(mode==="reject"?"Reject this fixture transaction in MetaMask.":"Approve this fixture transaction in MetaMask.");
 const result=await bounded(page.evaluate(async({plan,capability})=>{
  const {sendPreparedTransaction}=await import("/signedWallet.js");
  try{return {hash:await sendPreparedTransaction(plan.transaction,capability,plan.intent)};}
  catch(e){return {code:e.code,message:e.message};}
 },{plan,capability}));
 if(mode==="reject"){assert.equal(result.code,4001,"Expected user rejection");return;}
 assert(/^0x[0-9a-f]{64}$/i.test(result.hash||""),"Expected transaction hash");return result.hash;
}
async function main(){
 assert(commitValid(process.env.CHAINTRACE_EVIDENCE_COMMIT));assert.equal(process.env.CHAINTRACE_DISPOSABLE_FIXTURE,"1");assert.equal(process.env.CHAINTRACE_DISPOSABLE_BROWSER,"1");assert.equal(process.env.CHAINTRACE_BROWSER_ISOLATION_REVIEWED,"1");
 assert.equal(process.env.NODE_ENV,"test");assert(!process.env.RENDER&&!process.env.VERCEL&&!process.env.RENDER_SERVICE_ID&&!process.env.VERCEL_ENV);
 assert.equal((await provider.getNetwork()).chainId,31337n);assert.equal(await provider.getBlockNumber(),0);
 const deployer=Wallet.createRandom().connect(provider);await fund(deployer);
 const contract=await new ContractFactory(artifact.abi,artifact.bytecode,deployer).deploy();await contract.waitForDeployment();
 const address=await contract.getAddress(),codeHash=keccak256(await provider.getCode(address));
 env={PATH:process.env.PATH,HOME:process.env.HOME,NODE_ENV:"test",PORT:"15080",JWT_SECRET:jwtSecret,MONGO_URI:DB,
 USER_SIGNED_OPERATIONS_ENABLED:"true",WALLET_MIGRATION_EXECUTION_ENABLED:"false",SIGNED_TEST_RPC:RPC,
 SIGNED_TEST_CONTRACT:address,SIGNED_TEST_CODE_HASH:codeHash,SEPOLIA_RPC_URL:RPC,BLOCKCHAIN_RPC_URL:RPC,
 BLOCKCHAIN_CONTRACT_ADDRESS:address,BLOCKCHAIN_PRIVATE_KEY:Wallet.createRandom().privateKey};
 const id=process.env.CHAINTRACE_BROWSER_CONTAINER,nonce=process.env.CHAINTRACE_BACKUP_NONCE;
 assert(/^[a-f0-9]{64}$/.test(id||""));assert(/^[a-f0-9]{48}$/.test(nonce||""));
 const inspect=JSON.parse(execFileSync("docker",["inspect",id],{timeout:10000}).toString())[0];
 assert.equal(inspect.Id,id);assert.equal(inspect.Config.Labels["org.chaintrace.fixture"],nonce);assert.equal(inspect.Config.Image,"mongo:7.0");assert.equal(inspect.HostConfig.Privileged,false);assert.deepEqual(inspect.NetworkSettings.Ports["27017/tcp"],[{HostIp:"127.0.0.1",HostPort:"27027"}]);
 const client=new mongoose.mongo.MongoClient(DB);try{await client.connect();const h=await client.db().admin().command({hello:1});const inside=execFileSync("docker",["exec",id,"mongosh","--quiet","--eval","db.hello().topologyVersion.processId.toHexString()"],{timeout:10000}).toString().trim();assert.equal(h.topologyVersion.processId.toHexString(),inside);assert.equal((await client.db().listCollections().toArray()).length,0);}finally{await client.close();}
 await mongoose.connect(DB);
 const hello=await mongoose.connection.db.admin().command({hello:1});assert(hello.isWritablePrimary&&hello.setName==="rs0");
 for(const model of [User,Product,Intent,Reservation,Audit,Event,Transaction])await model.createCollection();
 await User.init();await Product.init();await Transaction.init();
 const wallet=await browser((await provider.getBlock(0)).hash);
 const u=await seedUser({address:wallet.address},"MANUFACTURER","browserowner"),v=await seedUser(Wallet.createRandom(),"SUPPLIER","browserrecipient");
 env.FRONTEND_URL=wallet.origin;
 await start();
 const token=await login(u),cap=await api("/capability",undefined,token);
 await api("/active",undefined,token,423,"/api/users/wallet/migration/execution");
 await api("/",{},token,423,"/api/products");
 await api("/transfer",{},token,423,"/api/supply-chain");
 const reg={kind:"REGISTER_PRODUCT",productId:"BROWSER-STAGING-A",name:"Fixture",category:"Test",location:"Local",description:"Browser fixture",password};
 const prepared=await api("/prepare",reg,token);
 // Hosted origin and expired intent must fail before sending, even with real injected provider.
 const blocked=await wallet.page.evaluate(async({prepared,cap})=>{
  const {sendPreparedTransaction}=await import("/signedWallet.js");
  for(const [intent,origin] of [[prepared.intent,"https://example.invalid"],[{...prepared.intent,signingExpiresAt:"2000-01-01"},location.origin]]){
   try{await sendPreparedTransaction(prepared.transaction,cap,intent,window.ethereum,origin);return false;}catch{}
  }return true;
 },{prepared,cap});assert(blocked);checks.hosted_denial="PASS";checks.expired_authorization="PASS";
 const nonceBefore=await provider.getTransactionCount(wallet.address,"latest");
 await prompt(wallet.page,prepared,cap,"reject");assert.equal(await Product.countDocuments(),0);assert.equal(await Event.countDocuments(),0);assert.equal(await Transaction.countDocuments(),0);assert.equal(await provider.getTransactionCount(wallet.address,"latest"),nonceBefore);assert.equal(await provider.getTransactionCount(wallet.address,"pending"),nonceBefore);checks.rejection="PASS";
 const wrongAccount=await bounded(wallet.page.evaluate(async({prepared,cap,wrong})=>{
  const {sendPreparedTransaction}=await import("/signedWallet.js");
  try{await sendPreparedTransaction({...prepared.transaction,from:wrong},cap,{...prepared.intent,source:wrong});return false;}catch(e){return e.message.includes("registered signing wallet");}
 },{prepared,cap,wrong:v.walletAddress}));assert(wrongAccount);checks.wrong_account="PASS";
 const resumed=await api("/"+prepared.intent.id+"/resume",{password},token);
 const txHash=await prompt(wallet.page,resumed,cap,"approve");
 const mined=await provider.waitForTransaction(txHash,1,30000);assert.equal(mined.status,1);
 await wallet.page.reload();await stop();await start();await provider.send("evm_mine",[]);
 assert.equal((await api("/"+prepared.intent.id+"/recover",{},token)).intent.state,"COMPLETED");checks.registration="PASS";checks.reload_restart="PASS";
 const transfer=await api("/prepare",{kind:"TRANSFER_PRODUCT",productId:reg.productId,toUser:String(v._id),location:"Warehouse",password},token);
 const moved=await prompt(wallet.page,transfer,await api("/capability",undefined,token),"approve");
 assert.equal((await provider.waitForTransaction(moved,1,30000)).status,1);await provider.send("evm_mine",[]);
 assert.equal((await api("/"+transfer.intent.id+"/submit",{transactionHash:moved},token)).intent.state,"COMPLETED");
 assert.equal(String((await Product.findOne({productId:reg.productId})).currentOwner),String(v._id));
 assert.equal(lower((await contract.getProduct(reg.productId)).currentOwner),lower(v.walletAddress));checks.transfer="PASS";
 await api("/"+transfer.intent.id+"/submit",{transactionHash:moved},token);
 assert.equal(await Product.countDocuments(),1);assert.equal(await Event.countDocuments(),2);assert.equal(await Transaction.countDocuments(),2);checks.duplicate_submission="PASS";
 // Run the real compiled React login and signed-operations page, not a mocked UI.
 const page=wallet.page;await page.goto(wallet.origin+"/login");
 await page.locator("#email").fill(u.email);await page.locator("#password").fill(password);
 await page.getByRole("button",{name:"Sign in",exact:true}).click({timeout:20000});
 await page.waitForURL(wallet.origin+"/dashboard",{timeout:20000});
 await page.goto(wallet.origin+"/dashboard/signed-operations");
 await page.getByText("Isolated test operations only.",{exact:true}).waitFor({timeout:20000});
 await page.getByLabel("Product ID",{exact:true}).fill("BROWSER-UI-B");
 await page.getByLabel("Name",{exact:true}).fill("UI fixture");
 await page.getByLabel("Category",{exact:true}).fill("Test");
 await page.getByLabel("Location",{exact:true}).fill("Local");
 await page.getByLabel("Description",{exact:true}).fill("Actual React form");
 await page.getByLabel("Account password",{exact:true}).fill(password);
 await page.getByRole("button",{name:"Prepare transaction"}).click();
 await page.getByRole("button",{name:"Approve in MetaMask"}).waitFor({timeout:20000});
 console.log("Approve the real React dashboard registration in MetaMask.");
 await page.getByRole("button",{name:"Approve in MetaMask"}).click({timeout:20000});
 await bounded((async()=>{for(let i=0;i<240;i++){const intent=await Intent.findOne({productId:"BROWSER-UI-B"}).lean();if(intent&&["SUBMITTED","COMPLETED"].includes(intent.state))return;await sleep(500);}throw Error("UI transaction not submitted");})(),125000);
 await provider.send("evm_mine",[]);
 const uiIntent=await Intent.findOne({productId:"BROWSER-UI-B"}).lean();
 if(uiIntent.state!=="COMPLETED"){await page.getByRole("button",{name:"Verify transaction / reconcile"}).click({timeout:20000});}
 await bounded((async()=>{for(let i=0;i<40;i++){if(await Product.exists({productId:"BROWSER-UI-B"}))return;await sleep(250);}throw Error("UI operation not finalized");})(),15000);
 assert.equal((await contract.getProduct("BROWSER-UI-B")).currentOwner.toLowerCase(),u.walletAddress);
 assert.equal(await Product.countDocuments(),2);assert.equal(await Event.countDocuments(),3);assert.equal(await Transaction.countDocuments(),3);checks.dashboard="PASS";
 console.log("PASS: actual MetaMask rejection, wrong account refusal, registration, reload/API restart recovery, transfer, replay and real React login/dashboard registration; fixture-only");
}
main().catch(()=>{process.exitCode=1;}).then(async()=>{rl?.close();await context?.close();if(web)await new Promise(resolve=>web.close(resolve));if(profile)await fs.rm(profile,{recursive:true,force:true});if(buildDir)await fs.rm(buildDir,{recursive:true,force:true});await stop();await mongoose.disconnect();provider.destroy();}).catch(()=>{console.error("Browser rehearsal or cleanup failed; discard disposable VM.");process.exitCode=1;}).finally(()=>{if(commitValid(process.env.CHAINTRACE_EVIDENCE_COMMIT)){const report=observation("browser",process.env.CHAINTRACE_EVIDENCE_COMMIT,checks,{details:{fixtureOnly:true,extensionVersion,extensionTreeSha256:process.env.CHAINTRACE_EXTENSION_TREE_SHA256||null,harnessCompleted:!process.exitCode}});if(process.exitCode)report.result="FAIL";console.log("CHAINTRACE_OBSERVATION "+JSON.stringify(report));}});
