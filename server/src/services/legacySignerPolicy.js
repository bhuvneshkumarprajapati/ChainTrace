// Defense in depth: API middleware is not the signing boundary.
function assertLegacySigningAllowed(e=process.env){
 if(e.NODE_ENV==="test" || ["CHAINTRACE_DISPOSABLE_FIXTURE","CHAINTRACE_PILOT_FIXTURE","USER_SIGNED_OPERATIONS_ENABLED","WALLET_MIGRATION_EXECUTION_ENABLED","SECURITY_HARDENING_FIXTURE","CHAINTRACE_CUTOVER_FIXTURE"].some(k=>e[k]&&e[k]!=="false"&&e[k]!=="0"))throw Error("Legacy signer disabled in isolated or conflicting execution mode");
}
module.exports={assertLegacySigningAllowed};
