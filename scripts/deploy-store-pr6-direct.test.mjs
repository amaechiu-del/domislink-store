import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {requireGuard,requireProject,findExactPreview,verifyDisabledGateway,verifyAssets,validatePriorSkipped,ACCOUNT,PROJECT,SOURCE,PREVIEW_BRANCH,WRAPPER_PARENT} from './deploy-store-pr6-direct.mjs'
const env={GITHUB_REPOSITORY:'amaechiu-del/domislink-store',GITHUB_REF:'refs/heads/review/store-hosted-gateway-readonly',GITHUB_EVENT_NAME:'push',GITHUB_SHA:'a'.repeat(40),STORE_PREVIEW_UPLOAD_ENABLED:'true',CLOUDFLARE_ACCOUNT_ID:ACCOUNT,CLOUDFLARE_API_TOKEN:'fixture'}
const source={parent:WRAPPER_PARENT,files:['.github/workflows/store-pr6-direct-rehearsal.yml','scripts/deploy-store-pr6-direct.mjs','scripts/deploy-store-pr6-direct.test.mjs'],head:env.GITHUB_SHA,candidateHead:SOURCE,candidateClean:true}
const project={name:PROJECT,production_branch:'main',source:{config:{production_branch:'main',owner:'amaechiu-del',repo_name:'domislink-store'}},domains:['webstore.domislink.com'],deployment_configs:{preview:{},production:{}},canonical_deployment:{id:'89715a67-9bd7-4670-a6ff-bed0deb8de38'}}
const origin='https://12345678.domislink-store.pages.dev'
const preview={id:'11111111-1111-4111-8111-111111111111',environment:'preview',url:origin,deployment_trigger:{metadata:{branch:PREVIEW_BRANCH,commit_hash:SOURCE}},latest_stage:{status:'success'}}
test('one exact source/ref/repo and only three workflow files may request preview',()=>{
 assert.doesNotThrow(()=>requireGuard(env,source))
 for(const wrong of [{GITHUB_REF:'refs/heads/main'},{GITHUB_EVENT_NAME:'pull_request'},{STORE_PREVIEW_UPLOAD_ENABLED:'false'},{CLOUDFLARE_API_TOKEN:''},{CLOUDFLARE_ACCOUNT_ID:'0'.repeat(32)},{GITHUB_SHA:'b'.repeat(40)}])assert.throws(()=>requireGuard({...env,...wrong},source))
 for(const bad of [{parent:'old'},{parents:2},{clean:false},{candidateHead:'old'},{candidateClean:false},{files:[...source.files,'apps/web/src/App.jsx']}])assert.throws(()=>requireGuard(env,{...source,...bad}))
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
test('all nine static fixture bytes must match and requests carry no credential',async()=>{
 const names=['index.html','offline.html','manifest.webmanifest','service-worker.js','icons/icon-192.png','icons/icon-512.png','icons/maskable-512.png','assets/a.js','assets/b.css']
 const sha=createHash('sha256').update('fixture').digest('hex'),m=Object.fromEntries(names.map(p=>[p,sha]))
 assert.equal(await verifyAssets(origin,m,async(url,opts)=>{
  assert.equal(opts.headers.Authorization,undefined)
  const p=new URL(url).pathname,c=p==='/'||p==='/offline'?'text/html':p.endsWith('.png')?'image/png':p.endsWith('.css')?'text/css':p.endsWith('.js')?'application/javascript':'application/json'
  return new Response('fixture',{headers:{'Content-Type':c}})
 }),9)
 await assert.rejects(verifyAssets(origin,m,async()=>new Response('tampered',{headers:{'Content-Type':'application/javascript'}})),/hash mismatch|MIME mismatch/)
})
test('only the two independently verified branch_config idle records permit one upload',()=>{
 const skipped=(id,commit,url)=>({id,environment:'preview',url,deployment_trigger:{metadata:{branch:PREVIEW_BRANCH,commit_hash:commit}},latest_stage:{status:'idle'},skip_reason:'branch_config'})
 const rows=[skipped('33f8cf3b-7f43-48ad-b430-f47c338878a4','a1cc6b7604772c2abb28affe9b49fe4083e6844a','https://33f8cf3b.domislink-store.pages.dev'),skipped('fd2fbca4-0285-436d-a1b3-8d5af6c51fba',SOURCE,'https://fd2fbca4.domislink-store.pages.dev')]
 assert.equal(validatePriorSkipped(rows),null)
 assert.equal(validatePriorSkipped([...rows,preview]),preview)
 assert.throws(()=>validatePriorSkipped([rows[0]]),/skipped deployment evidence/)
 for(const status of ['active','failure','success','queued'])assert.throws(()=>validatePriorSkipped([{...rows[0],latest_stage:{status}},rows[1]]),/evidence changed/)
 assert.throws(()=>validatePriorSkipped([{...rows[0],skip_reason:'commit_message'},rows[1]]),/evidence changed/)
 assert.throws(()=>validatePriorSkipped([...rows,{...preview,latest_stage:{status:'idle'}}]),/no upload/)
 assert.throws(()=>validatePriorSkipped([...rows,preview,{...preview,id:'22222222-2222-4222-8222-222222222222'}]),/no upload/)
})
