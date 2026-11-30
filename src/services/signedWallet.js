// Never send a transaction unless the server has explicitly enabled its isolated fixture.
export async function sendPreparedTransaction(tx, capability, provider=window.ethereum) {
  if (!capability?.enabled || capability.chainId!==31337 || BigInt(tx.chainId)!==31337n ||
    tx.to.toLowerCase()!==capability.contract.toLowerCase() || BigInt(tx.value)!==0n)
    throw new Error("Unexpected isolated transaction configuration.");
  if (!provider?.request) throw new Error("Install MetaMask or a compatible browser wallet.");
  const accounts=await provider.request({method:"eth_requestAccounts"});
  if (accounts?.[0]?.toLowerCase()!==tx.from.toLowerCase()) throw new Error("Select the registered signing wallet.");
  if (BigInt(await provider.request({method:"eth_chainId"}))!==31337n) throw new Error("Select the local Hardhat network.");
  // Recheck immediately before the explicit wallet approval prompt.
  const current=await provider.request({method:"eth_accounts"});
  if(current?.[0]?.toLowerCase()!==tx.from.toLowerCase()) throw new Error("Wallet account changed.");
  return provider.request({method:"eth_sendTransaction",params:[tx]});
}
