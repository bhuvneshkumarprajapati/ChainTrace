// Explicit opt-in real-extension harness. Never loads a personal browser profile or production URL.
import assert from "node:assert/strict";
import {mkdtemp,readFile,rm,realpath} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {createServer} from "node:http";
import {pathToFileURL} from "node:url";
import {createInterface} from "node:readline/promises";
import {stdin,stdout} from "node:process";
if(process.env.CHAINTRACE_DISPOSABLE_BROWSER!=="1")throw Error("Explicit disposable browser opt-in required");
const [extensionDir,expectedVersion,playwrightEntry]=process.argv.slice(2);
if(process.env.RENDER||process.env.RENDER_SERVICE_ID||process.env.VERCEL||process.env.VERCEL_ENV||process.env.NODE_ENV==="production")throw Error("Hosted or production browser tests prohibited");
if(!extensionDir||!expectedVersion||!playwrightEntry)throw Error("Usage: node tests/browser/metamask-isolated.mjs <reviewed unpacked extension> <exact version> <Playwright entry>");
const dir=await realpath(extensionDir),manifest=JSON.parse(await readFile(join(dir,"manifest.json"),"utf8"));
assert.equal(manifest.version,expectedVersion);
assert(/MetaMask/i.test(manifest.name)||manifest.name==="__MSG_appName__");
const {chromium}=await import(pathToFileURL(await realpath(playwrightEntry)).href);
const profile=await mkdtemp(join(tmpdir(),"chaintrace-wallet-"));
const service=await readFile(new URL("../../src/services/signedWallet.js",import.meta.url));
const server=createServer((req,res)=>{
 if(req.url==="/signedWallet.js"){res.setHeader("Content-Type","text/javascript");return res.end(service);}
 if(req.url!=="/"){res.statusCode=404;return res.end();}
 res.setHeader("Content-Type","text/html");res.end("<!doctype html><title>ChainTrace isolated browser fixture</title><h1>Disposable wallet test only</h1>");
});
let context,rl;
async function bounded(p,ms=120000){let timer;try{return await Promise.race([p,new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error("Fixture wallet prompt timed out")),ms);})]);}finally{clearTimeout(timer);}}
try{
 await new Promise((resolve,reject)=>{server.once("error",reject);server.listen(0,"127.0.0.1",resolve);});
 const origin="http://127.0.0.1:"+server.address().port;
 context=await chromium.launchPersistentContext(profile,{channel:"chromium",headless:false,args:[
  "--disable-extensions-except="+dir,"--load-extension="+dir,
  "--proxy-server=http://127.0.0.1:9","--proxy-bypass-list=localhost;127.0.0.1;[::1]"]});
 const page=await context.newPage();await page.goto(origin);
 await page.waitForFunction(()=>window.ethereum?.isMetaMask===true,{},{timeout:30000});
 assert.equal(await page.evaluate(()=>window.ethereum.isMetaMask),true);
 assert.deepEqual(await page.evaluate(()=>window.ethereum.request({method:"eth_accounts"})),[]);
 // Real injected provider, with an invalid origin: must reject before requesting any wallet permission.
 assert.equal(await page.evaluate(async()=>{const {sendPreparedTransaction}=await import("/signedWallet.js");try{await sendPreparedTransaction({}, {}, {},window.ethereum,"https://example.invalid");return false;}catch{return true;}}),true);
 console.log("PASS: real MetaMask extension injection, fresh profile and hosted-origin rejection.");
 // Manual operator-assisted UI scenarios, no production account or chain.
 if(process.env.CHAINTRACE_BROWSER_INTERACTIVE==="1"){
  rl=createInterface({input:stdin,output:stdout});
  await rl.question("In the disposable profile only, create a fresh wallet, add local Hardhat RPC and select chain 31337. Never import any existing seed. Press Enter after setup: ");
  const pending=page.evaluate(()=>window.ethereum.request({method:"eth_requestAccounts"}));
  console.log("Approve the connection prompt in MetaMask.");
  const accounts=await bounded(pending);assert.equal(accounts.length,1);
  assert.equal(BigInt(await page.evaluate(()=>window.ethereum.request({method:"eth_chainId"}))),31337n);
  console.log("PASS: real wallet connection and isolated chain selection.");
  const message="0x436861696e547261636520666978747572652072656a656374696f6e";
  const rejected=page.evaluate(async({message,address})=>{try{await window.ethereum.request({method:"personal_sign",params:[message,address]});return false;}catch(e){return e.code===4001;}},{message,address:accounts[0]});
  console.log("Reject the fixture signature request in MetaMask.");
  assert.equal(await bounded(rejected),true);
  console.log("PASS: real user rejection.");
 }
}finally{rl?.close();await context?.close();await new Promise(resolve=>server.close(resolve));await rm(profile,{recursive:true,force:true});}
