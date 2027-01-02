import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {requireGuard,requireProject,findExactPreview,verifyDisabledGateway,verifyAssets,probeMetadataPermissions,ACCOUNT,PROJECT,SOURCE,PREVIEW_BRANCH} from './deploy-store-pr6-preview.mjs'
const env={GITHUB_REPOSITORY:'amaechiu-del/domislink-store',GITHUB_REF:'refs/heads/'+PREVIEW_BRANCH,GITHUB_EVENT_NAME:'push',GITHUB_SHA:'a'.repeat(40),STORE_PREVIEW_UPLOAD_ENABLED:'true',CLOUDFLARE_ACCOUNT_ID:ACCOUNT,CLOUDFLARE_API_TOKEN:'fixture'}
const source={parent:SOURCE,files:['.github/workflows/store-pr6-guarded-preview.yml','scripts/deploy-store-pr6-preview.mjs','scripts/deploy-store-pr6-preview.test.mjs'],head:env.GITHUB_SHA}
const project={name:PROJECT,production_branch:'main',source:{config:{production_branch:'main',owner:'amaechiu-del',repo_name:'domislink-store'}},domains:['webstore.domislink.com'],deployment_configs:{preview:{},production:{}},canonical_deployment:{id:'89715a67-9bd7-4670-a6ff-bed0deb8de38'}}
const origin='https://12345678.domislink-store.pages.dev'
const preview={id:'11111111-1111-4111-8111-111111111111',environment:'preview',url:origin,deployment_trigger:{metadata:{branch:PREVIEW_BRANCH,commit_hash:SOURCE}},latest_stage:{status:'success'}}
test('one exact source/ref/repo and only three workflow files may request preview',()=>{
 assert.doesNotThrow(()=>requireGuard(env,source))
 for(const wrong of [{GITHUB_REF:'refs/heads/main'},{GITHUB_EVENT_NAME:'pull_request'},{STORE_PREVIEW_UPLOAD_ENABLED:'false'},{CLOUDFLARE_API_TOKEN:''},{CLOUDFLARE_ACCOUNT_ID:'0'.repeat(32)},{GITHUB_SHA:'b'.repeat(40)}])assert.throws(()=>requireGuard({...env,...wrong},source))
 for(const bad of [{parent:'old'},{parents:2},{clean:false},{files:[...source.files,'apps/web/src/App.jsx']}])assert.throws(()=>requireGuard(env,{...source,...bad}))
})
test('existing project and canonical identity plus unbound flags required',()=>{
 assert.equal(requireProject(project).preview.binding_present,false)
 for(const bad of [{name:'other'},{production_branch:PREVIEW_BRANCH},{domains:[]},{canonical_deployment:{id:'different'}},{deployment_configs:{preview:{services:{STORE_CATALOG_API:{service:'unknown'}}},production:{}}},{deployment_configs:{preview:{},production:{services:{STORE_CATALOG_API:{service:'unknown'}}}}}] ) assert.throws(()=>requireProject({...project,...bad}))
})
test('only one exact successful nonproduction deployment matches',()=>{
 assert.equal(findExactPreview([preview]),preview)
 assert.equal(findExactPreview([{...preview,environment:'production'}]),null)
 assert.equal(findExactPreview([{...preview,latest_stage:{status:'failure'}}]),null)
 assert.throws(()=>findExactPreview([preview,preview]),/Ambiguous/)
 assert.throws(()=>findExactPreview([{...preview,url:'https://other.example'}]),/Ambiguous/)
})
test('disabled gateway requires 503/400 JSON, exact cache and bounded known errors',async()=>{
 let requests=0
 const fixture=async(url,opts)=>{requests++;assert.ok(url.startsWith(origin+'/v1/store/public-catalog?'));assert.equal(opts.headers.Authorization,undefined)
 const duplicate=new URL(url).searchParams.getAll('country').length===2
 return Response.json({error:duplicate?'invalid_catalog_query':'published_catalog_unavailable'},{status:duplicate?400:503,headers:{'Cache-Control':'no-store'}})}
 assert.equal((await verifyDisabledGateway(origin,fixture)).gateway,'disabled_unbound_verified');assert.equal(requests,2)
 await assert.rejects(verifyDisabledGateway(origin,async()=>new Response('<html>SPA</html>',{status:200})),e=>e.retryable===true&&/HTTP 200/.test(e.message))
 await assert.rejects(verifyDisabledGateway(origin,async()=>new Response(null,{status:403})),e=>e.retryable===false)
 await assert.rejects(verifyDisabledGateway(origin,async()=>Response.json({error:'published_catalog_unavailable'},{status:503,headers:{'Cache-Control':'public'}})),/MIME\/cache/)
})
test('all nine static fixture bytes must match, and permission probe never forwards token publicly',async()=>{
 const names=['index.html','offline.html','manifest.webmanifest','service-worker.js','icons/icon-192.png','icons/icon-512.png','icons/maskable-512.png','assets/a.js','assets/b.css']
 const sha=createHash('sha256').update('fixture').digest('hex'),m=Object.fromEntries(names.map(p=>[p,sha]))
 assert.equal(await verifyAssets(origin,m,async(url,opts)=>{
  assert.equal(opts.headers.Authorization,undefined)
  const p=new URL(url).pathname,c=p==='/'||p==='/offline'?'text/html':p.endsWith('.png')?'image/png':p.endsWith('.css')?'text/css':p.endsWith('.js')?'application/javascript':'application/json'
  return new Response('fixture',{headers:{'Content-Type':c}})
 }),9)
 await assert.rejects(verifyAssets(origin,m,async()=>new Response('tampered',{headers:{'Content-Type':'application/javascript'}})),/hash mismatch|MIME mismatch/)
 const urls=[],p=await probeMetadataPermissions('fixture',async(url,opts)=>{
  assert.ok(url.startsWith('https://api.cloudflare.com/client/v4/accounts/'+ACCOUNT+'/'));assert.equal(opts.method,'GET');assert.equal(opts.headers.Authorization,'Bearer fixture')
  urls.push(url);return new Response('not parsed',{status:403})
 })
 assert.equal(urls.length,3);assert.deepEqual(p,{workers_scripts:403,d1_metadata:403,r2_metadata:403})
})
