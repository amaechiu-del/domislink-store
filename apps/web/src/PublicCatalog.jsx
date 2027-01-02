import {useEffect,useState} from 'react'
import {storeCategories} from '../../../shared/store-categories.mjs'
import {displayMoney} from '../../../shared/store-adoption.mjs'
import {fetchPublicCatalog,parseStorefrontQuery} from './public-catalog.js'
import {normalizeCountry} from './catalog-region.js'

export default function PublicCatalog(){
 const [{agent,invalid}]=useState(()=>parseStorefrontQuery(new URLSearchParams(window.location.search)))
 const [country,setCountry]=useState('NG')
 const [category,setCategory]=useState('')
 const [search,setSearch]=useState('')
 const [page,setPage]=useState(null)
 const [busy,setBusy]=useState(!invalid)
 const [message,setMessage]=useState('')
 useEffect(()=>{
  if(invalid)return
  let current=true
  fetchPublicCatalog({country:'NG',...(agent?{agent}:{})}).then(result=>{if(current)setPage(result)},error=>{if(current)setMessage(error.message)}).finally(()=>{if(current)setBusy(false)})
  return ()=>{current=false}
 },[agent,invalid])
 async function load(after=''){
  if(invalid)return
  setBusy(true);setMessage('')
  try{
   const code=normalizeCountry(country)
   setPage(await fetchPublicCatalog({country:code,category,q:search.trim(),after,...(agent?{agent}:{})},after?page:null))
  }catch(error){setPage(null);setMessage(error.message)}
  finally{setBusy(false)}
 }
 return <section className="shop-section published-catalog" id="published">
  <div className="section-heading"><div>
   <span className="eyebrow section-eyebrow">MERCHANT SHOWCASE</span>
   <h2>{invalid?'Invalid storefront link':page?.agent_slug ? `Storefront: ${page.agent_slug}` : agent?(busy?'Checking storefront…':'Storefront not verified'):'Discover approved products.'}</h2>
   <p>Only merchant-authorized, independently reviewed listings appear here. Listed prices are informational; checkout is not available in this showcase.</p>
  </div></div>
  {invalid?<p>This storefront link could not be verified. <a href="/#published">Browse the central catalog</a></p>:<form className="public-filters" onSubmit={event=>{event.preventDefault();load()}}>
   <label>Country <input required maxLength={2} pattern="[A-Za-z]{2}" value={country} disabled={busy} onChange={event=>{setCountry(event.target.value);setPage(null);setMessage('')}}/></label>
   <label>Category <select value={category} disabled={busy} onChange={event=>{setCategory(event.target.value);setPage(null);setMessage('')}}><option value="">All categories</option>{Object.entries(storeCategories).map(([key,label])=><option key={key} value={key}>{label}</option>)}</select></label>
   <label>Search <input type="search" maxLength={100} value={search} disabled={busy} onChange={event=>{setSearch(event.target.value);setPage(null);setMessage('')}}/></label>
   <button type="submit" className="add-button" disabled={busy}>{busy?'Loading…':'Browse published products'}</button>
  </form>}
  <p role="status" aria-live="polite">{busy?'Checking published products…':message||(!invalid&&!page?'Choose a market and browse published products.':'')}</p>
  {page && (page.items.length?<div className="product-grid">{page.items.map(item=><article key={item.public_id} className="product-card public-product">
   <div className="product-copy"><span className="product-category">{storeCategories[item.category]}</span><h3>{item.title}</h3></div>
   {item.description&&<p>{item.description}</p>}
   <strong>{displayMoney(item)}</strong><span className="product-rating">Published showcase · No checkout</span>
   <a href={'/account?'+new URLSearchParams({product:item.public_id,country:page.country_code,...(page.agent_slug?{agent:page.agent_slug}:{})})}>Open product in your account</a>
  </article>)}</div>:<p>No approved products published in this market yet.</p>)}
  {page?.next_cursor&&<button type="button" disabled={busy} className="add-button" onClick={()=>load(page.next_cursor)}>More products</button>}
  {!invalid&&(!agent||page?.agent_slug)&&<p><a href={page?.agent_slug?'/account?'+new URLSearchParams({agent:page.agent_slug}):'/account'}>{page?.agent_slug?'Continue with this verified storefront':'DomisLink buyer and merchant accounts'}</a></p>}
 </section>
}
