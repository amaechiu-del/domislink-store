import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {requireReleaseGuard,requireProject,requirePrior,requireNoConflict,exactNewDeployment,htmlHashMatch,verifyAssets,verifyGateway,ACCOUNT,PROJECT,SOURCE,OLD_SHA,OLD_ID,PREVIEW_SHA,findReviewPreview,validateReviewDiff} from './deploy-store-production-acquisition.mjs'
const head='1'.repeat(40),env={GITHUB_RUN_ATTEMPT:'1',GITHUB_REPOSITORY:'amaechiu-del/domislink-store',GITHUB_EVENT_NAME:'push',GITHUB_REF:'refs/heads/main',EVENT_BEFORE:OLD_SHA,GITHUB_SHA:head,CLOUDFLARE_API_TOKEN:'fixture',GH_READ_TOKEN:'githubFixture',CLOUDFLARE_ACCOUNT_ID:ACCOUNT}
const git={head,parents:[OLD_SHA,SOURCE],files:['.github/workflows/store-public-acquisition-release-20270102.yml','scripts/deploy-store-production-acquisition.mjs','scripts/deploy-store-production-acquisition.test.mjs'],clean:true,message:'[CF-Pages-Skip] Release reviewed candidate'}
const runtime={compatibility_date:'2026-06-01',compatibility_flags:[],usage_model:'standard',fail_open:true,always_use_latest_compatibility_date:false,env_vars:{FIXTURE_A:{type:'plain_text',value:'example'},FIXTURE_B:{type:'secret_text'}}}
const cfg={name:PROJECT,production_branch:'main',canonical_deployment:{id:OLD_ID},domains:['webstore.domislink.com'],source:{type:'github',config:{owner:'amaechiu-del',repo_name:'domislink-store',production_branch:'main',production_deployments_enabled:false,deployments_enabled:true,preview_deployment_setting:'custom'}},deployment_configs:{preview:runtime,production:runtime}}
const old={id:OLD_ID,environment:'production',url:'https://4729afcf.domislink-store.pages.dev',deployment_trigger:{metadata:{branch:'main',commit_hash:OLD_SHA}},latest_stage:{status:'success'},uses_functions:true,created_on:'2027-01-02T08:24:26Z'}
const preview={id:'fa7c196b-1111-4111-8111-111111111111',environment:'preview',url:'https://fa7c196b.domislink-store.pages.dev',deployment_trigger:{metadata:{branch:'review/webstore-acquisition-20270102',commit_hash:PREVIEW_SHA}},latest_stage:{status:'success'},uses_functions:true,created_on:'2027-01-02T08:54:11Z'}
const created={id:'11111111-1111-4111-8111-111111111111',environment:'production',url:'https://12345678.domislink-store.pages.dev',deployment_trigger:{metadata:{branch:'main',commit_hash:head}},latest_stage:{status:'success'},uses_functions:true,created_on:'2027-01-02T10:00:00Z'}
const sha=b=>createHash('sha256').update(b).digest('hex')
test('only exact two-parent main release event and source tree can pass',()=>{
 assert.doesNotThrow(()=>requireReleaseGuard(env,git))
 for(const e of [{EVENT_BEFORE:SOURCE},{GITHUB_RUN_ATTEMPT:'2'},{GITHUB_REF:'refs/heads/preview'},{GH_READ_TOKEN:''},{GITHUB_EVENT_NAME:'pull_request'}])assert.throws(()=>requireReleaseGuard({...env,...e},git),/guard failed/)
 for(const bad of [{parents:[SOURCE,OLD_SHA]},{message:'Release without cloud skip'},{files:[...git.files,'apps/web/src/App.jsx']},{clean:false}])assert.throws(()=>requireReleaseGuard(env,{...git,...bad}),/guard failed/)
})
test('Pages production must be exact existing unbound project with auto-build disabled',()=>{
 assert.equal(requireProject(cfg,OLD_ID).automatic_production,false)
 for(const bad of [{canonical_deployment:{id:'changed'}},{source:{...cfg.source,config:{...cfg.source.config,production_deployments_enabled:true}}},{deployment_configs:{preview:{},production:{services:{STORE_CATALOG_API:{service:'unknown'}}}}},{deployment_configs:{preview:{},production:{env_vars:{STORE_PUBLIC_CATALOG_GATEWAY_ENABLED:{type:'plain_text',value:'true'}}}}}])assert.throws(()=>requireProject({...cfg,...bad},OLD_ID))
})
test('prior rollback and preview are exact; only exact idle main skip permitted before one upload',()=>{
 assert.equal(requirePrior(old,'old'),old);assert.equal(requirePrior(preview,'preview'),preview);assert.equal(findReviewPreview([preview]),preview);assert.throws(()=>findReviewPreview([]));assert.throws(()=>findReviewPreview([preview,preview]));assert.throws(()=>findReviewPreview([{...preview,url:'https://other.example'}]))
 assert.throws(()=>requirePrior({...old,latest_stage:{status:'idle'}},'old'))
 const skipped={...created,latest_stage:{status:'idle'},skip_reason:'production_deployments_disabled'}
 assert.equal(requireNoConflict([old,skipped],old,head),true)
 assert.throws(()=>requireNoConflict([old,created],old,head),/production deployment/)
 assert.throws(()=>requireNoConflict([old,{...skipped,skip_reason:'branch_config'}],old,head))
 assert.equal(exactNewDeployment([old,skipped],head),null)
 assert.equal(exactNewDeployment([old,skipped,created],head),created)
 assert.throws(()=>exactNewDeployment([created,{...created,id:'22222222-2222-4222-8222-222222222222'}],head),/Multiple/)
})
test('only exact observed two Cloudflare scripts may normalize for HTML proof; any changed source fails',()=>{
 const baseline='<!doctype html><html><body><h1>Fixture</h1></body></html>',hash=sha(baseline)
 const challenge="<script>(function(){window.__CF$cv$params={};a.src='/cdn-cgi/challenge-platform/fixture';})();</script>"
 const beacon='<script defer src="https://static.cloudflareinsights.com/beacon.min.js/fixture"></script>'
 const transformed=baseline.replace('</body>',challenge+beacon+'\n</body>')
 assert.equal(htmlHashMatch(Buffer.from(baseline),hash,false),'raw')
 assert.equal(htmlHashMatch(Buffer.from(transformed),hash,true),'cloudflare_two_scripts_and_newline')
 assert.equal(htmlHashMatch(Buffer.from(transformed),hash,false),null)
 assert.equal(htmlHashMatch(Buffer.from(transformed.replace('Fixture','Tampered')),hash,true),null)
 assert.equal(htmlHashMatch(Buffer.from(transformed.replace('</body>','<script>unrelated()</script></body>')),hash,true),null)
 assert.equal(htmlHashMatch(Buffer.from(transformed.replace('static.cloudflareinsights.com','example.com')),hash,true),null)
})
test('HTTP denial is pending and does not induce gateway/asset route retry',async()=>{
 const manifest=Object.fromEntries(['index.html','offline.html','manifest.webmanifest','service-worker.js','icons/icon-192.png','icons/icon-512.png','icons/maskable-512.png','assets/a.js','assets/b.css'].map(p=>[p,sha('fixture')]))
 let count=0
 const a=await verifyAssets('https://webstore.domislink.com',manifest,async(url,opts)=>{
  count++;assert.equal(opts.headers.Authorization,undefined);return new Response('denied',{status:403,headers:{'Content-Type':'text/html'}})
 },{allowNormalization:true})
 assert.equal(a.state,'pending');assert.equal(count,1)
 const b=await verifyGateway('https://webstore.domislink.com',async()=>new Response('denied',{status:403}))
 assert.equal(b.state,'pending');assert.equal(b.checks.length,1)
 const c=await verifyGateway('https://12345678.domislink-store.pages.dev',async()=>new Response('<html>SPA</html>',{status:200,headers:{'Content-Type':'text/html'}}))
 assert.equal(c.state,'defect')
 const d=await verifyGateway('https://12345678.domislink-store.pages.dev',async(url)=>{
  const duplicate=new URL(url).searchParams.getAll('country').length===2
  const u=new URL(url),account=!u.pathname.endsWith('/public-catalog'),duplicateAccount=u.searchParams.getAll('client_id').length===2
  return Response.json({error:account?(duplicateAccount?'invalid_account_query':'store_account_unavailable'):(duplicate?'invalid_catalog_query':'published_catalog_unavailable')},{status:duplicate||duplicateAccount?400:503,headers:{'Cache-Control':account?'private, no-store':'no-store'}})
 });assert.equal(d.state,'verified')
})

test('account gateway settings cannot silently activate and configuration fingerprint detects unrelated changes',()=>{
 const first=requireProject(cfg,OLD_ID)
 assert.notEqual(first.fingerprint,requireProject({...cfg,source:{...cfg.source,config:{...cfg.source.config,fixture:'changed'}}},OLD_ID).fingerprint)
 const bad={...cfg,deployment_configs:{...cfg.deployment_configs,production:{...runtime,services:{STORE_ACCOUNT_API:{service:'fixture'}}}}}
 assert.throws(()=>requireProject(bad,OLD_ID))
})

test('read-only acceptance source changes are exact and cannot hide application changes',()=>{assert.doesNotThrow(()=>validateReviewDiff(['.github/workflows/store-acquisition-preview-recheck-20270102.yml','scripts/recheck-store-acquisition-preview.mjs']));assert.throws(()=>validateReviewDiff(['apps/web/src/App.jsx']));assert.throws(()=>validateReviewDiff([]))})
