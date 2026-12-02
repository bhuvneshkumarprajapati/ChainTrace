"use strict";
const {createHash}=require("node:crypto");
const {Types}=require("mongoose");
const DEFAULT_LIMIT=50,MAX_LIMIT=100,MAX_CURSOR=512;
const SORT=Object.freeze({createdAt:-1,_id:-1});
class PageInputError extends Error{}
const invalid=()=>{throw new PageInputError("Invalid pagination parameters");};
const scopeHash=scope=>createHash("sha256").update(scope).digest("hex");
const encode=value=>Buffer.from(JSON.stringify(value),"utf8").toString("base64url");
function cursorFor(row,scope){
 const date=row.createdAt,id=String(row._id);
 if(!(date instanceof Date)||!Number.isFinite(date.getTime())||!/^[a-f0-9]{24}$/.test(id))throw Error("Invalid stored pagination key");
 return encode([1,scopeHash(scope),date.toISOString(),id]);
}
function parsePage(query,scope){
 const raw=query?.limit;
 if(raw!==undefined&&(typeof raw!=="string"||!/^[1-9][0-9]{0,2}$/.test(raw)||Number(raw)>MAX_LIMIT))invalid();
 const limit=raw===undefined?DEFAULT_LIMIT:Number(raw),cursor=query?.cursor;
 if(cursor===undefined)return {limit,after:null};
 if(typeof cursor!=="string"||cursor.length>MAX_CURSOR||!/^[A-Za-z0-9_-]+$/.test(cursor))invalid();
 let value;try{value=JSON.parse(Buffer.from(cursor,"base64url").toString("utf8"));}catch{invalid();}
 if(!Array.isArray(value)||value.length!==4||value[0]!==1||value[1]!==scopeHash(scope)||typeof value[2]!=="string"||typeof value[3]!=="string"||!/^[a-f0-9]{24}$/.test(value[3])||encode(value)!==cursor)invalid();
 const date=new Date(value[2]);if(!Number.isFinite(date.getTime())||date.toISOString()!==value[2])invalid();
 return {limit,after:{createdAt:date,_id:new Types.ObjectId(value[3])}};
}
function pageFilter(filter,after){
 if(!after)return filter;
 return {$and:[filter,{$or:[{createdAt:{$lt:after.createdAt}},{createdAt:after.createdAt,_id:{$lt:after._id}}]}]};
}
function finishPage(rows,limit,scope){
 if(!Array.isArray(rows)||rows.length>limit+1)throw Error("Page bounds violated");
 const items=rows.slice(0,limit),hasMore=rows.length>limit;
 // Reject malformed legacy keys instead of silently skipping records.
 for(const item of items)cursorFor(item,scope);
 return {items,page:{limit,hasMore,nextCursor:hasMore?cursorFor(items.at(-1),scope):null}};
}
async function pageList(Model,query,scope,filter,decorate=q=>q){
 const {limit,after}=parsePage(query,scope);
 const rows=await decorate(Model.find(pageFilter(filter,after))).sort(SORT).limit(limit+1).maxTimeMS(5000).lean().exec();
 return finishPage(rows,limit,scope);
}
function pageError(error,res){
 if(!(error instanceof PageInputError))return false;
 res.status(400).json({success:false,message:error.message});return true;
}
module.exports={parsePage,pageFilter,finishPage,cursorFor,pageList,pageError,PageInputError,SORT,DEFAULT_LIMIT,MAX_LIMIT};
