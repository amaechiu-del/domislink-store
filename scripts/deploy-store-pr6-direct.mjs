import {spawnSync} from 'node:child_process'
import {readFile,readdir,realpath,writeFile} from 'node:fs/promises'
import {resolve,relative} from 'node:path'
import {pathToFileURL} from 'node:url'
import {createHash} from 'node:crypto'
import {verifyPreview} from './verify-pages-preview.mjs'
import {planDisabledCatalogPreview,gatewayRoutes} from './public-catalog-gateway-preview.mjs'

export const ACCOUNT='03713ca2567633c4ab85e5ab8ef47cde'
export const PROJECT='domislink-store'
export const SOURCE='4f6a56cbbccbccd8e00d87a94ff036ca538fb08e'
export const PREVIEW_BRANCH='review/webstore-hosted-preview-pr6-4f6a56c'
const REPO='amaechiu-del/domislink-store',CANONICAL_ID='89715a67-9bd7-4670-a6ff-bed0deb8de38'
const accountApi='https://api.cloudflare.com/client/v4/accounts/'+ACCOUNT
const endpoint=accountApi+'/pages/projects/'+PROJECT
export const WRAPPER_PARENT='21471ae0229c2a548c56ce35360e8c2a7c810692'
const WRAPPER_REF='refs/heads/review/store-hosted-gateway-readonly'
const sourceOnlyFiles=['.github/workflows/store-pr6-direct-rehearsal.yml','scripts/deploy-store-pr6-direct.mjs','scripts/deploy-store-pr6-direct.test.mjs'].sort()
const skippedRecords=new Map([
 ['33f8cf3b-7f43-48ad-b430-f47c338878a4',{commit:'a1cc6b7604772c2abb28affe9b49fe4083e6844a',origin:'https://33f8cf3b.domislink-store.pages.dev'}],
 ['fd2fbca4-0285-436d-a1b3-8d5af6c51fba',{commit:SOURCE,origin:'https://fd2fbca4.domislink-store.pages.dev'}]
])
const sleep=ms=>new Promise(r=>setTimeout(r,ms))
const digest=bytes=>createHash('sha256').update(bytes).digest('hex')
const get=(fetcher,url,headers={})=>fetcher(url,{method:'GET',headers,cache:'no-store',credentials:'omit',redirect:'error',signal:AbortSignal.timeout(15000)})
function guardedError(message,{retryable=false}={}){const e=Error(message);e.retryable=retryable;return e}

