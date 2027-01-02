import {test} from 'node:test'
import assert from 'node:assert/strict'
import {scan,projectWorkerBindings} from './inspect-store-backend-bindings.mjs'
const dbId='11111111-1111-4111-8111-111111111111'
const binding=[{name:'STORE_DB',type:'d1',id:dbId},{name:'STORE_TENANT_ID',type:'plain_text',text:'private-tenant'},{name:'STORE_OIDC_CLIENT_ID',type:'plain_text',text:'private-client'},{name:'STORE_DOWNLOADS',type:'r2_bucket',bucket_name:'fixture-bucket'},{name:'STORE_PUBLIC_CATALOG_ENABLED',type:'plain_text',text:'false'},{name:'PAY_CLIENT_SECRET',type:'secret_text',text:'never-print'}]
test('generic Worker detected from binding signatures; only necessary nonsecret projection',async()=>{
 const calls=[]
 const f=async(url,opts)=>{
  calls.push(url);assert.equal(opts.method,'GET');assert.equal(opts.headers.Authorization,'Bearer fixture')
  if(url.endsWith('/scripts'))return Response.json({success:true,result:[{id:'generic-service'},{id:'unrelated'}],result_info:{total_count:2,total_pages:1}})
  if(url.endsWith('/generic-service/settings'))return Response.json({success:true,result:{bindings:binding}})
  if(url.endsWith('/unrelated/settings'))return Response.json({success:true,result:{bindings:[{name:'PAY_CLIENT_SECRET',type:'secret_text',text:'private'}]}})
  return Response.json({success:true,result:[]})
 }
 const r=await scan('fixture',f)
 assert.equal(r.complete,true);assert.equal(r.scanned,2);assert.equal(r.candidates.length,1)
 assert.equal(r.candidates[0].name,'generic-service');assert.equal(r.candidates[0].tenant_configured,true)
 assert.equal(r.candidates[0].bindings.find(b=>b.name==='STORE_DB').database_id,dbId)
 assert.equal(r.candidates[0].bindings.find(b=>b.name==='STORE_DOWNLOADS').bucket_name,'fixture-bucket')
 assert.ok(!JSON.stringify(r).includes('private-tenant'));assert.ok(!JSON.stringify(r).includes('private-client'));assert.ok(!JSON.stringify(r).includes('never-print'))
 assert.ok(!JSON.stringify(r).includes('unrelated'))
 assert.equal(calls.length,4)
})
test('access refusal limits scan and never claims complete',async()=>{
 let settings=0;const r=await scan('fixture',async(url)=>{
   if(url.endsWith('/scripts'))return Response.json({success:true,result:[...Array(10)].map((_,i)=>({id:'worker-'+i}))})
   settings++;return new Response('forbidden',{status:403})
 })
 assert.equal(r.complete,false);assert.equal(settings,3);assert.equal(r.not_scanned_count,7)
})
test('unexpected pagination never reports full coverage',async()=>{
 const r=await scan('fixture',async(url)=>url.endsWith('/scripts')?Response.json({success:true,result:[{id:'generic'}],result_info:{total_count:6,total_pages:2}}):Response.json({success:true,result:{bindings:[]}}))
 assert.equal(r.complete,false)
})
test('partial match is not verified binding',()=>{
 const p=projectWorkerBindings({bindings:[binding[0]]})
 assert.equal(p.source_contract_match,false)
})
