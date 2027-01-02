import PublicCatalog from './PublicCatalog.jsx'
import StoreBrand from './StoreBrand.jsx'
import ComparisonShare from './ComparisonShare.jsx'
import {readSharedLaunchComparison,readLiteMode,saveLiteMode} from './launch-share.js'
import {launchCollection,launchCategories,filterLaunchCollection,readLaunchShortlist,toggleLaunchShortlist,saveLaunchShortlist,launchPackQuery,launchPackLink,formatLaunchComparison,LAUNCH_SHORTLIST_LIMIT} from './launch-collection.js'
import {useEffect,useMemo,useState} from 'react'
import {applyLocale} from '../../../shared/domislink-sdk/locales.mjs'
import {LAUNCH_LOCALES,LAUNCH_LANGUAGE_NAMES,readLaunchLocale,saveLaunchLocale,launchTranslator,localizedLaunchCategory,localizedLaunchPack} from './launch-locales.js'
import './App.css'
import './LaunchCollection.css'

export default function App(){
 const [locale,setLocale]=useState(()=>{try{return readLaunchLocale(window.localStorage)}catch{return 'en'}})
 const [languageNotice,setLanguageNotice]=useState('')
 const t=useMemo(()=>launchTranslator(locale),[locale])
 const [activeCategory,setActiveCategory]=useState('All')
 const [search,setSearch]=useState(()=>launchPackQuery(new URLSearchParams(window.location.search))??'')
 const [sharedComparison]=useState(()=>readSharedLaunchComparison(new URLSearchParams(window.location.search)))
 const [shortlist,setShortlist]=useState(()=>{if(sharedComparison.items)return sharedComparison.items;try{return readLaunchShortlist(window.localStorage)}catch{return []}})
 const [lite,setLite]=useState(()=>{try{return readLiteMode(window.localStorage)}catch{return false}})
 const [comparisonNotice,setComparisonNotice]=useState(()=>sharedComparison.present?(sharedComparison.items?'sharedOpened':'invalidSharedComparison'):'')
 const [shareLink,setShareLink]=useState(null)
 const [showComparisonSummary,setShowComparisonSummary]=useState(false)
 const [notice,setNotice]=useState('')
 const [installPrompt,setInstallPrompt]=useState(null)
 const [standalone,setStandalone]=useState(()=>window.matchMedia('(display-mode: standalone)').matches||navigator.standalone===true)
 const visible=useMemo(()=>filterLaunchCollection(activeCategory,search,locale).map(pack=>localizedLaunchPack(pack,locale)),[activeCategory,search,locale])
 const summary=useMemo(()=>formatLaunchComparison(shortlist,locale),[shortlist,locale])
 const compared=useMemo(()=>shortlist.map(sku=>launchCollection.find(pack=>pack.sku===sku)).filter(Boolean).map(pack=>localizedLaunchPack(pack,locale)),[shortlist,locale])
 useEffect(()=>{applyLocale(document,locale)},[locale])
 useEffect(()=>{if(sharedComparison.items&&window.location.hash==='#compare-packs')document.getElementById('compare-packs')?.scrollIntoView()},[sharedComparison])
 function toggleLite(){
  setLite(!lite)
  try{saveLiteMode(window.localStorage,!lite)}catch{/* current visit remains usable */}
 }
 function chooseLanguage(value){
  if(!LAUNCH_LOCALES.includes(value))return
  setLocale(value)
  try{setLanguageNotice(saveLaunchLocale(window.localStorage,value)?'languageSaved':'languageTab')}catch{setLanguageNotice('languageTab')}
 }
 function comparePack(sku){
  const result=toggleLaunchShortlist(shortlist,sku)
  if(!result.changed){setComparisonNotice(result.reason==='Unknown pack.'?'unknown':'limitNotice');return}
  setShortlist(result.items)
  try{setComparisonNotice(saveLaunchShortlist(window.localStorage,result.items)?'comparisonSaved':'comparisonTab')}
  catch{setComparisonNotice('comparisonTab')}
 }
 function clearComparison(){
  setShortlist([])
  setShowComparisonSummary(false)
  try{setComparisonNotice(saveLaunchShortlist(window.localStorage,[])?'comparisonCleared':'comparisonClearedTab')}
  catch{setComparisonNotice('comparisonClearedTab')}
 }
 async function copyPackLink(sku){
  const url=launchPackLink(sku)
  setShareLink({sku,url})
  try{await navigator.clipboard.writeText(url);setComparisonNotice('previewCopied')}
  catch{setComparisonNotice('previewCopyFallback')}
 }
 async function copyComparisonSummary(){
  if(!summary)return
  setShowComparisonSummary(true)
  try{await navigator.clipboard.writeText(summary);setComparisonNotice('summaryCopied')}
  catch{setComparisonNotice('summaryCopyFallback')}
 }
 useEffect(()=>{
  function onInstallPrompt(event){event.preventDefault();setInstallPrompt(event)}
  function onInstalled(){setStandalone(true);setInstallPrompt(null)}
  window.addEventListener('beforeinstallprompt',onInstallPrompt);window.addEventListener('appinstalled',onInstalled)
  return()=>{window.removeEventListener('beforeinstallprompt',onInstallPrompt);window.removeEventListener('appinstalled',onInstalled)}
 },[])
 async function installStore(){
  if(!installPrompt){setNotice('installMenu');return}
  try{await installPrompt.prompt()}catch{setNotice('installUnavailable')}
  finally{setInstallPrompt(null)}
 }
 return <div className={lite?'store store-lite':'store'}>
  <a href="#launch" className="launch-skip">{t('skip')}</a>
  <div className="announcement">
   <span>{t('marketplace')}</span>
   <span>{t('previewNotice')}</span>
   {!standalone&&<button className="install-store" type="button" onClick={installStore}>{t('install')}</button>}
  </div>
  <header className="site-header">
   <span className="launch-brand-wrapper" lang="en"><StoreBrand href="#top"/></span>
   <nav className="main-nav" aria-label={t('navigation')}>
    <a className="nav-current" href="#published">{t('published')}</a>
    <a href="#launch">{t('launch')}</a>
    <a href="#about">{t('merchants')}</a>
   </nav>
   <a className="launch-account-link" href="/account">{t('account')}</a>
  </header>
  <div className="launch-language-tools">
   <label htmlFor="launch-language">{t('language')}</label>
   <select id="launch-language" value={locale} onChange={event=>chooseLanguage(event.target.value)} aria-describedby="launch-language-scope">
    {LAUNCH_LOCALES.map(code=><option key={code} value={code} lang={code}>{LAUNCH_LANGUAGE_NAMES[code]}</option>)}
   </select>
   <p id="launch-language-scope">{t('languageScope')}</p>
   <p className="launch-language-status" aria-live="polite">{languageNotice&&t(languageNotice)}</p>
   <nav className="launch-quick-nav" aria-label={t('quickNav')}><button className="launch-lite-toggle" type="button" aria-pressed={lite} onClick={toggleLite}>{t('liteMode')}</button><a href="#published">{t('published')}</a><a href="#launch">{t('launch')}</a><a href="#compare-packs">{t('compareTitle')}</a></nav>
  </div>
  <main id="top">
   <section className="hero">
    <div className="hero-copy">
     <span className="eyebrow"><span className="eyebrow-dot"/> DOMISLINK WEBSTORE</span>
     <h1>{t('heroMain')}<br/>{t('heroFor')} <em>{t('heroBusiness')}</em></h1>
     <p>{t('heroIntro')}</p>
     <a className="hero-link" href="#published">{t('browsePublished')} <span aria-hidden="true">↘</span></a>
    </div>
    <div className="launch-hero-visual" aria-label={t('completedVisual')}>
     <div className="launch-hero-shape"><span>DOMISLINK</span><strong>{t('businessEssentials')}</strong><small>{t('launchPreview')}</small>
      <div className="launch-hero-tags"><span>{t('tagInvoice')}</span><span>{t('tagBookkeeping')}</span><span>{t('tagPlan')}</span><span>{t('tagStock')}</span><span>{t('tagMarketing')}</span><span>{t('tagChurch')}</span></div>
     </div>
    </div>
   </section>
   <div lang="en"><PublicCatalog/></div>
   <section className="shop-section" id="launch">
    <div className="section-heading">
     <div><span className="eyebrow section-eyebrow">{t('launchEyebrow')}</span>
      <h2>{t('completed')} <em>{t('notPublished')}</em></h2>
      <p>{t('launchIntro',{count:launchCollection.length})}</p><p>{t('offlineLoaded')}</p>
     </div>
     <div className="shop-controls"><label className="search-box"><span className="search-icon" aria-hidden="true">⌕</span><span className="visually-hidden">{t('search')}</span>
      <input type="search" placeholder={t('placeholder')} aria-describedby="launch-search-hint" maxLength={120} value={search} onChange={event=>setSearch(event.target.value)}/>
     </label><p id="launch-search-hint">{t('searchHint')}</p></div>
    </div>
    <div className="shop-body">
     <aside className="category-list" aria-label={t('filter')}>
      <span className="filter-label">{t('browseBy')}</span>
      {launchCategories.map(category=><button key={category} type="button" aria-pressed={activeCategory===category} className={activeCategory===category?'category-button category-active':'category-button'} onClick={()=>setActiveCategory(category)}><span>{localizedLaunchCategory(category,locale)}</span>{category==='All'&&<span className="category-total">{String(launchCollection.length).padStart(2,'0')}</span>}</button>)}
      <div className="sidebar-note"><p>{t('sidebarNote')}</p>
       <a href="#compare-packs">{t('compareLink',{count:shortlist.length,limit:LAUNCH_SHORTLIST_LIMIT})}</a></div>
     </aside>
     <div className="product-area">
      <div className="results-line"><span aria-live="polite">{t(visible.length===1?'packOne':'packMany',{count:visible.length})}</span><span>{t('preview')}</span></div>
      {visible.length?<div className="product-grid">{visible.map(item=><article className="product-card launch-card" key={item.sku}>
       <div className={'launch-product-art launch-art-'+item.artwork}><span className="launch-badge">{t('unpublished')}</span><strong>{item.mark}</strong><small>{item.category}</small></div>
       <div className="product-copy"><span className="product-category">{item.category}</span><h3 lang="en">{item.title}</h3><p className="launch-sku">{item.sku}</p></div>
       <p className="launch-description">{item.description}</p>
       <div className="launch-card-footer"><span>{item.format}</span><strong>{t('notForSale')}</strong></div>
       <div className="launch-card-actions">
        <button type="button" aria-pressed={shortlist.includes(item.sku)} onClick={()=>comparePack(item.sku)}>{t(shortlist.includes(item.sku)?'removeComparison':'addComparison')}</button>
        <button type="button" onClick={()=>copyPackLink(item.sku)} aria-label={t('copyPreviewFor',{name:item.title})}>{t('copyPreview')}</button>
       </div>
      </article>)}</div>:<div className="empty-results"><h3>{t('noMatch')}</h3><button type="button" onClick={()=>{setSearch('');setActiveCategory('All')}}>{t('showAll')}</button></div>}
     </div>
    </div>
   </section>
   <section id="compare-packs" className="launch-comparison" aria-labelledby="comparison-heading">
    <div className="section-heading"><div><span className="eyebrow section-eyebrow">{t('shortlist')}</span>
      <h2 id="comparison-heading">{t('compareTitle')}</h2>
      <p>{t('compareIntro',{limit:LAUNCH_SHORTLIST_LIMIT})}</p>
    </div></div>
    <p className="comparison-notice" role="status">{comparisonNotice&&t(comparisonNotice)}</p>
    {shareLink&&<label className="launch-share-label">{t('previewFor',{sku:shareLink.sku})}<input readOnly value={shareLink.url} onFocus={event=>event.target.select()}/><button type="button" onClick={()=>setShareLink(null)}>{t('dismiss')}</button></label>}
    {compared.length?<><div className="launch-compare-grid">{compared.map(item=><article key={item.sku} className="launch-compare-item">
       <p className="launch-badge-inline">{t('badge')}</p><h3 lang="en">{item.title}</h3><dl><dt>{t('sku')}</dt><dd>{item.sku}</dd><dt>{t('category')}</dt><dd>{item.category}</dd><dt>{t('format')}</dt><dd>{item.format}</dd><dt>{t('contents')}</dt><dd>{item.description}</dd></dl>
       <button type="button" onClick={()=>comparePack(item.sku)}>{t('removeMark',{mark:item.mark})}</button></article>)}</div>
       <div className="comparison-actions">
        <button type="button" onClick={copyComparisonSummary}>{t('copySummary')}</button>
        <button type="button" onClick={()=>setShowComparisonSummary(value=>!value)} aria-expanded={showComparisonSummary} aria-controls={showComparisonSummary?"comparison-summary":undefined}>{t(showComparisonSummary?'hideSummary':'showSummary')}</button>
        <button type="button" onClick={clearComparison}>{t('clearShortlist')}</button>
       </div>
       <ComparisonShare key={shortlist.join(',')+'|'+locale} items={shortlist} locale={locale}/>
       {showComparisonSummary&&<label className="launch-summary-label" id="comparison-summary">{t('summaryLabel')}
        <textarea rows={8} readOnly value={summary} onFocus={event=>event.target.select()}/>
       </label>}</>:<p>{t('noneSelected')} <a href="#launch">{t('browseLaunch')}</a></p>}
   </section>
   <section className="creator-banner" id="about"><span className="creator-flower" aria-hidden="true">✳</span>
    <div><span className="eyebrow">{t('merchantEyebrow')}</span><h2>{t('buildYour')} <em>{t('storefront')}</em></h2><p>{t('merchantIntro')}</p></div>
    <a href="/account">{t('accountAccess')} <span aria-hidden="true">↗</span></a>
   </section>
  </main>
  <footer className="site-footer"><span className="launch-brand-wrapper" lang="en"><StoreBrand href="#top" footer/></span><span>{t('footer')}</span><a href="https://domislink.com/">{t('ecosystem')}</a></footer>
  {notice&&<div className="notice" role="status">{t(notice)}</div>}
 </div>
}
