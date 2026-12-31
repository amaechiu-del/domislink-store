import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtemp,mkdir,writeFile,readFile,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {validateTarget,matchingPreview,ACCOUNT,PROJECT,BRANCH,existingProject,verifyHostedPreview} from './deploy-store-preview.mjs'
const sha='a'.repeat(40)
const env={GITHUB_REF:'refs/heads/'+BRANCH,GITHUB_REPOSITORY:'amaechiu-del/domislink-store',
 CLOUDFLARE_ACCOUNT_ID:ACCOUNT,CLOUDFLARE_API_TOKEN:'fixture-only',GITHUB_SHA:sha}
const project={name:PROJECT,production_branch:'main'}
test('preview deploy refuses production branch, other projects and account',()=>{
 const args=validateTarget(project,env)
 assert.deepEqual(args.slice(-6),['--project-name',PROJECT,'--branch',BRANCH,'--commit-hash',sha])
 assert.throws(()=>validateTarget(project,{...env,GITHUB_REF:'refs/heads/main'}))
 assert.throws(()=>validateTarget({...project,production_branch:BRANCH},env),/production_branch.*review\/ca-com0001-0030-store/)
 assert.throws(()=>validateTarget({...project,production_branch:'other\nfixture-only'},env),e=>e.message.includes('missing-or-unexpected')&&!e.message.includes('fixture-only'))
 assert.throws(()=>validateTarget({...project,name:'different'},env))
 assert.throws(()=>validateTarget(project,{...env,CLOUDFLARE_ACCOUNT_ID:'other'}))
 assert.throws(()=>validateTarget(project,{...env,CLOUDFLARE_API_TOKEN:''}))
})
test('only exact successful immutable preview evidence qualifies',()=>{
 const row={environment:'preview',url:'https://abcdef.domislink-store.pages.dev',deployment_trigger:{metadata:{branch:BRANCH,commit_hash:sha}},latest_stage:{status:'success'}}
 assert.equal(matchingPreview([row],sha),row)
 for(const bad of [{environment:'production'},{url:'https://evil.example'},{latest_stage:{status:'active'}}])
   assert.equal(matchingPreview([{...row,...bad}],sha),undefined)
 assert.equal(matchingPreview([row],'b'.repeat(40)),undefined)
})
test('existing project lookup stays in explicit account and sends only the scoped token',async()=>{
 assert.deepEqual(await existingProject(env,async(url,options)=>{
   assert.equal(url,'https://api.cloudflare.com/client/v4/accounts/'+ACCOUNT+'/pages/projects/'+PROJECT)
   assert.equal(options.headers.Authorization,'Bearer fixture-only')
   return Response.json({success:true,result:project})
 }),project)
 await assert.rejects(existingProject(env,async()=>new Response(null,{status:403})),/HTTP 403/)
})

test('hosted preview checks exact bundle, manifest, service worker and icon bytes',async t=>{
 const dir=await mkdtemp(join(tmpdir(),'store-hosted-fixture-'))
 t.after(()=>rm(dir,{recursive:true,force:true}))
 await mkdir(join(dir,'assets'));await mkdir(join(dir,'icons'))
 const artifacts={
  '/index.html':['<div id="root"></div><script type="module" src="/assets/main.js"></script><link rel="stylesheet" href="/assets/main.css">','text/html'],
  '/assets/main.js':['console.log("fixture")','application/javascript'],
  '/assets/main.css':['body{}','text/css'],
  '/manifest.webmanifest':['{}','application/manifest+json'],
  '/service-worker.js':['// fixture','application/javascript'],
  '/offline.html':['<h1>Offline fixture</h1>','text/html'],
  '/icons/icon-192.png':['fixture-icon','image/png']
 }
 for(const [name,[bytes]] of Object.entries(artifacts))await writeFile(join(dir,name),bytes)
 let corrupt=false,wrongOffline=false
 const fetcher=async url=>{
  const requested=new URL(url).pathname
  const path=requested==='/'?'/index.html':requested==='/offline'?'/offline.html':requested
  assert.ok(artifacts[path])
  const body=(corrupt&&path==='/assets/main.js')||(wrongOffline&&path==='/offline.html')?'wrong':await readFile(join(dir,path))
  return new Response(body,{headers:{'Content-Type':artifacts[path][1]}})
 }
 assert.equal((await verifyHostedPreview('https://fixture.domislink-store.pages.dev',dir,fetcher)).length,5)
 wrongOffline=true
 await assert.rejects(verifyHostedPreview('https://fixture.domislink-store.pages.dev',dir,fetcher),/offline collection differs/)
 wrongOffline=false;corrupt=true
 await assert.rejects(verifyHostedPreview('https://fixture.domislink-store.pages.dev',dir,fetcher),/differs from tested build/)
})
