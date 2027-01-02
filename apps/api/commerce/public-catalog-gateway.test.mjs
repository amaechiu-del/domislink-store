import {test} from 'node:test'
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {readFileSync,readdirSync} from 'node:fs'
import {createStoreWorker} from '../worker.mjs'
import {handlePublicCatalogGateway,gatewayOriginAllowed} from '../../../functions/v1/store/public-catalog.js'
import {fetchPublicCatalog} from '../../web/src/public-catalog.js'
import {MAX_CATALOG_BYTES,parseCatalogQuery,validateCatalogPublicPage} from '../../../shared/public-catalog-contract.mjs'
import {gatewayRoutes,planDisabledCatalogPreview,verifyDisabledCatalogPreview} from '../../../scripts/public-catalog-gateway-preview.mjs'
const path='/v1/store/public-catalog',origin='https://webstore.domislink.com'
const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0')
const item={public_id:id(1),title:'Fixture guide',category:'books',description:'Fixture only',amount_minor:2500,currency:'NGN'}
const page={country_code:'NG',items:[item],next_cursor:null,checkout_enabled:false}
const call=(query='country=NG',env={},options={},base=origin)=>handlePublicCatalogGateway(new Request(base+path+'?'+query,options),env)
const enabled={STORE_PUBLIC_CATALOG_GATEWAY_ENABLED:'true',STORE_PUBLIC_CATALOG_GATEWAY_MODE:'production'}
const provision=fetch=>({...enabled,STORE_CATALOG_API:{fetch}})
test('exact route, disabled default, missing binding, environment isolation, duplicate and unexpected query reject before service call',async()=>{
 let calls=0
 const fixture=provision(()=>{calls++;return Response.json(page)})
 assert.equal((await call()).status,503)
 assert.equal((await call('country=NG',enabled)).status,503)
 assert.equal((await call('country=NG',{...fixture,STORE_PUBLIC_CATALOG_GATEWAY_ENABLED:'false'})).status,503)
 assert.equal((await call('country=NG',fixture,{},'https://01234567.domislink-store.pages.dev')).status,503)
 assert.equal((await call('country=NG',{...fixture,STORE_PUBLIC_CATALOG_GATEWAY_MODE:'preview'})).status,503)
 assert.equal((await call('country=NG',fixture,{method:'POST'})).status,405)
 assert.equal((await handlePublicCatalogGateway(new Request(origin+'/v1/store/admin'),fixture)).status,404)
 for(const q of ['country=NG&country=US','country=NG&tenant=other','country=NG&category=evil','country=NG&after=bad','country=NG&agent=../secret','country=NG&q='+encodeURIComponent('a'.repeat(101))])assert.equal((await call(q,fixture)).status,400)
 assert.equal(calls,0)
 assert.equal(gatewayOriginAllowed(new URL('https://01234567.domislink-store.pages.dev/'+path),'preview'),true)
 assert.equal(gatewayOriginAllowed(new URL('https://domislink-store.pages.dev/'+path),'preview'),false)
 assert.equal(gatewayOriginAllowed(new URL('https://webstore.domislink.com.evil.example/'+path),'production'),false)
 assert.deepEqual(gatewayRoutes,{version:1,include:[path,'/v1/store/account-readiness','/v1/store/session','/v1/store/enrollment'],exclude:[]})
})
test('gateway dispatches only fixed anonymous binding GET and strips unprojected response fields',async()=>{
 let request
 const env=provision(r=>{request=r;return Response.json({...page,private:'hidden',items:[{...item,merchant_id:'private',buyer_subject:'private',object_key:'private'}]},{headers:{'Set-Cookie':'private=bad'}})})
 const r=await call('country=NG&category=books&q=+guide+&currency=NGN',env,{headers:{Authorization:'Bearer secret',Cookie:'private=bad',Origin:'https://other.example','X-Tenant':'other'}})
 assert.equal(r.status,200);assert.deepEqual(await r.json(),page)
 assert.equal(r.headers.get('set-cookie'),null);assert.equal(r.headers.get('cache-control'),'no-store')
 assert.equal(request.method,'GET');assert.equal(new URL(request.url).origin,origin)
 assert.deepEqual([...new URL(request.url).searchParams.entries()],[['country','NG'],['q','guide'],['category','books'],['currency','NGN']])
 for(const key of ['authorization','cookie','origin','x-tenant'])assert.equal(request.headers.get(key),null)
 assert.equal(request.headers.get('accept'),'application/json')
})
test('gateway rejects HTML, invalid scope, duplicate/descending cursor, checkout, oversized or stalled responses',async()=>{
 const bad=[new Response('<html>fallback</html>',{headers:{'Content-Type':'text/html'}}),Response.json({...page,country_code:'US'}),Response.json({...page,checkout_enabled:true}),Response.json({...page,items:[item,item]}),Response.json({...page,items:[{...item,public_id:id(2)},item]}),Response.json({...page,next_cursor:id(8)}),Response.json({...page,items:[{...item,title:'x'.repeat(161)}]}),new Response('null',{headers:{'Content-Type':'application/json','Content-Length':String(MAX_CATALOG_BYTES+1)}}),new Response('x'.repeat(MAX_CATALOG_BYTES+1),{headers:{'Content-Type':'application/json'}}),new Response('x',{status:302,headers:{Location:'https://evil.example/'}})]
 for(const response of bad){const r=await call('country=NG',provision(()=>response));assert.equal(r.status,503);assert.deepEqual(await r.json(),{error:'published_catalog_unavailable'})}
 const fake=provision(()=>new Promise(()=>{}))
 const timeout=await handlePublicCatalogGateway(new Request(origin+path+'?country=NG'),fake,{timeoutMs:10})
 assert.equal(timeout.status,503)
 let canceled=false
 const stream=new ReadableStream({pull(){return new Promise(()=>{})},cancel(){canceled=true}})
 const stalled=await handlePublicCatalogGateway(new Request(origin+path+'?country=NG'),provision(()=>new Response(stream,{headers:{'Content-Type':'application/json'}})),{timeoutMs:10})
 assert.equal(stalled.status,503);assert.equal(canceled,true)
 assert.equal((await call('country=NG&agent=lagos-agent',provision(()=>new Response(null,{status:404})))).status,404)
 assert.equal((await call('country=NG',provision(()=>new Response(null,{status:404})))).status,503)
})
test('existing Pages config guard permits only disabled unbound isolated preview and reports safe states',async()=>{
 const project={name:'domislink-store',production_branch:'main',canonical_deployment:{id:'known'},deployment_configs:{preview:{},production:{services:{STORE_CATALOG_API:{service:'private-name'}},env_vars:{STORE_PUBLIC_CATALOG_GATEWAY_ENABLED:{type:'plain_text',value:'true'}}}}}
 assert.deepEqual(planDisabledCatalogPreview(project),{preview:{binding_present:false,gate:'absent',mode:'absent'},production:{binding_present:true,gate:'enabled',mode:'absent'},canonical_id:'known'})
 for(const preview of [{services:{STORE_CATALOG_API:{service:'unknown'}}},{env_vars:{STORE_PUBLIC_CATALOG_GATEWAY_ENABLED:{type:'plain_text',value:'true'}}},{env_vars:{STORE_PUBLIC_CATALOG_GATEWAY_ENABLED:{type:'secret_text'}}}])assert.throws(()=>planDisabledCatalogPreview({...project,deployment_configs:{...project.deployment_configs,preview}}))
 const result=await verifyDisabledCatalogPreview('https://01234567.domislink-store.pages.dev',async url=>url.includes('&country=')?Response.json({error:'invalid_catalog_query'},{status:400}):Response.json({error:'published_catalog_unavailable'},{status:503,headers:{'Cache-Control':'no-store'}}))
 assert.deepEqual(result,{gateway:'disabled_unbound_verified',anonymous_status:503,invalid_scope_status:400})
 await assert.rejects(verifyDisabledCatalogPreview('https://webstore.domislink.com',async()=>{throw Error('not called')}))
})
test('actual existing Store Worker and 31 D1 migrations serve only approved same-tenant public rows through browser contract and binding',async t=>{
 const sql=new DatabaseSync(':memory:');t.after(()=>sql.close())
 const migrations=new URL('../migrations/',import.meta.url)
 for(const name of readdirSync(migrations).filter(v=>v.endsWith('.sql')).sort())sql.exec(readFileSync(new URL(name,migrations),'utf8'))
 sql.exec("INSERT INTO store_merchant_owners VALUES('tenant-a','merchant-a','owner-a',1),('tenant-b','merchant-b','owner-b',1)")
 const add=sql.prepare("INSERT INTO store_catalog_submissions(tenant_id,merchant_id,submission_id,sku,country_code,title,amount_minor,currency,category,description,decision,public_consent,public_visible,public_id) VALUES(?,?,?,?,? ,?,2500,'NGN','books','Fixture only',?,?,?,?)")
 add.run('tenant-a','merchant-a','s1','fixture-1','NG','Fixture guide','approved',1,1,id(1))
 add.run('tenant-a','merchant-a','s2','fixture-2','NG','Hidden fixture','approved',0,0,id(2))
 add.run('tenant-b','merchant-b','s3','fixture-3','NG','Foreign fixture','approved',1,1,id(3))
 add.run('tenant-a','merchant-a','s4','fixture-4','GH','Foreign market','approved',1,1,id(4))
 sql.exec("INSERT INTO store_buyer_memberships VALUES ('tenant-a','agent',1),('tenant-b','agent',1)")
 sql.exec("INSERT INTO store_reseller_storefronts(tenant_id,agent_subject,slug,state,curated_public_ids) VALUES('tenant-a','agent','lagos-agent','approved','[\""+id(1)+"\"]')")
 const db={prepare(query){const stmt=sql.prepare(query);return {bind(...args){return {async first(){return stmt.get(...args)??null},async all(){return {results:stmt.all(...args)}}}}}}}
 let external=0
 const worker=createStoreWorker(async()=>{external++;throw Error('external services must not be called')})
 const backend={STORE_DB:db,STORE_TENANT_ID:'tenant-a',STORE_PUBLIC_CATALOG_ENABLED:'true',STORE_RESELLERS_ENABLED:'true'}
 const env=provision(request=>worker.fetch(request,backend))
 const browserFetch=(url,opts)=>handlePublicCatalogGateway(new Request(origin+url,opts),env)
 assert.deepEqual(await fetchPublicCatalog({country:'NG'},null,browserFetch),page)
 assert.deepEqual(await fetchPublicCatalog({country:'NG',q:'Foreign'},null,browserFetch),{...page,items:[]})
 const agent=await fetchPublicCatalog({country:'NG',agent:'lagos-agent'},null,browserFetch)
 assert.deepEqual(agent,{...page,agent_slug:'lagos-agent'})
 sql.exec("UPDATE store_buyer_memberships SET active=0 WHERE tenant_id='tenant-a' AND buyer_subject='agent'")
 await assert.rejects(fetchPublicCatalog({country:'NG',agent:'lagos-agent'},null,browserFetch),/storefront is not currently available/)
 assert.deepEqual(await fetchPublicCatalog({country:'NG'},null,browserFetch),page)
 sql.exec("UPDATE store_buyer_memberships SET active=1 WHERE tenant_id='tenant-a' AND buyer_subject='agent'")
 assert.deepEqual(await fetchPublicCatalog({country:'NG',agent:'lagos-agent'},null,browserFetch),agent)
 sql.exec("UPDATE store_reseller_storefronts SET state='suspended' WHERE slug='lagos-agent'")
 await assert.rejects(fetchPublicCatalog({country:'NG',agent:'lagos-agent'},null,browserFetch),/storefront is not currently available/)
 sql.exec("UPDATE store_catalog_submissions SET public_consent=0,public_visible=0 WHERE submission_id='s1'")
 assert.deepEqual(await fetchPublicCatalog({country:'NG'},null,browserFetch),{...page,items:[]})
 assert.equal(external,0)
})

