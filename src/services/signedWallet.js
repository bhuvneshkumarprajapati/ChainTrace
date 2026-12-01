// Isolated browser signing only. The API verifies calldata and receipt independently.
export function localOrigin(origin){
  try{const u=new URL(origin);return u.protocol==="http:"&&["localhost","127.0.0.1","[::1]"].includes(u.hostname);}catch{return false;}
}
// Independently construct canonical ABI encoding of registerProduct(string,string).
function pilotCalldata(intent){const bytes=s=>Array.from(new TextEncoder().encode(s),b=>b.toString(16).padStart(2,"0")).join("");const word=n=>BigInt(n).toString(16).padStart(64,"0");const dynamic=s=>{const h=bytes(s);return word(h.length/2)+h.padEnd(Math.ceil(h.length/64)*64,"0");};const a=dynamic(intent.productId),b=dynamic(intent.productHash);return "0x8fbd0dcf"+word(64)+word(64+a.length/2)+a+b;}
// Keccak-256 (Ethereum padding) for the bounded ASCII product ID and fixed ABI selector.
export function cutoverId(s){
 if(typeof s!=="string"||s.length>130||!/^[\x20-\x7e]+$/.test(s))throw Error("Invalid cutover identifier");
 const rc=["1","8082","800000000000808a","8000000080008000","808b","80000001","8000000080008081","8000000000008009","8a","88","80008009","8000000a","8000808b","800000000000008b","8000000000008089","8000000000008003","8000000000008002","8000000000000080","800a","800000008000000a","8000000080008081","8000000000008080","80000001","8000000080008008"].map(x=>BigInt("0x"+x));
 const rot=[0,1,62,28,27,36,44,6,55,20,3,10,43,25,39,41,45,15,21,8,18,2,61,56,14],mask=(1n<<64n)-1n,a=Array(25).fill(0n),bytes=new Uint8Array(136);
 bytes.set(new TextEncoder().encode(s));bytes[s.length]=1;bytes[135]|=128;
 for(let i=0;i<136;i++)a[i>>3]^=BigInt(bytes[i])<<BigInt((i%8)*8);
 const rol=(n,k)=>((n<<BigInt(k))|(n>>BigInt(64-k)))&mask;
 for(const round of rc){const c=Array.from({length:5},(_,x)=>a[x]^a[x+5]^a[x+10]^a[x+15]^a[x+20]),d=c.map((_,x)=>c[(x+4)%5]^rol(c[(x+1)%5],1)),b=Array(25);for(let y=0;y<5;y++)for(let x=0;x<5;x++){const j=x+5*y;a[j]^=d[x];b[y+5*((2*x+3*y)%5)]=rol(a[j],rot[j]);}for(let y=0;y<5;y++)for(let x=0;x<5;x++)a[x+5*y]=b[x+5*y]^((~b[(x+1)%5+5*y])&b[(x+2)%5+5*y]);a[0]^=round;}
 return "0x"+Array.from({length:32},(_,i)=>Number((a[i>>3]>>BigInt((i%8)*8))&255n).toString(16).padStart(2,"0")).join("");
}
function cutoverCalldata(i,c){
 const p=i.cutoverPermit,word=n=>BigInt(n).toString(16).padStart(64,"0"),raw=s=>s.slice(2);
 if(!p||p.releaseId!==c.releaseId||p.productIdHash!==cutoverId(i.productId)||p.productHash!==i.productHash||!eq(p.wallet,i.source)||!hexHash(p.nonce)||/^0x0{64}$/.test(p.nonce)||!Number.isSafeInteger(p.validAfter)||!Number.isSafeInteger(p.expiresAt)||p.validAfter<0||p.expiresAt<=p.validAfter||p.expiresAt-p.validAfter>300||Date.now()<p.validAfter*1000||Date.now()>=p.expiresAt*1000||p.expiresAt*1000!==Date.parse(i.signingExpiresAt)||!Array.isArray(p.signatures)||p.signatures.length!==3||!p.signatures.every(s=>/^0x[0-9a-f]{130}$/.test(s)))throw Error("Cutover permit denied");
 const sig=p.signatures.map(s=>word(65)+raw(s).padEnd(192,"0"));
 return cutoverId("registerAuthorized(bytes32,bytes32,bytes32,uint64,uint64,bytes[3])").slice(0,10)+raw(p.productIdHash)+raw(p.productHash)+raw(p.nonce)+word(p.validAfter)+word(p.expiresAt)+word(192)+word(96)+word(224)+word(352)+sig.join("");
}
const hexAddress=x=>typeof x==="string"&&/^0x[0-9a-fA-F]{40}$/.test(x);
const hexHash=x=>typeof x==="string"&&/^0x[0-9a-fA-F]{64}$/.test(x);
const eq=(a,b)=>typeof a==="string"&&typeof b==="string"&&a.toLowerCase()===b.toLowerCase();
export async function sendPreparedTransaction(tx,capability,intent,provider=window.ethereum,origin=window.location.origin,preSend){
  if(!tx||!localOrigin(origin)||!capability?.enabled||capability.chainId!==31337||intent?.state!=="PREPARED"||
    intent.chainId!==31337||BigInt(tx.chainId)!==31337n||BigInt(tx.value)!==0n||
    !hexAddress(tx.from)||!hexAddress(tx.to)||!eq(tx.from,intent.source)||!eq(tx.to,capability.contract)||!eq(tx.to,intent.contract)||
    !hexHash(intent.genesisHash)||!eq(intent.genesisHash,capability.genesisHash)||!hexHash(intent.preparedBlockHash)||
    !Number.isSafeInteger(intent.nonce)||intent.nonce<0||BigInt(tx.nonce)!==BigInt(intent.nonce)||
    !Number.isSafeInteger(intent.preparedBlock)||intent.preparedBlock<0||
    !/^0x(?:[0-9a-f]{2}){4,}$/i.test(tx.data)||!(new Date(intent.signingExpiresAt).getTime()>Date.now()))
    throw Error("Unexpected or expired isolated transaction configuration.");
  if(capability.pilot&&(Date.parse(capability.expiresAt)<=Date.now()||!Number.isFinite(Date.parse(capability.expiresAt))||capability.productionExecutionAuthorized!==false||!capability.canSign||intent.kind!=="REGISTER_PRODUCT"||!capability.products?.includes(intent.productId)||typeof preSend!=="function"||!/^([A-Z0-9][A-Z0-9_-]{0,99})$/.test(intent.productId)||!hexHash(intent.productHash)||tx.data!==(capability.cutover?cutoverCalldata(intent,capability):pilotCalldata(intent))))throw Error("Pilot scope or authorization unavailable.");
  if(!provider?.request)throw Error("Install MetaMask or a compatible browser wallet.");
  const accounts=await provider.request({method:"eth_requestAccounts"});
  if(!eq(accounts?.[0],tx.from))throw Error("Select the registered signing wallet.");
  async function verifyNetwork(){
    if(BigInt(await provider.request({method:"eth_chainId"}))!==31337n)throw Error("Select the local Hardhat network.");
    const genesis=await provider.request({method:"eth_getBlockByNumber",params:["0x0",false]});
    const prepared=await provider.request({method:"eth_getBlockByNumber",params:["0x"+intent.preparedBlock.toString(16),false]});
    const code=await provider.request({method:"eth_getCode",params:[tx.to,"latest"]});
    if(!eq(genesis?.hash,intent.genesisHash)||!eq(prepared?.hash,intent.preparedBlockHash)||
      !/^0x(?:[0-9a-f]{2})+$/i.test(capability.runtimeCode)||!eq(code,capability.runtimeCode))throw Error("Wallet chain or contract differs from the fixture.");
    for(const tag of ["latest","pending"]){
      if(BigInt(await provider.request({method:"eth_getTransactionCount",params:[tx.from,tag]}))!==BigInt(intent.nonce))throw Error("Original nonce unavailable; recover transaction.");
    }
  }
  await verifyNetwork();
  const current=await provider.request({method:"eth_accounts"});
  if(!eq(current?.[0],tx.from)||BigInt(await provider.request({method:"eth_chainId"}))!==31337n||
    !(new Date(intent.signingExpiresAt).getTime()>Date.now()))throw Error("Wallet account, network or authorization changed.");
  if(capability.pilot){await preSend();await verifyNetwork();if(capability.cutover){if(tx.data!==cutoverCalldata(intent,capability)||await provider.request({method:"eth_call",params:[{from:tx.from,to:tx.to,data:tx.data,value:"0x0"},"latest"]})!=="0x")throw Error("Cutover on-chain preflight denied.");}const latest=await provider.request({method:"eth_accounts"});if(!eq(latest?.[0],tx.from)||BigInt(await provider.request({method:"eth_chainId"}))!==31337n||!(new Date(intent.signingExpiresAt).getTime()>Date.now()))throw Error("Pilot wallet changed.");}
  // Pass only the reviewed fields; never forward arbitrary wallet RPC options.
  return provider.request({method:"eth_sendTransaction",params:[{from:tx.from,to:tx.to,chainId:tx.chainId,nonce:tx.nonce,value:tx.value,data:tx.data}]});
}
