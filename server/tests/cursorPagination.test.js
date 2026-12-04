"use strict";
const {test}=require("node:test"),assert=require("node:assert/strict"),{Types}=require("mongoose");
const {parsePage,pageFilter,finishPage,cursorFor,pageList,PageInputError}=require("../src/services/cursorPagination");
const row=(n,date="2026-01-01T00:00:00.000Z")=>({_id:new Types.ObjectId(n.toString(16).padStart(24,"0")),createdAt:new Date(date)});
test("bounded pagination rejects malformed and cross-scope cursors",()=>{
 assert.equal(parsePage({},"products").limit,50);
 for(const limit of ["0","-1","101","01","1e2","1.5",["5"],{x:1},100])assert.throws(()=>parsePage({limit},"products"),PageInputError);
 for(const cursor of ["","bad","a".repeat(513),["x"],{x:1},cursorFor(row(1),"another")])assert.throws(()=>parsePage({cursor},"products"),PageInputError);
 const cursor=cursorFor(row(2),"products"),spec=parsePage({limit:"100",cursor},"products");assert.equal(spec.limit,100);assert.equal(String(spec.after._id),String(row(2)._id));
});
test("equal timestamp tie-breaker and account filter remain conjunctive",()=>{
 const owner=new Types.ObjectId(),cursor=cursorFor(row(3),"notifications:"+owner),{after}=parsePage({cursor},"notifications:"+owner);
 assert.deepEqual(pageFilter({user:owner},after),{$and:[{user:owner},{$or:[{createdAt:{$lt:row(3).createdAt}},{createdAt:row(3).createdAt,_id:{$lt:row(3)._id}}]}]});
 assert.throws(()=>parsePage({cursor},"notifications:"+new Types.ObjectId()),PageInputError);
 const result=finishPage([row(3),row(2),row(1)],2,"products");assert.equal(result.items.length,2);assert(result.page.hasMore);assert.equal(result.page.nextCursor,cursorFor(row(2),"products"));assert.equal(finishPage([row(1)],2,"products").page.nextCursor,null);
 assert.throws(()=>finishPage([{_id:row(1)._id}],1,"products"),/Invalid stored/);
});
test("invalid query never reaches model; valid query bounds reads and retains filter",async()=>{
 let calls=0;const seen={};const q={sort(v){seen.sort=v;return this;},limit(v){seen.limit=v;return this;},maxTimeMS(v){seen.timeout=v;return this;},lean(){seen.lean=true;return this;},async exec(){return [row(2),row(1)];}};
 const model={find(v){calls++;seen.filter=v;return q;}};
 await assert.rejects(pageList(model,{limit:"1000"},"products",{}),PageInputError);assert.equal(calls,0);
 const r=await pageList(model,{limit:"1"},"notifications:x",{user:"x"});assert.deepEqual(seen,{filter:{user:"x"},sort:{createdAt:-1,_id:-1},limit:2,timeout:5000,lean:true});assert.equal(r.items.length,1);assert(r.page.hasMore);
});
