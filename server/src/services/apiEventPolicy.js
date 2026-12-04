"use strict";
const {performance}=require("node:perf_hooks");
const record=v=>v!==null&&typeof v==="object"&&!Array.isArray(v);
const string=(v,max)=>typeof v==="string"&&v.trim().length>0&&v.length<=max;
const optional=(v,max)=>v===undefined||v===null||(typeof v==="string"&&v.length<=max);
const objectId=v=>typeof v==="string"&&/^[a-f0-9]{24}$/i.test(v);
function validTransfer(body){return record(body)&&string(body.productId,256)&&objectId(body.toUser)&&optional(body.location,1024)&&optional(body.description,4096);}
function ownsProduct(product,actor){return !!product?.currentOwner&&!!actor?._id&&objectId(String(product.currentOwner))&&objectId(String(actor._id))&&String(product.currentOwner)===String(actor._id);}
function validVerification(body){return record(body)&&string(body.productId,256)&&optional(body.scannedHash,4096);}
// Global per-process token bucket + outstanding work bound. No forwarded-IP
// trust assumption, no unbounded key map, no cache of verification decisions.
// A disconnected client cannot free a slot while RPC/DB work is still running.
function createVerificationGuard({clock=()=>performance.now(),capacity=12,perMinute=60,maxActive=8}={}){
 let tokens=capacity,last=clock(),active=0;
 return handler=>async(req,res,next)=>{
  const now=clock();tokens=Math.min(capacity,tokens+Math.max(0,now-last)*perMinute/60000);last=Math.max(last,now);
  if(active>=maxActive||tokens<1){res.setHeader("Retry-After",String(Math.max(1,Math.ceil((1-tokens)*60/perMinute))));return res.status(429).json({success:false,code:"VERIFICATION_BUSY",message:"Verification is busy. Please retry shortly."});}
  tokens--;active++;try{return await handler(req,res,next);}catch(err){return next(err);}finally{active--;}
 };
}
function createNotificationBudget({clock=()=>performance.now(),cooldown=60000,maxEntries=1024}={}){
 const entries=new Map();
 return {
  claim(product,result,risk){
   const now=clock(),key=JSON.stringify([product,result,risk]);
   for(const [k,v] of entries)if(v.expires<=now)entries.delete(k);
   if(entries.has(key)||entries.size>=maxEntries)return null;
   const claim=Object.freeze({key,expires:now+cooldown});entries.set(key,claim);return claim;
  },
  release(claim){if(claim&&entries.get(claim.key)===claim)entries.delete(claim.key);}
 };
}
const verificationGuard=createVerificationGuard(),notificationBudget=createNotificationBudget();
module.exports={validTransfer,ownsProduct,validVerification,createVerificationGuard,createNotificationBudget,verificationGuard,notificationBudget};