export function requireGuard(env,{parent,files,head,parents=1,clean=true,candidateHead,candidateClean=false}){
 if(env.GITHUB_REPOSITORY!==REPO||env.GITHUB_REF!==WRAPPER_REF||env.GITHUB_EVENT_NAME!=='push'||env.STORE_PREVIEW_UPLOAD_ENABLED!=='true'||
  env.CLOUDFLARE_ACCOUNT_ID!==ACCOUNT||!env.CLOUDFLARE_API_TOKEN||head!==env.GITHUB_SHA||!(/^[a-f0-9]{40}$/.test(head??''))||
  parent!==WRAPPER_PARENT||parents!==1||!clean||candidateHead!==SOURCE||!candidateClean||JSON.stringify([...files].sort())!==JSON.stringify(sourceOnlyFiles))throw Error('Exact approved preview source or event guard failed')
}
export function requireProject(project){
 if(project?.source?.config?.production_branch&&project.source.config.production_branch!=='main')throw Error('Existing project production source mismatch')
 if(project?.source?.config?.owner&&project.source.config.owner!=='amaechiu-del')throw Error('Existing project repository owner mismatch')
 if(project?.source?.config?.repo_name&&project.source.config.repo_name!=='domislink-store')throw Error('Existing project repository mismatch')
 if(!Array.isArray(project?.domains)||!project.domains.includes('webstore.domislink.com'))throw Error('Existing Webstore custom domain mapping missing')
 const plan=planDisabledCatalogPreview(project)
 if(plan.canonical_id!==CANONICAL_ID||plan.production.binding_present||!['absent','disabled'].includes(plan.production.gate)||plan.production.mode==='unverified')
  throw Error('Canonical production or unbound configuration changed')
 return plan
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
export function validatePriorSkipped(deployments){
 const rows=targetRows(deployments)
 if(rows.length<skippedRecords.size)throw Error('Exact prior skipped deployment evidence unavailable')
 for(const [id,wanted] of skippedRecords){
  const matches=rows.filter(r=>r.id===id)
  if(matches.length!==1||matches[0].deployment_trigger?.metadata?.commit_hash!==wanted.commit||matches[0].latest_stage?.status!=='idle'||
    matches[0].skip_reason!=='branch_config'||typeof matches[0].url!=='string'||matches[0].url.replace(/\/$/,'')!==wanted.origin)
   throw Error('Existing skipped deployment evidence changed')
 }
 const additions=rows.filter(row=>!skippedRecords.has(row.id))
 if(additions.length===0)return null
 if(additions.length===1){
  const existing=findExactPreview(additions)
  if(existing)return existing
 }
 throw Error('Existing non-skipped or different preview deployment; no upload')
}
export function findExactPreview(deployments){
 if(!Array.isArray(deployments))throw Error('Existing Pages deployment inventory unavailable')
 const matches=deployments.filter(row=>row?.environment==='preview'&&row.deployment_trigger?.metadata?.branch===PREVIEW_BRANCH&&row.deployment_trigger?.metadata?.commit_hash===SOURCE&&row.latest_stage?.status==='success')
 if(!matches.length)return null
 const rows=matches.filter(row=>typeof row.id==='string'&&/^[a-f0-9-]{36}$/.test(row.id)&&typeof row.url==='string'&&/^https:\/\/[a-f0-9]{8}\.domislink-store\.pages\.dev\/?$/.test(row.url))
 if(rows.length!==matches.length||rows.length!==1)throw Error('Ambiguous or invalid immutable preview identity')
 return rows[0]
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
 return {anonymous_status:503,invalid_scope_status:400,gateway:'disabled_unbound_verified'}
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
export async function verifyAssets(origin,manifest,fetcher=fetch){
 if(!/^https:\/\/[a-f0-9]{8}\.domislink-store\.pages\.dev$/.test(origin))throw Error('Unexpected immutable preview hostname')
 if(Object.keys(manifest).length!==9)throw Error('Exact local asset manifest required')
 for(const [path,hash] of Object.entries(manifest)){
  const route=path==='index.html'?'':path==='offline.html'?'offline':path
  const response=await get(fetcher,origin+'/'+route)
  expectStatus(response,path,200)
  if(!new RegExp(expectedMime(path),'i').test(response.headers.get('Content-Type')??''))throw Error('Hosted asset MIME mismatch: '+path)
  if(digest(Buffer.from(await response.arrayBuffer()))!==hash)throw Error('Hosted asset hash mismatch: '+path)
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
 console.log(JSON.stringify({existing_project:PROJECT,canonical_id:plan.canonical_id,configuration:{preview:plan.preview,production:plan.production},exact_prior_skip_records_required:true}))
 // Never change project settings or bind an API. Do not submit a duplicate on a rerun.
 const prior=await apiRead(fetch,'/deployments?per_page=25',env.CLOUDFLARE_API_TOKEN)
 const existing=validatePriorSkipped(prior)
 if(!existing){
 await writeFile(resolve(dist,'_routes.json'),JSON.stringify(gatewayRoutes)+'\n',{flag:'wx'})
 const deploy=spawnSync('npx',['--offline','--yes','wrangler@4.170.0','pages','deploy',dist,'--project-name',PROJECT,'--branch',PREVIEW_BRANCH,'--commit-hash',SOURCE],{cwd:root,env,stdio:'inherit'})
 if(deploy.status!==0)throw Error('Guarded preview upload failed')
 }
 const found=existing??await retry(async()=>{
  const latest=await apiRead(fetch,'/deployments?per_page=25',env.CLOUDFLARE_API_TOKEN)
  const additions=targetRows(latest).filter(row=>!skippedRecords.has(row.id))
  if(additions.length>1||additions.some(row=>row.deployment_trigger?.metadata?.commit_hash!==SOURCE))throw Error('Existing preview identity changed after upload')
  const preview=findExactPreview(additions)
  if(!preview)throw guardedError('Exact immutable preview not visible',{retryable:true})
  return preview
 },{tries:6})
 const origin=new URL(found.url).origin
 const verified=await retry(()=>verifyAssets(origin,manifest),{tries:4})
 const gateway=await retry(()=>verifyDisabledGateway(origin),{tries:4})
 const finalInventory=await apiRead(fetch,'/deployments?per_page=25',env.CLOUDFLARE_API_TOKEN)
 if(validatePriorSkipped(finalInventory)?.id!==found.id)throw Error('Exact preview inventory changed during verification')
 const unchanged=requireProject(await apiRead(fetch,'',env.CLOUDFLARE_API_TOKEN))
 if(JSON.stringify({preview:unchanged.preview,production:unchanged.production})!==JSON.stringify({preview:plan.preview,production:plan.production}))throw Error('Pages configuration changed during preview verification')
 console.log(JSON.stringify({preview:origin,deployment_id:found.id,source_commit:SOURCE,preview_branch:PREVIEW_BRANCH,files_verified:verified,sha256:manifest,...gateway,canonical_unchanged:true,binding_flags_unchanged_verified:true,binding_changes_performed:false,checkout_enabled:false,release_accepted:false,preview_upload_performed:!existing}))
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
 main().catch(error=>{
  // Avoid echoing arbitrary network/credential errors.
  const message=typeof error?.message==='string'&&/^(Exact |Existing |Canonical |Unexpected |Unable |Guarded |Hosted |Gateway |Pages |Ambiguous )/.test(error.message)?error.message:'Guarded preview verification failed'
  console.error(message);process.exitCode=1
 })
}
