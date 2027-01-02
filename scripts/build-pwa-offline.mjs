import {readFile,writeFile} from 'node:fs/promises'
import {createHash} from 'node:crypto'
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import {launchCollection} from '../apps/web/src/launch-collection.js'
import {LAUNCH_LOCALES,LAUNCH_LANGUAGE_NAMES,launchTranslator,localizedLaunchPack} from '../apps/web/src/launch-locales.js'

const marker='<!-- DOMISLINK_OFFLINE_LAUNCH -->'
const versionMarker='__OFFLINE_REVISION__'
const escape=value=>String(value).replace(/[&<>"']/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]))
export function renderOfflineCollection(template,items=launchCollection){
 if(template.split(marker).length!==2||!Array.isArray(items)||!items.length)throw Error('Offline template or collection invalid')
 for(const item of items)if(item.status!=='unpublished'||!['sku','title','category','description','format'].every(key=>typeof item[key]==='string'&&item[key]))throw Error('Offline collection may contain only unpublished public metadata')
 const groups=LAUNCH_LOCALES.map(locale=>{
  const t=launchTranslator(locale)
  const cards=items.map(raw=>{
   const item=localizedLaunchPack(raw,locale)
   return '<li class="card"><span class="label">'+escape(item.category)+'</span><h3 lang="en">'+escape(item.title)+'</h3><p class="meta">'+escape(item.sku)+' · '+escape(item.format)+'</p><p>'+escape(item.description)+'</p><span class="status">'+escape(t('notForSale'))+'</span></li>'
  }).join('\n')
  return '<details class="offline-language" lang="'+locale+'"'+(locale==='en'?' open':'')+'><summary>'+escape(LAUNCH_LANGUAGE_NAMES[locale])+'</summary><h3>'+escape(t('offlineTitle'))+'</h3><p>'+escape(t('offlineReconnect'))+'</p><p>'+escape(t('offlineIntro'))+'</p><p>'+escape(t('offlineScope'))+'</p><a href="/">'+escape(t('tryAgain'))+'</a><ul class="cards">\n'+cards+'\n</ul><p class="foot">'+escape(t('offlineFoot'))+'</p></details>'
 }).join('\n')
 return template.replace(marker,groups)
}
export function renderOfflineWorker(template,offlineHtml,icon){
 if(template.split(versionMarker).length!==2)throw Error('Offline worker template invalid')
 const version=createHash('sha256').update(template).update('\0').update(offlineHtml).update('\0').update(icon).digest('hex').slice(0,20)
 return {source:template.replace(versionMarker,'v2-'+version),version:'v2-'+version}
}
export async function buildOfflinePreview(){
 const source=new URL('../apps/web/public/',import.meta.url),dist=new URL('../apps/web/dist/',import.meta.url)
 const [template,worker,icon]=await Promise.all([readFile(new URL('offline.html',source),'utf8'),readFile(new URL('service-worker.js',source),'utf8'),readFile(new URL('icons/icon-192.png',dist))])
 const html=renderOfflineCollection(template),built=renderOfflineWorker(worker,html,icon)
 await writeFile(new URL('offline.html',dist),html);await writeFile(new URL('service-worker.js',dist),built.source)
 return {offline_public_packs:launchCollection.length,cache_revision:built.version}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
 try{console.log(JSON.stringify(await buildOfflinePreview()))}catch(e){console.error(e.message);process.exitCode=1}
}
