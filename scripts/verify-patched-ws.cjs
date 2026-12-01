// Verify the pinned candidate against the official npm registry and the downloaded bytes.
// No lifecycle scripts, credentials, production RPCs or wallet data are used.
const assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),path=require("node:path"),crypto=require("node:crypto");
const {execFileSync}=require("node:child_process"),{createRequire}=require("node:module");
const root=path.resolve(__dirname,".."),version="8.23.1",integrity="sha512-1rzWDSN0NOi3tpwgHsQExjWRoKUGtjCkJ2gZRaaRtzhYLboMytOI9pj9PU7yCgY37auqdd4OyLofZDbkeuZmPA==",tarball="https://registry.npmjs.org/ws/-/ws-8.23.1.tgz",gitHead="321d47c8ff234a400b55ec606b8aed589328e24b";
const projects=["server","blockchain"];
function checkLock(project){
 const dir=path.join(root,project),pkg=JSON.parse(fs.readFileSync(path.join(dir,"package.json"))),lock=JSON.parse(fs.readFileSync(path.join(dir,"package-lock.json")));
 assert.equal(pkg.overrides.ws,version);
 const ws=Object.entries(lock.packages).filter(([k])=>/(^|\\/)node_modules\\/ws$/.test(k));
 assert(ws.length>0);
 for(const [,v] of ws){assert.equal(v.version,version);assert.equal(v.resolved,tarball);assert.equal(v.integrity,integrity);}
}
function npm(args,cwd){return JSON.parse(execFileSync("npm",[...args,"--registry=https://registry.npmjs.org/","--json"],{cwd,encoding:"utf8",timeout:90000,maxBuffer:4*1024*1024}));}
function registry(){
 for(const project of projects)checkLock(project);
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),"chaintrace-ws-provenance-"));
 try{
  const meta=npm(["view","ws@"+version],dir);
  assert.equal(meta.name,"ws");assert.equal(meta.version,version);
  assert.equal(meta.dist.tarball,tarball);assert.equal(meta.dist.integrity,integrity);
  assert.equal(String(meta.repository?.url).replace(/^git\\+/,"").replace(/\\.git$/,""),"https://github.com/websockets/ws");
  if(meta.gitHead!==undefined)assert.equal(meta.gitHead,gitHead);
  const packed=npm(["pack","ws@"+version,"--ignore-scripts","--pack-destination",dir],dir);
  assert.equal(packed.length,1);assert.equal(packed[0].filename,"ws-"+version+".tgz");assert.equal(packed[0].integrity,integrity);
  const digest="sha512-"+crypto.createHash("sha512").update(fs.readFileSync(path.join(dir,packed[0].filename))).digest("base64");
  assert.equal(digest,integrity);
  console.log("WS_REGISTRY_VERIFIED "+JSON.stringify({version,tarball,integrity,repository:meta.repository.url,registryGitHead:meta.gitHead??null,reviewedSourceTag:gitHead}));
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
}
function installed(project){
 assert(projects.includes(project));checkLock(project);
 const req=createRequire(path.join(root,project,"package.json"));
 for(const consumer of project==="server"?["ethers"]:["ethers","hardhat"]){
  const consumerReq=createRequire(req.resolve(consumer));
  assert.equal(consumerReq("ws/package.json").version,version);
  assert.equal(typeof consumerReq("ws").WebSocket,"function");
  console.log("WS_INSTALLED_VERIFIED "+JSON.stringify({project,consumer,version}));
 }
}
if(process.argv[2]==="registry"&&process.argv.length===3)registry();
else if(process.argv[2]==="installed"&&process.argv.length===4)installed(process.argv[3]);
else throw Error("Usage: verify-patched-ws.cjs registry | installed server|blockchain");
