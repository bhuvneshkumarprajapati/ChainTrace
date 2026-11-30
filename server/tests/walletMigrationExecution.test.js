const assert = require("node:assert/strict");
const { Wallet, keccak256, toUtf8Bytes, zeroPadValue } = require("ethers");
const policy = require("../src/services/migrationExecutionPolicy");
const { unsignedTransaction, validateTransaction, validateReceipt, iface } = require("../src/services/migrationTransactionService");
async function main(){
  const source=Wallet.createRandom(), destination=Wallet.createRandom(), other=Wallet.createRandom();
  const m={_id:"migration-1",user:"account-1",source:source.address.toLowerCase(),destination:destination.address.toLowerCase(),
    chainId:31337,contract:other.address.toLowerCase(),nonce:"unique",authorizationExpiresAt:new Date(Date.now()+300000),
    state:"AUTHORIZED",products:[{productId:"P1",productHash:"hash",state:"PLANNED"},{productId:"P2",productHash:"hash2",state:"PLANNED"}]};
  assert.equal(policy.isolatedMode({NODE_ENV:"production",WALLET_MIGRATION_EXECUTION_ENABLED:"true"}),false);
  assert.equal(policy.isolatedMode({NODE_ENV:"test"}),false);
  const env={NODE_ENV:"test",WALLET_MIGRATION_EXECUTION_ENABLED:"true",WALLET_MIGRATION_TEST_RPC:"http://127.0.0.1:8545",
    WALLET_MIGRATION_TEST_CONTRACT:m.contract,WALLET_MIGRATION_TEST_CODE_HASH:keccak256(toUtf8Bytes("fixture"))};
  assert.equal(policy.isolatedConfig(env,"chaintrace_migration_test").chainId,31337);
  assert.throws(()=>policy.isolatedConfig(env,"production"));
  assert.throws(()=>policy.isolatedConfig({...env,WALLET_MIGRATION_TEST_RPC:"https://example.com"},"chaintrace_migration_test"));
  assert.throws(()=>policy.assertWallets(m.source,m.source));
  assert.throws(()=>policy.assertWallets("0x70997970c51812dc3a010c7d01b50e0d17dc79c8",m.destination));
  const sig=await source.signMessage(policy.authorizationMessage(m,"source"));
  const dest=await destination.signMessage(policy.authorizationMessage(m,"destination"));
  assert(policy.verifyAuthorization(m,"source",sig));
  assert(policy.verifyAuthorization(m,"destination",dest));
  assert(!policy.verifyAuthorization(m,"destination",sig));
  assert(!policy.verifyAuthorization({...m,_id:"other"},"source",sig));
  assert(!policy.verifyAuthorization({...m,products:m.products.slice(0,1)},"source",sig));
  assert(!policy.verifyAuthorization(m,"source",sig,Date.now()+400000));
  const topics=m.products.map(p=>policy.productTopic(p.productId));
  assert(policy.inventoryMatches(topics,[],m.products));
  assert(!policy.inventoryMatches([...topics,policy.productTopic("UNKNOWN")],[],m.products));
  assert(!policy.inventoryMatches(topics,[topics[0]],m.products));
  assert(policy.inventoryMatches([topics[1]],[topics[0]],m.products,["P1"]));
  assert(policy.inventoryMatches([],topics,m.products,["P1","P2"]));
  assert(policy.canCancel(m));
  assert(!policy.canCancel({...m,products:[{state:"PREPARED"}]}));
  assert(!policy.canCancel({...m,everPrepared:true}));
  const p=m.products[0], unsigned=unsignedTransaction(m,p);
  const tx={...unsigned,chainId:31337n,value:0n,hash:"0x"+"1".repeat(64)};
  assert(validateTransaction(m,p,tx));
  assert(!validateTransaction(m,p,{...tx,chainId:1n}));
  assert(!validateTransaction(m,p,{...tx,to:m.destination}));
  assert(!validateTransaction(m,p,{...tx,from:m.destination}));
  assert(!validateTransaction(m,m.products[1],tx));
  const block={hash:"0x"+"2".repeat(64)}, receipt={status:1,hash:tx.hash,blockHash:block.hash,blockNumber:10,
    logs:[{address:m.contract,topics:[iface.getEvent("ProductTransferred").topicHash,topics[0],zeroPadValue(m.source,32),zeroPadValue(m.destination,32)]}]};
  assert(validateReceipt(m,p,tx,receipt,block,11));
  assert(!validateReceipt(m,p,tx,{...receipt,status:0},block,11));
  assert(!validateReceipt(m,p,tx,receipt,block,10));
  assert(!validateReceipt(m,p,tx,receipt,{hash:"different"},11));
  assert(!validateReceipt(m,p,tx,{...receipt,logs:[]},block,11));
  assert(!validateReceipt(m,p,tx,{...receipt,logs:[{...receipt.logs[0],address:m.destination}]},block,11));
  assert(!validateTransaction(m,p,{...tx,value:1n}));
  const express = require("express");
  const routes = require("../src/routes/walletMigrationExecutionRoutes");
  const originalEnv = process.env.NODE_ENV, originalFlag = process.env.WALLET_MIGRATION_EXECUTION_ENABLED;
  process.env.NODE_ENV = "production";
  process.env.WALLET_MIGRATION_EXECUTION_ENABLED = "true";
  const app = express(); app.use(express.json()); app.use("/execution",routes);
  const server = app.listen(0,"127.0.0.1");
  try {
    await new Promise(resolve=>server.once("listening",resolve));
    for (const [method,path] of [["POST","prepare"],["POST","abc/authorize"],["POST","abc/transaction/prepare"],
      ["POST","abc/transaction"],["POST","abc/renew"],["POST","abc/finalize"],["POST","abc/cancel"],["GET","abc"]]) {
      const result=await fetch("http://127.0.0.1:"+server.address().port+"/execution/"+path,{method});
      assert.equal(result.status,403);
      assert.equal((await result.json()).migrationAuthorized,false);
    }
  } finally {
    await new Promise(resolve=>server.close(resolve));
    if(originalEnv===undefined) delete process.env.NODE_ENV; else process.env.NODE_ENV=originalEnv;
    if(originalFlag===undefined) delete process.env.WALLET_MIGRATION_EXECUTION_ENABLED; else process.env.WALLET_MIGRATION_EXECUTION_ENABLED=originalFlag;
  }
  console.log("Wallet migration execution policy, receipt and production gate tests passed");
}
main().catch(e=>{console.error(e);process.exitCode=1;});
