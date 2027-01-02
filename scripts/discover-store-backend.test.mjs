import {test} from 'node:test'
import assert from 'node:assert/strict'
import {discoverStoreBackend} from './discover-store-backend.mjs'
const A='a'.repeat(32),B='b'.repeat(32),DB='11111111-1111-1111-1111-111111111111'
const migrations=['0001_initial.sql','0002_catalog.sql']
const bindings=[
 {name:'STORE_DB',type:'d1',id:DB},
 {name:'STORE_DOWNLOADS',type:'r2_bucket',bucket_name:'fixture-private'},
 {name:'STORE_TENANT_ID',type:'plain_text',text:'fixture-tenant'},
 {name:'STORE_CHECKOUT_MODE',type:'plain_text',text:'disabled'},
 {name:'STORE_PUBLIC_CATALOG_ENABLED',type:'plain_text',text:'true'},
 {name:'PAY_CLIENT_SECRET',type:'secret_text',text:'must-not-appear'},
]
const ok=result=>Response.json({success:true,result})
function fixture({managed=false,custom=[],ledger=migrations,denied=false,wrongDb=false,missingBinding=false,badLedger=false}={}){
 let queries=0
 const calls=[]
 const fetcher=async(url,options)=>{
  const u=new URL(url),p=u.pathname.replace('/client/v4','')
  calls.push(p)
  assert.equal(u.origin,'https://api.cloudflare.com')
  assert.equal(options.headers.Authorization,'Bearer fixture-token')
  assert.equal(options.redirect,'error')
  if(p.endsWith('/query')){
   assert.equal(options.method,'POST')
   assert.deepEqual(JSON.parse(options.body),{sql:'SELECT name FROM d1_migrations ORDER BY id'})
   queries++
   return ok([{success:true,results:badLedger?[{name:'not-a-migration'}]:ledger.map(name=>({name}))}])
  }
  assert.equal(options.method,'GET')
  if(p==='/accounts')return Response.json({success:true,result:[{id:A},{id:B}],result_info:{total_count:2}})
  if(p===`/accounts/${A}/pages/projects/domislink-store`)return ok({name:'domislink-store',production_branch:'main',deployment_configs:{production:{services:{STORE_CATALOG_API:{service:'custom-api'}},env_vars:{STORE_PUBLIC_CATALOG_GATEWAY_ENABLED:{value:'false'},SECRET:{value:'must-not-appear'}}},preview:{}}})
  if(p===`/accounts/${B}/pages/projects/domislink-store`)return new Response('',{status:404})
  if(p===`/accounts/${A}/workers/scripts`)return ok([{id:'not-relevant'},{id:'custom-api'}])
  if(p===`/accounts/${B}/workers/scripts`)return denied?new Response('',{status:403}):ok([{id:'domislink-store-staging'}])
  if(p.endsWith('/settings'))return ok({bindings:missingBinding?bindings.filter(x=>x.name!=='STORE_TENANT_ID'):bindings})
  if(p.endsWith('/d1/database/'+DB))return ok({uuid:wrongDb?'other':DB,name:'fixture-database'})
  if(p.endsWith('/domains/managed'))return ok({enabled:managed})
  if(p.endsWith('/domains/custom'))return ok({domains:custom})
  assert.fail('Unexpected API request '+p)
 }
 return {fetcher,calls,queries:()=>queries}
}
const run=(f,includeLedger=false)=>discoverStoreBackend({token:'fixture-token',migrations,includeLedger},f.fetcher)
test('discovers named and gateway-bound candidates across accounts without exposing secret values or selecting a deployment target',async()=>{
 const f=fixture(),r=await run(f)
 assert.equal(r.account_count,2);assert.equal(r.accounts[0].pages.status,'project_matched')
 assert.equal(r.accounts[0].pages.production.service,'custom-api')
 assert.equal(r.accounts[0].pages.production.state,'disabled')
 assert.equal(r.accounts[0].uninspected_worker_count,1)
 assert.equal(r.accounts[0].candidates[0].worker,'custom-api')
 assert.equal(r.accounts[1].candidates[0].worker,'domislink-store-staging')
 assert.equal(r.accounts[0].candidates[0].database.status,'identity_matched')
 assert.equal(r.accounts[0].candidates[0].private_bucket,true)
 assert.equal(r.accounts[0].candidates[0].migrations.status,'not_checked')
 assert.equal(f.queries(),0)
 assert.equal(r.release_accepted,false); assert.equal(r.activation_authorized,false)
 assert.doesNotMatch(JSON.stringify(r),/must-not-appear|fixture-token/)
})
test('ledger opt-in uses only fixed SELECT and detects exact, missing, reordered and unexpected migrations',async()=>{
 for(const [ledger,expected] of [[migrations,'exact'],[[migrations[0]],'review_required'],[[...migrations].reverse(),'review_required'],[[...migrations,'0003_extra.sql'],'review_required']]){
  const f=fixture({ledger}),r=await run(f,true)
  assert.equal(f.queries(),2)
  assert.equal(r.accounts[0].candidates[0].migrations.status,expected)
  assert.equal(r.release_accepted,false)
 }
 const f=fixture({badLedger:true});assert.equal((await run(f,true)).accounts[0].candidates[0].migrations.status,'unavailable')
})
test('public or indeterminate R2 configurations do not pass private storage gate',async()=>{
 for(const opts of [{managed:true},{custom:[{enabled:true}]},{custom:[{}]}]){
  const r=await run(fixture(opts));assert.equal(r.accounts[0].candidates[0].private_bucket,false)
 }
})
test('denied account scope and missing bindings remain unverified, with no SQL read on wrong D1 identity',async()=>{
 let r=await run(fixture({denied:true}));assert.equal(r.accounts[1].worker_scan,'http_403')
 const f=fixture({wrongDb:true});r=await run(f,true)
 assert.equal(r.accounts[0].candidates[0].database.status,'unavailable')
 assert.equal(f.queries(),0)
 r=await run(fixture({missingBinding:true}),true)
 assert.equal(r.accounts[0].candidates[0].configuration,'unverified')
 assert.equal(r.accounts[0].candidates[0].database,null)
})
test('missing token, invalid migration filenames and accounts list errors stop discovery before reading resources',async()=>{
 await assert.rejects(discoverStoreBackend({migrations},()=>assert.fail()),/token/)
 await assert.rejects(discoverStoreBackend({token:'fixture-token',migrations:['bad']},()=>assert.fail()),/migration/)
 await assert.rejects(discoverStoreBackend({token:'fixture-token',migrations},async()=>new Response('',{status:403})),/read unavailable/)
})
test('account pagination is complete and duplicate account identities are rejected',async()=>{
 const seen=[]
 const fetcher=async(url)=>{
  const u=new URL(url)
  if(u.pathname.endsWith('/accounts')){
   const p=Number(u.searchParams.get('page'));seen.push(p)
   return Response.json({success:true,result:[{id:p===1?A:B}],result_info:{total_pages:2}})
  }
  if(u.pathname.endsWith('/workers/scripts'))return ok([])
  return new Response('',{status:404})
 }
 assert.equal((await discoverStoreBackend({token:'fixture-token',migrations},fetcher)).account_count,2)
 assert.deepEqual(seen,[1,2])
 await assert.rejects(discoverStoreBackend({token:'fixture-token',migrations},async()=>ok([{id:A},{id:A}])),/Invalid account inventory/)
})