test('actual Worker cannot show or update a storefront when membership is revoked between checks',async t=>{
 const sql=new DatabaseSync(':memory:');t.after(()=>sql.close())
 const migrations=new URL('../migrations/',import.meta.url)
 for(const name of readdirSync(migrations).filter(v=>v.endsWith('.sql')).sort())sql.exec(readFileSync(new URL(name,migrations),'utf8'))
 sql.exec("INSERT INTO store_buyer_memberships VALUES ('tenant-a','agent',1),('tenant-b','agent',1); INSERT INTO store_merchant_owners VALUES('tenant-a','merchant','owner',1); INSERT INTO store_reseller_storefronts(tenant_id,agent_subject,slug,state) VALUES('tenant-a','agent','lagos-agent','approved')")
 sql.prepare("INSERT INTO store_catalog_submissions(tenant_id,merchant_id,submission_id,sku,country_code,title,amount_minor,currency,category,description,decision,public_consent,public_visible,public_id) VALUES('tenant-a','merchant','s','fixture','NG','Fixture guide',2500,'NGN','books','Fixture only','approved',1,1,?)").run(id(1))
 const revoke=()=>sql.exec("UPDATE store_buyer_memberships SET active=0 WHERE tenant_id='tenant-a' AND buyer_subject='agent'")
 const restore=()=>sql.exec("UPDATE store_buyer_memberships SET active=1 WHERE tenant_id='tenant-a' AND buyer_subject='agent'")
 let race='public',seen=0,sso=0
 const db={prepare(query){const stmt=sql.prepare(query);return {bind(...args){return {async first(){
  const result=stmt.get(...args)??null
  if((race==='public'&&query.startsWith('SELECT slug FROM store_reseller_storefronts'))||
    (race==='write'&&query.includes('SELECT 1 AS allowed FROM store_buyer_memberships'))){seen++;revoke()}
  return result
 },async all(){return {results:stmt.all(...args)}}}}}}}
 const worker=createStoreWorker(async(url,options)=>{sso++;assert.equal(url,'https://sso.domislink.com/oauth/userinfo');assert.equal(options.headers.Authorization,'Bearer fixture');return Response.json({sub:'agent',aud:'store-client'})})
 const backend={STORE_DB:db,STORE_TENANT_ID:'tenant-a',STORE_OIDC_CLIENT_ID:'store-client',STORE_PUBLIC_CATALOG_ENABLED:'true',STORE_RESELLERS_ENABLED:'true',STORE_CHECKOUT_MODE:'disabled'}
 const publicReq=new Request(origin+path+'?country=NG&agent=lagos-agent')
 assert.equal((await worker.fetch(publicReq,{...backend,STORE_PUBLIC_CATALOG_ENABLED:'false'})).status,404)
 assert.equal((await worker.fetch(publicReq,{...backend,STORE_RESELLERS_ENABLED:'false'})).status,404)
 assert.equal((await worker.fetch(publicReq,backend)).status,404);assert.equal(sso,0);assert.ok(seen>=1)
 restore();race='write'
 const update=()=>new Request(origin+'/v1/store/reseller-curation',{method:'PUT',headers:{Authorization:'Bearer fixture','Content-Type':'application/json'},body:JSON.stringify({public_ids:[id(1)],expected_revision:0})})
 assert.equal((await worker.fetch(update(),backend)).status,409)
 assert.equal(sql.prepare("SELECT curation_revision FROM store_reseller_storefronts").get().curation_revision,0)
 assert.equal(sql.prepare("SELECT active FROM store_buyer_memberships WHERE tenant_id='tenant-b'").get().active,1)
 restore();race='none'
 assert.equal((await worker.fetch(update(),backend)).status,200)
 assert.equal(sql.prepare("SELECT curation_revision FROM store_reseller_storefronts").get().curation_revision,1)
 assert.equal(sso,2)
})
