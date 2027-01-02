import {useEffect,useState} from 'react'
import {fetchPublicCatalog} from './public-catalog.js'
import {prepareStorefrontShare,campaignStyles,campaignText,storefrontQr,storefrontCardSvg,whatsappDraft} from '../../../shared/storefront-share.mjs'
import qrLicense from '../../../shared/vendor/qr/LICENSE.txt?raw'

export default function StoreResellerShare({slug,busy,run,read}){
 const [country,setCountry]=useState(''),[card,setCard]=useState(null),[style,setStyle]=useState('introduction')
 const [consent,setConsent]=useState(false),[draft,setDraft]=useState(null),[notice,setNotice]=useState('')
 const marketValid=/^[A-Z]{2}$/.test(country)
 const qr=card?storefrontQr(card):null
 // Do not keep an old prepared marketing card indefinitely after a
 // membership or catalogue change. The public route always revalidates.
 useEffect(()=>{
  if(!card)return
  const timer=setTimeout(()=>{setCard(null);setDraft(null);setConsent(false);setNotice('Refresh the storefront check before sharing again.')},120000)
  return ()=>clearTimeout(timer)
 },[card])
 function clear(){
  setCard(null);setConsent(false);setDraft(null);setNotice('')
 }
 async function refresh(){
  setCard(null);setDraft(null);setNotice('')
  const verified=await prepareStorefrontShare({slug,country,readEnrollment:()=>read('/v1/store/reseller-enrollment'),readCatalog:scope=>fetchPublicCatalog(scope)})
  setCard(verified)
  return verified
 }
 async function copyLink(){
  const verified=await refresh()
  try{await navigator.clipboard.writeText(verified.url);setNotice('Public storefront link copied.')}
  catch{setNotice('Select and copy the link below.')}
 }
 async function downloadCard(){
  const verified=await refresh()
  const blob=URL.createObjectURL(new Blob([storefrontCardSvg(verified)],{type:'image/svg+xml;charset=utf-8'}))
  const link=document.createElement('a')
  link.href=blob;link.download='domislink-storefront-'+verified.slug+'.svg';link.click()
  setTimeout(()=>URL.revokeObjectURL(blob),1000)
  setNotice('Storefront card download prepared.')
 }
 async function prepareMessage(){
  setDraft(null)
  const verified=await refresh()
  setDraft(whatsappDraft(verified,style,consent))
  setNotice('WhatsApp draft prepared. Review the message and choose the recipient yourself.')
 }
 return <section aria-labelledby="storefront-sharing-title">
  <h3 id="storefront-sharing-title">Share my approved storefront</h3>
  <p>Prepare a DomisLink business card for a verified market. No customer or payment data is included; the public showcase does not accept checkout.</p>
  <label>Market code for sharing <input type="text" maxLength={2} pattern="[A-Z]{2}" autoComplete="off" placeholder="GB, US, KE…" value={country} disabled={busy} onChange={e=>{setCountry(e.target.value.toUpperCase());clear()}}/></label>
  <button type="button" disabled={busy||!marketValid} onClick={()=>run(refresh)}>Verify storefront and prepare card</button>
  {card&&<div className="store-receipt-details">
   <p>Last checked market: <strong>{card.country}</strong>. At least one approved published product was available when checked. Availability may change.</p>
   <article aria-label="Storefront business card" style={{background:'#eff4ff',color:'#17223c',padding:'1rem',borderRadius:'1rem',overflowWrap:'anywhere'}}>
    <h4>DomisLink Webstore</h4><p><strong>{card.slug}</strong> · Choose {card.country} to browse</p>
    <svg role="img" aria-label="QR code for public storefront" width="200" height="200" style={{display:'block',maxWidth:'100%',height:'auto'}} viewBox={`0 0 ${qr.size} ${qr.size}`} shapeRendering="crispEdges"><title>Scan to open the public storefront</title><rect width={qr.size} height={qr.size} fill="white"/><path fill="black" d={qr.path}/></svg>
    <p>Listings only · no checkout or stock guarantee.</p>
   </article>
   <label>Public storefront link <input readOnly value={card.url} onFocus={e=>e.target.select()}/></label>
   <p><a href={card.url} target="_blank" rel="noopener noreferrer">Open verified storefront link</a></p>
   <button type="button" disabled={busy} onClick={()=>run(copyLink)}>Copy public storefront link</button>
   <button type="button" disabled={busy} onClick={()=>run(downloadCard)}>Download share card (SVG)</button>
   <h4>Marketing message</h4>
   <label>Message style <select disabled={busy} value={style} onChange={e=>{setStyle(e.target.value);setConsent(false);setDraft(null)}}>{Object.entries(campaignStyles).map(([id,label])=><option key={id} value={id}>{label}</option>)}</select></label>
   <label>Draft text <textarea readOnly rows={5} value={campaignText(card,style)} onFocus={e=>e.target.select()}/></label>
   <p>Local message templates only. No affiliate campaign rights or commissions are implied.</p>
   <label><input type="checkbox" disabled={busy} checked={consent} onChange={e=>{setConsent(e.target.checked);setDraft(null)}}/> I will share only with people who asked for or consented to the message.</label>
   <button type="button" disabled={busy||!consent} onClick={()=>run(prepareMessage)}>Prepare WhatsApp draft</button>
   {draft&&<p><a href={draft} target="_blank" rel="noopener noreferrer">Open WhatsApp draft (you choose the recipient and send)</a></p>}
   <details><summary>QR library attribution</summary><p style={{whiteSpace:'pre-wrap'}}>{qrLicense}</p></details>
  </div>}
  <p role="status" aria-live="polite">{notice}</p>
  <p><a href="https://affiliate.domislink.com/" target="_blank" rel="noopener noreferrer">Explore the Affiliate Hub programme directory</a> (separate from Store attribution; partner approval is required).</p>
 </section>
}
