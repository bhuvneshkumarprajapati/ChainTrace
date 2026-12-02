"use strict";
const {randomUUID}=require("node:crypto");
const {performance}=require("node:perf_hooks");
const buckets=new Set(["auth","users","products","verification","supply-chain","audit-logs","notifications","signed-operations","health"]);
const methods=new Set(["GET","HEAD","POST","PUT","PATCH","DELETE","OPTIONS"]);
function bucket(path){
 if(path==="/")return "root";
 const match=/^\/api\/([a-z-]+)(?:\/|$)/.exec(path);
 return match&&buckets.has(match[1])?match[1]:"other";
}
function requestTelemetry(log=event=>console.log(JSON.stringify(event))){
 return (req,res,next)=>{
  const requestId=randomUUID(),start=performance.now(),route=bucket(req.path),method=methods.has(req.method)?req.method:"OTHER";
  req.requestId=requestId;res.setHeader("X-Request-Id",requestId);
  let emitted=false;
  const record=completed=>{
   if(emitted)return;emitted=true;
   // No query strings, dynamic path segments, user IDs, IP, headers, body or raw errors.
   try{log({event:"api_request",requestId,method,route,status:completed?res.statusCode:null,durationMs:Math.max(0,Math.round(performance.now()-start)),completed});}catch{/* logging failure cannot alter the HTTP response */}
  };
  res.once("finish",()=>record(true));res.once("close",()=>record(res.writableFinished));next();
 };
}
function notFound(req,res){return res.status(404).json({success:false,message:"Route not found"});}
const errors=Object.freeze({
 "entity.parse.failed":[400,"Malformed request body"],
 "entity.too.large":[413,"Request body too large"],
 "parameters.too.many":[413,"Too many request parameters"],
 "encoding.unsupported":[415,"Unsupported request encoding"],
 "charset.unsupported":[415,"Unsupported request charset"],
 "request.size.invalid":[400,"Invalid request size"],
 "request.aborted":[400,"Request aborted"]
});
function apiErrorHandler(err,req,res,next){
 if(res.headersSent)return next(err);
 const match=err?.code==="CHAINTRACE_CORS_DENIED"?[403,"Origin not allowed by CORS"]:Object.hasOwn(errors,err?.type)?errors[err.type]:null;
 if(!match)console.error(JSON.stringify({event:"api_unhandled_error",requestId:req.requestId||null}));
 const [status,message]=match||[500,"Internal server error"];
 return res.status(status).json({success:false,message});
}
function validCredentials(body){
 return body!==null&&typeof body==="object"&&!Array.isArray(body)&&typeof body.email==="string"&&body.email.trim().length>0&&body.email.trim().length<=254&&typeof body.password==="string"&&body.password.length>0;
}
function validRegistration(body){
 return validCredentials(body)&&typeof body.name==="string"&&body.name.trim().length>0&&body.name.trim().length<=200&&(body.organization===undefined||body.organization===null||(typeof body.organization==="string"&&body.organization.trim().length<=200));
}
function duplicateEmail(error){return error?.code===11000&&(error.keyPattern?.email===1||Object.hasOwn(error.keyValue||{},"email"));}
module.exports={requestTelemetry,notFound,apiErrorHandler,validCredentials,validRegistration,duplicateEmail};
