const { JsonRpcProvider, FetchRequest, Contract, Interface, zeroPadValue, keccak256 } = require("ethers");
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
  if (!/^[0-9a-f]{64}$/.test(p.attemptId || "") || !Number.isSafeInteger(p.transactionNonce) || p.transactionNonce < 0 ||
      !Number.isSafeInteger(p.preparedBlock) || p.preparedBlock < 0 || !/^0x[0-9a-f]{64}$/.test(p.preparedBlockHash || ""))
    throw Error("Missing prepared transaction identity");
  return iface.encodeFunctionData("transferProduct", [p.productId, m.destination, "", "Wallet migration " + m._id + ":" + p.attemptId]);
}
function unsignedTransaction(m, p) {
  return { chainId: "0x" + m.chainId.toString(16), from: m.source, to: m.contract, value: "0x0", nonce: "0x" + p.transactionNonce.toString(16), data: txData(m, p) };
}
function validateTransaction(m, p, tx) {
  try {
    return Boolean(tx && BigInt(tx.chainId) === BigInt(m.chainId) && normalize(tx.from) === m.source &&
      normalize(tx.to) === m.contract && tx.value === 0n && tx.nonce === p.transactionNonce &&
      tx.data.toLowerCase() === txData(m, p).toLowerCase());
  } catch { return false; }
}
function validateReceipt(m, p, tx, receipt, canonicalBlock, tip) {
  if (!validateTransaction(m, p, tx) || !receipt || receipt.status !== 1 || receipt.hash !== tx.hash ||
      receipt.blockHash !== canonicalBlock?.hash || receipt.blockNumber !== canonicalBlock?.number ||
      receipt.blockNumber <= p.preparedBlock || tip - receipt.blockNumber + 1 < CONFIRMATIONS) return false;
  const topic = productTopic(p.productId);
  return receipt.logs.some(log => normalize(log.address) === m.contract &&
    log.topics[0] === iface.getEvent("ProductTransferred").topicHash && log.topics[1] === topic &&
    log.topics[2] === zeroPadValue(m.source, 32) && log.topics[3] === zeroPadValue(m.destination, 32));
}
async function createChain(config) {
  const request = new FetchRequest(config.url);
  request.timeout = 10000;
  const getUrl = FetchRequest.createGetUrlFunc();
  request.getUrlFunc = async (req, signal) => {
    if (req.url !== config.url) throw Error("RPC URL changed");
    const response = await getUrl(req, signal);
    if (response.statusCode >= 300 && response.statusCode < 400) throw Error("RPC redirects forbidden");
    return response;
  };
  const provider = new JsonRpcProvider(request, undefined, { cacheTimeout: -1 });
  let genesisHash;
  try {
    const code = await provider.getCode(config.contract);
    if ((await provider.getNetwork()).chainId !== BigInt(CHAIN_ID) || code === "0x" ||
      keccak256(code) !== config.codeHash) throw Error("Wrong chain or contract");
    genesisHash = (await provider.getBlock(0))?.hash;
    if (!genesisHash) throw Error("Genesis block unavailable");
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
    genesisHash,
    close: () => provider.destroy(),
    async prepareAttempt(m) {
      const block = await provider.getBlock("latest");
      if (!block) throw Error("Missing chain head");
      const latest = await provider.getTransactionCount(m.source, block.number);
      const pending = await provider.getTransactionCount(m.source, "pending");
      if (latest !== pending || (await provider.getBlock("latest"))?.hash !== block.hash) throw Error("Pending source transactions or changed head");
      return { transactionNonce: latest, preparedBlock: block.number, preparedBlockHash: block.hash };
    },
    async canReissue(m, p) {
      return (await provider.getBlock(p.preparedBlock))?.hash === p.preparedBlockHash &&
        await provider.getTransactionCount(m.source, "latest") === p.transactionNonce &&
        await provider.getTransactionCount(m.source, "pending") === p.transactionNonce;
    },
    async reconcile(m, moved = []) {
      const block = await provider.getBlock("latest");
      if (!block || await provider.getCode(m.source, block.number) !== "0x" ||
          await provider.getCode(m.destination, block.number) !== "0x" || !inventoryMatches(await holdings(m.source, block.number), await holdings(m.destination, block.number), m.products, moved))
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
      if ((await provider.getBlock(p.preparedBlock))?.hash !== p.preparedBlockHash) throw Error("Preparation block reorganized");
      const tx = await provider.getTransaction(hash);
      if (!validateTransaction(m, p, tx) || tx.hash !== hash) throw Error("Unknown or unrelated transaction");
      const receipt = await provider.getTransactionReceipt(hash);
      if (!receipt) return { state: "SUBMITTED" };
      const tip = await provider.getBlockNumber();
      const block = await provider.getBlock(receipt.blockNumber);
      if (tip - receipt.blockNumber + 1 < CONFIRMATIONS) return { state: "SUBMITTED" };
      if (receipt.hash !== tx.hash || receipt.blockHash !== block?.hash || receipt.blockNumber !== block?.number || receipt.blockNumber <= p.preparedBlock) throw Error("Noncanonical receipt");
      if (receipt.status === 0) return { state: "REVERTED", blockNumber: receipt.blockNumber, blockHash: receipt.blockHash };
      if (!validateReceipt(m, p, tx, receipt, block, tip)) throw Error("Receipt validation failed");
      const item = await contract.getProduct(p.productId);
      if (!item[4] || item[1] !== p.productHash || normalize(item[3]) !== m.destination) throw Error("Confirmed owner mismatch");
      return { state: "CONFIRMED", blockNumber: receipt.blockNumber, blockHash: receipt.blockHash };
    },
  };
}
module.exports = { createChain, unsignedTransaction, validateTransaction, validateReceipt, iface };
