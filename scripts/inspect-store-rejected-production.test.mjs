import {test} from 'node:test'
import assert from 'node:assert/strict'
import {safeRuntime,reviewedDeployment,checkGateway} from './inspect-store-rejected-production.mjs'
test('project only safe runtime metadata, never service or environment values',()=>{
 const r=safeRuntime({compatibility_date:'2026-07-30',compatibility_flags:['nodejs_compat'],usage_model:'standard',fail_open:true,env_vars:{PAY_SECRET:{value:'private-secret'}},services:{PAY:{service:'private-service'}}})
 assert.equal(r.compatibility_date,'2026-07-30');assert.equal(r.environment_variable_count,1);assert.equal(r.service_binding_count,1);assert.equal(r.fail_open,true);assert.equal(JSON.stringify(r).includes('private'),false)
})
test('exact rejected production identity only',()=>{
 const r={id:'54fac079-f220-4ae8-a4c7-9fe9fe8c1530',environment:'production',url:'https://54fac079.domislink-store.pages.dev',deployment_trigger:{metadata:{branch:'main',commit_hash:'16cf8e791c3c4510b9a416e1c3612630dd9ca4ae'}},latest_stage:{status:'success'},uses_functions:true}
 assert.equal(reviewedDeployment(r,'rejected').functions,true)
 assert.throws(()=>reviewedDeployment({...r,uses_functions:false},'rejected'))
 assert.throws(()=>reviewedDeployment({...r,url:'https://other.example'},'rejected'))
})
test('bounded disabled catalogue checks; 403 stops same host and no credentials forwarded',async()=>{
 let calls=0
 const a=await checkGateway('https://54fac079.domislink-store.pages.dev',async(url,o)=>{calls++;assert.equal(o.headers.Authorization,undefined);assert.equal(o.method,'GET');return new Response('denied',{status:403,headers:{'Content-Type':'text/html'}})})
 assert.equal(calls,1);assert.equal(a.passed,false)
 const b=await checkGateway('https://54fac079.domislink-store.pages.dev',async(url)=>{const duplicate=new URL(url).searchParams.getAll('country').length===2;return Response.json({error:duplicate?'invalid_catalog_query':'published_catalog_unavailable'},{status:duplicate?400:503,headers:{'Cache-Control':'no-store'}})})
 assert.equal(b.passed,true)
})
