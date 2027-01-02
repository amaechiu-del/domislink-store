import {test} from 'node:test'
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {readFileSync} from 'node:fs'
import {enrollReseller,decideReseller,getReseller,pendingResellers,readResellerCuration,saveResellerCuration} from './reseller-storefronts.mjs'
import {publicCatalogResponse} from './public-catalog.mjs'

test('reseller approval is tenant scoped, cannot self-approve, and suspension removes public referral access',async()=>{
 const sqlite=new DatabaseSync(':memory:')
 sqlite.exec(readFileSync(new URL('../migrations/0027_reseller_storefronts.sql',import.meta.url),'utf8'))
 sqlite.exec(readFileSync(new URL('../migrations/0030_reseller_curated_products.sql',import.meta.url),'utf8'))
 sqlite.exec(readFileSync(new URL('../migrations/0004_store_memberships.sql',import.meta.url),'utf8'))
 sqlite.exec(`INSERT INTO store_buyer_memberships VALUES ('a','self',1),('a','second',1),('a','reviewer',1),('b','other',1);
 CREATE TABLE store_catalog_reviewers (tenant_id, buyer_subject, active);
 INSERT INTO store_catalog_reviewers VALUES ('a','reviewer',1),('a','self',1),('b','other',1);
 CREATE TABLE store_catalog_submissions(tenant_id,merchant_id,country_code,public_id,title,category,description,amount_minor,currency,public_visible,public_consent,decision,withdrawn_at,sku);
 CREATE TABLE store_merchant_owners(tenant_id,merchant_id,active);
 INSERT INTO store_merchant_owners VALUES ('a','merchant',1),('b','merchant',1);
 INSERT INTO store_catalog_submissions VALUES ('a','merchant','NG','00000000-0000-4000-8000-000000000001','Public guide','books','Test',1000,'NGN',1,1,'approved',NULL,'guide'),
 ('a','merchant','NG','00000000-0000-4000-8000-000000000002','Private guide','books','Test',1000,'NGN',1,0,'approved',NULL,'guide'),
 ('b','merchant','NG','00000000-0000-4000-8000-000000000003','Other tenant','books','Test',1000,'NGN',1,1,'approved',NULL,'guide'),('a','merchant','NG','00000000-0000-4000-8000-000000000004','Another guide','books','Test',3000,'NGN',1,1,'approved',NULL,'guide'),('a','merchant','NG','00000000-0000-4000-8000-000000000005','Blocked service','software','Test',3000,'NGN',1,1,'approved',NULL,'DL-BIZ-OS-041');`)
 const db={prepare:sql=>({bind:(...params)=>({first:()=>sqlite.prepare(sql).get(...params),all:()=>({results:sqlite.prepare(sql).all(...params)})})})}
 const agent={tenantId:'a',buyerSubject:'self'}, reviewer={tenantId:'a',buyerSubject:'reviewer'}
 const req=new Request('https://example.invalid/v1/store/public-catalog?country=NG&agent=lagos-agent')
 const env={STORE_PUBLIC_CATALOG_ENABLED:'true',STORE_RESELLERS_ENABLED:'true',STORE_TENANT_ID:'a',STORE_DB:db}
 const publicView=()=>publicCatalogResponse(req,env)
 assert.throws(()=>enrollReseller(db,agent,{slug:'x/../test'}))
 assert.equal((await enrollReseller(db,agent,{slug:'lagos-agent'})).state,'pending')
 assert.equal(await enrollReseller(db,agent,{slug:'new-slug'}),undefined)
 assert.equal(await enrollReseller(db,{...agent,buyerSubject:'second'},{slug:'lagos-agent'}),undefined)
 assert.equal((await pendingResellers(db,reviewer,'')).items.length,1)
 assert.equal((await pendingResellers(db,agent,'')).items.length,0)
 assert.equal(await decideReseller(db,agent,'lagos-agent',{state:'approved'}),undefined)
 assert.equal(await decideReseller(db,{tenantId:'b',buyerSubject:'other'},'lagos-agent',{state:'approved'}),undefined)
 assert.equal((await publicView()).status,404)
 sqlite.exec("UPDATE store_buyer_memberships SET active=0 WHERE tenant_id='a' AND buyer_subject='self'")
 assert.equal(await decideReseller(db,reviewer,'lagos-agent',{state:'approved'}),undefined)
 assert.equal(await getReseller(db,agent),undefined)
 assert.equal((await pendingResellers(db,reviewer,'')).items.length,1)
 sqlite.exec("UPDATE store_buyer_memberships SET active=1 WHERE tenant_id='a' AND buyer_subject='self'")
 assert.equal((await decideReseller(db,reviewer,'lagos-agent',{state:'approved'})).state,'approved')
 const page=await (await publicView()).json()
 assert.equal(page.agent_slug,'lagos-agent')
 assert.equal(page.items.length,2)
 assert.equal(page.items[0].title,'Public guide')
 assert.equal(page.checkout_enabled,false)
 const chosen='00000000-0000-4000-8000-000000000001'
 const privateId='00000000-0000-4000-8000-000000000002',foreign='00000000-0000-4000-8000-000000000003'
 assert.deepEqual(await readResellerCuration(db,agent),{public_ids:null,revision:0,selected_items:[]})
 for(const id of [privateId,foreign,'00000000-0000-4000-8000-000000000005'])assert.equal(await saveResellerCuration(db,agent,{public_ids:[chosen,id],expected_revision:0}),null)
 assert.equal(await saveResellerCuration(db,reviewer,{public_ids:[chosen],expected_revision:0}),null)
 assert.deepEqual(await saveResellerCuration(db,agent,{public_ids:[chosen],expected_revision:0}),{public_ids:[chosen],revision:1,selected_items:[{public_id:chosen,available:true,title:'Public guide'}]})
 assert.equal(await saveResellerCuration(db,agent,{public_ids:null,expected_revision:0}),null)
 let curated=await (await publicView()).json()
 assert.equal(curated.items.length,1);assert.equal(curated.items[0].amount_minor,1000)
 sqlite.exec("UPDATE store_catalog_submissions SET public_consent=0 WHERE title='Public guide'")
 assert.equal((await (await publicView()).json()).items.length,0)
 assert.deepEqual(await readResellerCuration(db,agent),{public_ids:[chosen],revision:1,selected_items:[{public_id:chosen,available:false}]})
 const next='00000000-0000-4000-8000-000000000004'
 assert.equal(await saveResellerCuration(db,agent,{public_ids:[chosen,next],expected_revision:1}),null)
 assert.deepEqual(await saveResellerCuration(db,agent,{public_ids:[next],expected_revision:1}),{public_ids:[next],revision:2,selected_items:[{public_id:next,available:true,title:'Another guide'}]})
 assert.deepEqual(await saveResellerCuration(db,agent,{public_ids:null,expected_revision:2}),{public_ids:null,revision:3,selected_items:[]})
 assert.equal((await (await publicView()).json()).items.length,1)
 sqlite.exec("UPDATE store_buyer_memberships SET active=0 WHERE tenant_id='a' AND buyer_subject='self'")
 assert.equal((await publicView()).status,404)
 assert.equal(await readResellerCuration(db,agent),null)
 assert.equal(await saveResellerCuration(db,agent,{public_ids:[next],expected_revision:3}),null)
 assert.equal(await enrollReseller(db,{...agent,buyerSubject:'missing'},{slug:'new-storefront'}),undefined)
 assert.equal(await decideReseller(db,reviewer,'lagos-agent',{state:'rejected'}),undefined)
 assert.equal((await decideReseller(db,reviewer,'lagos-agent',{state:'suspended'})).state,'suspended')
 assert.equal(await getReseller(db,agent),undefined)
 sqlite.exec("UPDATE store_buyer_memberships SET active=1 WHERE tenant_id='a' AND buyer_subject='self'")
 assert.equal((await getReseller(db,agent)).state,'suspended')
 assert.equal((await publicView()).status,404)
 sqlite.close()
})
