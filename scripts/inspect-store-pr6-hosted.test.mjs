import {test} from 'node:test'
import assert from 'node:assert/strict'
import {deploymentSummary,projectWorkerBindings,inspectWorkers} from './inspect-store-pr6-hosted.mjs'
const branch='review/webstore-hosted-preview-pr6-4f6a56c',source='4f6a56cbbccbccd8e00d87a94ff036ca538fb08e',wrapper='a1cc6b7604772c2abb28affe9b49fe4083e6844a'
const row={environment:'preview',id:'11111111-1111-4111-8111-111111111111',url:'https://12345678.domislink-store.pages.dev',deployment_trigger:{metadata:{branch,commit_hash:source}},latest_stage:{status:'success'}}
test('exact candidates only; preserve metadata for incomplete and mismatched preview without claiming acceptance',()=>{
 const rows=deploymentSummary([row,{...row,environment:'production'},{...row,url:'https://other.example',deployment_trigger:{metadata:{branch,commit_hash:'f'.repeat(40)}},latest_stage:{status:'failure'}},{...row,deployment_trigger:{metadata:{branch,commit_hash:wrapper}},latest_stage:{status:'idle'},skip_reason:'branch_config'}])
 assert.equal(rows.length,3);assert.equal(rows[0].exact_candidate,true);assert.equal(rows[1].exact_candidate,false);assert.equal(rows[1].origin,null);assert.equal(rows[2].exact_candidate,true);assert.equal(rows[2].skip_reason,'branch_config')
})
test('project precisely approved binding fields, never secret or tenant values',()=>{
 const settings={bindings:[{name:'STORE_DB',type:'d1',id:'11111111-1111-4111-8111-111111111111'},{name:'STORE_TENANT_ID',type:'plain_text',text:'privateTenant'},{name:'STORE_DOWNLOADS',type:'r2_bucket',bucket_name:'fixture-bucket'},{name:'PAY_CLIENT_SECRET',type:'secret_text',text:'privateToken'},{name:'STORE_CHECKOUT_MODE',type:'plain_text',text:'disabled'},{name:'OTHER_SECRET',type:'secret_text',text:'privateOther'}]}
 const out=projectWorkerBindings(settings);assert.equal(out.source_contract_match,true);assert.equal(out.bindings.length,5)
 for(const word of ['privateTenant','privateToken','privateOther','OTHER_SECRET'])assert.equal(JSON.stringify(out).includes(word),false)
 assert.equal(out.bindings[0].database_id,'11111111-1111-4111-8111-111111111111')
 assert.equal(out.bindings[2].bucket_name,'fixture-bucket');assert.equal(out.bindings[4].state,'disabled')
})
test('Worker inventory only visits observed matching Store names and reports no unrelated settings',async()=>{
 let calls=0
 const out=await inspectWorkers('fixture',async(url,opts)=>{
  calls++;assert.ok(url.startsWith('https://api.cloudflare.com/client/v4/accounts/'));assert.equal(opts.method,'GET');assert.equal(opts.headers.Authorization,'Bearer fixture')
  if(url.endsWith('/workers/scripts'))return Response.json({success:true,result:[{id:'domislink-store-api'},{id:'unrelated-worker'}]})
  if(url.endsWith('/workers/scripts/domislink-store-api/settings'))return Response.json({success:true,result:{bindings:[{name:'STORE_DB',type:'d1',id:'11111111-1111-4111-8111-111111111111'},{name:'STORE_TENANT_ID',type:'plain_text',text:'private'}]}})
  if(url.includes('/workers/domains?service=domislink-store-api'))return Response.json({success:true,result:[{service:'domislink-store-api',hostname:'store-api-staging.domislink.com',enabled:true,environment:'production'},{service:'other',hostname:'other.domislink.com',enabled:true}]})
  assert.fail('unexpected inventory request')
 })
 assert.equal(calls,3);assert.equal(out.candidates.length,1);assert.equal(out.candidates[0].name,'domislink-store-api');assert.equal(out.candidates[0].domains.length,1);assert.equal(out.mapping_verified,false);assert.equal(JSON.stringify(out).includes('private'),false)
})
