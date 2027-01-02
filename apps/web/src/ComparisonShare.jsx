import {useMemo, useState} from 'react'
import {launchComparisonLink, launchComparisonMessage, launchComparisonQr, launchComparisonWhatsApp} from './launch-share.js'
import {launchTranslator} from './launch-locales.js'
import qrLicense from '../../../shared/vendor/qr/LICENSE.txt?raw'

// Remount on a changed selection so a consent confirmation cannot be reused
// for a different set of products. No contact collection or automatic sends.
export default function ComparisonShare({items, locale}) {
 const t = launchTranslator(locale)
 const [open, setOpen] = useState(false)
 const [consent, setConsent] = useState(false)
 const [notice, setNotice] = useState('')
 const url = launchComparisonLink(items)
 const qr = useMemo(() => open ? launchComparisonQr(items) : null, [open, items])
 const message = launchComparisonMessage(items, locale)
 async function copyLink() {
  try { await navigator.clipboard.writeText(url); setNotice('shareCopied') }
  catch { setNotice('shareManual') }
 }
 async function nativeShare() {
  if (typeof navigator.share !== 'function') { setNotice('shareManual'); return }
  try {
   await navigator.share({title: 'DomisLink Webstore', text: t('shareMessage'), url})
   setNotice('sharePrepared')
  } catch(error) { setNotice(error?.name === 'AbortError' ? 'shareCancelled' : 'shareManual') }
 }
 return <div className="comparison-share">
  <button type="button" aria-expanded={open} aria-controls={open?'comparison-share-tools':undefined} onClick={()=>{setOpen(value=>!value);setConsent(false);setNotice('')}}>{t(open?'closeShare':'shareComparison')}</button>
  {open && <div id="comparison-share-tools" className="comparison-share-tools">
   <h3>{t('shareHeading')}</h3><p>{t('shareIntro')}</p>
   <label>{t('shareLinkLabel')}<input readOnly value={url} onFocus={e=>e.target.select()}/></label>
   <div className="comparison-actions"><button type="button" onClick={copyLink}>{t('copyShareLink')}</button><button type="button" onClick={nativeShare}>{t('nativeShare')}</button></div>
   <p role="status">{notice&&t(notice)}</p>
   <div className="comparison-qr"><svg role="img" aria-label={t('shareQr')} width="168" height="168" viewBox={`0 0 ${qr.size} ${qr.size}`} shapeRendering="crispEdges"><title>{t('shareQr')}</title><rect width={qr.size} height={qr.size} fill="#fff"/><path fill="#000" d={qr.path}/></svg><div><p>{t('shareQr')}</p><a href={url}>{t('openShare')}</a></div></div>
   <label>{t('shareMessageLabel')}<textarea readOnly rows={4} value={message} onFocus={e=>e.target.select()}/></label>
   <label className="comparison-consent"><input type="checkbox" checked={consent} onChange={e=>setConsent(e.target.checked)}/>{t('shareConsent')}</label>
   {consent && <a className="comparison-whatsapp" href={launchComparisonWhatsApp(items,locale,true)} target="_blank" rel="noopener noreferrer">{t('shareWhatsApp')}</a>}
   <details><summary>{t('qrAttribution')}</summary><pre>{qrLicense}</pre></details>
  </div>}
 </div>
}
