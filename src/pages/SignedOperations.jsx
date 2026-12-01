import {useEffect,useRef,useState} from "react";
import api from "../services/api";
import {localOrigin,sendPreparedTransaction} from "../services/signedWallet";
const base="/signed-operations";
export default function SignedOperations(){
 const inFlight=useRef(false);
 const [cap,setCap]=useState(null),[message,setMessage]=useState("Checking availability…"),[busy,setBusy]=useState(false);
 const [intent,setIntent]=useState(null),[tx,setTx]=useState(null),[hash,setHash]=useState("");
 const [form,setForm]=useState({kind:"REGISTER_PRODUCT",productId:"",name:"",category:"",description:"",location:"",ipfsHash:"",toUser:"",password:""});
 const refresh=async()=>{const {data}=await api.get(base+"/active");if(data.intents[0]){setIntent(data.intents[0]);setHash(data.intents[0].transactionHash||"");}};
 useEffect(()=>{if(!localOrigin(window.location.origin)){setMessage("User-signed operations are disabled on hosted sites.");return;}let active=true;api.get(base+"/capability").then(async({data})=>{
  if(active){setCap(data);setMessage(data.pilot?"Controlled pilot rehearsal only. Production activation disabled.":"Isolated test operations only.");await refresh();}
 }).catch(()=>{if(active)setMessage("User-signed operations are disabled or sign-in is required.");});return()=>{active=false;};},[]);
 const action=async fn=>{if(inFlight.current)return;inFlight.current=true;setBusy(true);try{await fn();}catch(e){setMessage(e.response?.data?.message||e.message);}finally{inFlight.current=false;setBusy(false);setForm(f=>({...f,password:""}));}};
 const field=(key,label,type="text")=><label className="block mb-3">{label}<input className="block w-full bg-zinc-900 border border-zinc-600 rounded p-2" type={type} value={form[key]} onChange={e=>setForm(f=>({...f,[key]:e.target.value}))}/></label>;
 return <main className="min-h-screen bg-zinc-950 text-white p-8"><div className="max-w-xl mx-auto">
 <a href="/dashboard" className="text-emerald-400">Back to dashboard</a>
 <h1 className="text-2xl font-semibold my-4">User-signed product operations</h1>
 <p role="status" className="mb-5">{message}</p>
 {cap?.enabled&&<><p className="mb-4 text-amber-300">Local Hardhat only. Never enter a private key or seed phrase. Confirm transaction details in your wallet.</p>
 {cap.cutover&&<p className="text-amber-300">Authorized registry rehearsal. Reviewer permit checked on-chain; production remains disabled.</p>}
 {cap.pilot&&<p className="text-amber-300">Approved products: {cap.products.join(", ")}. {cap.halted?"Halted: recovery only.":`Authorization expires ${cap.expiresAt}`}</p>}
 {(!intent||intent.state==="COMPLETED")&&cap.pilot&&!cap.canPrepare?<p>New preparation unavailable. Reload to check status.</p>:!intent||intent.state==="COMPLETED"?<form onSubmit={e=>{e.preventDefault();action(async()=>{
 const {data}=await api.post(base+"/prepare",form);setIntent(data.intent);setTx(data.transaction);setHash("");setMessage("Review the prepared transaction before signing.");
 });}}>
 <label className="block mb-3">Operation<select className="block bg-zinc-900 p-2" value={form.kind} onChange={e=>setForm(f=>({...f,kind:e.target.value}))}><option value="REGISTER_PRODUCT">Register product</option>{!cap.pilot&&<option value="TRANSFER_PRODUCT">Transfer ownership</option>}</select></label>
 {cap.pilot?<label className="block mb-3">Approved product<select className="block bg-zinc-900 p-2" value={form.productId} onChange={e=>setForm(f=>({...f,productId:e.target.value}))}><option value="">Select approved product</option>{cap.products.map(p=><option key={p} value={p}>{p}</option>)}</select></label>:field("productId","Product ID")}{form.kind==="REGISTER_PRODUCT"?<>{field("name","Name")}{field("category","Category")}{field("ipfsHash","IPFS hash")}</>:field("toUser","Recipient account ID")}
 {field("location","Location")}{field("description","Description")}{field("password","Account password","password")}
 <button disabled={busy} className="bg-emerald-700 rounded p-3">Prepare transaction</button>
 </form>:<section className="space-y-3">
 <p>Intent {intent.id}</p><p>{intent.kind}: {intent.productId}</p><p className="break-all">Product hash: {intent.productHash}</p>{Object.entries(intent.details||{}).map(([key,value])=><p key={key} className="break-words">{key}: {String(value)}</p>)}<p>State: {intent.state}</p><p className="break-all">From: {intent.source}</p>
 {intent.destination&&<p className="break-all">To: {intent.destination}</p>}
 {intent.state==="PREPARED"&&!tx&&!cap.cutover&&(!cap.pilot||cap.canSign)&&<>{field("password","Account password","password")}<button disabled={busy} onClick={()=>action(async()=>{const {data}=await api.post(base+"/"+intent.id+"/resume",{password:form.password});setIntent(data.intent);setTx(data.transaction);setMessage("Original transaction restored.");})}>Restore prepared transaction</button></>}
 {(tx||cap.cutover&&intent.state==="PREPARED")&&(!cap.pilot||cap.canSign)&&<button className="block bg-emerald-700 rounded p-3" disabled={busy||!!hash} onClick={()=>action(async()=>{
 const {data:current}=await api.get(base+"/capability");
 let reviewed={transaction:tx,intent};if(cap.pilot!==current.pilot||cap.cutover!==current.cutover)throw Error("Pilot capability changed. Reload.");if(current.pilot){if(!current.canSign)throw Error("Pilot halted or expired.");const {data}=await api.post(base+"/"+intent.id+"/sign-check",{});if((!current.cutover&&JSON.stringify(data.transaction)!==JSON.stringify(tx))||data.intent.id!==intent.id||data.intent.productId!==intent.productId||data.intent.productHash!==intent.productHash||data.intent.source!==intent.source||data.intent.signingExpiresAt!==intent.signingExpiresAt)throw Error("Prepared transaction changed.");reviewed=data;}
 const result=await sendPreparedTransaction(reviewed.transaction,current,reviewed.intent,undefined,undefined,current.pilot?async()=>{const {data}=await api.post(base+"/"+intent.id+"/sign-check",{});if(JSON.stringify(data.transaction)!==JSON.stringify(reviewed.transaction)||data.intent.signingExpiresAt!==reviewed.intent.signingExpiresAt||data.intent.id!==intent.id)throw Error("Prepared transaction changed.");}:undefined);setHash(result);setTx(null);setMessage("Transaction broadcast; verifying receipt.");
 const {data}=await api.post(base+"/"+intent.id+"/submit",{transactionHash:result});setIntent(data.intent);setMessage("Transaction state: "+data.intent.state);
 })}>Approve in MetaMask</button>}
 <label className="block">Transaction hash<input className="block w-full bg-zinc-900 p-2 border rounded" value={hash} onChange={e=>setHash(e.target.value)}/></label>
 <button disabled={busy||!hash} className="bg-zinc-700 rounded p-3" onClick={()=>action(async()=>{
 const {data}=await api.post(base+"/"+intent.id+"/submit",{transactionHash:hash});setIntent(data.intent);setTx(null);setMessage(data.intent.state==="COMPLETED"?"Confirmed and recorded.":data.intent.state==="RECOVERY_REQUIRED"?"Recovery required; reservation retained.":"Awaiting confirmations; check again.");
 })}>Verify transaction / reconcile</button>
 {["PREPARED","SUBMITTED"].includes(intent.state)&&<button disabled={busy} className="block bg-zinc-700 rounded p-3" onClick={()=>action(async()=>{const {data}=await api.post(base+"/"+intent.id+"/recover",{});setIntent(data.intent);setHash(data.intent.transactionHash||"");setTx(null);setMessage("Recovered transaction: "+data.intent.state);})}>Recover mined transaction</button>}
 </section>}
 </>}
 </div></main>;
}
