const mongoose=require("mongoose");
const migration=require("./migrationExecutionPolicy");
const signed=require("./signedOperationPolicy");
function enabled(e=process.env){
 return e.NODE_ENV==="test"&&e.SECURITY_HARDENING_FIXTURE==="true"&&e.USER_SIGNED_OPERATIONS_ENABLED!=="true"&&e.WALLET_MIGRATION_EXECUTION_ENABLED!=="true"&&!e.RENDER&&!e.RENDER_SERVICE_ID&&!e.VERCEL&&!e.VERCEL_ENV;
}
function localConfig(e=process.env){
 if(!enabled(e))throw Error("Hardening fixture disabled");
 const mapped={...e,SECURITY_HARDENING_FIXTURE:"false",WALLET_MIGRATION_EXECUTION_ENABLED:"true",USER_SIGNED_OPERATIONS_ENABLED:"false",
 WALLET_MIGRATION_TEST_RPC:e.HARDENING_TEST_RPC,WALLET_MIGRATION_TEST_CONTRACT:e.HARDENING_TEST_CONTRACT,WALLET_MIGRATION_TEST_CODE_HASH:e.HARDENING_TEST_CODE_HASH};
 const c=migration.localDatabaseConfig(mapped);
 if(!/^chaintrace_migration_test_hardening[a-z0-9]*$/.test(c.dbName))throw Error("Dedicated hardening database required");
 return {...c,...migration.isolatedConfig(mapped,c.dbName)};
}
function connected({binding=false}={}){
 const c=binding&&signed.enabled()&&!enabled()?signed.localConfig():localConfig();
 const o=mongoose.connection.getClient()?.options;
 if(mongoose.connection.readyState!==1||mongoose.connection.name!==c.dbName||o?.directConnection!==true||o?.replicaSet!==c.replicaSet||
 !Array.isArray(o.hosts)||o.hosts.length!==1||!["127.0.0.1","::1","[::1]"].includes(o.hosts[0].host))throw Error("Unsafe fixture connection");
 return c;
}
module.exports={enabled,localConfig,connected};
