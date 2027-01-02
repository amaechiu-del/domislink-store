import {test} from 'node:test'
import assert from 'node:assert/strict'
import {checkLive,sanitizeDiscovery} from './check-live-commercial-backend.mjs'
const ok=result=>Response.json({success:true,result})
const migrations=['0001_initial.sql'],expectedSha='c9aeb12aa62b92c5350575982a710f999c0fa4c9'
const project={name:'domislink-store',production_branch:'main',source:{config:{owner:'amaechiu-del',repo_name:'domislink-store'}},canonical_deployment:{id:'secret-project-id',deployment_trigger:{metadata:{commit_hash:expectedSha}},latest_stage:{status:'success'},uses_functions:true},domains:['webstore.domislink.com'],deployment_configs:{production:{services:{STORE_CATALOG_API:{service:'private-worker'}},env_vars:{STORE_PUBLIC_CATALOG_GATEWAY_ENABLED:{value:'true'},OTHER:{value:'secret-value'}}},preview:{}}}
function fixture({denied=false,wrongProject=false}={}){
 const calls=[]
 const fetcher=async(url,opts)=>{
  calls.push({url,method:opts.method})
  const u=new URL(url),p=u.pathname
  assert.equal(opts.method,'GET')
  assert.equal(opts.redirect,'error')
  if(u.origin==='https://webstore.domislink.com'){
    assert.equal(opts.headers?.Authorization,undefined)
    if(p==='/')return new Response('ok')
    return new Response('',{status:403})
  }
  assert.equal(u.origin,'https://api.cloudflare.com')
  assert.equal(opts.headers.Authorization,'Bearer existing-token')
  if(p.endsWith('/pages/projects/domislink-store'))return ok(wrongProject?{...project,name:'other'}:project)
  if(p.endsWith('/domains/webstore.domislink.com'))return ok({name:'webstore.domislink.com',status:'active',private_note:'secret-value'})
  if(p.includes('/deployments/'))return ok({id:p.split('/').at(-1),environment:'production',latest_stage:{status:'success'}})
  if(p.endsWith('/workers/scripts'))return ok([])
  if(p.endsWith('/d1/database'))return denied?new Response('',{status:401}):ok([{name:'private-db'}])
  if(p.endsWith('/r2/buckets'))return denied?new Response('',{status:403}):ok({buckets:[{name:'private-bucket'}]})
  assert.fail('Unexpected request')
 }
 return{fetcher,calls}
}
test('actual existing deployment can be checked without disclosing identifiers or mutating resources',async()=>{
 const f=fixture(),r=await checkLive({pagesToken:'existing-token',migrations},f.fetcher)
 assert.equal(r.production_project.expected_commit,true)
 assert.equal(r.production_project.production.catalog.gate,'enabled')
 assert.equal(r.rollback.rollback_id_matched,true)
 assert.equal(r.domain.domain_status,'active')
 assert.equal(r.primary_pages_credential_scope.d1.first_page_count,1)
 assert.equal(r.scoped_backend_discovery.status,'existing_scoped_token_not_configured')
 assert.equal(r.public.root_http,200);assert.equal(r.public.gateway.state,'pending')
 assert.equal(r.mutations,0);assert.equal(r.release_accepted,false)
 assert.doesNotMatch(JSON.stringify(r),/secret-|private-worker|private-db|private-bucket|existing-token/)
 assert.ok(f.calls.every(c=>c.method==='GET'))
})
test('denied scope and mismatched Pages identity remain unverified, not absent or release accepted',async()=>{
 const r=await checkLive({pagesToken:'existing-token',migrations},fixture({denied:true,wrongProject:true}).fetcher)
 assert.equal(r.production_project.status,'unavailable')
 assert.deepEqual(r.primary_pages_credential_scope.d1,{status:'http_401'})
 assert.deepEqual(r.primary_pages_credential_scope.r2,{status:'http_403'})
 assert.equal(r.primary_pages_credential_scope.workers.scope_complete,false)
 assert.equal(r.release_accepted,false)
})
test('public discovery summary strips all account, worker, tenant, database and bucket identifiers and untrusted status labels',()=>{
 const r=sanitizeDiscovery({account_count:1,accounts:[{account_id:'secret-id',pages:{status:'project_matched',production:{service:'private-worker'}},worker_scan:'named_and_gateway_bound_candidates',worker_count:1,uninspected_worker_count:0,unresolved_gateway_services:[],candidates:[{worker:'private-worker',configuration:'store_bindings_observed',tenant:'private-tenant',database:{id:'secret-id',name:'private-db',status:'identity_matched'},bucket:{name:'private-bucket',status:'private-secret'},private_bucket:false,checkout_mode:'private-secret',public_catalog_enabled:false,migrations:{status:'exact',applied_count:31}}]}]})
 assert.equal(r.accounts[0].candidates[0].applied_migrations,31)
 assert.equal(r.accounts[0].candidates[0].bucket_status,'unavailable')
 assert.doesNotMatch(JSON.stringify(r),/private-worker|private-tenant|private-db|private-bucket|private-secret|secret-id/)
 assert.equal(r.activation_authorized,false)
})
