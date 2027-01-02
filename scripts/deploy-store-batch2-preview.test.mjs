import {test} from 'node:test'
import assert from 'node:assert/strict'
import {requireGuard,requireProject,validateEmptyTarget,findExactPreview,verifyDisabledGateway,ACCOUNT,PROJECT,SOURCE,PREVIEW_BRANCH,WRAPPER_PARENT} from './deploy-store-batch2-preview.mjs'
const head='a'.repeat(40),env={GITHUB_REPOSITORY:'amaechiu-del/domislink-store',GITHUB_REF:'refs/heads/review/store-hosted-gateway-readonly',GITHUB_EVENT_NAME:'push',GITHUB_RUN_ATTEMPT:'1',EVENT_BEFORE:WRAPPER_PARENT,GH_READ_TOKEN:'fixture',STORE_PREVIEW_UPLOAD_ENABLED:'true',CLOUDFLARE_ACCOUNT_ID:ACCOUNT,CLOUDFLARE_API_TOKEN:'fixture',GITHUB_SHA:head}
const args={parent:WRAPPER_PARENT,head,files:['.github/workflows/store-batch2-preview-20270102.yml','scripts/deploy-store-batch2-preview.mjs','scripts/deploy-store-batch2-preview.test.mjs'],candidateHead:SOURCE,candidateClean:true}
const cfg={name:PROJECT,production_branch:'main',canonical_deployment:{id:'54fac079-f220-4ae8-a4c7-9fe9fe8c1530'},domains:['webstore.domislink.com'],source:{type:'github',config:{owner:'amaechiu-del',repo_name:PROJECT,production_branch:'main',production_deployments_enabled:false,preview_deployment_setting:'custom'}},deployment_configs:{preview:{},production:{}}}
const row={environment:'preview',deployment_trigger:{metadata:{branch:PREVIEW_BRANCH,commit_hash:SOURCE}},id:'11111111-1111-4111-8111-111111111111',url:'https://12345678.domislink-store.pages.dev',uses_functions:true,latest_stage:{status:'success'}}
test('one exact wrapper and source, no reruns/alternate refs',()=>{
 requireGuard(env,args)
 for(const e of [{GITHUB_RUN_ATTEMPT:'2'},{EVENT_BEFORE:'wrong'},{GITHUB_REF:'refs/heads/main'},{STORE_PREVIEW_UPLOAD_ENABLED:'false'}])assert.throws(()=>requireGuard({...env,...e},args))
 assert.throws(()=>requireGuard(env,{...args,candidateHead:'wrong'}));assert.throws(()=>requireGuard(env,{...args,files:[...args.files,'apps/web/src/App.jsx']}))
})
test('all four gateway flags and bindings must be absent in both environments',()=>{
 assert.equal(requireProject(cfg).canonical_id,cfg.canonical_deployment.id)
 for(const name of ['STORE_CATALOG_API','STORE_ACCOUNT_API'])assert.throws(()=>requireProject({...cfg,deployment_configs:{preview:{},production:{services:{[name]:{service:'other'}}}}}))
 for(const name of ['STORE_PUBLIC_CATALOG_GATEWAY_ENABLED','STORE_ACCOUNT_GATEWAY_ENABLED'])assert.throws(()=>requireProject({...cfg,deployment_configs:{preview:{env_vars:{[name]:{type:'plain_text',value:'true'}}},production:{}}}))
 assert.throws(()=>requireProject({...cfg,canonical_deployment:{id:'wrong'}}))
})
test('no upload when any record exists for target; exact Functions identity required',()=>{
 validateEmptyTarget([]);assert.throws(()=>validateEmptyTarget([row]));assert.throws(()=>validateEmptyTarget([{...row,latest_stage:{status:'idle'}}]))
 assert.equal(findExactPreview([row]),row);assert.equal(findExactPreview([{...row,uses_functions:false}]),null);assert.throws(()=>findExactPreview([row,{...row,id:'22222222-2222-4222-8222-222222222222'}]))
})
test('GET only, exact gateway disabled JSON, no-store, invalid query, no bearer',async()=>{
 const seen=[]
 const f=async(url,opts)=>{
  seen.push(url);assert.equal(opts.method,'GET');assert.equal(opts.headers.Authorization,undefined)
  const u=new URL(url),catalog=u.pathname.endsWith('public-catalog'),duplicate=[...u.searchParams.keys()].length>1
  return Response.json({error:catalog?(duplicate?'invalid_catalog_query':'published_catalog_unavailable'):(duplicate?'invalid_account_query':'store_account_unavailable')},{status:duplicate?400:503,headers:{'Cache-Control':catalog?'no-store':'private, no-store'}})
 }
 const result=await verifyDisabledGateway('https://12345678.domislink-store.pages.dev',f)
 assert.equal(result.account_checks.length,3);assert.equal(result.invalid_account_scope_status,400);assert.equal(seen.length,6)
 await assert.rejects(()=>verifyDisabledGateway('https://12345678.domislink-store.pages.dev',async()=>new Response('<html>SPA</html>',{status:200,headers:{'Content-Type':'text/html'}})))
})
