const express = require("express");
const mongoose = require("mongoose");
const bcrypt = require("bcryptjs");
const { randomBytes } = require("node:crypto");
const { rateLimit } = require("express-rate-limit");
const protect = require("../middleware/authMiddleware");
const User = require("../models/User");
const Product = require("../models/Product");
const AuditLog = require("../models/AuditLog");
const Migration = require("../models/WalletMigration");
const Reservation = require("../models/WalletReservation");
const { normalize } = require("../services/walletMigrationService");
const policy = require("../services/migrationExecutionPolicy");
const { createChain, unsignedTransaction } = require("../services/migrationTransactionService");

const router = express.Router();
function configForLocalDb() {
  const local = policy.localDatabaseConfig();
  const config = policy.isolatedConfig(process.env, mongoose.connection.name);
  const options = mongoose.connection.getClient()?.options;
  const hosts = options?.hosts;
  if (local.dbName !== mongoose.connection.name || options?.directConnection !== true || options?.replicaSet !== local.replicaSet ||
      !Array.isArray(hosts) || hosts.length !== 1 || !["127.0.0.1", "::1", "[::1]"].includes(hosts[0].host))
    throw Error("Direct loopback test database required");
  return config;
}
const LOCK = "isolated:global";
const fail = (message, status = 409) => Object.assign(new Error(message), { status });
const walletKey = address => "wallet:" + policy.CHAIN_ID + ":" + address;
const txKey = hash => "tx:" + policy.CHAIN_ID + ":" + hash;
const passwordOK = async (user, password) => typeof password === "string" &&
  password.length > 0 && password.length <= 1024 && await bcrypt.compare(password, user.password);
const account = id => User.findById(id).select("password walletAddress");
const assigned = (user, address, session) => User.exists({ _id: { $ne: user }, walletAddress: new RegExp("^" + address + "$", "i") }).session(session || null);
const owned = (user, session) => Product.find({ currentOwner: user }).select("productId productHash").sort({ productId: 1 }).limit(policy.MAX_PRODUCTS + 1).session(session || null).lean();
const planProducts = rows => rows.map(p => ({ productId: p.productId, productHash: p.productHash }));
const samePlan = (a,b) => JSON.stringify(planProducts(a)) === JSON.stringify(planProducts(b));
const audit = (m, action, metadata, session) => AuditLog.create([{ user: m.user, action,
  description: action, metadata: { migrationId: String(m._id), source: m.source, destination: m.destination,
    chainId: m.chainId, contract: m.contract, ...metadata } }], { session });
async function atomic(fn) {
  const session = await mongoose.startSession();
  try { return await session.withTransaction(() => fn(session), { readConcern: { level: "snapshot" }, writeConcern: { w: "majority" } }); }
  finally { await session.endSession(); }
}
async function load(req) {
  if (!mongoose.isValidObjectId(req.params.id)) throw fail("Migration not found",404);
  const m = await Migration.findOne({ _id: req.params.id, user: req.user._id }).select("+nonce").lean();
  if (!m) throw fail("Migration not found",404);
  if (m.chainId !== req.config.chainId || m.contract !== req.config.contract || m.codeHash !== req.config.codeHash || m.genesisHash !== req.genesisHash)
    throw fail("Migration configuration changed");
  return m;
}
async function locked(m, session) {
  const lock = await Reservation.exists({ _id: LOCK, migration: m._id, user: m.user }).session(session);
  const dest = await Reservation.exists({ _id: walletKey(m.destination), migration: m._id, user: m.user, kind: "DESTINATION" }).session(session);
  if (!lock || !dest) throw fail("Migration reservation missing");
  const user = await User.findById(m.user).session(session).lean();
  if (!user || normalize(user.walletAddress) !== m.source || await assigned(m.user,m.source,session) ||
      await assigned(m.user,m.destination,session) || !samePlan(await owned(m.user,session),m.products))
    throw fail("Account or product inventory changed");
  return user;
}
async function change(m, patch, action, metadata = {}, extra = async () => {}) {
  return atomic(async session => {
    await locked(m, session);
    const update = await Migration.updateOne({ _id: m._id, user: m.user, revision: m.revision, state: m.state },
      { $set: patch, $inc: { revision: 1 } }, { session });
    if (update.modifiedCount !== 1) throw fail("Concurrent update; reload migration");
    await extra(session);
    await audit(m, action, metadata, session);
  });
}
const view = m => ({ id: String(m._id), state: m.state, source: m.source, destination: m.destination,
  chainId: m.chainId, contract: m.contract, products: m.products, authorizationExpiresAt: m.authorizationExpiresAt });
