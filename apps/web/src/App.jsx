import PublicCatalog from './PublicCatalog.jsx'
import StoreBrand from './StoreBrand.jsx'
import {launchCollection,launchCategories,filterLaunchCollection,readLaunchShortlist,toggleLaunchShortlist,saveLaunchShortlist,launchPackQuery,launchPackLink,formatLaunchComparison,LAUNCH_SHORTLIST_LIMIT} from './launch-collection.js'
import {useEffect,useMemo,useState} from 'react'
import './App.css'
import './LaunchCollection.css'

export default function App(){
 const [activeCategory,setActiveCategory]=useState('All')
 const [search,setSearch]=useState(()=>launchPackQuery(new URLSearchParams(window.location.search))??'')
 const [shortlist,setShortlist]=useState(()=>{try{return readLaunchShortlist(window.localStorage)}catch{return []}})
 const [comparisonNotice,setComparisonNotice]=useState('')
 const [shareLink,setShareLink]=useState(null)
 const [showComparisonSummary,setShowComparisonSummary]=useState(false)
 const [notice,setNotice]=useState('')
 const [installPrompt,setInstallPrompt]=useState(null)
 const [standalone,setStandalone]=useState(()=>window.matchMedia('(display-mode: standalone)').matches||navigator.standalone===true)
 const visible=useMemo(()=>filterLaunchCollection(activeCategory,search),[activeCategory,search])
 const summary=useMemo(()=>formatLaunchComparison(shortlist),[shortlist])
 const compared=useMemo(()=>shortlist.map(sku=>launchCollection.find(pack=>pack.sku===sku)).filter(Boolean),[shortlist])
 function comparePack(sku){
  const result=toggleLaunchShortlist(shortlist,sku)
  if(!result.changed){setComparisonNotice(result.reason);return}
  setShortlist(result.items)
  try{setComparisonNotice(saveLaunchShortlist(window.localStorage,result.items)?'Comparison shortlist updated on this device.':'Comparison updated for this visit; browser storage is unavailable.')}
  catch{setComparisonNotice('Comparison updated for this visit; browser storage is unavailable.')}
 }
 function clearComparison(){
  setShortlist([])
  setShowComparisonSummary(false)
  try{setComparisonNotice(saveLaunchShortlist(window.localStorage,[])?'Comparison shortlist cleared.':'Comparison cleared for this visit.')}
  catch{setComparisonNotice('Comparison cleared for this visit.')}
 }
 async function copyPackLink(sku){
  const url=launchPackLink(sku)
  setShareLink({sku,url})
  try{await navigator.clipboard.writeText(url);setComparisonNotice('Public pack preview link copied. The pack is not for sale.')}
  catch{setComparisonNotice('Select and copy the public pack link below. The pack is not for sale.')}
 }
 async function copyComparisonSummary(){
  if(!summary)return
  setShowComparisonSummary(true)
  try{await navigator.clipboard.writeText(summary);setComparisonNotice('Unpublished comparison copied. This is not a purchase or price quote.')}
  catch{setComparisonNotice('Select and copy the comparison text below.')}
 }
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
      <div className="sidebar-note"><p>Unpublished preview only. No prices, stock counts, cart, payment or file links are exposed.</p>
       <a href="#compare-packs">Compare selected packs ({shortlist.length}/{LAUNCH_SHORTLIST_LIMIT})</a></div>
     </aside>
     <div className="product-area">
      <div className="results-line"><span>{visible.length} launch {visible.length===1?'pack':'packs'}</span><span>PREVIEW</span></div>
      {visible.length?<div className="product-grid">{visible.map(item=><article className="product-card launch-card" key={item.sku}>
       <div className={'launch-product-art launch-art-'+item.artwork}><span className="launch-badge">UNPUBLISHED</span><strong>{item.mark}</strong><small>{item.category}</small></div>
       <div className="product-copy"><span className="product-category">{item.category}</span><h3>{item.title}</h3><p className="launch-sku">{item.sku}</p></div>
       <p className="launch-description">{item.description}</p>
       <div className="launch-card-footer"><span>{item.format}</span><strong>Not for sale</strong></div>
       <div className="launch-card-actions">
        <button type="button" aria-pressed={shortlist.includes(item.sku)} onClick={()=>comparePack(item.sku)}>{shortlist.includes(item.sku)?'Remove from comparison':'Add to comparison'}</button>
        <button type="button" onClick={()=>copyPackLink(item.sku)} aria-label={'Copy preview link for '+item.title}>Copy preview link</button>
       </div>
      </article>)}</div>:<div className="empty-results"><h3>No matching packs.</h3><button type="button" onClick={()=>{setSearch('');setActiveCategory('All')}}>Show all packs</button></div>}
     </div>
    </div>
   </section>
   <section id="compare-packs" className="launch-comparison" aria-labelledby="comparison-heading">
    <div className="section-heading"><div><span className="eyebrow section-eyebrow">YOUR SHORTLIST</span>
      <h2 id="comparison-heading">Compare launch packs.</h2>
      <p>Compare up to {LAUNCH_SHORTLIST_LIMIT} completed but unpublished packs by their use, category and file format. Selection is stored only in this browser when storage is available. No purchase, price, entitlement or download is created.</p>
    </div></div>
    <p className="comparison-notice" role="status">{comparisonNotice}</p>
    {shareLink&&<label className="launch-share-label">Public preview link for {shareLink.sku}<input readOnly value={shareLink.url} onFocus={event=>event.target.select()}/><button type="button" onClick={()=>setShareLink(null)}>Dismiss link</button></label>}
    {compared.length?<><div className="launch-compare-grid">{compared.map(item=><article key={item.sku} className="launch-compare-item">
       <p className="launch-badge-inline">UNPUBLISHED · NOT FOR SALE</p><h3>{item.title}</h3><dl><dt>SKU</dt><dd>{item.sku}</dd><dt>Category</dt><dd>{item.category}</dd><dt>Format</dt><dd>{item.format}</dd><dt>What it contains</dt><dd>{item.description}</dd></dl>
       <button type="button" onClick={()=>comparePack(item.sku)}>Remove {item.mark}</button></article>)}</div>
       <div className="comparison-actions">
        <button type="button" onClick={copyComparisonSummary}>Copy comparison summary</button>
        <button type="button" onClick={()=>setShowComparisonSummary(value=>!value)} aria-expanded={showComparisonSummary} aria-controls={showComparisonSummary?"comparison-summary":undefined}>{showComparisonSummary?'Hide summary':'Show summary'}</button>
        <button type="button" onClick={clearComparison}>Clear shortlist</button>
       </div>
       {showComparisonSummary&&<label className="launch-summary-label" id="comparison-summary">Comparison text (public metadata only)
        <textarea rows={8} readOnly value={summary} onFocus={event=>event.target.select()}/>
       </label>}</>:<p>No packs selected. <a href="#launch">Browse the launch collection.</a></p>}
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
