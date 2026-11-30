const mongoose = require("mongoose");

const connectDB = async () => {
  try {
    const policy = require("../services/migrationExecutionPolicy");
    const signed = require("../services/signedOperationPolicy");
    const local = signed.enabled() ? signed.localConfig() : policy.isolatedMode() ? policy.localDatabaseConfig() : null;
    await mongoose.connect(process.env.MONGO_URI);
    if (local) {
      const hello = await mongoose.connection.db.admin().command({hello:1});
      if (mongoose.connection.name !== local.dbName || hello.setName !== local.replicaSet || hello.isWritablePrimary !== true)
        throw Error("Fixture database must be the direct replica-set primary");
      if(local.pilot){const {execFileSync}=require("node:child_process");if(hello.topologyVersion?.processId?.toHexString()!==local.mongoProcessId||execFileSync("git",["rev-parse","HEAD"],{timeout:5000,encoding:"utf8"}).trim()!==local.commit)throw Error("Pilot database or checkout identity mismatch");await require("../services/pilotStateService").load(local);}
      for (const Model of signed.enabled() ? [require("../models/BlockchainIntent"),require("../models/OperationReservation"),require("../models/AuditLog"),require("../models/Product"),require("../models/SupplyChainEvent"),require("../models/Transaction")] : [require("../models/WalletMigration"),require("../models/WalletReservation"),require("../models/AuditLog")]) {
        try { await Model.createCollection(); } catch (error) { if (error.code !== 48) throw error; }
      }
      if (signed.enabled()) { if(local.pilot){await require("../services/pilotStateService").load(local); } await require("../services/walletBindingService").init(); await require("../models/User").init(); await require("../models/Product").init(); await require("../models/Transaction").init(); }
    }

    console.log("MongoDB connected successfully");
  } catch (error) {
    console.error("MongoDB connection failed:", error.message);
    process.exit(1);
  }
};

module.exports = connectDB;