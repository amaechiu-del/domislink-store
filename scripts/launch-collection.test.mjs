import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {launchCollection,filterLaunchCollection,LAUNCH_SHORTLIST_KEY,readLaunchShortlist,normalizeLaunchShortlist,toggleLaunchShortlist,saveLaunchShortlist,launchPackQuery,launchPackLink,formatLaunchComparison} from '../apps/web/src/launch-collection.js'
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
 assert.match(app,/Not for sale/)
 assert.match(app,/launchCollection.length} real digital product packs/)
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
