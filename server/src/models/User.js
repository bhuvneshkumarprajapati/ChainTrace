const mongoose = require("mongoose");

const userSchema = new mongoose.Schema(
  {
    // ====================
    // User Name
    // ====================
    name: {
      type: String,
      required: true,
      trim: true,
    },

    // ====================
    // Email
    // ====================
    email: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
    },

    // ====================
    // Password
    // ====================
    password: {
      type: String,
      required: true,
      minlength: 6,
    },

    // ====================
    // Organization
    // ====================
    organization: {
      type: String,
      trim: true,
      default: "",
    },

    // ====================
    // User Role
    // ====================
    role: {
      type: String,
      enum: [
        "ADMIN",
        "MANUFACTURER",
        "SUPPLIER",
        "DISTRIBUTOR",
        "RETAILER",
        "CUSTOMER",
      ],
      default: "CUSTOMER",
    },

    // ====================
    // Blockchain Wallet
    // ====================
    walletProof: {
      address: { type: String, lowercase: true },
      verifiedAt: Date,
    },
    walletChallenge: {
      type: new mongoose.Schema({
        nonce: String,
        address: String,
        expiresAt: Date,
      }, { _id: false }),
      select: false,
    },
    walletMigrationChallenge: {
      type: new mongoose.Schema({
        nonce: String, source: String, destination: String, expiresAt: Date,
      }, { _id: false }),
      select: false,
    },
    walletMigrationProof: {
      type: new mongoose.Schema({
        source: String, destination: String, verifiedAt: Date, expiresAt: Date,
      }, { _id: false }),
      select: false,
    },
    walletAddress: {
      type: String,
      trim: true,
      lowercase: true,
      default: "",
    },
  },
  {
    timestamps: true,
  }
);

// ====================
// Create User Model
// ====================
const User = mongoose.model("User", userSchema);

module.exports = User;