const { JsonRpcProvider, Contract, Interface, zeroPadValue, keccak256 } = require("ethers");
const { normalize } = require("./walletMigrationService");
const { CHAIN_ID, CONFIRMATIONS, MAX_BLOCKS, MAX_LOGS, inventoryMatches, productTopic } = require("./migrationExecutionPolicy");
const ABI = [
  "function getProduct(string) view returns (string,string,address,address,bool,uint256)",
  "function transferProduct(string,address,string,string)",
  "event ProductRegistered(string indexed productId,address indexed manufacturer,string productHash,uint256 timestamp)",
  "event ProductTransferred(string indexed productId,address indexed from,address indexed to,uint256 timestamp)",
];
const iface = new Interface(ABI);
function txData(m, p) {
  return iface.encodeFunctionData("transferProduct", [p.productId, m.destination, "", "Wallet migration " + m._id]);
}
function unsignedTransaction(m, p) {
  return { chainId: "0x" + m.chainId.toString(16), from: m.source, to: m.contract, value: "0x0", data: txData(m, p) };
}
function validateTransaction(m, p, tx) {
  return Boolean(tx && BigInt(tx.chainId) === BigInt(m.chainId) && normalize(tx.from) === m.source &&
    normalize(tx.to) === m.contract && tx.value === 0n && tx.data.toLowerCase() === txData(m, p).toLowerCase());
}
function validateReceipt(m, p, tx, receipt, canonicalBlock, tip) {
  if (!validateTransaction(m, p, tx) || !receipt || receipt.status !== 1 || receipt.hash !== tx.hash ||
      receipt.blockHash !== canonicalBlock?.hash || tip - receipt.blockNumber + 1 < CONFIRMATIONS) return false;
  const topic = productTopic(p.productId);
  return receipt.logs.some(log => normalize(log.address) === m.contract &&
    log.topics[0] === iface.getEvent("ProductTransferred").topicHash && log.topics[1] === topic &&
    log.topics[2] === zeroPadValue(m.source, 32) && log.topics[3] === zeroPadValue(m.destination, 32));
}
async function createChain(config) {
  const provider = new JsonRpcProvider(config.url, undefined, { cacheTimeout: -1 });
  try {
    const code = await provider.getCode(config.contract);
    if ((await provider.getNetwork()).chainId !== BigInt(CHAIN_ID) || code === "0x" ||
      keccak256(code) !== config.codeHash) throw Error("Wrong chain or contract");
  } catch (err) { provider.destroy(); throw err; }
  const contract = new Contract(config.contract, ABI, provider);
  async function holdings(address, block) {
    if (block > MAX_BLOCKS) throw Error("Local inventory scan limit exceeded");
    const indexed = zeroPadValue(address, 32);
    const register = iface.getEvent("ProductRegistered").topicHash;
    const transfer = iface.getEvent("ProductTransferred").topicHash;
    const logs = new Map();
    for (let start = 0; start <= block; start += 2000) {
      const end = Math.min(block, start + 1999);
      const filters = [[register, null, indexed], [transfer, null, indexed], [transfer, null, null, indexed]];
      for (const topics of filters) {
        const batch = await provider.getLogs({ address: config.contract, fromBlock: start, toBlock: end, topics });
        for (const log of batch) logs.set(log.transactionHash + ":" + log.index, log);
        if (logs.size > MAX_LOGS) throw Error("Inventory log limit exceeded");
      }
    }
    const owned = new Set();
    for (const log of [...logs.values()].sort((a,b) => a.blockNumber - b.blockNumber || a.index - b.index)) {
      if (log.topics[0] === register) owned.add(log.topics[1]);
      else {
        if (log.topics[2] === indexed) owned.delete(log.topics[1]);
        if (log.topics[3] === indexed) owned.add(log.topics[1]);
      }
    }
    return [...owned];
  }
  return {
    close: () => provider.destroy(),
    async reconcile(m, moved = []) {
      const block = await provider.getBlock("latest");
      if (!block || !inventoryMatches(await holdings(m.source, block.number), await holdings(m.destination, block.number), m.products, moved))
        throw Error("Complete source/destination inventory mismatch");
      for (const p of m.products) {
        const item = await contract.getProduct(p.productId, { blockTag: block.number });
        if (!item[4] || item[1] !== p.productHash || normalize(item[3]) !== (moved.includes(p.productId) ? m.destination : m.source))
          throw Error("Product ownership or hash mismatch");
      }
      if ((await provider.getBlock(block.number))?.hash !== block.hash ||
          (await provider.getBlock("latest"))?.hash !== block.hash) throw Error("Chain changed during inventory scan; retry");
    },
    async inspect(m, p, hash) {
      const tx = await provider.getTransaction(hash);
      if (!validateTransaction(m, p, tx)) throw Error("Unknown or unrelated transaction");
      const receipt = await provider.getTransactionReceipt(hash);
      if (!receipt) return { state: "SUBMITTED" };
      const tip = await provider.getBlockNumber();
      const block = await provider.getBlock(receipt.blockNumber);
      if (tip - receipt.blockNumber + 1 < CONFIRMATIONS) return { state: "SUBMITTED" };
      if (receipt.hash !== tx.hash || receipt.blockHash !== block?.hash) throw Error("Noncanonical receipt");
      if (receipt.status === 0) return { state: "REVERTED", blockNumber: receipt.blockNumber, blockHash: receipt.blockHash };
      if (!validateReceipt(m, p, tx, receipt, block, tip)) throw Error("Receipt validation failed");
      const item = await contract.getProduct(p.productId);
      if (!item[4] || item[1] !== p.productHash || normalize(item[3]) !== m.destination) throw Error("Confirmed owner mismatch");
      return { state: "CONFIRMED", blockNumber: receipt.blockNumber, blockHash: receipt.blockHash };
    },
  };
}
module.exports = { createChain, unsignedTransaction, validateTransaction, validateReceipt, iface };
