import {useState} from 'react'
import {fetchPublicCatalog} from './public-catalog'
import {storeCategories} from '../../../shared/store-categories.mjs'
export default function StoreResellerCuration({busy,run,read}){
 const [state,setState]=useState(null),[country,setCountry]=useState('NG'),[page,setPage]=useState(null),[selected,setSelected]=useState([])
 const [category,setCategory]=useState(''),[search,setSearch]=useState(''),[notice,setNotice]=useState('')
 async function load(){
  setState(null);setSelected([]);setPage(null);setNotice('')
  const current=await read('/v1/store/reseller-curation')
  setState(current);setSelected(current.public_ids??[]);setPage(null)
 }
 async function browse(after=''){
  setPage(await fetchPublicCatalog({country,category,q:search.trim(),after},after?page:null))
 }
 async function save(all=false){
  setNotice('')
  try{
   const result=await read('/v1/store/reseller-curation',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({public_ids:all?null:selected,expected_revision:state.revision})})
   setState(result);setSelected(result.public_ids??[]);setNotice('Storefront selection saved.')
  }catch(error){
   if(error.status!==409)throw error
   setState(null);setSelected([]);setPage(null)
   await load()
   setNotice('Selection or product availability changed. Latest selection loaded; review it and retry.')
  }
 }
 const known=new Map([...(page?.items??[]).map(item=>({...item,available:true})),...(state?.selected_items??[])].map(item=>[item.public_id,item]))
 const unavailable=selected.some(id=>known.get(id)?.available===false)
 const dirty=state&&JSON.stringify(selected)!==JSON.stringify(state.public_ids??[])
 return <section><h3>Curate my public storefront</h3><p>Select up to 20 already published products. Prices and stock remain with the originating merchant. Consent withdrawal removes products automatically.</p>
 <button disabled={busy} onClick={()=>run(load)}>Load current selection</button>
 {state&&<><p>{state.public_ids===null?'All published products':'Curated products'} · {selected.length} selected {dirty?'· Unsaved changes':''}</p>
 {selected.length>0&&<ul>{selected.map(id=>{const item=known.get(id);return <li key={id}>{item?.available===false?'Unavailable product':item?.title??'Selected product'}{item?.available===false&&' · no longer eligible for public display'} <button type="button" disabled={busy} onClick={()=>setSelected(current=>current.filter(value=>value!==id))}>Remove from selection</button></li>})}</ul>}
 <label>Country <input value={country} maxLength={2} disabled={busy} onChange={e=>{setCountry(e.target.value.toUpperCase());setPage(null)}}/></label>
 <label>Category <select value={category} disabled={busy} onChange={e=>{setCategory(e.target.value);setPage(null)}}><option value="">All categories</option>{Object.entries(storeCategories).map(([key,label])=><option key={key} value={key}>{label}</option>)}</select></label>
 <label>Search products <input type="search" value={search} maxLength={100} disabled={busy} onChange={e=>{setSearch(e.target.value);setPage(null)}}/></label>
 <button disabled={busy||!/^[A-Z]{2}$/.test(country)} onClick={()=>run(()=>browse())}>Browse published products</button>
 {page&&<ul>{page.items.map(item=><li key={item.public_id}><label><input type="checkbox" checked={selected.includes(item.public_id)} disabled={busy||(!selected.includes(item.public_id)&&selected.length>=20)} onChange={e=>setSelected(current=>e.target.checked?[...current,item.public_id]:current.filter(id=>id!==item.public_id))}/>{item.title} · {item.currency} {item.amount_minor} minor units</label></li>)}</ul>}
 {page?.next_cursor&&<button disabled={busy} onClick={()=>run(()=>browse(page.next_cursor))}>More products</button>}
 {unavailable&&<p>Remove unavailable products before saving an updated curated list.</p>}
 <button disabled={busy||!selected.length||unavailable||!dirty} onClick={()=>run(()=>save())}>Save curated selection</button>
 <button disabled={busy} onClick={()=>run(()=>save(true))}>Restore all published products</button>
 <button disabled={busy} onClick={()=>setSelected([])}>Clear selection</button></>}
 <p role="status">{notice}</p>
 </section>
}
