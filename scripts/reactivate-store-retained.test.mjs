import {test} from 'node:test'
import assert from 'node:assert/strict'
import {guard,checkedProject,requireInventory,requireTarget,verifyPair,execute,OLD_ID,OLD_SHA,ACCOUNT,PROJECT} from './reactivate-store-retained.mjs'
const targetId='54fac079-f220-4ae8-a4c7-9fe9fe8c1530',main='16cf8e791c3c4510b9a416e1c3612630dd9ca4ae'
const env={GITHUB_REPOSITORY:'amaechiu-del/domislink-store',GITHUB_EVENT_NAME:'push',GITHUB_REF:'refs/heads/review/store-hosted-gateway-readonly',EVENT_BEFORE:'addf200a8c5f7d3f2e916ed9501f3f8f58aa1603',GITHUB_RUN_ATTEMPT:'1',CLOUDFLARE_ACCOUNT_ID:ACCOUNT,CLOUDFLARE_API_TOKEN:'fixture',GH_READ_TOKEN:'fixture'}
const runtime={compatibility_date:'2026-06-01',compatibility_flags:[],usage_model:'standard',fail_open:true,always_use_latest_compatibility_date:false,services:{},env_vars:{FOO:{type:'plain_text',value:'fixture'},BAR:{type:'secret_text'}}}
const project={name:PROJECT,production_branch:'main',canonical_deployment:{id:OLD_ID},domains:['webstore.domislink.com'],source:{type:'github',config:{owner:'amaechiu-del',repo_name:PROJECT,production_branch:'main',production_deployments_enabled:false,deployments_enabled:true,preview_deployment_setting:'custom'}},deployment_configs:{preview:runtime,production:runtime},preview_script_name:'fixture',production_script_name:'fixture'}
const old={id:OLD_ID,environment:'production',url:'https://89715a67.domislink-store.pages.dev',deployment_trigger:{metadata:{branch:'main',commit_hash:OLD_SHA}},latest_stage:{status:'success'},created_on:'2027-01-01T08:40:39Z'}
const target={id:targetId,environment:'production',url:'https://54fac079.domislink-store.pages.dev',deployment_trigger:{metadata:{branch:'main',commit_hash:main}},latest_stage:{status:'success'},uses_functions:true,created_on:'2027-01-02T08:24:26Z'}
test('one-time exact branch guard rejects rerun or differing event',()=>{
 guard(env);for(const e of [{GITHUB_RUN_ATTEMPT:'2'},{EVENT_BEFORE:'wrong'},{GITHUB_REF:'refs/heads/main'},{GITHUB_EVENT_NAME:'workflow_dispatch'},{GH_READ_TOKEN:''}])assert.throws(()=>guard({...env,...e}))
})
test('exact target and inventory reject any competing non-skipped deployment',()=>{
 assert.equal(requireTarget(target),target);requireInventory([old,target],old,target)
 for(const e of [{uses_functions:false},{environment:'preview'},{latest_stage:{status:'failure'}},{id:'wrong'}])assert.throws(()=>requireTarget({...target,...e}))
 assert.throws(()=>requireInventory([target],old,target));assert.throws(()=>requireInventory([old,target,{...target,id:'competing'}],old,target))
 requireInventory([old,target,{...target,id:'known-skip',latest_stage:{status:'idle'},skip_reason:'commit_message'}],old,target)
})
test('project settings fingerprint detects change, rejects service or flag activation',()=>{
 const fingerprint=checkedProject(project,OLD_ID)
 assert.equal(checkedProject({...project,canonical_deployment:{id:targetId}},targetId),fingerprint)
 assert.notEqual(checkedProject({...project,source:{...project.source,config:{...project.source.config,unused:'changed'}}},OLD_ID),fingerprint)
 assert.throws(()=>checkedProject({...project,source:{...project.source,config:{...project.source.config,production_deployments_enabled:true}}},OLD_ID))
 assert.throws(()=>checkedProject({...project,deployment_configs:{...project.deployment_configs,production:{...runtime,services:{STORE_CATALOG_API:{service:'fixture'}}}}},OLD_ID))
})
test('403 means pending and exactly one request, no credentials sent publicly',async()=>{
 let count=0;const p=await verifyPair('https://webstore.domislink.com',async(u,o)=>{count++;assert.equal(o.headers.Authorization,undefined);return new Response('denied',{status:403})})
 assert.equal(p.assets.state,'pending');assert.equal(p.gateway.state,'pending');assert.equal(count,1)
})
test('failed immutable proof prevents every activation POST',async()=>{
 let writes=0;const f=async(u,o)=>{
  if(o.method==='POST'){writes++;throw Error('Unexpected write')}
  if(u.includes('api.github.com'))return Response.json({object:{sha:main}})
  if(u.endsWith('/deployments/'+OLD_ID))return Response.json({success:true,result:old})
  if(u.endsWith('/deployments/'+targetId))return Response.json({success:true,result:target})
  if(u.endsWith('/deployments?env=production&per_page=25'))return Response.json({success:true,result:[old,target]})
  if(u.includes('api.cloudflare.com'))return Response.json({success:true,result:project})
  return new Response('deny',{status:403})
 }
 await assert.rejects(()=>execute(env,f,async()=>{},()=>{}),/preflight failed/);assert.equal(writes,0)
})
