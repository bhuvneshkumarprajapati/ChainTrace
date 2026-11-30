const { isAddress, ZeroAddress, keccak256, toUtf8Bytes, verifyMessage } = require("ethers");
const { normalize, validDestination } = require("./walletMigrationService");
const CHAIN_ID = 31337;
const CONFIRMATIONS = 2;
const MAX_PRODUCTS = 100;
const MAX_BLOCKS = 100000;
const MAX_LOGS = 20000;
function isolatedMode(env = process.env) {
  return env.NODE_ENV === "test" && env.WALLET_MIGRATION_EXECUTION_ENABLED === "true";
}
function isolatedConfig(env = process.env, dbName = "") {
  if (!isolatedMode(env) || !/^chaintrace_migration_test(?:_[a-z0-9]+)?$/.test(dbName))
    throw Error("Isolated migration execution disabled");
  const url = new URL(env.WALLET_MIGRATION_TEST_RPC || "");
  if (url.protocol !== "http:" || !["127.0.0.1", "localhost", "[::1]"].includes(url.hostname) ||
      url.username || url.password || url.search || url.hash) throw Error("Local test RPC required");
  const contract = normalize(env.WALLET_MIGRATION_TEST_CONTRACT);
  const codeHash = normalize(env.WALLET_MIGRATION_TEST_CODE_HASH);
  if (!isAddress(contract) || contract === ZeroAddress || !/^0x[0-9a-f]{64}$/.test(codeHash))
    throw Error("Pinned test contract and runtime code hash required");
  return { url: url.href, contract, codeHash, chainId: CHAIN_ID };
}
function assertWallets(source, destination) {
  if (!validDestination(source) || !validDestination(destination) || source === destination)
    throw Error("Source or destination is ineligible; manual recovery review required");
}
function productTopic(id) { return keccak256(toUtf8Bytes(id)); }
function inventoryMatches(sourceTopics, destinationTopics, products, moved = []) {
  const expected = new Set(products.map(p => productTopic(p.productId)));
  const movedTopics = new Set(moved.map(productTopic));
  if (expected.size !== products.length || movedTopics.size !== moved.length ||
      [...movedTopics].some(t => !expected.has(t))) return false;
  const source = new Set(sourceTopics);
  const destination = new Set(destinationTopics);
  return source.size + destination.size === expected.size &&
    [...expected].every(t => movedTopics.has(t) ? destination.has(t) && !source.has(t) : source.has(t) && !destination.has(t));
}
function authorizationMessage(m, role) {
  return [
    "ChainTrace isolated wallet migration authorization",
    "Purpose: authorize the exact test migration plan, not a transaction signature.",
    "Migration: " + m._id, "Account: " + m.user, "Role: " + role,
    "Chain ID: " + m.chainId, "Contract: " + m.contract,
    "Source: " + m.source, "Destination: " + m.destination,
    "Inventory hash: " + keccak256(toUtf8Bytes(JSON.stringify(m.products.map(p => [p.productId, p.productHash])))),
    "Nonce: " + m.nonce, "Expires: " + new Date(m.authorizationExpiresAt).toISOString(),
  ].join("\n");
}
function verifyAuthorization(m, role, signature, now = Date.now()) {
  if (!["source", "destination"].includes(role) || new Date(m.authorizationExpiresAt).getTime() <= now ||
      typeof signature !== "string" || !/^0x[0-9a-fA-F]{130}$/.test(signature)) return false;
  try { return normalize(verifyMessage(authorizationMessage(m, role), signature)) === m[role]; }
  catch { return false; }
}
function canCancel(m) {
  return !m.everPrepared && ["REQUESTED", "AUTHORIZED"].includes(m.state) && m.products.every(p => p.state === "PLANNED");
}
module.exports = { isolatedMode, isolatedConfig, assertWallets, productTopic, inventoryMatches,
  authorizationMessage, verifyAuthorization, canCancel, CHAIN_ID, CONFIRMATIONS, MAX_PRODUCTS, MAX_BLOCKS, MAX_LOGS };
