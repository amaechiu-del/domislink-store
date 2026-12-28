import {useState} from 'react'
import {validStoreReferral} from './store-session'
export default function StoreReseller({busy,run,read,sandboxCheckout}){
 const [agent,setAgent]=useState(null),[slug,setSlug]=useState(''),[sales,setSales]=useState(null)
 async function load(){try{setAgent(await read('/v1/store/reseller-enrollment'))}catch(e){if(e.status!==404)throw e;setAgent(null)}}
 async function enroll(){if(!validStoreReferral(slug))throw new Error('Enter a valid storefront name.')
  setAgent(await read('/v1/store/reseller-enrollment',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({slug})}))}
 return <section><h2>Sales agent storefront</h2>
 <p>Apply for independent approval. No commission rates, revenue, or payout services are enabled.</p>
 <button disabled={busy} onClick={()=>run(load)}>Check my agent status</button>
 {!agent&&<form onSubmit={e=>{e.preventDefault();run(enroll)}}><label>Storefront name <input value={slug} maxLength={40} onChange={e=>setSlug(e.target.value)}/></label><button disabled={busy}>Apply</button></form>}
 {agent&&<p>Status: {agent.state}</p>}
 {agent?.state==='approved'&&<p>Share storefront: <a href={'/?'+new URLSearchParams({agent:agent.slug})+'#published'}>{new URL('/?'+new URLSearchParams({agent:agent.slug})+'#published',window.location.origin).href}</a></p>}
 {agent?.state==='approved'&&sandboxCheckout&&<button disabled={busy} onClick={()=>run(async()=>setSales(await read('/v1/store/reseller-sales')))}>See verified sandbox sales</button>}
 {sales?.evidence==='sandbox_only'&&<ul>{sales.items.map(row=><li key={row.country_code+row.currency}>{row.country_code} · {row.currency} · {row.verified_sales} verified test sales</li>)}</ul>}
 </section>
}
