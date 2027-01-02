import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {launchCollection,filterLaunchCollection,LAUNCH_SHORTLIST_KEY,readLaunchShortlist,normalizeLaunchShortlist,toggleLaunchShortlist,saveLaunchShortlist,launchPackQuery,launchPackLink,formatLaunchComparison} from '../apps/web/src/launch-collection.js'
import {LAUNCH_LOCALES,LAUNCH_LOCALE_KEY,launchMessages,launchTranslator,localizedLaunchPack,localizedLaunchCategory,readLaunchLocale,saveLaunchLocale} from '../apps/web/src/launch-locales.js'
import {auditLocaleBundles} from '../shared/domislink-sdk/locale-bundles.mjs'
test('launch collection contains only nine completed unpublished metadata records, no price or protected download information',()=>{
 assert.deepEqual(launchCollection.map(p=>p.sku),['DL-BIZ-INV-017','DL-BIZ-BK-015','DL-BIZ-BP-016','DL-BIZ-INVST-037','DL-CRE-ADS-018','DL-CH-ADM-019','DL-BIZ-CUST-038','DL-BIZ-CASH-039','DL-BIZ-MKT-059'])
 for(const item of launchCollection){
  assert.equal(item.status,'unpublished')
  assert.deepEqual(Object.keys(item).sort(),['artwork','category','description','format','mark','sku','status','title'])
 }
 assert.equal(filterLaunchCollection('Finance').length,3)
 assert.equal(filterLaunchCollection('All','dl-biz-invst-037').length,1)
 assert.equal(filterLaunchCollection('Marketing').length,1)
 assert.equal(filterLaunchCollection('Administration').length,1)
 assert.equal(filterLaunchCollection('Operations').length,3)
 assert.equal(filterLaunchCollection('All','PPL').length,0)
 assert.equal(filterLaunchCollection('All','unknown').length,0)
})
test('public preview preserves published catalog and account link, never renders fake checkout or demo merchandise',()=>{
 const app=readFileSync(new URL('../apps/web/src/App.jsx',import.meta.url),'utf8')
 assert.match(app,/<PublicCatalog\s*\/>/)
 assert.match(app,/href="\/account"/)
 assert.match(app,/t\('notForSale'\)/)
 assert.equal(launchTranslator('en')('notForSale'),'Not for sale')
 assert.match(launchTranslator('en')('launchIntro',{count:launchCollection.length}),/9 real digital product packs/)
 assert.match(app,/launchIntro',\{count:launchCollection.length\}/)
 assert.doesNotMatch(app,/addToCart|domislink-cart|cartDialog|The Studio Starter Kit|Sunday Supply|Demo shop|checkout-button/)
})

test('agent controls require refreshed enrollment and clear stale sandbox evidence before a status check',()=>{
 const source=readFileSync(new URL('../apps/web/src/StoreReseller.jsx',import.meta.url),'utf8')
 assert.match(source,/setAgent\(null\);setStatusChecked\(false\);setSales\(null\)/)
 assert.match(source,/if\(!policyOwner\)\{setLedger\(null\);setReport\(null\)\}/)
 assert.match(source,/statusChecked&&!agent&&<form/)
 assert.match(source,/agent\?\.state==='approved'&&sales\?\.evidence==='sandbox_only'/)
})

test('comparison shortlist retains only bounded, unique, real unpublished SKU strings',()=>{
 const ids=launchCollection.map(item=>item.sku)
 assert.deepEqual(normalizeLaunchShortlist([ids[0],ids[0],'<script>',{sku:ids[1]},ids[1],ids[2],ids[3]]),ids.slice(0,3))
 assert.deepEqual(normalizeLaunchShortlist({buyer_subject:'secret'}),[])
 assert.deepEqual(toggleLaunchShortlist(ids.slice(0,3),ids[3]),{items:ids.slice(0,3),changed:false,reason:'Compare up to 3 packs. Remove one first.'})
 assert.deepEqual(toggleLaunchShortlist(ids.slice(0,3),ids[1]),{items:[ids[0],ids[2]],changed:true})
 assert.equal(toggleLaunchShortlist([],'unknown').changed,false)
 const storage={setItem(key,value){assert.equal(key,LAUNCH_SHORTLIST_KEY);this.value=value},getItem(){return this.value}}
 assert.equal(saveLaunchShortlist(storage,[ids[0],{user:'secret'},ids[1]]),true)
 assert.equal(storage.value,JSON.stringify([ids[0],ids[1]]))
 assert.deepEqual(readLaunchShortlist(storage),ids.slice(0,2))
 assert.deepEqual(readLaunchShortlist({getItem(){throw Error()}}),[])
 assert.equal(saveLaunchShortlist({setItem(){throw Error()}},ids),false)
 assert.deepEqual(readLaunchShortlist({getItem:()=>'"'+('x'.repeat(600))+'"'}),[])
})
test('shareable pack links show only reviewed static metadata on the verified custom domain',()=>{
 const sku=launchCollection[0].sku
 const link=new URL(launchPackLink(sku))
 assert.equal(link.origin,'https://webstore.domislink.com')
 assert.equal(link.pathname,'/')
 assert.equal(link.hash,'#launch')
 assert.deepEqual([...link.searchParams.entries()],[['pack',sku]])
 assert.equal(launchPackQuery(link.searchParams),sku)
 assert.equal(launchPackQuery(new URLSearchParams('pack='+sku+'&pack='+sku)),null)
 for(const bad of ['unknown','../admin','//evil.example','DL-AV-PPL-001']){
  assert.throws(()=>launchPackLink(bad));assert.equal(launchPackQuery(new URLSearchParams({pack:bad})),null)
 }
})


test('comparison text contains only the selected bounded public preview records',()=>{
 const ids=launchCollection.map(item=>item.sku)
 const summary=formatLaunchComparison([ids[1],'buyer-subject',ids[1],ids[0],ids[2],ids[3]])
 assert.match(summary,/UNPUBLISHED PREVIEW ONLY/)
 assert.match(summary,/not for sale/)
 assert.ok(summary.indexOf(ids[1])<summary.indexOf(ids[0]))
 for(const sku of ids.slice(0,3))assert.ok(summary.includes(launchPackLink(sku)))
 assert.ok(!summary.includes(ids[3]))
 assert.ok(!summary.includes('buyer-subject'))
 assert.equal(formatLaunchComparison([]),'')
 assert.equal(formatLaunchComparison({user:'secret'}),'')
 const app=readFileSync(new URL('../apps/web/src/App.jsx',import.meta.url),'utf8')
 assert.match(app,/navigator\.clipboard\.writeText\(summary\)/)
 assert.match(app,/<textarea rows=\{8\} readOnly value=\{summary\}/)
})

test('complete public launch locale messages reuse the vendored Registry SDK without renaming products',()=>{
 const audit=auditLocaleBundles({defaultLocale:'en',plannedLocales:LAUNCH_LOCALES,bundles:launchMessages,reviewedLocales:['fr','es']})
 assert.equal(audit.ready,true);assert.deepEqual(audit.supportedLocales,['en','fr','es'])
 for(const canonical of launchCollection){
  assert.deepEqual(launchMessages.en.packs[canonical.sku],{description:canonical.description,format:canonical.format})
  assert.equal(localizedLaunchPack(canonical,'en'),canonical)
  for(const locale of ['fr','es']){
   const p=localizedLaunchPack(canonical,locale)
   assert.equal(p.sku,canonical.sku);assert.equal(p.title,canonical.title);assert.equal(p.status,'unpublished')
   assert.equal(p.mark,canonical.mark);assert.equal(p.artwork,canonical.artwork)
   assert.deepEqual(Object.keys(p).sort(),Object.keys(canonical).sort())
   assert.notEqual(p.description,canonical.description)
   assert.ok(p.format.length>0)
  }
 }
 assert.equal(localizedLaunchCategory('Finance','es'),'Finanzas')
 assert.match(launchTranslator('fr')('languageScope'),/restent en anglais/)
})
test('search supports localized accents and multiple terms while preserving canonical SKU filters',()=>{
 assert.deepEqual(filterLaunchCollection('All','facture modele','fr').map(p=>p.sku),['DL-BIZ-INV-017'])
 assert.deepEqual(filterLaunchCollection('Finance','conciliacion cuentas','es').map(p=>p.sku),['DL-BIZ-BK-015'])
 assert.equal(filterLaunchCollection('Operations','facture modele','fr').length,0)
 for(const locale of LAUNCH_LOCALES)assert.deepEqual(filterLaunchCollection('All','dl-biz-cust-038',locale).map(p=>p.sku),['DL-BIZ-CUST-038'])
})
test('language preference is explicit, browser-local, allowlisted and separate from shortlist/account storage',()=>{
 const storage={getItem(key){assert.equal(key,LAUNCH_LOCALE_KEY);return this.value},setItem(key,value){assert.equal(key,LAUNCH_LOCALE_KEY);this.value=value}}
 assert.equal(readLaunchLocale(storage),'en')
 assert.equal(saveLaunchLocale(storage,'fr'),true);assert.equal(readLaunchLocale(storage),'fr')
 for(const bad of ['fr-Arab','de','../../auth','<script>'])assert.equal(saveLaunchLocale(storage,bad),false)
 storage.value='fr-Arab';assert.equal(readLaunchLocale(storage),'en')
 assert.equal(readLaunchLocale({getItem(){throw Error()}}),'en')
 assert.equal(saveLaunchLocale({setItem(){throw Error()}},'es'),false)
})
test('localized comparison exports only public records and retains canonical official title, SKU and link',()=>{
 const sku=launchCollection[0].sku
 const summary=formatLaunchComparison([sku,'private','unknown'],'es')
 assert.match(summary,/NO PUBLICADA/);assert.match(summary,/no está a la venta/)
 assert.ok(summary.includes(launchCollection[0].title));assert.ok(summary.includes(launchPackLink(sku)))
 assert.match(summary,/Cuatro plantillas XLSX editables/);assert.doesNotMatch(summary,/private|unknown|DL-BIZ-BK-015/)
 assert.equal(formatLaunchComparison([sku],'fr-Arab'),formatLaunchComparison([sku]))
})
