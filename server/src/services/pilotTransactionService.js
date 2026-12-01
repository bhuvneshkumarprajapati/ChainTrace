// Two separately addressed local read paths; CI does not prove independent live providers.
const {openChain}=require("./signedTransactionService");
const fault=()=>Object.assign(Error("Pilot chain unavailable or inconsistent"),{pilotHalt:"RPC_OR_CANONICAL_DISAGREEMENT",status:409});
async function openPilotChain(c){
 let a,b;
 try{const open=c.cutover?require("./cutoverChain").openCutoverChain:openChain;if(c.cutover)c={...c,plan:(await require("./pilotStateService").load(c)).p};a=await open(c);b=await open({...c,url:c.secondUrl});if(a.genesisHash!==c.genesisHash||b.genesisHash!==c.genesisHash||a.runtimeCode!==b.runtimeCode)throw Error("Identity mismatch");}
 catch{a?.close();b?.close();throw fault();}
 const agree=method=>async(...args)=>{try{const [x,y]=await Promise.all([a[method](...args),b[method](...args)]);if(JSON.stringify(x)!==JSON.stringify(y))throw Error("Disagreement");if(method==="inspect"||method==="checkBefore"){const [againA,againB]=await Promise.all([a[method](...args),b[method](...args)]);if(JSON.stringify(x)!==JSON.stringify(againA)||JSON.stringify(x)!==JSON.stringify(againB))throw Error("Evidence changed");}return x;}catch{throw fault();}};
 return {genesisHash:a.genesisHash,runtimeCode:a.runtimeCode,...(c.cutover?{halted:agree("halted")}:{}),checkBefore:agree("checkBefore"),inspect:agree("inspect"),originalBlock:agree("originalBlock"),recoverHash:agree("recoverHash"),close(){a.close();b.close();}};
}
module.exports={openPilotChain};
