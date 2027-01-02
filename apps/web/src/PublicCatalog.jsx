import {useRef,useState} from 'react'
import {storeCategories} from '../../../shared/store-categories.mjs'
import {displayMoney,preferenceOptions} from '../../../shared/store-adoption.mjs'
import {fetchPublicCatalog,parseStorefrontQuery} from './public-catalog.js'
import {normalizeCountry} from './catalog-region.js'

export default function PublicCatalog(){
 const [{agent,invalid}]=useState(()=>parseStorefrontQuery(new URLSearchParams(window.location.search)))
 const [country,setCountry]=useState('')
 const [currency,setCurrency]=useState('')
 const [category,setCategory]=useState('')
 const [search,setSearch]=useState('')
 const [page,setPage]=useState(null)
 const [busy,setBusy]=useState(false)
 const inFlight=useRef(false)
 const [message,setMessage]=useState('')
 async function load(after=''){
  if(invalid||inFlight.current)return
  inFlight.current=true
  setBusy(true);setMessage('')
  try{
   const code=normalizeCountry(country)
   setPage(await fetchPublicCatalog({country:code,category,currency,q:search.trim(),after,...(agent?{agent}:{})},after?page:null))
  }catch(error){setPage(null);setMessage(error.message)}
  finally{inFlight.current=false;setBusy(false)}
 }
 return <section className="shop-section published-catalog" id="published">
  <div className="section-heading"><div>
   <span className="eyebrow section-eyebrow">MERCHANT SHOWCASE</span>
   <h2>{invalid?'Invalid storefront link':page?.agent_slug ? `Storefront: ${page.agent_slug}` : agent?(busy?'Checking storefront…':'Choose a market to verify this storefront'):'Discover approved products.'}</h2>
   <p>Only merchant-authorized, independently reviewed listings appear here. Choose your shopping market; the currency filter shows existing offers and never converts prices. Listed prices are informational; checkout is not available in this showcase.</p>
  </div></div>
  {invalid?<p>This storefront link could not be verified. <a href="/#published">Browse the central catalog</a></p>:<form className="public-filters" onSubmit={event=>{event.preventDefault();load()}}>
   <label>Shopping market (country code) <input required maxLength={2} pattern="[A-Za-z]{2}" autoComplete="off" aria-describedby="published-market-help" placeholder="Two-letter code" value={country} disabled={busy} onChange={event=>{setCountry(event.target.value.toUpperCase());setPage(null);setMessage('')}}/></label>
   <label>Product currency <select value={currency} disabled={busy} onChange={event=>{setCurrency(event.target.value);setPage(null);setMessage('')}}><option value="">All currencies</option>{preferenceOptions.currencies.slice().sort().map(code=><option key={code} value={code}>{code}</option>)}</select></label>
   <label>Category <select value={category} disabled={busy} onChange={event=>{setCategory(event.target.value);setPage(null);setMessage('')}}><option value="">All categories</option>{Object.entries(storeCategories).map(([key,label])=><option key={key} value={key}>{label}</option>)}</select></label>
   <label>Search <input type="search" maxLength={100} value={search} disabled={busy} onChange={event=>{setSearch(event.target.value);setPage(null);setMessage('')}}/></label>
   <button type="submit" className="add-button" disabled={busy||!(/^[A-Z]{2}$/.test(country))}>{busy?'Loading…':'Browse published products'}</button>
  </form>}
  {!invalid&&<p id="published-market-help">Enter a two-letter market code, for example GB, US, KE or SG. No country is selected automatically.</p>}
  <p role="status" aria-live="polite">{busy?'Checking published products…':message||(page?`Showing ${page.items.length} published ${page.items.length===1?'product':'products'} in ${page.country_code}.`:!invalid?'Choose a market and browse published products.':'')}</p>
  {page && (page.items.length?<div className="product-grid">{page.items.map(item=><article key={item.public_id} className="product-card public-product">
   <div className="product-copy"><span className="product-category">{storeCategories[item.category]}</span><h3>{item.title}</h3></div>
   {item.description&&<p>{item.description}</p>}
   <strong>{displayMoney(item)} <span className="product-currency">({item.currency})</span></strong><span className="product-rating">Published showcase · No checkout</span>
   <a href={'/account?'+new URLSearchParams({product:item.public_id,country:page.country_code,...(page.agent_slug?{agent:page.agent_slug}:{})})}>Open product in your account</a>
  </article>)}</div>:<p>{category||currency||search.trim()?'No published products match these filters in the selected market.':'No approved products published in this market yet.'}</p>)}
  {page?.next_cursor&&<button type="button" disabled={busy} className="add-button" onClick={()=>load(page.next_cursor)}>More products</button>}
  {!invalid&&(!agent||page?.agent_slug)&&<p><a href={page?.agent_slug?'/account?'+new URLSearchParams({agent:page.agent_slug}):'/account'}>{page?.agent_slug?'Continue with this verified storefront':'DomisLink buyer and merchant accounts'}</a></p>}
 </section>
}
