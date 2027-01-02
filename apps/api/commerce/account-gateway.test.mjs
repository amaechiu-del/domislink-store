import assert from 'node:assert/strict'
import {test} from 'node:test'
import {DatabaseSync} from 'node:sqlite'
import {readFileSync,readdirSync} from 'node:fs'
import {createStoreWorker} from '../worker.mjs'
import {handleAccountGateway,accountGatewayPaths} from '../../../shared/store-account-gateway.mjs'
import {gatewayRoutes,planDisabledAccountPreview,verifyDisabledAccountPreview} from '../../../scripts/public-catalog-gateway-preview.mjs'
import {createStoreIdentityVerifier} from './central-sso.mjs'
const origin='https://webstore.domislink.com'
const [readiness,session,enrollment]=accountGatewayPaths
const enabled={STORE_ACCOUNT_GATEWAY_ENABLED:'true',STORE_ACCOUNT_GATEWAY_MODE:'production'}
const env=fetch=>({...enabled,STORE_ACCOUNT_API:{fetch}})
const call=(path,config={},opts={})=>handleAccountGateway(new Request(origin+path,opts),config)
const auth={Authorization:'Bearer fixture'}
const ready={status:'ready',scope:'account_configuration',client_match:true,hosted_signin_verified:false}
const pass={authenticated:true,sandbox_checkout:false}
test('route inventory preserves only catalog and exact identity paths; default off',async()=>{
 assert.deepEqual(gatewayRoutes.include,['/v1/store/public-catalog',...accountGatewayPaths])
 let calls=0;const configured=env(()=>{calls++;return Response.json(pass)})
 assert.equal((await call(readiness+'?client_id=fixture')).status,503)
 assert.equal((await call(session,enabled,{headers:auth})).status,503)
 assert.equal((await call(enrollment,{...configured,STORE_ACCOUNT_GATEWAY_ENABLED:'false'},{headers:auth})).status,503)
 assert.equal((await call(session,configured)).status,401)
 for(const path of ['/v1/store/orders','/v1/store/session/extra','/admin/clients','/v1/store/purchases'])assert.equal((await call(path,configured,{headers:auth})).status,404)
 assert.equal((await call(session,configured,{method:'POST',headers:auth})).status,405)
 assert.equal((await call(enrollment,configured,{method:'POST',headers:auth,body:'{}'})).status,400)
 assert.equal((await call(enrollment+'?tenant=other',configured,{headers:auth})).status,400)
 assert.equal((await call(readiness+'?client_id=x&client_id=y',configured)).status,400)
 assert.equal((await call(readiness+'?client_id=x',configured,{headers:auth})).status,400)
 assert.equal((await call(session,configured,{headers:{...auth,Origin:'https://evil.example'}})).status,403)
 assert.equal((await handleAccountGateway(new Request('https://1234abcd.domislink-store.pages.dev'+session,{headers:auth}),configured)).status,503)
 assert.equal(calls,0)
})
test('anonymous preflight and bearer session exact bounded projection; no credentials or private headers forwarded',async()=>{
 let request
 const configured=env(r=>{
  request=r
  return Response.json(r.url.includes(readiness)?{...ready,tenant_id:'hidden'}:{authenticated:true,sandbox_checkout:true,resellers:true,merchant_assets:true,verifiedEmail:'private',buyer_subject:'private'},{headers:{'Set-Cookie':'session=private'}})
 })
 const preflight=await call(readiness+'?client_id=fixture-client',configured)
 assert.deepEqual(await preflight.json(),ready)
 assert.equal(request.headers.get('authorization'),null)
 const r=await call(session,configured,{headers:{...auth,Origin:origin,Cookie:'private=hidden','X-Tenant':'other','X-Private':'hidden'}})
 assert.deepEqual(await r.json(),pass)
 assert.equal(r.headers.get('set-cookie'),null)
 assert.equal(r.headers.get('cache-control'),'private, no-store')
 assert.equal(request.url,origin+session)
 assert.equal(request.headers.get('authorization'),'Bearer fixture')
 for(const h of ['cookie','origin','x-tenant','x-private'])assert.equal(request.headers.get(h),null)
 const pending=await call(enrollment,env(()=>Response.json({eligible:true,member:false,buyer_subject:'hidden'})),{headers:auth})
 assert.deepEqual(await pending.json(),{eligible:true,member:false})
 const joined=await call(enrollment,env(()=>new Response(null,{status:204})),{method:'POST',headers:auth})
 assert.equal(joined.status,204)
 for(const bogus of [
  ()=>new Response('<html/>',{headers:{'Content-Type':'text/html'}}),
  ()=>Response.json({authenticated:true}),
  ()=>Response.json(pass,{status:201}),
  ()=>Response.json({authenticated:true,sandbox_checkout:'false'}),
  ()=>new Response('x',{status:302,headers:{Location:'https://evil.example/'}}),
  ()=>new Response('x'.repeat(128*1024+1),{headers:{'Content-Type':'application/json'}}),
 ])assert.equal((await call(session,env(bogus),{headers:auth})).status,503)
 const stall=await handleAccountGateway(new Request(origin+session,{headers:auth}),env(()=>new Promise(()=>{})),{timeoutMs:10})
 assert.equal(stall.status,503)
})
test('preview guard rejects account bindings/flags and checks anonymous disabled JSON',async()=>{
 const project={name:'domislink-store',production_branch:'main',canonical_deployment:{id:'known'},deployment_configs:{preview:{},production:{services:{STORE_ACCOUNT_API:{service:'private-name'}}}}}
 assert.deepEqual(planDisabledAccountPreview(project),{preview:{binding_present:false,gate:'absent',mode:'absent'},production:{binding_present:true,gate:'absent',mode:'absent'},canonical_id:'known'})
 for(const preview of [{services:{STORE_ACCOUNT_API:{service:'unknown'}}},{env_vars:{STORE_ACCOUNT_GATEWAY_ENABLED:{type:'plain_text',value:'true'}}},{env_vars:{STORE_ACCOUNT_GATEWAY_MODE:{type:'secret_text'}}}])assert.throws(()=>planDisabledAccountPreview({...project,deployment_configs:{...project.deployment_configs,preview}}))
 let calls=0
 const result=await verifyDisabledAccountPreview('https://01234567.domislink-store.pages.dev',async(url,opts)=>{
  calls++;assert.equal(opts.method,'GET');assert.equal(opts.credentials,'omit');assert.equal(opts.headers,undefined)
  return Response.json({error:'store_account_unavailable'},{status:503,headers:{'Cache-Control':'private, no-store'}})
 })
 assert.equal(calls,3);assert.deepEqual(result,{identity_gateway:'disabled_unbound_verified',identity_routes:3})
})
test('actual Store Worker and 31 disposable migrations: exact readiness, scope, explicit membership',async t=>{
 const sql=new DatabaseSync(':memory:');t.after(()=>sql.close())
 const migrations=new URL('../migrations/',import.meta.url)
 for(const name of readdirSync(migrations).filter(v=>v.endsWith('.sql')).sort())sql.exec(readFileSync(new URL(name,migrations),'utf8'))
 sql.exec("INSERT INTO store_buyer_memberships VALUES ('tenant-a','existing',1),('tenant-b','foreign',1),('tenant-a','suspended',0); INSERT INTO store_merchant_owners VALUES('tenant-a','merchant','privileged',1)")
 const db={prepare(query){const stmt=sql.prepare(query);return {async first(){return stmt.get()??null},bind(...args){return {async first(){return stmt.get(...args)??null},async run(){return stmt.run(...args)}}}}}}
 let calls=0
 const worker=createStoreWorker(async(url,options)=>{
  calls++;assert.equal(url,'https://sso.domislink.com/oauth/userinfo')
  const sub=options.headers.Authorization.slice(7)
  return Response.json({sub,aud:sub==='wrong-audience'?'foreign-client':'fixture-client',email:sub+'@example.invalid',email_verified:true})
 })
 const backend={STORE_DB:db,STORE_TENANT_ID:'tenant-a',STORE_OIDC_CLIENT_ID:'fixture-client',STORE_CHECKOUT_MODE:'disabled',STORE_BUYER_ENROLLMENT_ENABLED:'true'}
 const gateway=env(request=>worker.fetch(request,backend))
 assert.deepEqual(await(await call(readiness+'?client_id=fixture-client',gateway)).json(),ready)
 assert.equal((await call(readiness+'?client_id=another-client',gateway)).status,503)
 assert.equal(calls,0)
 const user=(path,subject,method='GET')=>call(path,gateway,{method,headers:{Authorization:'Bearer '+subject}})
 assert.deepEqual(await(await user(session,'existing')).json(),pass)
 for(const subject of ['foreign','suspended','wrong-audience','new','privileged'])assert.equal((await user(session,subject)).status,401)
 for(const subject of ['suspended','privileged'])assert.equal((await user(enrollment,subject,'POST')).status,403)
 assert.equal((await user(enrollment,'wrong-audience','POST')).status,401)
 assert.deepEqual(await(await user(enrollment,'new')).json(),{eligible:true,member:false})
 assert.equal(sql.prepare("SELECT COUNT(*) AS n FROM store_buyer_memberships WHERE buyer_subject='new'").get().n,0)
 assert.equal((await user(enrollment,'new','POST')).status,204)
 assert.deepEqual(await(await user(session,'new')).json(),pass)
 assert.equal((await user(enrollment,'new','POST')).status,204)
 assert.equal(sql.prepare("SELECT COUNT(*) AS n FROM store_buyer_memberships WHERE tenant_id='tenant-a' AND buyer_subject='new'").get().n,1)
 assert.equal(sql.prepare("SELECT COUNT(*) AS n FROM store_buyer_memberships WHERE tenant_id='tenant-a' AND buyer_subject='foreign'").get().n,0)
})
test('central verifier rejects non-JSON, unexpected status and wrong audience',async()=>{
 const verifier=fetcher=>createStoreIdentityVerifier({clientId:'fixture-client',tenantId:'tenant-a',fetcher})
 for(const bad of [
  ()=>new Response(JSON.stringify({sub:'a',aud:'fixture-client'}),{headers:{'Content-Type':'text/html'}}),
  ()=>Response.json({sub:'a',aud:'fixture-client'},{status:201}),
  ()=>new Response('x'.repeat(128*1024+1),{headers:{'Content-Type':'application/json'}}),
 ])await assert.rejects(verifier(bad)('fixture'))
 assert.equal(await verifier(()=>Response.json({sub:'a',aud:'other'}))('fixture'),null)
 const identity=await verifier(async(url,options)=>{
  assert.equal(url,'https://sso.domislink.com/oauth/userinfo')
  assert.equal(options.credentials,'omit');assert.equal(options.cache,'no-store')
  return Response.json({sub:'a',aud:'fixture-client',email_verified:true,email:'a@example.invalid',tenant_id:'forged'})
 })('fixture')
 assert.deepEqual(identity,{tenantId:'tenant-a',buyerSubject:'a',verifiedEmail:'a@example.invalid'})
})
