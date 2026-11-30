const mongoose = require("mongoose");
const productSchema = new mongoose.Schema({
  productId: { type: String, required: true }, productHash: { type: String, required: true },
  state: { type: String, enum: ["PLANNED", "PREPARED", "SUBMITTED", "REVERTED", "CONFIRMED"], default: "PLANNED" },
  attemptId: String, transactionNonce: Number, preparedBlock: Number, preparedBlockHash: String,
  transactionHash: String, blockNumber: Number, blockHash: String,
}, { _id: false });
const schema = new mongoose.Schema({
  user: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, index: true },
  source: { type: String, required: true }, destination: { type: String, required: true },
  chainId: { type: Number, required: true }, contract: { type: String, required: true },
  codeHash: { type: String, required: true }, genesisHash: { type: String, required: true }, nonce: { type: String, required: true, select: false },
  authorizationExpiresAt: { type: Date, required: true },
  authorizedAt: Date,
  everPrepared: { type: Boolean, default: false },
  state: { type: String, enum: ["REQUESTED", "AUTHORIZED", "EXECUTING", "RECOVERY_REQUIRED", "COMPLETED", "CANCELLED"], required: true },
  products: [productSchema],
  revision: { type: Number, default: 0 },
}, { timestamps: true, autoCreate: false, autoIndex: false });
module.exports = mongoose.model("WalletMigration", schema);
