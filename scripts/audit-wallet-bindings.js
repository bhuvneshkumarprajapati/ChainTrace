#!/usr/bin/env node
// Offline read-only assessment of an explicitly supplied JSON export (walletAddress, walletProof only).
import fs from "node:fs";
import assessment from "../server/src/services/walletAssessmentService.js";
const {assess}=assessment;
(async()=>{
 if(process.argv.length!==3)throw Error("Usage: node scripts/audit-wallet-bindings.js /path/to/local-export.json");
 const filename=process.argv[2],stat=fs.statSync(filename);
 if(!stat.isFile()||stat.size>50*1024*1024)throw Error("Invalid or oversized export");
 const rows=JSON.parse(fs.readFileSync(filename,"utf8"));
 if(!Array.isArray(rows)||rows.some(x=>!x||typeof x!=="object"||Array.isArray(x)))throw Error("Expected array of records");
 console.log(JSON.stringify(await assess(rows),null,2));
})().catch(()=>{console.error("Wallet assessment failed; check local export format and size.");process.exitCode=1;});
