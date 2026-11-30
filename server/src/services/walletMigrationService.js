const { isAddress, verifyMessage, HDNodeWallet, ZeroAddress } = require("ethers");
const { randomBytes } = require("node:crypto");

const publicWallets = new Set(Array.from({ length: 20 }, (_, i) =>
  HDNodeWallet.fromPhrase("test test test test test test test test test test test junk", undefined,
    "m/44'/60'/0'/0/" + i).address.toLowerCase()
));
const normalize = value => typeof value === "string" ? value.trim().toLowerCase() : "";
const validDestination = value => isAddress(value) && value !== ZeroAddress && !publicWallets.has(value);
const sourceOf = user => normalize(user.walletAddress);
const MAX_PRODUCTS = 50;

function createChallenge(source, destination, now = Date.now()) {
  return { source, destination, nonce: randomBytes(32).toString("hex"), expiresAt: new Date(now + 300000) };
}
function messageFor(userId, challenge) {
  return [
    "ChainTrace destination wallet proof",
    "Domain: chain-trace-red.vercel.app",
    "Purpose: verify destination wallet only; no migration or transaction is authorized.",
    "Account: " + userId,
    "Existing wallet: " + (challenge.source || "(none)"),
    "Destination wallet: " + challenge.destination,
    "Nonce: " + challenge.nonce,
    "Expires: " + new Date(challenge.expiresAt).toISOString(),
  ].join("\n");
}
function matchesSignature(userId, challenge, signature) {
  if (typeof signature !== "string" || !/^0x[0-9a-fA-F]{130}$/.test(signature)) return false;
  try { return normalize(verifyMessage(messageFor(userId, challenge), signature)) === challenge.destination; }
  catch { return false; }
}

// Bounded, read-only review of database-linked products. Not a global inventory
// or authorization; unknown or inaccessible chain state is never treated as clear.
async function reconcile({ Product, user, readProduct }) {
  const query = { $or: [{ currentOwner: user._id }, { manufacturer: user._id }] };
  const records = await Product.find(query).select("productId productHash currentOwner manufacturer").sort({ _id: 1 }).limit(MAX_PRODUCTS + 1).lean();
  const source = sourceOf(user);
  const items = [];
  const inspect = async record => {
    const owned = String(record.currentOwner) === String(user._id);
    const manufactured = String(record.manufacturer) === String(user._id);
    let result;
    try {
      let timer;
      let chain;
      try {
        chain = await Promise.race([readProduct(record.productId),
          new Promise((_, reject) => { timer = setTimeout(() => reject(new Error("RPC timeout")), 2000); })]);
      } finally { clearTimeout(timer); }
      if (!chain || !chain.exists) result = "NOT_ON_CHAIN";
      else if (chain.productHash !== record.productHash) result = "HASH_MISMATCH";
      else if (owned && (!isAddress(source) || source === ZeroAddress || normalize(chain.currentOwner) !== source)) result = "OWNER_MISMATCH";
      else if (manufactured && (!isAddress(source) || source === ZeroAddress || normalize(chain.manufacturer) !== source)) result = "MANUFACTURER_HISTORY_REVIEW";
      else if (owned) result = "OWNERSHIP_MATCHED";
      else result = "HISTORICAL_MANUFACTURER_LINK";
    } catch { result = "CHAIN_UNAVAILABLE"; }
    return { productId: record.productId, owned, manufactured, result };
  };
  for (let offset = 0; offset < Math.min(records.length, MAX_PRODUCTS); offset += 10) {
    items.push(...await Promise.all(records.slice(offset, Math.min(offset + 10, MAX_PRODUCTS)).map(inspect)));
  }
  const truncated = records.length > MAX_PRODUCTS;
  return {
    scope: "DATABASE_LINKED_PRODUCTS_ONLY",
    items, truncated,
    assessment: truncated || items.some(item => !["OWNERSHIP_MATCHED", "HISTORICAL_MANUFACTURER_LINK"].includes(item.result))
      ? "RECONCILIATION_REQUIRED" : items.length ? "LINKED_PRODUCTS_REQUIRE_REVIEW" : "NO_DATABASE_LINKS_FOUND",
    migrationAuthorized: false,
  };
}
module.exports = { normalize, validDestination, sourceOf, createChallenge, messageFor, matchesSignature, reconcile };
