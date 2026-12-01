// No reviewer or user private keys are accepted by the API.
const {Interface,id,TypedDataEncoder,verifyTypedData,Signature,ZeroAddress,ZeroHash}=require("ethers");
const {exact}=require("./operationalEvidence");
const ABI=[
 "function registerAuthorized(bytes32,bytes32,bytes32,uint64,uint64,bytes[3])",
 "function halt()","function halted() view returns(bool)","function releaseId() view returns(bytes32)",
 "function securityReviewer() view returns(address)","function operationsReviewer() view returns(address)","function projectOwner() view returns(address)","function haltOperator() view returns(address)",
 "function startsAt() view returns(uint64)","function endsAt() view returns(uint64)","function DOMAIN_SEPARATOR() view returns(bytes32)","function registeredCount() view returns(uint256)",
 "function scope(bytes32) view returns(address wallet,bytes32 productHash)","function products(bytes32) view returns(bytes32 productHash,address owner,uint64 registeredAt)","function usedNonce(bytes32) view returns(bool)",
 "event PilotRegistered(bytes32 indexed productIdHash,address indexed wallet,bytes32 indexed nonce,bytes32 productHash,bytes32 releaseId,uint64 expiresAt,uint64 registeredAt)",
 "event PilotHalted(address indexed operator,uint64 timestamp)"
];
const iface=new Interface(ABI),types={Registration:[{name:"releaseId",type:"bytes32"},{name:"productIdHash",type:"bytes32"},{name:"productHash",type:"bytes32"},{name:"wallet",type:"address"},{name:"nonce",type:"bytes32"},{name:"validAfter",type:"uint64"},{name:"expiresAt",type:"uint64"}]};
const domain=contract=>({name:"ChainTrace Disposable Cutover",version:"1",chainId:31337,verifyingContract:contract});
const addr=x=>typeof x==="string"&&/^0x[a-f0-9]{40}$/.test(x)&&x!==ZeroAddress;
const hash=x=>typeof x==="string"&&/^0x[a-f0-9]{64}$/.test(x)&&x!==ZeroHash;
const releaseFor=(commit,genesis,db)=>id("ChainTrace disposable cutover v1:"+commit+":"+genesis+":"+db);
function verifyPermit(p,i,contract,reviewers,release){
 if(!exact(p,["releaseId","productIdHash","productHash","wallet","nonce","validAfter","expiresAt","signatures"])||p.releaseId!==release||p.productIdHash!==id(i.productId)||p.productHash!==i.productHash||p.wallet!==i.source||!hash(p.nonce)||!Number.isSafeInteger(p.validAfter)||!Number.isSafeInteger(p.expiresAt)||p.validAfter<0||p.expiresAt<=p.validAfter||p.expiresAt-p.validAfter>300||!Array.isArray(p.signatures)||p.signatures.length!==3)throw Error("Cutover permit scope denied");
 const {signatures,...value}=p;
 for(let j=0;j<3;j++){const s=signatures[j];if(typeof s!=="string"||!/^0x[a-f0-9]{130}$/.test(s)||Signature.from(s).serialized!==s||verifyTypedData(domain(contract),types,value,s).toLowerCase()!==reviewers[j])throw Error("Cutover signature denied");}
 return p;
}
function validatePlan(p,c){
 const x=p.cutover;
 if(!exact(x,["releaseId","reviewers","operatorWallet","permits"])||x.releaseId!==releaseFor(c.commit,c.genesisHash,c.dbName)||!Array.isArray(x.reviewers)||x.reviewers.length!==3||!x.reviewers.every(addr)||!addr(x.operatorWallet)||new Set([...x.reviewers,x.operatorWallet,...p.accounts.map(a=>a.wallet)]).size!==4+p.accounts.length||!exact(x.permits,p.products.map(a=>a.id)))throw Error("Cutover plan identity denied");
 const nonces=new Set();
 for(const product of p.products){const source=p.accounts.find(a=>a.id===product.account).wallet;const permit=verifyPermit(x.permits[product.id],{productId:product.id,productHash:product.hash,source},c.contract,x.reviewers,x.releaseId);if(permit.validAfter*1000<Date.parse(p.startsAt)||permit.expiresAt*1000>Date.parse(p.expiresAt)||nonces.has(permit.nonce))throw Error("Cutover permit window or nonce denied");nonces.add(permit.nonce);}
}
function dataFor(i){const p=i.cutoverPermit;return iface.encodeFunctionData("registerAuthorized",[p.productIdHash,p.productHash,p.nonce,p.validAfter,p.expiresAt,p.signatures]);}
module.exports={ABI,iface,types,domain,releaseFor,validatePlan,verifyPermit,dataFor,TypedDataEncoder};
