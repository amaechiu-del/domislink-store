import {useState} from 'react'
const base='/v1/store/reseller-reviews'
export default function StoreResellerReview({busy,run,read}){
 const [state,setState]=useState('pending'),[page,setPage]=useState(null)
 async function load(after=''){
  const query=new URLSearchParams({state})
  if(after)query.set('after',after)
  const result=await read(base+'?'+query)
  setPage(previous=>after?{...result,items:[...previous.items,...result.items]}:result)
 }
 async function decide(item,next){
  setPage(null)
  await read(base+'/'+encodeURIComponent(item.slug),{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({state:next})})
  await load()
 }
 function confirm(item,next){if(window.confirm('Change storefront '+item.slug+' to '+next+'?'))run(()=>decide(item,next))}
 return <section><h3>Sales agent review</h3><p>Independent approval enables eligible storefronts, not live payments or payouts.</p>
 <label>Status <select value={state} disabled={busy} onChange={e=>{setState(e.target.value);setPage(null)}}>{['pending','approved','rejected','suspended'].map(s=><option key={s}>{s}</option>)}</select></label>
 <button disabled={busy} onClick={()=>run(()=>load())}>Load storefronts</button>
 {page?.items.length>0&&<ul>{page.items.map(item=><li key={item.slug}>{item.slug} · {item.state}
 {item.state==='pending'&&<><button disabled={busy} onClick={()=>confirm(item,'approved')}>Approve</button><button disabled={busy} onClick={()=>confirm(item,'rejected')}>Reject</button></>}
 {item.state==='approved'&&<button disabled={busy} onClick={()=>confirm(item,'suspended')}>Suspend</button>}
 </li>)}</ul>}
 {page&&!page.items.length&&<p>No storefronts in this status.</p>}
 {page?.next_cursor&&<button disabled={busy} onClick={()=>run(()=>load(page.next_cursor))}>More storefronts</button>}
 </section>
}
