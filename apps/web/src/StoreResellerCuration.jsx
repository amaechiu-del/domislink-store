import {useState} from 'react'
import {fetchPublicCatalog} from './public-catalog'
export default function StoreResellerCuration({busy,run,read}){
 const [state,setState]=useState(null),[country,setCountry]=useState('NG'),[page,setPage]=useState(null),[selected,setSelected]=useState([])
 async function load(){
  const current=await read('/v1/store/reseller-curation')
  setState(current);setSelected(current.public_ids??[])
 }
 async function browse(after=''){
  setPage(await fetchPublicCatalog({country,after},after?page:null))
 }
 async function save(all=false){
  const result=await read('/v1/store/reseller-curation',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({public_ids:all?null:selected,expected_revision:state.revision})})
  setState(result);setSelected(result.public_ids??[])
 }
 return <section><h3>Curate my public storefront</h3><p>Select up to 20 already published products. Prices and stock remain with the originating merchant. Consent withdrawal removes products automatically.</p>
 <button disabled={busy} onClick={()=>run(load)}>Load current selection</button>
 {state&&<><p>{state.public_ids===null?'All published products':'Curated products'} · {selected.length} selected</p>
 <label>Country <input value={country} maxLength={2} onChange={e=>{setCountry(e.target.value.toUpperCase());setPage(null)}}/></label><button disabled={busy||!/^[A-Z]{2}$/.test(country)} onClick={()=>run(()=>browse())}>Browse published products</button>
 {page&&<ul>{page.items.map(item=><li key={item.public_id}><label><input type="checkbox" checked={selected.includes(item.public_id)} disabled={busy||(!selected.includes(item.public_id)&&selected.length>=20)} onChange={e=>setSelected(current=>e.target.checked?[...current,item.public_id]:current.filter(id=>id!==item.public_id))}/>{item.title} · {item.currency} {item.amount_minor} minor units</label></li>)}</ul>}
 {page?.next_cursor&&<button disabled={busy} onClick={()=>run(()=>browse(page.next_cursor))}>More products</button>}
 <button disabled={busy||!selected.length} onClick={()=>run(()=>save())}>Save curated selection</button>
 <button disabled={busy} onClick={()=>run(()=>save(true))}>Restore all published products</button>
 <button disabled={busy} onClick={()=>setSelected([])}>Clear selection</button></>}
 </section>
}
