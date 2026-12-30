import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {launchCollection,filterLaunchCollection} from '../apps/web/src/launch-collection.js'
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
