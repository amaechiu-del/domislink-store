import {spawnSync} from 'node:child_process'
import {readFile,readdir,realpath,writeFile} from 'node:fs/promises'
import {resolve,relative} from 'node:path'
import {pathToFileURL} from 'node:url'
import {createHash} from 'node:crypto'
import {verifyPreview} from '../candidate/scripts/verify-pages-preview.mjs'
import {planDisabledCatalogPreview,planDisabledAccountPreview,gatewayRoutes} from '../candidate/scripts/public-catalog-gateway-preview.mjs'

export const ACCOUNT='03713ca2567633c4ab85e5ab8ef47cde'
export const PROJECT='domislink-store'
export const SOURCE='6d9e7455eb0eda0c7ec673acc512f2b7934d1334'
export const PREVIEW_BRANCH='review/webstore-commercial-preview-6d9e745'
const REPO='amaechiu-del/domislink-store',CANONICAL_ID='54fac079-f220-4ae8-a4c7-9fe9fe8c1530'
const accountApi='https://api.cloudflare.com/client/v4/accounts/'+ACCOUNT
const endpoint=accountApi+'/pages/projects/'+PROJECT
export const WRAPPER_PARENT='176c377c33d1afeaeaf4ba540fa3ba2d4445b812'
const WRAPPER_REF='refs/heads/review/store-hosted-gateway-readonly'
const sourceOnlyFiles=['.github/workflows/store-batch2-preview-20270102.yml','scripts/deploy-store-batch2-preview.mjs','scripts/deploy-store-batch2-preview.test.mjs'].sort()
const sleep=ms=>new Promise(r=>setTimeout(r,ms))
const digest=bytes=>createHash('sha256').update(bytes).digest('hex')
const get=(fetcher,url,headers={})=>fetcher(url,{method:'GET',headers,cache:'no-store',credentials:'omit',redirect:'error',signal:AbortSignal.timeout(15000)})
function guardedError(message,{retryable=false}={}){const e=Error(message);e.retryable=retryable;return e}

