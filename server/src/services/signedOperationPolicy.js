const migration = require("./migrationExecutionPolicy");
const { normalize, validDestination } = require("./walletMigrationService");
function enabled(env=process.env) {
  return env.NODE_ENV==="test" && env.USER_SIGNED_OPERATIONS_ENABLED==="true" &&
    env.WALLET_MIGRATION_EXECUTION_ENABLED!=="true" && env.SECURITY_HARDENING_FIXTURE!=="true" && !env.RENDER && !env.RENDER_SERVICE_ID && !env.VERCEL && !env.VERCEL_ENV;
}
function localConfig(env=process.env) {
  if(!enabled(env)) throw Error("User-signed execution disabled");
  // Reuse the tested loopback configuration validator, without changing process.env.
  const mapped={...env,USER_SIGNED_OPERATIONS_ENABLED:"false",WALLET_MIGRATION_EXECUTION_ENABLED:"true",
    WALLET_MIGRATION_TEST_RPC:env.SIGNED_TEST_RPC,WALLET_MIGRATION_TEST_CONTRACT:env.SIGNED_TEST_CONTRACT,
    WALLET_MIGRATION_TEST_CODE_HASH:env.SIGNED_TEST_CODE_HASH};
  const local=migration.localDatabaseConfig(mapped);
  if(!/^chaintrace_migration_test_signed[a-z0-9]*$/.test(local.dbName)) throw Error("Dedicated signed-operation fixture database required");
  const base={...local,...migration.isolatedConfig(mapped,local.dbName)};
  if(env.CHAINTRACE_CUTOVER_FIXTURE==="1"||env.CHAINTRACE_PILOT_FIXTURE==="true"||local.dbName.startsWith("chaintrace_migration_test_signedpilot"))return require("./pilotExecutionPolicy").config(base,env);
  return base;
}
const nextRoles={MANUFACTURER:"SUPPLIER",SUPPLIER:"DISTRIBUTOR",DISTRIBUTOR:"RETAILER",RETAILER:"CUSTOMER"};
function allowed(kind,actor,recipient) {
  if(kind==="REGISTER_PRODUCT") return ["MANUFACTURER","ADMIN"].includes(actor);
  return kind==="TRANSFER_PRODUCT" && ["ADMIN","MANUFACTURER","SUPPLIER","DISTRIBUTOR","RETAILER"].includes(actor) && ["MANUFACTURER","SUPPLIER","DISTRIBUTOR","RETAILER","CUSTOMER","ADMIN"].includes(recipient) && (actor==="ADMIN" || nextRoles[actor]===recipient);
}
function verified(user) {
  const address=normalize(user?.walletAddress);
  return validDestination(address) && Boolean(user?.walletProof?.verifiedAt) && normalize(user?.walletProof?.address)===address &&
    Number.isFinite(new Date(user?.walletProof?.verifiedAt).getTime()) &&
    new Date(user.walletProof.verifiedAt).getTime()<=Date.now();
}
module.exports={enabled,localConfig,allowed,verified};
