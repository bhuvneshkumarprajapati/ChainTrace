const mongoose = require("mongoose");

const auditLogSchema = new mongoose.Schema(
  {
    user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
    },

    action: {
      type: String,
      required: true,
      enum: [
        "LOGIN",
        "REGISTER",

        "PRODUCT_REGISTERED",
        "PRODUCT_TRANSFERRED",
        "PRODUCT_STATUS_UPDATED",
        "PRODUCT_VERIFIED",

        "ROLE_CHANGED",
        "USER_DELETED",
        "SUPPLY_CHAIN_EVENT",
        "SIGNED_OPERATION_PREPARED",
        "SIGNED_OPERATION_SUBMITTED",
        "SIGNED_OPERATION_RECOVERY_REQUIRED",
        "WALLET_MIGRATION_REQUESTED",
        "WALLET_MIGRATION_AUTHORIZED",
        "WALLET_MIGRATION_TX_PREPARED",
        "WALLET_MIGRATION_TX_SUBMITTED",
        "WALLET_MIGRATION_TX_CONFIRMED",
        "WALLET_MIGRATION_RECOVERY_REQUIRED",
        "WALLET_MIGRATION_COMPLETED",
        "WALLET_MIGRATION_CANCELLED",
      ],
    },

    description: {
      type: String,
      required: true,
      trim: true,
    },

    product: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Product",
    },

    targetUser: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
    },

    ipAddress: {
      type: String,
      trim: true,
    },

    metadata: {
      type: mongoose.Schema.Types.Mixed,
      default: {},
    },
  },
  {
    timestamps: true,
  }
);

const AuditLog = mongoose.model("AuditLog", auditLogSchema);

module.exports = AuditLog;