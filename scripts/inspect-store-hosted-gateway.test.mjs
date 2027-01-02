import {test} from 'node:test'
import assert from 'node:assert/strict'
import {inspectHostedGateway,DIAGNOSTIC_BRANCH,REVIEW_SHA,ACCOUNT} from './inspect-store-hosted-gateway.mjs'
const env={GITHUB_REPOSITORY:'amaechiu-del/domislink-store',GITHUB_REF:'refs/heads/'+DIAGNOSTIC_BRANCH,CLOUDFLARE_ACCOUNT_ID:ACCOUNT,CLOUDFLARE_API_TOKEN:'fixture'}
const preview='https://451690ba.domislink-store.pages.dev'
const project={name:'domislink-store',production_branch:'main',source:{config:{owner:'amaechiu-del',repo_name:'domislink-store'}},domains:['webstore.domislink.com'],
 deployment_configs:{preview:{},production:{}},canonical_deployment:{id:'89715a67-9bd7-4670-a6ff-bed0deb8de38'}}
const deployment={environment:'preview',deployment_trigger:{metadata:{branch:'review/ca-com0001-0030-store',commit_hash:REVIEW_SHA}},latest_stage:{status:'success'},url:preview}
function makeTransport({configuration=project,deployments=[deployment],response,events=[]}={}){
 return async(url,options)=>{
  const u=new URL(url);events.push({url,options})
  assert.equal(options.method,'GET')
  assert.equal(options.credentials,'omit')
  assert.equal(options.redirect,'error')
  if(u.hostname==='api.cloudflare.com'){
   assert.equal(options.headers.Authorization,'Bearer fixture')
   assert.ok(u.pathname.includes('/accounts/'+ACCOUNT+'/pages/projects/domislink-store'))
   return Response.json({success:true,result:u.pathname.endsWith('/deployments')?deployments:configuration})
  }
  assert.equal(options.headers.Authorization,undefined)
  if(u.origin==='https://webstore.domislink.com')return new Response('<html>SPA</html>',{headers:{'Content-Type':'text/html'}})
  assert.equal(u.origin,preview)
  if(u.searchParams.getAll('country').length===2)return Response.json({error:'invalid_catalog_query'},{status:400})
  return response?response():Response.json({error:'published_catalog_unavailable'},{status:503,headers:{'Cache-Control':'no-store'}})
 }
}
test('exact candidate diagnostic only does scoped GETs and never claims release',async()=>{
 const events=[],r=await inspectHostedGateway(env,makeTransport({events}))
 assert.equal(events.length,6);assert.equal(r.original_disabled_gate_pass,true);assert.equal(r.disabled_no_store_contract_pass,true);assert.equal(r.release_accepted,false)
 assert.deepEqual(r.production_catalog,{http:200,mime:'html',no_store:false,exact_no_store:false,error:null})
 assert.equal(r.production_session.mime,'html');assert.equal(r.configuration.preview.binding_present,false)
 assert.equal(JSON.stringify(r).includes('fixture'),false)
})
test('diagnostic distinguishes SPA and transformed cache directives without weakening gate',async()=>{
 const r=await inspectHostedGateway(env,makeTransport({response:()=>new Response('<html>SPA</html>',{headers:{'Content-Type':'text/html'}})}))
 assert.equal(r.preview_valid.http,200);assert.equal(r.preview_valid.mime,'html');assert.equal(r.original_disabled_gate_pass,false)
 const s=await inspectHostedGateway(env,makeTransport({response:()=>Response.json({error:'published_catalog_unavailable'},{status:503,headers:{'Cache-Control':'private, no-store'}})}))
 assert.equal(s.original_disabled_gate_pass,false);assert.equal(s.disabled_no_store_contract_pass,true)
 const t=await inspectHostedGateway(env,makeTransport({response:()=>Response.json({error:'private-sensitive-provider-value'},{status:503})}))
 assert.equal(t.preview_valid.error,'unrecognized');assert.equal(JSON.stringify(t).includes('private-sensitive-provider-value'),false)
})
test('wrong targets, changed canonical, attached binding and unknown preview stop before route probes',async()=>{
 await assert.rejects(inspectHostedGateway({...env,GITHUB_REF:'refs/heads/main'},()=>assert.fail('unexpected request')),/Exact diagnostic target/)
 const events=[]
 await assert.rejects(inspectHostedGateway(env,makeTransport({events,configuration:{...project,canonical_deployment:{id:'changed'}}})),/Production deployment changed/)
 assert.equal(events.length,1)
 events.length=0
 await assert.rejects(inspectHostedGateway(env,makeTransport({events,configuration:{...project,deployment_configs:{...project.deployment_configs,preview:{services:{STORE_CATALOG_API:{service:'unverified'}}}}}})),/Existing preview gateway/)
 assert.equal(events.length,1)
 events.length=0
 await assert.rejects(inspectHostedGateway(env,makeTransport({events,deployments:[{...deployment,url:'https://11111111.domislink-store.pages.dev'}]})),/Exact previously uploaded/)
 assert.equal(events.length,2)
 events.length=0
 const bound=await inspectHostedGateway(env,makeTransport({events,configuration:{...project,deployment_configs:{...project.deployment_configs,production:{services:{STORE_CATALOG_API:{service:'unverified'}}}}}}))
 assert.equal(bound.production_catalog.mime,'skipped_unverified_binding');assert.equal(events.length,4)
})
