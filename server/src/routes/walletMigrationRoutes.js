const express = require("express");
const bcrypt = require("bcryptjs");
const { rateLimit } = require("express-rate-limit");
const protect = require("../middleware/authMiddleware");
const User = require("../models/User");
const Product = require("../models/Product");
const { normalize, validDestination, sourceOf, createChallenge, messageFor, matchesSignature, reconcile } = require("../services/walletMigrationService");

function createRouter({ UserModel = User, ProductModel = Product, authenticate = protect, checkPassword = bcrypt.compare,
  readProduct = async id => {
    const { getContract, provider } = require("../services/blockchainService");
    // A provider-connected contract can only read; no signing wallet is supplied.
    const network = await provider.getNetwork();
    if (network.chainId !== 11155111n) throw new Error("Unexpected network");
    const result = await getContract(provider).getProduct(id);
    return { exists: result[4], productHash: result[1], manufacturer: result[2], currentOwner: result[3] };
  } } = {}) {
  const router = express.Router();
  const limiter = rateLimit({ windowMs: 300000, limit: 10, keyGenerator: req => String(req.user._id),
    standardHeaders: "draft-8", legacyHeaders: false, message: { success: false, message: "Too many migration requests; retry later", migrationAuthorized: false } });
  const reject = (res, status, message) => res.status(status).json({ success: false, message, migrationAuthorized: false });
  const assigned = (user, destination) => UserModel.exists({ _id: { $ne: user._id },
    walletAddress: new RegExp("^" + destination + "$", "i") });
  const userWithState = id => UserModel.findById(id).select("walletAddress +walletMigrationChallenge +walletMigrationProof");
  // The exact stored source is used for compare-and-set, including empty legacy wallets.
  const sourceFilter = user => user.walletAddress == null
    ? { $or: [{ walletAddress: { $exists: false } }, { walletAddress: null }] }
    : { walletAddress: user.walletAddress };

  router.post("/challenge", authenticate, limiter, async (req, res) => {
    try {
      const destination = normalize(req.body?.destination);
      const password = req.body?.password;
      if (!validDestination(destination) || typeof password !== "string" || !password || password.length > 1024)
        return reject(res, 400, "Valid destination wallet and account password required");
      const user = await UserModel.findById(req.user._id).select("walletAddress +password");
      if (!user || !await checkPassword(password, user.password)) return reject(res, 403, "Account reauthentication failed");
      if (destination === sourceOf(user) || await assigned(user, destination)) return reject(res, 409, "Destination wallet unavailable");
      const challenge = createChallenge(sourceOf(user), destination);
      const update = await UserModel.updateOne({ _id: user._id, ...sourceFilter(user), password: user.password },
        { $set: { walletMigrationChallenge: challenge }, $unset: { walletMigrationProof: 1 } });
      if (!update.matchedCount) return reject(res, 409, "Account changed; retry");
      res.set("Cache-Control", "no-store");
      return res.json({ success: true, message: messageFor(user._id, challenge), expiresAt: challenge.expiresAt, migrationAuthorized: false });
    } catch { return reject(res, 500, "Unable to create migration challenge"); }
  });

  router.post("/verify", authenticate, limiter, async (req, res) => {
    try {
      const user = await userWithState(req.user._id);
      const challenge = user?.walletMigrationChallenge;
      let now = new Date();
      if (!challenge || challenge.expiresAt <= now || challenge.source !== sourceOf(user))
        return reject(res, 409, "Request a fresh migration challenge");
      if (!validDestination(challenge.destination) || challenge.destination === challenge.source || await assigned(user, challenge.destination))
        return reject(res, 409, "Destination wallet unavailable");
      if (!matchesSignature(user._id, challenge, req.body?.signature))
        return reject(res, 403, "Destination signature does not match");
      now = new Date();
      const proof = { source: challenge.source, destination: challenge.destination, verifiedAt: now, expiresAt: new Date(now.getTime() + 900000) };
      const update = await UserModel.updateOne({ _id: user._id, ...sourceFilter(user),
        "walletMigrationChallenge.nonce": challenge.nonce,
        "walletMigrationChallenge.expiresAt": { $gt: now } },
        { $unset: { walletMigrationChallenge: 1 }, $set: { walletMigrationProof: proof } });
      if (!update.modifiedCount) return reject(res, 409, "Challenge expired or already used");
      res.set("Cache-Control", "no-store");
      return res.json({ success: true, destination: proof.destination, expiresAt: proof.expiresAt, migrationAuthorized: false });
    } catch { return reject(res, 500, "Unable to verify destination wallet"); }
  });

  router.get("/status", authenticate, limiter, async (req, res) => {
    try {
      const user = await userWithState(req.user._id);
      if (!user) return reject(res, 401, "Account unavailable");
      const proof = user.walletMigrationProof;
      const verified = Boolean(proof && proof.source === sourceOf(user) && proof.expiresAt > new Date() &&
        validDestination(proof.destination) && !await assigned(user, proof.destination));
      const reconciliation = await reconcile({ Product: ProductModel, user, readProduct });
      res.set("Cache-Control", "no-store");
      return res.json({ success: true, destinationProof: verified ? { destination: proof.destination, expiresAt: proof.expiresAt } : null,
        reconciliation, migrationAuthorized: false });
    } catch { return reject(res, 503, "Reconciliation unavailable; migration remains blocked"); }
  });
  return router;
}
module.exports = createRouter();
module.exports.createRouter = createRouter;
