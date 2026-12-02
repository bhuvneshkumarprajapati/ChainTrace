"use strict";
const {test}=require("node:test"),assert=require("node:assert/strict"),express=require("express");
const {validTransfer,ownsProduct,validVerification,createVerificationGuard,createNotificationBudget}=require("../src/services/apiEventPolicy");
const a="a".repeat(24),b="b".repeat(24);
test("transfer input, missing ownership, admin bypass and scan shape fail closed",()=>{
 const transfer={productId:"CT-1",toUser:b,location:"Warehouse",description:"Shipment"};
 assert(validTransfer(transfer));for(const body of [null,{}, {...transfer,toUser:{$ne:null}},{...transfer,productId:[]},{...transfer,location:{}},{...transfer,description:"x".repeat(4097)}])assert(!validTransfer(body));
 assert(ownsProduct({currentOwner:a},{_id:a,role:"MANUFACTURER"}));assert(!ownsProduct({currentOwner:b},{_id:a,role:"ADMIN"}));assert(!ownsProduct({currentOwner:null},{_id:a,role:"ADMIN"}));
 assert(validVerification({productId:"CT-1"}));assert(validVerification({productId:"CT-1",scannedHash:"CT-1"}));for(const body of [null,{}, {productId:[]},{productId:"CT-1",scannedHash:{}},{productId:"CT-1",scannedHash:"x".repeat(4097)}])assert(!validVerification(body));
});
test("bounded admission on real loopback HTTP ignores spoofed forwarding headers",async t=>{
 let now=0,calls=0;const app=express();const guard=createVerificationGuard({clock:()=>now,capacity:2,perMinute:60,maxActive:1});
 let release,entered;const gate=new Promise(r=>release=r),ready=new Promise(r=>entered=r);
 app.post("/verification",guard(async(req,res)=>{calls++;if(calls===1){entered();await gate;}res.json({success:true});}));
 const server=app.listen(0,"127.0.0.1");t.after(()=>{release();return new Promise(r=>server.close(r));});if(!server.listening)await new Promise(r=>server.once("listening",r));
 const call=(ip)=>fetch("http://127.0.0.1:"+server.address().port+"/verification",{method:"POST",headers:{"X-Forwarded-For":ip}});
 const first=call("1.2.3.4");await ready;const blocked=await call("5.6.7.8");assert.equal(blocked.status,429);assert.equal(blocked.headers.get("retry-after"),"1");await blocked.json();release();assert.equal((await first).status,200);assert.equal((await call("9.8.7.6")).status,200);assert.equal((await call("4.3.2.1")).status,429);assert.equal(calls,2);now=1000;assert.equal((await call("1.2.3.4")).status,200);assert.equal(calls,3);
});
test("notification claims suppress equivalent repeats, distinguish warning and bound storage",()=>{
 let now=0;const budget=createNotificationBudget({clock:()=>now,cooldown:100,maxEntries:2});
 const first=budget.claim(a,"AUTHENTIC","LOW");assert(first);assert.equal(budget.claim(a,"AUTHENTIC","LOW"),null);const warning=budget.claim(a,"WARNING","HIGH");assert(warning);assert.equal(budget.claim(b,"WARNING","HIGH"),null);
 budget.release(warning);const replacement=budget.claim(a,"WARNING","HIGH");assert(replacement);budget.release(warning);assert.equal(budget.claim(a,"WARNING","HIGH"),null);now=100;assert(budget.claim(b,"WARNING","HIGH"));assert(budget.claim(a,"AUTHENTIC","LOW"));
});
test("actual controllers reject arbitrary event claims and missing/non-owner transfers before writes or signing",async t=>{
 process.env.NODE_ENV="test";process.env.BLOCKCHAIN_RPC_URL="http://127.0.0.1:1";process.env.SEPOLIA_RPC_URL="http://127.0.0.1:1";
 const Product=require("../src/models/Product"),User=require("../src/models/User"),Event=require("../src/models/SupplyChainEvent");
 const {createSupplyChainEvent,transferProduct}=require("../src/controllers/supplyChainController");
 const old={product:Product.findOne,user:User.findById,event:Event.create};t.after(()=>{Product.findOne=old.product;User.findById=old.user;Event.create=old.event;});
 let queries=0,writes=0;Event.create=async()=>{writes++;throw Error("unexpected write");};User.findById=async()=>({_id:b,role:"SUPPLIER"});Product.findOne=async()=>{queries++;return {currentOwner:null};};
 const run=async(fn,body,user={_id:a,role:"ADMIN"})=>{const res={status(n){this.code=n;return this;},json(v){this.body=v;return this;}};await fn({body,user},res);return res;};
 for(const eventType of ["MANUFACTURED","TRANSFERRED","DELIVERED","QUALITY_CHECK"])assert.equal((await run(createSupplyChainEvent,{productId:"CT-1",eventType,blockchainTxHash:"0x"+"f".repeat(64)})).code,403);
 assert.equal(queries,0);assert.equal(writes,0);
 assert.equal((await run(transferProduct,{productId:"CT-1",toUser:{}})).code,400);assert.equal(queries,0);
 assert.equal((await run(transferProduct,{productId:"CT-1",toUser:b})).code,403);Product.findOne=async()=>({currentOwner:b});assert.equal((await run(transferProduct,{productId:"CT-1",toUser:b})).code,403);
 Product.findOne=async()=>({currentOwner:a});User.findById=async()=>({_id:a,role:"ADMIN"});assert.equal((await run(transferProduct,{productId:"CT-1",toUser:a})).code,400);assert.equal(writes,0);
});