export function requireGuard(env,{parent,files,head,parents=1,clean=true,candidateHead,candidateClean=false}){
 if(env.GITHUB_REPOSITORY!==REPO||env.GITHUB_REF!==WRAPPER_REF||env.GITHUB_EVENT_NAME!=='push'||env.STORE_PREVIEW_UPLOAD_ENABLED!=='true'||env.GITHUB_RUN_ATTEMPT!=='1'||env.EVENT_BEFORE!==WRAPPER_PARENT||!env.GH_READ_TOKEN||
  env.CLOUDFLARE_ACCOUNT_ID!==ACCOUNT||!env.CLOUDFLARE_API_TOKEN||head!==env.GITHUB_SHA||!(/^[a-f0-9]{40}$/.test(head??''))||
  parent!==WRAPPER_PARENT||parents!==1||!clean||candidateHead!==SOURCE||!candidateClean||JSON.stringify([...files].sort())!==JSON.stringify(sourceOnlyFiles))throw Error('Exact approved preview source or event guard failed')
}
export function requireProject(project){
 const cfg=project?.source?.config
 if(project?.source?.type!=='github'||cfg?.production_branch!=='main'||cfg.owner!=='amaechiu-del'||cfg.repo_name!==PROJECT||cfg.production_deployments_enabled!==false||cfg.preview_deployment_setting!=='custom'||!project.domains?.includes('webstore.domislink.com'))throw Error('Existing project production source mismatch')
 const catalog=planDisabledCatalogPreview(project),account=planDisabledAccountPreview(project)
 if(catalog.canonical_id!==CANONICAL_ID||account.canonical_id!==CANONICAL_ID||[catalog.preview,catalog.production,account.preview,account.production].some(c=>c.binding_present||c.gate!=='absent'||c.mode!=='absent'))throw Error('Canonical production or unbound configuration changed')
 const fingerprint=digest(JSON.stringify(stable({deployment_configs:project.deployment_configs,source:project.source,domains:project.domains,preview_script_name:project.preview_script_name,production_script_name:project.production_script_name})))
 return {canonical_id:CANONICAL_ID,catalog:{preview:catalog.preview,production:catalog.production},account:{preview:account.preview,production:account.production},fingerprint}
}
function stable(v){return v&&typeof v==='object'?(Array.isArray(v)?v.map(stable):Object.fromEntries(Object.keys(v).sort().map(k=>[k,stable(v[k])]))):v}
async function verifyMain(env,fetcher=fetch){
 const r=await get(fetcher,'https://api.github.com/repos/'+REPO+'/git/ref/heads/main',{Authorization:'Bearer '+env.GH_READ_TOKEN,Accept:'application/vnd.github+json'})
 if(!r.ok||(await r.json())?.object?.sha!=='16cf8e791c3c4510b9a416e1c3612630dd9ca4ae')throw Error('Existing GitHub main no longer exact')
}
async function apiRead(fetcher,path,token){
 const r=await get(fetcher,endpoint+path,{Authorization:'Bearer '+token,Accept:'application/json'})
 if(!r.ok)throw Error('Existing Pages API read failed: HTTP '+r.status)
 const data=await r.json()
 if(data?.success!==true)throw Error('Existing Pages API read failed')
 return data.result
}
function targetRows(deployments){
 if(!Array.isArray(deployments))throw Error('Existing Pages deployment inventory unavailable')
 return deployments.filter(row=>row?.environment==='preview'&&row.deployment_trigger?.metadata?.branch===PREVIEW_BRANCH)
}
export function validateEmptyTarget(deployments){
 if(targetRows(deployments).length!==0)throw Error('Existing target preview deployment; no duplicate upload')
}
export function findExactPreview(deployments){
 if(!Array.isArray(deployments))throw Error('Existing Pages deployment inventory unavailable')
 const matches=deployments.filter(row=>row?.environment==='preview'&&row.deployment_trigger?.metadata?.branch===PREVIEW_BRANCH&&row.deployment_trigger?.metadata?.commit_hash===SOURCE&&row.latest_stage?.status==='success'&&!row.skip_reason&&row.uses_functions===true)
 if(!matches.length)return null
 const rows=matches.filter(row=>typeof row.id==='string'&&/^[a-f0-9-]{36}$/.test(row.id)&&typeof row.url==='string'&&/^https:\/\/[a-f0-9]{8}\.domislink-store\.pages\.dev\/?$/.test(row.url))
 if(rows.length!==matches.length||rows.length!==1)throw Error('Ambiguous or invalid immutable preview identity')
 return rows[0]
}
async function inventory(fetcher,token){
 const rows=[]
 for(let page=1;page<=20;page++){
  const r=await get(fetcher,endpoint+'/deployments?env=preview&per_page=25&page='+page,{Authorization:'Bearer '+token,Accept:'application/json'})
  if(!r.ok)throw Error('Existing Pages deployment inventory read failed')
  const d=await r.json()
  if(d?.success!==true||!Array.isArray(d.result))throw Error('Existing Pages deployment inventory malformed')
  rows.push(...d.result)
  const pages=d.result_info?.total_pages
  if(Number.isSafeInteger(pages)){if(page>=pages)return rows}
  else if(d.result.length<25)return rows
 }
 throw Error('Existing Pages deployment inventory exceeds inspection limit')
}
async function retry(fn,{tries,wait=3000,sleeper=sleep}){
 for(let i=0;i<tries;i++){
  try{return await fn()}catch(error){if(error?.retryable!==true||i===tries-1)throw error;await sleeper(wait)}
 }
 throw Error('Bounded verification exhausted')
}
function expectStatus(response,path,expected){
 if(response.status!==expected)throw guardedError('Hosted check '+path+' returned HTTP '+response.status,{retryable:[404,500,502,504].includes(response.status)||(expected!==200&&response.status===200)})
}
async function jsonError(response){
 const length=response.headers.get('Content-Length')
 if(length!==null&&(!/^\d+$/.test(length)||Number(length)>16384))throw Error('Gateway error body too large')
 if(!response.body)throw Error('Gateway error body missing')
 const reader=response.body.getReader(),decoder=new TextDecoder('utf-8',{fatal:true})
 let bytes=0,raw=''
 try{for(;;){const {done,value}=await reader.read();if(done){raw+=decoder.decode();return JSON.parse(raw)?.error}bytes+=value.length;if(bytes>16384){await reader.cancel();throw Error('Gateway error body too large')}raw+=decoder.decode(value,{stream:true})}}
 finally{reader.releaseLock()}
}
export async function verifyDisabledGateway(origin,fetcher=fetch){
 if(!/^https:\/\/[a-f0-9]{8}\.domislink-store\.pages\.dev$/.test(origin))throw Error('Unexpected immutable preview hostname')
 for(const [query,status,error] of [['country=US',503,'published_catalog_unavailable'],['country=US&country=GB',400,'invalid_catalog_query']]){
  const path='/v1/store/public-catalog?'+query,response=await get(fetcher,origin+path,{Accept:'application/json'})
  expectStatus(response,'disabled gateway',status)
  if(!/^application\/json(?:\s*;|$)/i.test(response.headers.get('Content-Type')??'')||response.headers.get('Cache-Control')!=='no-store')
   throw guardedError('Hosted disabled gateway response MIME/cache contract mismatch')
  if(await jsonError(response)!==error)throw Error('Hosted disabled gateway error enum mismatch')
 }
 const accountChecks=[]
 for(const path of ['/v1/store/account-readiness?client_id=fixture-only','/v1/store/session','/v1/store/enrollment']){
  const r=await get(fetcher,origin+path,{Accept:'application/json'})
  expectStatus(r,'disabled account gateway',503)
  if(!/^application\/json(?:\s*;|$)/i.test(r.headers.get('Content-Type')??'')||r.headers.get('Cache-Control')!=='private, no-store'||await jsonError(r)!=='store_account_unavailable')throw Error('Hosted identity gateway did not fail closed')
  accountChecks.push({path,status:503,no_store:true,error:'store_account_unavailable'})
 }
 const invalid=await get(fetcher,origin+'/v1/store/account-readiness?client_id=fixture-only&client_id=other',{Accept:'application/json'})
 expectStatus(invalid,'invalid account query',400)
 if(!/^application\/json(?:\s*;|$)/i.test(invalid.headers.get('Content-Type')??'')||invalid.headers.get('Cache-Control')!=='private, no-store'||await jsonError(invalid)!=='invalid_account_query')throw Error('Hosted account scope rejection mismatch')
 return {anonymous_status:503,invalid_scope_status:400,gateway:'disabled_unbound_verified',account_checks:accountChecks,invalid_account_scope_status:400}
}
const expectedMime=path=>path.endsWith('.html')?'text/html':path.endsWith('.js')?'javascript|ecmascript':path.endsWith('.css')?'text/css':path.endsWith('.png')?'image/png':'json'
export async function assetManifest(dist){
 if(await realpath(dist)!==dist)throw Error('Unexpected artifact root')
 const verified=await verifyPreview(dist)
 const paths=new Set(['index.html','offline.html','manifest.webmanifest','service-worker.js','icons/icon-192.png','icons/icon-512.png','icons/maskable-512.png',
  ...verified.assets.map(p=>p.replace(/^\//,'').split(/[?#]/,1)[0])])
 const entries=await readdir(dist,{recursive:true,withFileTypes:true})
 if(paths.size!==9||entries.some(e=>e.isSymbolicLink()))throw Error('Unexpected artifact inventory')
 const files=entries.filter(e=>e.isFile()).map(e=>relative(dist,resolve(e.parentPath,e.name)).replaceAll('\\','/'))
 if(files.length!==paths.size||files.some(p=>!paths.has(p)))throw Error('Unexpected artifact inventory')
 return Object.fromEntries(await Promise.all([...paths].sort().map(async p=>[p,digest(await readFile(resolve(dist,p)))])))
}
async function boundedBytes(response){
 const length=response.headers.get('Content-Length'),max=2*1024*1024
 if(length!==null&&(!/^\d+$/.test(length)||Number(length)>max))throw Error('Hosted asset exceeds bounded size')
 const reader=response.body?.getReader();if(!reader)throw Error('Hosted asset body unavailable')
 let size=0;const chunks=[]
 try{for(;;){const {done,value}=await reader.read();if(done)return Buffer.concat(chunks);size+=value.byteLength;if(size>max){await reader.cancel();throw Error('Hosted asset exceeds bounded size')}chunks.push(Buffer.from(value))}}
 finally{reader.releaseLock()}
}
export async function verifyAssets(origin,manifest,fetcher=fetch){
 if(!/^https:\/\/[a-f0-9]{8}\.domislink-store\.pages\.dev$/.test(origin))throw Error('Unexpected immutable preview hostname')
 if(Object.keys(manifest).length!==9)throw Error('Exact local asset manifest required')
 for(const [path,hash] of Object.entries(manifest)){
  const route=path==='index.html'?'':path==='offline.html'?'offline':path
  const response=await get(fetcher,origin+'/'+route)
  expectStatus(response,path,200)
  if(!new RegExp(expectedMime(path),'i').test(response.headers.get('Content-Type')??''))throw Error('Hosted asset MIME mismatch: '+path)
  if(digest(await boundedBytes(response))!==hash)throw Error('Hosted asset hash mismatch: '+path)
 }
 return 9
}
function cmd(args,cwd=process.cwd()){
 const r=spawnSync('git',args,{cwd,encoding:'utf8',stdio:['ignore','pipe','ignore']})
 if(r.status!==0)throw Error('Unable to verify exact Git source')
 return r.stdout.trim()
}
async function main(){
 const env=process.env,head=cmd(['rev-parse','HEAD']),ancestry=cmd(['rev-list','--parents','-n','1','HEAD']).split(' '),files=cmd(['diff','--name-only',WRAPPER_PARENT,'HEAD']).split('\n').filter(Boolean)
 const root=resolve(process.argv[2]??'candidate'),dist=resolve(root,'apps/web/dist')
 requireGuard(env,{parent:ancestry[1],parents:ancestry.length-1,files,head,clean:cmd(['status','--porcelain','--untracked-files=no'])==='',candidateHead:cmd(['rev-parse','HEAD'],root),candidateClean:cmd(['status','--porcelain','--untracked-files=no'],root)==='' })
 const manifest=await assetManifest(dist)
 const plan=requireProject(await apiRead(fetch,'',env.CLOUDFLARE_API_TOKEN))
 await verifyMain(env)
 // A new preview-only branch must have no deployment of any status before upload.
 validateEmptyTarget(await inventory(fetch,env.CLOUDFLARE_API_TOKEN))
 if(JSON.stringify(gatewayRoutes)!==JSON.stringify({version:1,include:['/v1/store/public-catalog','/v1/store/account-readiness','/v1/store/session','/v1/store/enrollment'],exclude:[]}))throw Error('Unexpected exact four-route manifest')
 const again=requireProject(await apiRead(fetch,'',env.CLOUDFLARE_API_TOKEN))
 if(again.fingerprint!==plan.fingerprint)throw Error('Existing Pages settings changed before preview')
 await verifyMain(env)
 console.log(JSON.stringify({existing_project:PROJECT,canonical_id:plan.canonical_id,configuration:{catalog:plan.catalog,account:plan.account},source_commit:SOURCE,preview_branch:PREVIEW_BRANCH,new_preview_only:true}))
 await writeFile(resolve(dist,'_routes.json'),JSON.stringify(gatewayRoutes)+'\n',{flag:'wx'})
 const deployEnv={...env};delete deployEnv.GH_READ_TOKEN
 const deploy=spawnSync('npx',['--offline','--yes','wrangler@4.170.0','pages','deploy',dist,'--project-name',PROJECT,'--branch',PREVIEW_BRANCH,'--commit-hash',SOURCE],{cwd:root,env:deployEnv,stdio:'inherit'})
 if(deploy.status!==0)throw Error('Guarded preview upload failed; do not retry')
 const found=await retry(async()=>{
  const additions=targetRows(await inventory(fetch,env.CLOUDFLARE_API_TOKEN))
  if(additions.length!==1||additions[0].deployment_trigger?.metadata?.commit_hash!==SOURCE)throw guardedError('Exact immutable preview not visible or competing deployment',{retryable:additions.length===0})
  const preview=findExactPreview(additions)
  if(!preview)throw guardedError('Exact immutable preview not ready',{retryable:true})
  return preview
 },{tries:6,wait:5000})
 const origin=new URL(found.url).origin
 console.log(JSON.stringify({preview_uploaded:true,deployment_id:found.id,immutable:origin,source_commit:SOURCE,verification_pending:true}))
 await sleep(45000)
 const verified=await retry(()=>verifyAssets(origin,manifest),{tries:2,wait:15000})
 const gateway=await retry(()=>verifyDisabledGateway(origin),{tries:2,wait:15000})
 const finalInventory=targetRows(await inventory(fetch,env.CLOUDFLARE_API_TOKEN))
 if(finalInventory.length!==1||findExactPreview(finalInventory)?.id!==found.id)throw Error('Exact preview inventory changed')
 const unchanged=requireProject(await apiRead(fetch,'',env.CLOUDFLARE_API_TOKEN))
 if(unchanged.fingerprint!==plan.fingerprint)throw Error('Pages configuration changed during preview verification')
 await verifyMain(env)
 console.log(JSON.stringify({preview:origin,deployment_id:found.id,source_commit:SOURCE,preview_branch:PREVIEW_BRANCH,files_verified:verified,sha256:manifest,...gateway,canonical_unchanged:true,canonical_id:CANONICAL_ID,binding_flags_unchanged_verified:true,binding_changes_performed:false,checkout_enabled:false,release_accepted:false,preview_upload_performed:true}))
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
 main().catch(error=>{
  // Avoid echoing arbitrary network/credential errors.
  const message=typeof error?.message==='string'&&/^(Exact |Existing |Canonical |Unexpected |Unable |Guarded |Hosted |Gateway |Pages |Ambiguous )/.test(error.message)?error.message:'Guarded preview verification failed'
  console.error(message);process.exitCode=1
 })
}
