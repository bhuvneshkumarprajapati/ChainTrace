const {JsonRpcProvider,FetchRequest,Contract,Interface,keccak256}=require("ethers");
const {localConfig}=require("./hardeningPolicy");
const ABI=["function getProduct(string) view returns (string,string,address,address,bool,uint256)",
 "event ProductRegistered(string indexed productId,address indexed manufacturer,string productHash,uint256 timestamp)",
 "event ProductTransferred(string indexed productId,address indexed from,address indexed to,uint256 timestamp)",
 "event SupplyChainEventAdded(string indexed productId,string eventType,address indexed from,address indexed to,uint256 timestamp)"];
const iface=new Interface(ABI);
// No signer, broadcast, raw RPC or mutable contract exposed. Only explicitly isolated endpoints.
async function openReadOnly(){
 const c=localConfig(),request=new FetchRequest(c.url);request.timeout=10000;
 const getUrl=FetchRequest.createGetUrlFunc();
 request.getUrlFunc=async(req,signal)=>{if(req.url!==c.url)throw Error("RPC URL changed");const r=await getUrl(req,signal);if(r.statusCode>=300&&r.statusCode<400)throw Error("RPC redirect blocked");return r;};
 const p=new JsonRpcProvider(request,undefined,{cacheTimeout:-1});
 try{
  const genesis=await p.getBlock(0),code=await p.getCode(c.contract);
  if(!genesis?.hash||(await p.getNetwork()).chainId!==BigInt(c.chainId)||code==="0x"||keccak256(code)!==c.codeHash)throw Error("Chain identity mismatch");
  const contract=new Contract(c.contract,ABI,p);
  return Object.freeze({identity:Object.freeze({chainId:c.chainId,contract:c.contract,genesisHash:genesis.hash,codeHash:c.codeHash}),
   block:tag=>p.getBlock(tag),receipt:hash=>p.getTransactionReceipt(hash),
   product:(id,block)=>contract.getProduct(id,{blockTag:block}),
   logs:(from,to)=>{if(!Number.isSafeInteger(from)||!Number.isSafeInteger(to)||from<0||to<from||to-from>=100)throw Error("Invalid scan bounds");return p.getLogs({address:c.contract,fromBlock:from,toBlock:to,topics:[[...iface.fragments.filter(x=>x.type==="event").map(x=>x.topicHash)]]});},
   close:()=>p.destroy()});
 }catch(e){p.destroy();throw e;}
}
module.exports={openReadOnly,iface};
