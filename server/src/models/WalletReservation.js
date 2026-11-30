const mongoose = require("mongoose");
// _id is a unique, atomic reservation key. Never auto-expire a reservation
// while any unsigned or submitted transaction could still be broadcast.
const schema = new mongoose.Schema({
  _id: String,
  migration: { type: mongoose.Schema.Types.ObjectId, required: true, ref: "WalletMigration" },
  user: { type: mongoose.Schema.Types.ObjectId, required: true, ref: "User" },
  kind: { type: String, enum: ["LOCK", "DESTINATION", "TRANSACTION", "ACTIVE"], required: true },
  productId: String, attemptId: String,
}, { timestamps: true, autoCreate: false, autoIndex: false });
module.exports = mongoose.model("WalletReservation", schema);
