// Two separately addressed local read paths; CI does not prove independent live providers.
const {openChain}=require("./signedTransactionService");
const fault=()=>Object.assign(Error("Pilot chain unavailable or inconsistent"),{pilotHalt:"RPC_OR_CANONICAL_DISAGREEMENT",status:409});
async function openPilotChain(c){
 let a,b;
 try{a=await openChain(c);b=await openChain({...c,url:c.secondUrl});if(a.genesisHash!==c.genesisHash||b.genesisHash!==c.genesisHash||a.runtimeCode!==b.runtimeCode)throw Error("Identity mismatch");}
 catch{a?.close();b?.close();throw fault();}
 const agree=method=>async(...args)=>{try{const x=await a[method](...args),y=await b[method](...args);if(JSON.stringify(x)!==JSON.stringify(y))throw Error("Disagreement");return x;}catch{throw fault();}};
 return {genesisHash:a.genesisHash,runtimeCode:a.runtimeCode,checkBefore:agree("checkBefore"),inspect:agree("inspect"),originalBlock:agree("originalBlock"),recoverHash:agree("recoverHash"),close(){a.close();b.close();}};
}
module.exports={openPilotChain};
