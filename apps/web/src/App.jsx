import PublicCatalog from './PublicCatalog.jsx'
import StoreBrand from './StoreBrand.jsx'
import {launchCollection,launchCategories,filterLaunchCollection} from './launch-collection.js'
import {useEffect,useMemo,useState} from 'react'
import './App.css'
import './LaunchCollection.css'

export default function App(){
 const [activeCategory,setActiveCategory]=useState('All')
 const [search,setSearch]=useState('')
 const [notice,setNotice]=useState('')
 const [installPrompt,setInstallPrompt]=useState(null)
 const [standalone,setStandalone]=useState(()=>window.matchMedia('(display-mode: standalone)').matches||navigator.standalone===true)
 const visible=useMemo(()=>filterLaunchCollection(activeCategory,search),[activeCategory,search])
 useEffect(()=>{
  function onInstallPrompt(event){event.preventDefault();setInstallPrompt(event)}
  function onInstalled(){setStandalone(true);setInstallPrompt(null)}
  window.addEventListener('beforeinstallprompt',onInstallPrompt);window.addEventListener('appinstalled',onInstalled)
  return()=>{window.removeEventListener('beforeinstallprompt',onInstallPrompt);window.removeEventListener('appinstalled',onInstalled)}
 },[])
 async function installStore(){
  if(!installPrompt){setNotice('Use your browser menu to install or add Webstore to your home screen, if supported.');return}
  try{await installPrompt.prompt()}catch{setNotice('Installation is unavailable in this browser right now.')}
  finally{setInstallPrompt(null)}
 }
 return <div className="store">
  <div className="announcement">
   <span>DomisLink Digital Marketplace</span>
   <span>Preview catalog — purchases unavailable</span>
   {!standalone&&<button className="install-store" type="button" onClick={installStore}>Install app</button>}
  </div>
  <header className="site-header">
   <StoreBrand href="#top"/>
   <nav className="main-nav" aria-label="Main navigation">
    <a className="nav-current" href="#published">Published products</a>
    <a href="#launch">Unpublished launch collection</a>
    <a href="#about">For merchants</a>
   </nav>
   <a className="launch-account-link" href="/account">Buyer / merchant account</a>
  </header>
  <main id="top">
   <section className="hero">
    <div className="hero-copy">
     <span className="eyebrow"><span className="eyebrow-dot"/> DOMISLINK WEBSTORE</span>
     <h1>Digital products<br/>for <em>business.</em></h1>
     <p>Browse independently approved merchant products and preview the first completed DomisLink business packs. Availability, prices and checkout are established only through approved services.</p>
     <a className="hero-link" href="#published">Browse published products <span aria-hidden="true">↘</span></a>
    </div>
    <div className="launch-hero-visual" aria-label="Completed DomisLink launch collection">
     <div className="launch-hero-shape"><span>DOMISLINK</span><strong>Business essentials</strong><small>Launch collection preview</small>
      <div className="launch-hero-tags"><span>Invoice & receipt</span><span>Bookkeeping</span><span>Business plan</span><span>Stock control</span><span>Marketing</span><span>Church administration</span></div>
     </div>
    </div>
   </section>
   <PublicCatalog/>
   <section className="shop-section" id="launch">
    <div className="section-heading">
     <div><span className="eyebrow section-eyebrow">DOMISLINK LAUNCH COLLECTION</span>
      <h2>Completed packs, <em>not yet published.</em></h2>
      <p>{launchCollection.length} real digital product packs have been built and checked locally. This preview does not display prices; release approval and hosted protected delivery remain pending. This collection is not live stock and cannot be purchased or downloaded.</p>
     </div>
     <div className="shop-controls"><label className="search-box"><span className="search-icon" aria-hidden="true">⌕</span><span className="visually-hidden">Search launch collection</span>
      <input type="search" placeholder="Find a pack or SKU…" value={search} onChange={event=>setSearch(event.target.value)}/>
     </label></div>
    </div>
    <div className="shop-body">
     <aside className="category-list" aria-label="Filter launch collection">
      <span className="filter-label">BROWSE BY</span>
      {launchCategories.map(category=><button key={category} type="button" aria-pressed={activeCategory===category} className={activeCategory===category?'category-button category-active':'category-button'} onClick={()=>setActiveCategory(category)}><span>{category}</span>{category==='All'&&<span className="category-total">{String(launchCollection.length).padStart(2,'0')}</span>}</button>)}
      <div className="sidebar-note"><p>Unpublished preview only. No prices, stock counts, cart, payment or file links are exposed.</p></div>
     </aside>
     <div className="product-area">
      <div className="results-line"><span>{visible.length} launch {visible.length===1?'pack':'packs'}</span><span>PREVIEW</span></div>
      {visible.length?<div className="product-grid">{visible.map(item=><article className="product-card launch-card" key={item.sku}>
       <div className={'launch-product-art launch-art-'+item.artwork}><span className="launch-badge">UNPUBLISHED</span><strong>{item.mark}</strong><small>{item.category}</small></div>
       <div className="product-copy"><span className="product-category">{item.category}</span><h3>{item.title}</h3><p className="launch-sku">{item.sku}</p></div>
       <p className="launch-description">{item.description}</p>
       <div className="launch-card-footer"><span>{item.format}</span><strong>Not for sale</strong></div>
      </article>)}</div>:<div className="empty-results"><h3>No matching packs.</h3><button type="button" onClick={()=>{setSearch('');setActiveCategory('All')}}>Show all packs</button></div>}
     </div>
    </div>
   </section>
   <section className="creator-banner" id="about"><span className="creator-flower" aria-hidden="true">✳</span>
    <div><span className="eyebrow">MERCHANTS AND SALES AGENTS</span><h2>Build your <em>storefront.</em></h2><p>Use your DomisLink account to manage merchant drafts or apply for an agent storefront, when those features are enabled.</p></div>
    <a href="/account">Account access <span aria-hidden="true">↗</span></a>
   </section>
  </main>
  <footer className="site-footer"><StoreBrand href="#top" footer/><span>DomisLink Webstore · Digital marketplace preview</span><a href="https://domislink.com/">DomisLink ecosystem ↗</a></footer>
  {notice&&<div className="notice" role="status">{notice}</div>}
 </div>
}
