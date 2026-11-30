const assert = require("node:assert/strict");
const express = require("express");
const { Wallet, ZeroAddress } = require("ethers");
const { createRouter } = require("../src/routes/walletMigrationRoutes");
const { reconcile } = require("../src/services/walletMigrationService");

async function main() {
  const oldWallet = Wallet.createRandom(), destination = Wallet.createRandom(), wrong = Wallet.createRandom();
  const user = { _id: "account", password: "stored-hash", walletAddress: oldWallet.address.toLowerCase() };
  let occupied = false;
  const UserModel = {
    findById: () => ({ select: async () => user }),
    exists: async () => occupied,
    updateOne: async (filter, update) => {
      if (filter.walletAddress !== user.walletAddress || (filter.password && filter.password !== user.password)) return { matchedCount: 0, modifiedCount: 0 };
      if (filter["walletMigrationChallenge.nonce"] && (user.walletMigrationChallenge?.nonce !== filter["walletMigrationChallenge.nonce"] ||
        !(user.walletMigrationChallenge.expiresAt > filter["walletMigrationChallenge.expiresAt"].$gt))) return { matchedCount: 0, modifiedCount: 0 };
      Object.assign(user, update.$set);
      for (const key of Object.keys(update.$unset || {})) delete user[key];
      return { matchedCount: 1, modifiedCount: 1 };
    },
  };
  let rows = [{ productId: "P1", productHash: "hash", currentOwner: user._id, manufacturer: user._id }];
  const ProductModel = { find: () => ({ select: () => ({ sort: () => ({ limit: n => ({ lean: async () => rows.slice(0, n) }) }) }) }) };
  let chain = { exists: true, productHash: "hash", currentOwner: oldWallet.address, manufacturer: oldWallet.address };
  const readProduct = async () => { if (!chain) throw Error("offline"); return chain; };
  const authenticate = (req, res, next) => {
    if (!req.headers.authorization) return res.sendStatus(401);
    req.user = user; next();
  };
  const app = express(); app.use(express.json());
  app.use("/migration", createRouter({ UserModel, ProductModel, authenticate, checkPassword: async password => password === "correct", readProduct }));
  const server = app.listen(0, "127.0.0.1");
  try {
    await new Promise(resolve => server.once("listening", resolve));
    const call = async (route, body, auth = true) => {
      const res = await fetch("http://127.0.0.1:" + server.address().port + "/migration/" + route, {
        method: body === undefined ? "GET" : "POST", headers: { "Content-Type": "application/json", ...(auth ? { Authorization: "test" } : {}) },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });
      return { status: res.status, body: res.status === 401 ? null : await res.json() };
    };
    const start = (address = destination.address, password = "correct") => call("challenge", { destination: address, password });
    assert.equal((await call("status", undefined, false)).status, 401);
    assert.equal((await start(ZeroAddress)).status, 400);
    assert.equal((await start("0x70997970c51812dc3a010c7d01b50e0d17dc79c8")).status, 400);
    assert.equal((await start(destination.address, "wrong")).status, 403);
    occupied = true;
    assert.equal((await start()).status, 409);
    occupied = false;
    let challenge = await start();
    assert.equal(challenge.status, 200);
    assert.equal(challenge.body.migrationAuthorized, false);
    assert.equal((await call("verify", { signature: await wrong.signMessage(challenge.body.message) })).status, 403);
    const signature = await destination.signMessage(challenge.body.message);
    const results = await Promise.all([call("verify", { signature }), call("verify", { signature })]);
    assert.deepEqual(results.map(r => r.status).sort(), [200, 409]);
    assert.equal(user.walletAddress, oldWallet.address.toLowerCase());
    assert.equal(user.walletMigrationChallenge, undefined);
    const status = await call("status");
    assert.equal(status.body.destinationProof.destination, destination.address.toLowerCase());
    assert.equal(status.body.migrationAuthorized, false);
    assert.equal(status.body.reconciliation.items[0].result, "OWNERSHIP_MATCHED");
    assert.equal((await start()).status, 200);
    assert.equal((await start()).status, 429);
    const review = () => reconcile({ Product: ProductModel, user, readProduct });
    chain.currentOwner = wrong.address;
    assert.equal((await review()).items[0].result, "OWNER_MISMATCH");
    chain.currentOwner = oldWallet.address;
    chain.productHash = "wrong";
    assert.equal((await review()).items[0].result, "HASH_MISMATCH");
    chain.exists = false;
    assert.equal((await review()).items[0].result, "NOT_ON_CHAIN");
    chain = null;
    assert.equal((await review()).items[0].result, "CHAIN_UNAVAILABLE");
    rows = Array.from({ length: 51 }, (_, i) => ({ productId: "P" + i, currentOwner: user._id }));
    assert.equal((await review()).truncated, true);
    rows = [];
    assert.equal((await review()).migrationAuthorized, false);
    console.log("Wallet migration foundation tests passed");
  } finally { await new Promise(resolve => server.close(resolve)); }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
