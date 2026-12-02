// One page at a time: do not aggregate unbounded results in browser memory.
export default function CursorPageControls({page,busy,onPage}){
 if(!page)return null;
 return <div className="my-3 flex flex-wrap items-center gap-2 text-xs text-zinc-400" aria-label="List pagination">
  <span>Current page only · newest first</span>
  <button type="button" disabled={busy} onClick={()=>onPage()} className="rounded-lg border border-white/20 px-3 py-2 disabled:opacity-40">Newest</button>
  <button type="button" disabled={busy||!page.hasMore||!page.nextCursor} onClick={()=>onPage(page.nextCursor)} className="rounded-lg border border-white/20 px-3 py-2 disabled:opacity-40">Older records</button>
  {!page.hasMore&&<span>End of list</span>}
 </div>;
}
