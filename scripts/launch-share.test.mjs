import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {launchCollection} from '../apps/web/src/launch-collection.js'
import {launchComparisonLink,readSharedLaunchComparison,launchComparisonMessage,launchComparisonWhatsApp,launchComparisonQr,LITE_MODE_KEY,readLiteMode,saveLiteMode} from '../apps/web/src/launch-share.js'
import {LAUNCH_LOCALES, launchTranslator} from '../apps/web/src/launch-locales.js'
const items=launchCollection.slice(0,3).map(p=>p.sku)
test('comparison link round trips only ordered public SKU identifiers on canonical Webstore',()=>{
 const url=new URL(launchComparisonLink(items))
 assert.equal(url.origin,'https://webstore.domislink.com'); assert.equal(url.pathname,'/');assert.equal(url.hash,'#compare-packs')
 assert.deepEqual([...url.searchParams.keys()],['packs']);assert.deepEqual(readSharedLaunchComparison(url.searchParams),{present:true,items})
 assert.deepEqual(readSharedLaunchComparison(new URLSearchParams('utm_source=example')),{present:false,items:null})
})
test('invalid, repeated, oversized, unknown and mixed deep links fail closed',()=>{
 for(const value of [[],[items[0],items[0]],['https://evil.example'],['private'],[...items,launchCollection[3].sku],null])assert.throws(()=>launchComparisonLink(value))
 for(const query of ['packs=','packs=..%2Fadmin','packs='+items[0]+','+items[0],'packs='+items[0]+'&packs='+items[1],'packs='+items[0]+'&pack='+items[0],'packs='+items[0]+',private','packs='+('x'.repeat(76))])assert.deepEqual(readSharedLaunchComparison(new URLSearchParams(query)),{present:true,items:null})
})
test('comparison share messages are localized preview-only; WhatsApp draft requires explicit consent and has no recipient',()=>{
 for(const locale of LAUNCH_LOCALES){
  const message=launchComparisonMessage(items,locale)
  assert.ok(message.includes(launchTranslator(locale)('shareMessage')));assert.ok(message.endsWith(launchComparisonLink(items)))
  assert.throws(()=>launchComparisonWhatsApp(items,locale,false));assert.throws(()=>launchComparisonWhatsApp(items,locale,'true'))
  const url=new URL(launchComparisonWhatsApp(items,locale,true));assert.equal(url.origin,'https://wa.me');assert.equal(url.pathname,'/');assert.deepEqual([...url.searchParams.keys()],['text']);assert.equal(url.searchParams.get('text'),message)
 }
})
test('QR is locally generated, deterministic and bounded, rejects private inputs',()=>{
 const qr=launchComparisonQr(items);assert.deepEqual(qr,launchComparisonQr(items));assert.ok(qr.size>21&&qr.size<100);assert.match(qr.path,/^M\d+ \d+h1v1h-1z/);assert.throws(()=>launchComparisonQr(['private']))
})
test('Lite Mode stores only an explicit local boolean and works when blocked',()=>{
 const storage={getItem(key){assert.equal(key,LITE_MODE_KEY);return this.value},setItem(key,value){assert.equal(key,LITE_MODE_KEY);this.value=value}}
 assert.equal(readLiteMode(storage),false);assert.equal(saveLiteMode(storage,true),true);assert.equal(readLiteMode(storage),true);assert.equal(saveLiteMode(storage,false),true);assert.equal(readLiteMode(storage),false)
 assert.equal(saveLiteMode(storage,'yes'),false);assert.equal(readLiteMode({getItem(){throw Error()}}),false);assert.equal(saveLiteMode({setItem(){throw Error()}},true),false)
})
test('metadata uses canonical Webstore and honest preview claims; no external font request',()=>{
 const html=readFileSync(new URL('../apps/web/index.html',import.meta.url),'utf8');assert.match(html,/rel="canonical" href="https:\/\/webstore\.domislink\.com\/"/);assert.match(html,/unpublished and not for sale/);assert.doesNotMatch(html,/presets, and audio/)
 const css=readFileSync(new URL('../apps/web/src/index.css',import.meta.url),'utf8');assert.doesNotMatch(css,/fonts\.googleapis\.com|@import\s+url/)
})
