// Isolated browser signing only. The API verifies calldata and receipt independently.
export function localOrigin(origin){
  try{const u=new URL(origin);return u.protocol==="http:"&&["localhost","127.0.0.1","[::1]"].includes(u.hostname);}catch{return false;}
}
// Independently construct canonical ABI encoding of registerProduct(string,string).
function pilotCalldata(intent){const bytes=s=>Array.from(new TextEncoder().encode(s),b=>b.toString(16).padStart(2,"0")).join("");const word=n=>BigInt(n).toString(16).padStart(64,"0");const dynamic=s=>{const h=bytes(s);return word(h.length/2)+h.padEnd(Math.ceil(h.length/64)*64,"0");};const a=dynamic(intent.productId),b=dynamic(intent.productHash);return "0x8fbd0dcf"+word(64)+word(64+a.length/2)+a+b;}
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
  if(capability.pilot&&(Date.parse(capability.expiresAt)<=Date.now()||!Number.isFinite(Date.parse(capability.expiresAt))||capability.productionExecutionAuthorized!==false||!capability.canSign||intent.kind!=="REGISTER_PRODUCT"||!capability.products?.includes(intent.productId)||typeof preSend!=="function"||!/^([A-Z0-9][A-Z0-9_-]{0,99})$/.test(intent.productId)||!hexHash(intent.productHash)||tx.data!==pilotCalldata(intent)))throw Error("Pilot scope or authorization unavailable.");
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
  if(capability.pilot){await preSend();await verifyNetwork();const latest=await provider.request({method:"eth_accounts"});if(!eq(latest?.[0],tx.from)||BigInt(await provider.request({method:"eth_chainId"}))!==31337n||!(new Date(intent.signingExpiresAt).getTime()>Date.now()))throw Error("Pilot wallet changed.");}
  // Pass only the reviewed fields; never forward arbitrary wallet RPC options.
  return provider.request({method:"eth_sendTransaction",params:[{from:tx.from,to:tx.to,chainId:tx.chainId,nonce:tx.nonce,value:tx.value,data:tx.data}]});
}
