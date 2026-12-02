const {offline,observation,sha,commitValid}=require("../src/services/operationalEvidence");
const {assess,config}=require("../src/services/ethereumFinalityAdapter");
const {read,write}=require("./evidence-files");
(async()=>{
 offline();if(process.argv.length!==5)throw Error("Usage");const [commit,inputPath,out]=process.argv.slice(2);
 if(!commitValid(commit))throw Error("Commit required");
 const b=read(inputPath,65536),input=JSON.parse(b.toString("utf8"));if(!input||Object.keys(input).sort().join(",")!=="hash,operation"||typeof input.hash!=="string"||!/^0x[a-f0-9]{64}$/.test(input.hash))throw Error("Invalid reviewed operation");
 const {identity}=config();let result,checks={provider_independence:"UNVERIFIED",chain_identity:"NOT_RUN",historical_code:"NOT_RUN",finality:"NOT_RUN",event_provenance:"NOT_RUN"};
 try{result=await assess(input.hash,{operation:input.operation});if(result.status!=="FINALIZED"||!result.eventVerified)throw Error("Not finalized");Object.assign(checks,{chain_identity:"PASS",historical_code:"PASS",finality:"PASS",event_provenance:"PASS"});}catch{checks.finality="FAIL";}
 const r=observation("sepolia",commit,checks,{details:{chainId:identity.chainId,contract:identity.contract,genesisHash:identity.genesisHash,codeHash:identity.codeHash,operationSha256:sha(b),transactionHash:input.hash,...(result?{blockNumber:result.blockNumber,blockHash:result.blockHash,logIndex:result.logIndex,transactionIndex:result.transactionIndex}:{})}});
 write(out,r);console.log(JSON.stringify({result:r.result,checks:r.checks}));if(r.result!=="PASS")process.exitCode=1;
})().catch(()=>{console.error("Live RPC evidence collection blocked.");process.exitCode=1;});
