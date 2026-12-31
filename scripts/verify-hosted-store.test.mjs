import {test} from 'node:test'
import assert from 'node:assert/strict'
import {mkdtemp,mkdir,writeFile,rm,readFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createStoreWorker} from '../apps/api/worker.mjs'
import {createStagingConfig} from './store-staging-config.mjs'
import {verifyStaticPreview,verifyPilotWorker,anonymousStoreCheck,validatePilotBindingSettings} from './verify-hosted-store.mjs'
import {ACCOUNT,PROJECT,BRANCH} from './deploy-store-preview.mjs'
const input={accountId:'a'.repeat(32),workerName:'fixture-store-staging',databaseName:'fixture-db-staging',databaseId:'11111111-1111-1111-1111-111111111111',bucketName:'fixture-r2-staging',payService:'fixture-pay-staging',tenantId:'fixture-tenant',oidcClientId:'fixture-sso',payClientId:'fixture-pay',resellerPolicyOwnerSubject:'fixture-owner',enableSandboxCheckout:true,enableMerchantAssets:true,enableResellers:true,enableResellerFinance:true,enablePilotReadiness:true,workerOrigin:'https://staging-webstore.domislink.com'}
const cfg=createStagingConfig(input,'/tmp/fixture')
const bindings=[...Object.entries(cfg.vars).map(([name,text])=>({name,text,type:'plain_text'})),{name:'STORE_DB',type:'d1',id:input.databaseId},{name:'STORE_DOWNLOADS',type:'r2_bucket',bucket_name:input.bucketName},{name:'PAY_SANDBOX',type:'service',service:input.payService},{name:'PAY_CLIENT_SECRET',type:'secret_text'}]
test('pilot endpoint is opt-in, sandbox only, reads no private objects and exposes no configuration',async()=>{
 const worker=createStoreWorker(()=>assert.fail('Readiness must not call SSO or Pay'))
 let reads=0,heads=0
 const storage={head:async key=>{assert.equal(key,'__store_readiness__/no-object');heads++;return null},get:()=>assert.fail('private content read'),put:()=>assert.fail('mutation'),delete:()=>assert.fail('mutation')}
 const env={...cfg.vars,PAY_CLIENT_SECRET:'fixture',PAY_SANDBOX:{fetch:()=>assert.fail('Pay called')},STORE_DOWNLOADS:storage,STORE_DB:{prepare(query){assert.match(query,/^SELECT .* LIMIT 1$/);reads++;return {first:async()=>({private:'must not leak'})}}}}
 const call=(overrides={},method='GET')=>worker.fetch(new Request('https://staging-webstore.domislink.com/ready/pilot',{method}),{...env,...overrides})
 assert.equal((await call({STORE_PILOT_READINESS_ENABLED:undefined})).status,503)
 assert.equal((await call({STORE_CHECKOUT_MODE:'live'})).status,503)
 assert.equal((await call({},'POST')).status,405)
 assert.equal(reads,0);assert.equal(heads,0)
 const result=await call();assert.equal(result.status,200);assert.equal(result.headers.get('Cache-Control'),'no-store')
 assert.deepEqual(await result.json(),{status:'ready',scope:'pilot_configuration_read_only',hosted_signin_verified:false,payment_verified:false,private_delivery_verified:false})
 assert.equal(reads,11);assert.equal(heads,1)
 assert.equal((await call({STORE_DOWNLOADS:{...storage,head:async()=>{throw Error('private failure')}}})).status,503)
 assert.equal((await call({STORE_DB:{prepare(){throw Error('missing migration')}}})).status,503)
 assert.throws(()=>createStagingConfig({...input,enableResellerFinance:false},'/tmp/fixture'))
})
test('hosted Worker acceptance requires exact existing bindings, private R2 and domain; uses GET only',async()=>{
 const fixture=async(url,options)=>{
  assert.equal(options.method,'GET')
  const u=new URL(url)
  if(u.hostname==='api.cloudflare.com'){
   assert.equal(options.headers.Authorization,'Bearer fixture-token')
   if(u.pathname.endsWith('/settings'))return Response.json({success:true,result:{bindings}})
   if(u.pathname.endsWith('/workers/domains'))return Response.json({success:true,result:[{hostname:'staging-webstore.domislink.com',service:input.workerName,enabled:true,environment:'production'}]})
   if(u.pathname.includes('/d1/database/'))return Response.json({success:true,result:{uuid:input.databaseId,name:input.databaseName}})
   if(u.pathname.endsWith('/domains/managed'))return Response.json({success:true,result:{enabled:false}})
   if(u.pathname.endsWith('/domains/custom'))return Response.json({success:true,result:{domains:[]}})
   assert.fail('unexpected Cloudflare read '+u.pathname)
  }
  assert.equal(u.origin,input.workerOrigin);assert.equal(options.headers.Authorization,undefined)
  if(u.pathname==='/health')return Response.json({status:'ok'})
  if(u.pathname==='/ready/account')return Response.json({status:'ready',scope:'account_configuration'})
  if(u.pathname==='/ready/pilot')return Response.json({status:'ready',scope:'pilot_configuration_read_only',hosted_signin_verified:false,payment_verified:false,private_delivery_verified:false})
  if(u.pathname==='/v1/store/session')return new Response(null,{status:401})
  assert.fail('unexpected hosted read')
 }
 const result=await verifyPilotWorker({input,token:'fixture-token'},fixture)
 assert.equal(result.private_bucket_configuration,true);assert.equal(result.checkout_verified,false);assert.equal(result.signin_verified,false)
 const wrong=bindings.map(b=>b.name==='STORE_DB'?{...b,id:'wrong'}:b)
 assert.throws(()=>validatePilotBindingSettings(input,{bindings:wrong}),/STORE_DB/)
 await assert.rejects(verifyPilotWorker({input:{...input,workerOrigin:'https://webstore.domislink.com'},token:'fixture-token'},()=>assert.fail()),/staging origin/)
 await assert.rejects(verifyPilotWorker({input,token:'fixture-token'},async(url,options)=>url.endsWith('/domains/managed')?Response.json({success:true,result:{enabled:true}}):fixture(url,options)),/public exposure/)
})
test('read-only Pages preflight verifies exact review deployment, all nine static files and no public credentials',async t=>{
 const dir=await mkdtemp(join(tmpdir(),'store-preview-fixture-'));t.after(()=>rm(dir,{recursive:true,force:true}))
 await mkdir(join(dir,'assets'));await mkdir(join(dir,'icons'))
 const files={'index.html':'<div id="root"></div><script type="module" src="/assets/main.js"></script><link rel="stylesheet" href="/assets/main.css">','assets/main.js':'fixture','assets/main.css':'body{}','manifest.webmanifest':'{}','service-worker.js':'fixture-sw','offline.html':'offline','icons/icon-192.png':'icon-a','icons/icon-512.png':'icon-b','icons/maskable-512.png':'icon-c'}
 for(const [path,bytes] of Object.entries(files))await writeFile(join(dir,path),bytes)
 const sha='1'.repeat(40),origin='https://fixture.domislink-store.pages.dev'
 const fetcher=async(url,options)=>{
  const u=new URL(url)
  assert.ok(!options.method||options.method==='GET')
  if(u.hostname==='api.cloudflare.com'){
   assert.equal(options.headers.Authorization,'Bearer token')
   assert.ok(u.pathname.includes(ACCOUNT))
   if(u.pathname.endsWith('/deployments'))return Response.json({success:true,result:[{environment:'preview',deployment_trigger:{metadata:{branch:BRANCH,commit_hash:sha}},latest_stage:{status:'success'},url:origin}]})
   return Response.json({success:true,result:{name:PROJECT,production_branch:'main'}})
  }
  assert.equal(u.origin,origin);assert.equal(options.headers.Authorization,undefined)
  const path=u.pathname==='/'?'index.html':u.pathname==='/offline'?'offline.html':u.pathname.slice(1)
  const type=path.endsWith('.js')?'application/javascript':path.endsWith('.css')?'text/css':path.endsWith('.png')?'image/png':path.endsWith('.webmanifest')?'application/json':'text/html'
  return new Response(await readFile(join(dir,path)),{headers:{'Content-Type':type}})
 }
 assert.equal((await verifyStaticPreview({sha,dist:dir,token:'token'},fetcher)).files,9)
 await assert.rejects(verifyStaticPreview({sha:'2'.repeat(40),dist:dir,token:'token'},fetcher),/not found/)
 await assert.rejects(verifyStaticPreview({sha,dist:dir,token:'token'},async(url,options)=>url.endsWith('/offline')?new Response('tampered'):fetcher(url,options)),/differs/)
 const anon=await anonymousStoreCheck(async(url,opts)=>{assert.equal(opts.headers.Authorization,undefined);return url.includes('openid')?Response.json({issuer:'https://sso.domislink.com'}):new Response(null,{status:404})})
 assert.deepEqual(anon.map(r=>r.http),[404,404,200])
})