function endpoint(fn) {
  return async (req,res) => {
    let chain;
    try {
      req.config = configForLocalDb();
      chain = await createChain(req.config);
      req.genesisHash = chain.genesisHash;
      res.set("Cache-Control","no-store");
      return res.json({ success: true, ...await fn(req,chain) });
    } catch (error) {
      const status = error.status || (error.code === 11000 ? 409 : 503);
      return res.status(status).json({ success:false, message: error.status ? error.message :
        error.code === 11000 ? "Migration reservation or transaction already in use" : "Migration blocked; inspect isolated environment or recover manually" });
    } finally { if (chain) chain.close(); }
  };
}
router.use((req,res,next) => {
  res.set("Cache-Control","no-store");
  try { configForLocalDb(); next(); }
  catch { res.status(403).json({ success:false, migrationAuthorized:false, message:"Migration execution disabled outside isolated test mode" }); }
});
router.use(protect, rateLimit({ windowMs:300000, limit:30, keyGenerator:req => String(req.user._id), standardHeaders:"draft-8", legacyHeaders:false }));

router.post("/prepare",endpoint(async (req,chain) => {
  const user = await account(req.user._id);
  if (!user || !await passwordOK(user, req.body?.password)) throw fail("Reauthentication failed",403);
  const source = normalize(user.walletAddress), destination = normalize(req.body?.destination);
  try { policy.assertWallets(source,destination); } catch { throw fail("Wallet ineligible; manual review required"); }
  if (await assigned(user._id,source) || await assigned(user._id,destination)) throw fail("Wallet already assigned");
  const rows = await owned(user._id);
  if (!rows.length || rows.length > policy.MAX_PRODUCTS) throw fail("Unsupported inventory size; manual review required");
  const m = { _id: new mongoose.Types.ObjectId(), user:user._id, source,destination, chainId:req.config.chainId,
    contract:req.config.contract, codeHash:req.config.codeHash, genesisHash:chain.genesisHash, nonce:randomBytes(32).toString("hex"),
    authorizationExpiresAt:new Date(Date.now()+300000), state:"REQUESTED",
    products:planProducts(rows).map(p=>({...p,state:"PLANNED"})) };
  await chain.reconcile(m);
  await atomic(async session => {
    await Reservation.create([{ _id:LOCK, kind:"LOCK", migration:m._id, user:m.user },
      { _id:walletKey(destination), kind:"DESTINATION", migration:m._id,user:m.user }],{session,ordered:true});
    await locked(m,session);
    const current = await User.findById(m.user).select("password").session(session);
    if (current?.password !== user.password) throw fail("Account authentication changed");
    await Migration.create([m],{session});
    await audit(m,"WALLET_MIGRATION_REQUESTED",{},session);
  });
  return { migration:view(m), sourceMessage:policy.authorizationMessage(m,"source"), destinationMessage:policy.authorizationMessage(m,"destination") };
}));
router.post("/:id/authorize",endpoint(async (req,chain) => {
  const m = await load(req);
  if (m.state !== "REQUESTED") throw fail("Migration not awaiting authorization");
  const user = await account(m.user);
  if (!user || !await passwordOK(user,req.body?.password) ||
      !policy.verifyAuthorization(m,"source",req.body?.sourceSignature) ||
      !policy.verifyAuthorization(m,"destination",req.body?.destinationSignature)) throw fail("Authorization invalid or expired",403);
  await chain.reconcile(m,m.products.filter(p=>p.state==="CONFIRMED").map(p=>p.productId));
  await change(m,{state:"AUTHORIZED",authorizedAt:new Date()},"WALLET_MIGRATION_AUTHORIZED",{},async session=>{
    if (Date.now() >= new Date(m.authorizationExpiresAt).getTime() ||
      (await User.findById(m.user).select("password").session(session))?.password !== user.password)
      throw fail("Authorization expired or credentials changed");
  });
  return { state:"AUTHORIZED" };
}));
router.get("/active",endpoint(async req => {
  const lock=await Reservation.findOne({_id:LOCK,user:req.user._id}).lean();
  if (!lock) return {migration:null};
  req.params.id=String(lock.migration);
  const m=await load(req);
  return {migration:view(m), ...(m.state==="REQUESTED" ? {
    sourceMessage:policy.authorizationMessage(m,"source"),destinationMessage:policy.authorizationMessage(m,"destination")} : {})};
}));
router.get("/:id",endpoint(async req => {
  const m = await load(req);
  return { migration:view(m), ...(m.state==="REQUESTED" ? {
    sourceMessage:policy.authorizationMessage(m,"source"),destinationMessage:policy.authorizationMessage(m,"destination")} : {}) };
}));
router.post("/:id/transaction/prepare",endpoint(async (req,chain) => {
  const m = await load(req);
  if (!["AUTHORIZED","EXECUTING"].includes(m.state) || Date.now() >= new Date(m.authorizationExpiresAt).getTime())
    throw fail("Authorization expired or migration blocked; recovery review required");
  const p = m.products.find(p=>p.productId===req.body?.productId);
  if (p?.state === "PREPARED" && m.state === "EXECUTING") {
    if (!await chain.canReissue(m,p)) throw fail("Resolve outstanding transaction first");
    await chain.reconcile(m,m.products.filter(p=>p.state==="CONFIRMED").map(p=>p.productId));
    // Read back the same committed attempt after a lost HTTP response. Never issue a new nonce.
    await atomic(async session => {
      await locked(m,session);
      const current=await Migration.exists({_id:m._id,revision:m.revision,state:"EXECUTING"}).session(session);
      if (!current || Date.now() >= new Date(m.authorizationExpiresAt).getTime()) throw fail("Attempt changed or expired");
    });
    return {transaction:unsignedTransaction(m,p),productId:p.productId};
  }
  if (!p || p.state!=="PLANNED" || m.products.some(p=>["PREPARED","SUBMITTED"].includes(p.state))) throw fail("Resolve outstanding transaction first");
  await chain.reconcile(m,m.products.filter(p=>p.state==="CONFIRMED").map(p=>p.productId));
  const prepared={...p,...await chain.prepareAttempt(m),attemptId:randomBytes(32).toString("hex"),state:"PREPARED"};
  await change(m,{state:"EXECUTING",everPrepared:true,products:m.products.map(x=>x.productId===p.productId?prepared:x)},
    "WALLET_MIGRATION_TX_PREPARED",{productId:p.productId,attemptId:prepared.attemptId,transactionNonce:prepared.transactionNonce},async()=>{
      if (Date.now() >= new Date(m.authorizationExpiresAt).getTime()) throw fail("Authorization expired");
    });
  return { transaction:unsignedTransaction(m,prepared), productId:p.productId };
}));
router.post("/:id/transaction",endpoint(async (req,chain) => {
  const m = await load(req);
  if (!["EXECUTING","RECOVERY_REQUIRED"].includes(m.state)) throw fail("Migration not executing");
  const p = m.products.find(p=>p.productId===req.body?.productId);
  const hash = normalize(req.body?.transactionHash);
  if (!p || !["PREPARED","SUBMITTED","REVERTED","CONFIRMED"].includes(p.state) || !/^0x[0-9a-f]{64}$/.test(hash)) throw fail("Invalid transaction submission",400);
  // A replacement must have the same prepared attempt identity and account nonce.
  // Confirmed/reverted receipts are never silently overwritten with another hash.
  if (["CONFIRMED","REVERTED"].includes(p.state) && p.transactionHash !== hash) throw fail("Resolved receipt cannot be replaced; recovery review required");
  let result;
  try { result = await chain.inspect(m,p,hash); }
  catch { throw fail("Transaction not independently verified; retain reservation and retry"); }
  const resolved = ["CONFIRMED","REVERTED"].includes(p.state);
  const changedReceipt = resolved && (result.state !== p.state || result.blockHash !== p.blockHash);
  if (changedReceipt) {
    await change(m,{state:"RECOVERY_REQUIRED"},"WALLET_MIGRATION_RECOVERY_REQUIRED",{reason:"RESOLVED_RECEIPT_CHANGED",productId:p.productId,transactionHash:hash});
    throw fail("Resolved receipt changed; manual recovery required");
  }
  if (p.transactionHash === hash && p.state === result.state) return {state:m.state,transactionState:p.state};
  const state = result.state==="REVERTED" ? "RECOVERY_REQUIRED" : m.state==="RECOVERY_REQUIRED" ? "RECOVERY_REQUIRED" : "EXECUTING";
  const next = {...p,blockHash:undefined,blockNumber:undefined,...result,transactionHash:hash};
  await change(m,{state,products:m.products.map(x=>x.productId===p.productId?next:x)},
    result.state==="CONFIRMED"?"WALLET_MIGRATION_TX_CONFIRMED":result.state==="REVERTED"?"WALLET_MIGRATION_RECOVERY_REQUIRED":"WALLET_MIGRATION_TX_SUBMITTED",
    {productId:p.productId,attemptId:p.attemptId,transactionHash:hash,blockNumber:result.blockNumber,blockHash:result.blockHash},async session=>{
      const key=txKey(hash);
      const reservation=await Reservation.findById(key).session(session);
      if (reservation && (String(reservation.migration)!==String(m._id) || reservation.productId!==p.productId || reservation.attemptId!==p.attemptId)) throw fail("Transaction already used");
      if (!reservation) await Reservation.create([{_id:key,migration:m._id,user:m.user,kind:"TRANSACTION",productId:p.productId,attemptId:p.attemptId}],{session});
    });
  return { state, transactionState:result.state };
}));
router.post("/:id/renew",endpoint(async (req,chain) => {
  const m = await load(req);
  if (!policy.canRenew(m))
    throw fail("Resolve outstanding transactions before renewal");
  const user = await account(m.user);
  if (!user || !await passwordOK(user,req.body?.password)) throw fail("Reauthentication failed",403);
  for (const p of m.products.filter(p=>["CONFIRMED","REVERTED"].includes(p.state))) {
    const result = await chain.inspect(m,p,p.transactionHash);
    if (result.state !== p.state || result.blockHash !== p.blockHash) throw fail("Receipt changed; manual recovery required");
  }
  await chain.reconcile(m,m.products.filter(p=>p.state==="CONFIRMED").map(p=>p.productId));
  const patch={state:"REQUESTED",authorizedAt:null,nonce:randomBytes(32).toString("hex"),authorizationExpiresAt:new Date(Date.now()+300000),
    products:m.products.map(p=>p.state==="REVERTED"?{productId:p.productId,productHash:p.productHash,state:"PLANNED"}:p)};
  await change(m,patch,"WALLET_MIGRATION_REQUESTED",{reason:"RENEW_AUTHORIZATION"},async session=>{
    if ((await User.findById(m.user).select("password").session(session))?.password !== user.password) throw fail("Account credentials changed");
  });
  const renewed={...m,...patch};
  return {migration:view(renewed),sourceMessage:policy.authorizationMessage(renewed,"source"),destinationMessage:policy.authorizationMessage(renewed,"destination")};
}));
router.post("/:id/finalize",endpoint(async (req,chain) => {
  const m = await load(req);
  if (!["AUTHORIZED","EXECUTING","RECOVERY_REQUIRED"].includes(m.state) || !m.products.length || !m.products.every(p=>p.state==="CONFIRMED")) throw fail("All product receipts must be confirmed");
  const user = await account(m.user);
  if (!user || !await passwordOK(user,req.body?.password) || !m.authorizedAt || Date.now() >= new Date(m.authorizationExpiresAt).getTime())
    throw fail("Fresh authorization and account password required; renew if expired",403);
  try {
    for (const p of m.products) {
      const r=await chain.inspect(m,p,p.transactionHash);
      if(r.state!=="CONFIRMED" || r.blockHash!==p.blockHash) throw Error("Receipt changed");
    }
    await chain.reconcile(m,m.products.map(p=>p.productId));
  } catch {
    await change(m,{state:"RECOVERY_REQUIRED"},"WALLET_MIGRATION_RECOVERY_REQUIRED",{reason:"FINAL_RECONCILIATION_FAILED"});
    throw fail("Final reconciliation failed; reservations retained");
  }
  await change(m,{state:"COMPLETED"},"WALLET_MIGRATION_COMPLETED",{},async session=>{
    if (Date.now() >= new Date(m.authorizationExpiresAt).getTime()) throw fail("Authorization expired; renew");
    const updated=await User.updateOne({_id:m.user,walletAddress:m.source,password:user.password},
      {$set:{walletAddress:m.destination,walletProof:{address:m.destination,verifiedAt:new Date()}},
        $unset:{walletChallenge:1,walletMigrationChallenge:1,walletMigrationProof:1}},{session});
    if(updated.modifiedCount!==1) throw fail("Wallet binding changed");
    await Reservation.updateOne({_id:walletKey(m.destination),migration:m._id},{$set:{kind:"ACTIVE"}},{session});
    await Reservation.deleteOne({_id:walletKey(m.source),user:m.user,kind:"ACTIVE"},{session});
    await Reservation.deleteOne({_id:LOCK,migration:m._id},{session});
  });
  return { state:"COMPLETED" };
}));
router.post("/:id/cancel",endpoint(async(req,chain)=>{
  const m=await load(req);
  if(!policy.canCancel(m)) throw fail("Cannot cancel after transaction preparation; recovery required");
  await chain.reconcile(m);
  await change(m,{state:"CANCELLED"},"WALLET_MIGRATION_CANCELLED",{},async session=>{
    await Reservation.deleteMany({migration:m._id,kind:{$in:["LOCK","DESTINATION"]}},{session});
  });
  return {state:"CANCELLED"};
}));
module.exports=router;
