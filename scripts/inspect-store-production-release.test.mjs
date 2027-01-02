import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readProject,matchDeployment,checkProductionConflicts,verifyAssets,OLD_ID,OLD_SHA,SOURCE,PREVIEW_ID,PROJECT} from './inspect-store-production-release.mjs'
const project={name:PROJECT,production_branch:'main',domains:['webstore.domislink.com'],canonical_deployment:{id:OLD_ID},source:{type:'github',config:{owner:'amaechiu-del',repo_name:'domislink-store',production_branch:'main',production_deployments_enabled:false,deployments_enabled:true}},deployment_configs:{preview:{},production:{}}}
const old={id:OLD_ID,environment:'production',url:'https://89715a67.domislink-store.pages.dev',deployment_trigger:{metadata:{branch:'main',commit_hash:OLD_SHA}},latest_stage:{status:'success'},created_on:'2027-01-01T08:41:15Z',uses_functions:false}
const preview={id:PREVIEW_ID,environment:'preview',url:'https://68755a3d.domislink-store.pages.dev',deployment_trigger:{metadata:{branch:'review/webstore-hosted-preview-pr6-4f6a56c',commit_hash:SOURCE}},latest_stage:{status:'success'},created_on:'2027-01-02T08:12:42Z',uses_functions:true}
test('exact target and explicit disabled automatic production required; contradictions remain unverified',()=>{
 assert.equal(readProject(project).automatic_production,'disabled')
 assert.equal(readProject({...project,source:{...project.source,config:{...project.source.config,production_deployments_enabled:true}}}).automatic_production,'enabled')
 assert.equal(readProject({...project,source:{...project.source,config:{...project.source.config,production_deployments_enabled:true,deployments_enabled:false}}}).automatic_production,'unverified')
 assert.throws(()=>readProject({...project,canonical_deployment:{id:'different'}}),/baseline/)
 assert.throws(()=>readProject({...project,source:{...project.source,config:{...project.source.config,repo_name:'other'}}}),/baseline/)
 assert.equal(readProject({...project,deployment_configs:{preview:{},production:{services:{STORE_CATALOG_API:{service:'unknown'}}}}}).safe_disabled_configuration,false)
})
test('rollback anchor and preview must be exact successful deployed records and no newer real production candidate',()=>{
 assert.equal(matchDeployment(old,'old').status,'success');assert.equal(matchDeployment(preview,'preview').functions,true)
 assert.throws(()=>matchDeployment({...preview,skip_reason:'branch_config'},'preview'),/mismatch/)
 assert.throws(()=>matchDeployment({...old,environment:'preview'},'old'),/mismatch/)
 assert.deepEqual(checkProductionConflicts([old],old),{conflicting_newer_production:false,known_newer_skipped:0})
 const newer={...old,id:'different',created_on:'2027-01-02T08:00:00Z',latest_stage:{status:'active'}}
 assert.equal(checkProductionConflicts([old,newer],old).conflicting_newer_production,true)
 assert.equal(checkProductionConflicts([old,{...newer,latest_stage:{status:'idle'},skip_reason:'production_deployments_disabled'}],old).conflicting_newer_production,false)
 assert.throws(()=>checkProductionConflicts([newer],old),/incomplete/)
})
test('public-origin denial stops subsequent probes; no credential or alternate host fallback',async()=>{
 let calls=0
 const a=await verifyAssets('https://webstore.domislink.com',{'index.html':'fixture','assets/a.js':'fixture'},async(url,opts)=>{
  calls++;assert.ok(url.startsWith('https://webstore.domislink.com/'));assert.equal(opts.headers.Authorization,undefined);assert.equal(opts.redirect,'error')
  return new Response('forbidden',{status:403,headers:{'Content-Type':'text/html'}})
 })
 assert.equal(calls,1);assert.equal(a.files_verified,0);assert.equal(a.first_failure.http,403)
 await assert.rejects(verifyAssets('https://unverified.example',{},()=>assert.fail('unexpected network')),/Unexpected verification origin/)
})
