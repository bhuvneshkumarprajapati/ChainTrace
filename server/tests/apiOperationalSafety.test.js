"use strict";
const {test}=require("node:test"),assert=require("node:assert/strict"),express=require("express");
const {requestTelemetry,notFound,apiErrorHandler,validCredentials,validRegistration,duplicateEmail}=require("../src/middleware/apiOperationalSafety");
test("strict credentials and registration shapes reject objects and empty fields",()=>{
 const good={email:"test@example.invalid",password:"password",name:"Fixture",organization:"Org"};
 assert(validRegistration(good));assert(validCredentials(good));
 for(const v of [undefined,null,[],{}, {...good,email:{$ne:null}},{...good,password:[]},{...good,email:"   "},{...good,email:"x".repeat(255)}])assert.equal(validCredentials(v),false);
 for(const v of [{...good,name:{}},{...good,name:" "},{...good,organization:[]},{...good,name:"x".repeat(201)}])assert.equal(validRegistration(v),false);
 assert(validCredentials({...good,password:"x".repeat(80)})); // existing login compatibility
 assert(duplicateEmail({code:11000,keyPattern:{email:1}}));assert(!duplicateEmail({code:11000,keyPattern:{walletAddress:1}}));assert(!duplicateEmail({code:1,keyValue:{email:"x"}}));
});
test("real loopback HTTP: parser errors and route logs never expose request secrets",async t=>{
 const logs=[],app=express();app.use(requestTelemetry(x=>logs.push(x)));
 app.use(express.json({limit:"100kb"}));app.use(express.urlencoded({extended:true,limit:"100kb",parameterLimit:1000}));
 app.post("/api/auth/login",(req,res)=>res.json({success:true}));
 app.get("/api/products/:id",(req,res)=>res.json({success:true}));
 app.get("/denied",(req,res,next)=>next(Object.assign(Error("sensitive-origin"),{code:"CHAINTRACE_CORS_DENIED"})));
 app.get("/error",(req,res,next)=>next(Error("sensitive-error")));
 app.use(notFound);app.use(apiErrorHandler);
 const server=app.listen(0,"127.0.0.1");t.after(()=>new Promise(resolve=>server.close(resolve)));
 if(!server.listening)await new Promise(resolve=>server.once("listening",resolve));
 const url="http://127.0.0.1:"+server.address().port;
 const call=async(path,init,status,message)=>{const r=await fetch(url+path,init);assert.equal(r.status,status);assert.match(r.headers.get("x-request-id"),/^[a-f0-9-]{36}$/);const body=await r.json();if(message)assert.deepEqual(body,{success:false,message});return r.headers.get("x-request-id");};
 const a=await call("/api/auth/login?secret=secret-query",{method:"POST",headers:{"content-type":"application/json","X-Request-Id":"secret-caller"},body:'{"password":"secret-body"'},400,"Malformed request body");
 await call("/api/auth/login",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({password:"x".repeat(103000)})},413,"Request body too large");
 await call("/api/auth/login",{method:"POST",headers:{"content-type":"application/x-www-form-urlencoded"},body:Array.from({length:1001},(_,i)=>"a"+i+"=1").join("&")},413,"Too many request parameters");
 await call("/api/products/secret-product?key=secret-query",{},200);
 await call("/unrecognized/secret-path",{},404,"Route not found");
 await call("/denied",{},403,"Origin not allowed by CORS");
 await call("/error",{},500,"Internal server error");
 assert.equal(logs.length,7);assert.equal(logs[0].requestId,a);assert.deepEqual(logs.map(l=>l.status),[400,413,413,200,404,403,500]);
 assert(logs.every(l=>l.completed&&Number.isInteger(l.durationMs)&&l.durationMs>=0));assert(!JSON.stringify(logs).includes("secret"));assert.equal(new Set(logs.map(l=>l.requestId)).size,7);
});
test("controller rejects invalid credentials before model calls, preserves customer role and handles duplicate race",async t=>{
 const User=require("../src/models/User"),{registerUser,loginUser}=require("../src/controllers/authController");
 const old={findOne:User.findOne,create:User.create,secret:process.env.JWT_SECRET};
 t.after(()=>{User.findOne=old.findOne;User.create=old.create;if(old.secret===undefined)delete process.env.JWT_SECRET;else process.env.JWT_SECRET=old.secret;});
 let calls=0;User.findOne=async()=>{calls++;return null;};User.create=async()=>{throw Error("unexpected create");};
 const invoke=async(fn,body)=>{const r={status(n){this.code=n;return this;},json(x){this.body=x;return this;}};await fn({body},r);return r;};
 assert.equal((await invoke(loginUser,{email:{$ne:null},password:"password"})).code,400);
 assert.equal((await invoke(registerUser,{name:"Fixture",email:"fixture@example.invalid",password:"é".repeat(37)})).code,400);
 assert.equal(calls,0);
 const body={name:"Fixture",email:"FIXTURE@example.invalid",password:"password",role:"ADMIN"};
 User.create=async fields=>{assert.equal(fields.role,"CUSTOMER");assert.equal(fields.email,"fixture@example.invalid");throw Object.assign(Error("private database detail"),{code:11000,keyPattern:{email:1}});};
 const result=await invoke(registerUser,body);assert.equal(result.code,409);assert(!JSON.stringify(result.body).includes("private database detail"));
});
