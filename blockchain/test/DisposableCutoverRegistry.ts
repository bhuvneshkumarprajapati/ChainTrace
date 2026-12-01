import assert from "node:assert/strict";
import { network } from "hardhat";

describe("DisposableCutoverRegistry",function(){
  it("enforces on-chain exact signed scope, deadlines, replay and permanent halt",async function(){
    const {ethers}=await network.create();
    const [deployer,account,second,outsider,operator]=await ethers.getSigners();
    const reviewers=Array.from({length:3},()=>ethers.Wallet.createRandom());
    const hash=(x:string)=>ethers.id(x);
    const ids=["A","B","C"].map(hash), hashes=["hash-A","hash-B","hash-C"].map(hash);
    const release=hash("fixture-release"), now=(await ethers.provider.getBlock("latest"))!.timestamp,start=now+10,end=start+600;
    const args=[reviewers.map(x=>x.address),operator.address,release,start,end,ids,hashes,[account.address,account.address,second.address]] as const;
    const contract=await ethers.deployContract("DisposableCutoverRegistry",[...args]);await contract.waitForDeployment();
    const address=await contract.getAddress();
    const types={Registration:[{name:"releaseId",type:"bytes32"},{name:"productIdHash",type:"bytes32"},{name:"productHash",type:"bytes32"},{name:"wallet",type:"address"},{name:"nonce",type:"bytes32"},{name:"validAfter",type:"uint64"},{name:"expiresAt",type:"uint64"}]};
    const domain={name:"ChainTrace Disposable Cutover",version:"1",chainId:31337,verifyingContract:address};
    const permit=(i:number,nonce:string,validAfter=start,expiresAt=start+120)=>({releaseId:release,productIdHash:ids[i],productHash:hashes[i],wallet:i===2?second.address:account.address,nonce:hash(nonce),validAfter,expiresAt});
    const sign=async(p:any,d=domain)=>Promise.all(reviewers.map(w=>w.signTypedData(d,types,p)));
    const call=(p:any,s:string[],sender=account)=>contract.connect(sender).registerAuthorized(p.productIdHash,p.productHash,p.nonce,p.validAfter,p.expiresAt,s);
    const p=permit(0,"nonce-A"),sig=await sign(p);
    await assert.rejects(call(p,sig),/Authorization expired or not yet valid/);
    await ethers.provider.send("evm_setNextBlockTimestamp",[start+1]);await ethers.provider.send("evm_mine",[]);
    await assert.rejects(call(p,sig,outsider),/Scope denied/);
    await assert.rejects(call({...p,productHash:hash("tampered")},sig),/Scope denied/);
    await assert.rejects(call({...p,productIdHash:ids[1],productHash:hashes[1]},sig),/Reviewer authorization denied/);
    await assert.rejects(call({...p,nonce:hash("tampered")},sig),/Reviewer authorization denied/);
    await assert.rejects(call(p,[sig[0],sig[0],sig[2]]),/Reviewer authorization denied/);
    await assert.rejects(call(p,await sign(p,{...domain,chainId:11155111})),/Reviewer authorization denied/);
    await assert.rejects(call(p,await sign(p,{...domain,verifyingContract:outsider.address})),/Reviewer authorization denied/);
    await assert.rejects(call(p,await sign({...p,releaseId:hash("wrong-release")})),/Reviewer authorization denied/);
    await assert.rejects(call(p,["0x",sig[1],sig[2]]),/Invalid signature/);
    // The alternate high-S ECDSA representation recovers the same signer in an
    // unconstrained implementation. Construct raw bytes; ethers rejects high-S encoding.
    const original=ethers.Signature.from(sig[0]);
    const order=0xfffffffffffffffffffffffffffffffebaaedce6af48a03bbfd25e8cd0364141n;
    const malleable=ethers.concat([original.r,ethers.toBeHex(order-BigInt(original.s),32),ethers.toBeHex(original.v===27?28:27,1)]);
    await assert.rejects(call(p,[malleable,sig[1],sig[2]]),/Invalid signature/);
    for(const invalid of [
      ethers.concat([original.r,original.s,"0x00"]),
      ethers.concat([original.r,ethers.ZeroHash,ethers.toBeHex(original.v,1)]),
      ethers.concat([ethers.ZeroHash,original.s,ethers.toBeHex(original.v,1)])
    ])await assert.rejects(call(p,[invalid,sig[1],sig[2]]),/Invalid signature|Invalid signer/);
    await assert.rejects(call(p,[sig[1],sig[0],sig[2]]),/Reviewer authorization denied/);
    const noNonce={...p,nonce:ethers.ZeroHash};await assert.rejects(call(noNonce,await sign(noNonce)),/Replay or duplicate/);
    assert.equal(await contract.usedNonce(p.nonce),false);
    assert.equal(await contract.registeredCount(),0n);
    assert.equal((await contract.products(ids[0])).owner,ethers.ZeroAddress);
    await assert.rejects(call({...p,expiresAt:start+301},sig),/Authorization expired or not yet valid/);
    await (await call(p,sig)).wait();
    assert.equal((await contract.products(ids[0])).owner,account.address);
    assert.equal(await contract.usedNonce(p.nonce),true);
    assert.equal(await contract.registeredCount(),1n);
    await assert.rejects(call(p,sig),/Replay or duplicate/);
    const replay=permit(1,"nonce-A");await assert.rejects(call(replay,await sign(replay)),/Replay or duplicate/);
    const expired=permit(1,"expired",start,start+120);
    await ethers.provider.send("evm_setNextBlockTimestamp",[start+120]);await ethers.provider.send("evm_mine",[]);
    await assert.rejects(call(expired,await sign(expired)),/Authorization expired or not yet valid/);
    // Explicitly test the exclusive expiry boundary without advancing the block.
    const expiredSignatures=await sign(expired);
    await assert.rejects(contract.connect(account).registerAuthorized.staticCall(expired.productIdHash,expired.productHash,expired.nonce,expired.validAfter,expired.expiresAt,expiredSignatures),/Authorization expired or not yet valid/);
    const secondPermit=permit(2,"second-wallet",start+120,start+240);
    await (await call(secondPermit,await sign(secondPermit),second)).wait();
    assert.equal((await contract.products(ids[2])).owner,second.address);
    const q=permit(1,"nonce-B",start+120,start+240);
    await assert.rejects(contract.connect(outsider).halt(),/Halt denied/);
    await (await contract.connect(operator).halt()).wait();
    await assert.rejects(call(q,await sign(q),account),/Pilot disabled/);
    await assert.rejects(contract.connect(operator).halt(),/Halt denied/);
    assert.equal(await contract.halted(),true);
    assert.equal(await contract.usedNonce(q.nonce),false);
    assert.equal(await contract.registeredCount(),2n);
    const legacy=new ethers.Interface(["function registerProduct(string,string)","function transferProduct(string,address,string,string)"]);
    for(const data of [legacy.encodeFunctionData("registerProduct",["A","hash"]),legacy.encodeFunctionData("transferProduct",["A",outsider.address,"",""])])await assert.rejects(account.sendTransaction({to:address,data}));
    const later=(await ethers.provider.getBlock("latest"))!.timestamp+10;
    await assert.rejects(ethers.deployContract("DisposableCutoverRegistry",[reviewers.map(x=>x.address),operator.address,release,later,later+600,ids,hashes,[account.address,second.address,outsider.address]]),/Too many accounts/);
    await assert.rejects(ethers.deployContract("DisposableCutoverRegistry",[[reviewers[0].address,reviewers[0].address,reviewers[2].address],operator.address,release,later,later+600,ids,hashes,[account.address,account.address,second.address]]),/Distinct authorities required/);
    console.log("CUTOVER_CONTRACT_PASS: typed scope, chain/contract/release binding, three reviewers, high-S/zero/invalid-v rejection, exact expiry, second wallet, replay, permanent halt, no legacy entrypoints");
  });
});
