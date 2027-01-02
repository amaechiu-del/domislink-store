import {spawnSync} from 'node:child_process'
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import {readFile,readdir,realpath} from 'node:fs/promises'
import {createHash} from 'node:crypto'
import {planDisabledCatalogPreview} from './public-catalog-gateway-preview.mjs'

export const ACCOUNT='03713ca2567633c4ab85e5ab8ef47cde',PROJECT='domislink-store'
export const OLD_SHA='ed7cd4fab88f6c61ac0829af8bfd4a76f1238fdf',SOURCE='4f6a56cbbccbccd8e00d87a94ff036ca538fb08e'
export const OLD_ID='89715a67-9bd7-4670-a6ff-bed0deb8de38',PREVIEW_ID='68755a3d-ec68-4028-a375-f75aa3d9aa71'
const OLD_ORIGIN='https://89715a67.domislink-store.pages.dev',PREVIEW_ORIGIN='https://68755a3d.domislink-store.pages.dev'
const PROJECT_ORIGIN='https://domislink-store.pages.dev',CANONICAL='https://webstore.domislink.com'
const PREVIEW_BRANCH='review/webstore-hosted-preview-pr6-4f6a56c'
const endpoint='https://api.cloudflare.com/client/v4/accounts/'+ACCOUNT+'/pages/projects/'+PROJECT
const get=(fetcher,url,headers={})=>fetcher(url,{method:'GET',headers,cache:'no-store',credentials:'omit',redirect:'error',signal:AbortSignal.timeout(15000)})
const sha256=bytes=>createHash('sha256').update(bytes).digest('hex')
const safeBool=v=>typeof v==='boolean'?v:null
function guard(env){
 if(env.GITHUB_REPOSITORY!=='amaechiu-del/domislink-store'||env.GITHUB_REF!=='refs/heads/review/store-hosted-gateway-readonly'||
   env.CLOUDFLARE_ACCOUNT_ID!==ACCOUNT||!env.CLOUDFLARE_API_TOKEN)throw Error('Exact production read-only preflight target unavailable')
}
async function api(fetcher,path,token){
 const r=await get(fetcher,endpoint+path,{Authorization:'Bearer '+token,Accept:'application/json'})
 if(!r.ok)throw Error('Existing Pages metadata read failed: HTTP '+r.status)
 const data=await r.json()
 if(data?.success!==true)throw Error('Existing Pages metadata read failed')
 return data.result
}
export function readProject(project){
 const plan=planDisabledCatalogPreview(project),s=project?.source?.config
 if(plan.canonical_id!==OLD_ID||!Array.isArray(project.domains)||!project.domains.includes('webstore.domislink.com')||project.production_branch!=='main'||
   !s||project.source?.type!=='github'||s.owner!=='amaechiu-del'||s.repo_name!=='domislink-store'||s.production_branch!=='main')
  throw Error('Existing production target differs from verified baseline')
 const productionDeploymentEnabled=safeBool(s.production_deployments_enabled),deploymentsEnabled=safeBool(s.deployments_enabled)
 const automaticProduction=productionDeploymentEnabled===false?'disabled':productionDeploymentEnabled===true?(deploymentsEnabled===false?'unverified':'enabled'):deploymentsEnabled===false?'disabled':'unverified'
 const safeGate=!plan.preview.binding_present&&!plan.production.binding_present&&['absent','disabled'].includes(plan.preview.gate)&&['absent','disabled'].includes(plan.production.gate)&&plan.production.mode!=='unverified'
 return {project:PROJECT,canonical_domain_listed:true,canonical_id:plan.canonical_id,production_branch:'main',source_repository:'amaechiu-del/domislink-store',
  automatic_production:automaticProduction,production_deployments_enabled:productionDeploymentEnabled,deployments_enabled:deploymentsEnabled,
  preview_deployment_setting:['all','none','custom'].includes(s.preview_deployment_setting)?s.preview_deployment_setting:'unverified',
  configuration:{preview:plan.preview,production:plan.production},safe_disabled_configuration:safeGate}
}
export function matchDeployment(row,kind){
 const old=kind==='old'
 const expected={id:old?OLD_ID:PREVIEW_ID,environment:old?'production':'preview',branch:old?'main':PREVIEW_BRANCH,sha:old?OLD_SHA:SOURCE,origin:old?OLD_ORIGIN:PREVIEW_ORIGIN}
 if(row?.id!==expected.id||row.environment!==expected.environment||row.deployment_trigger?.metadata?.branch!==expected.branch||
   row.deployment_trigger?.metadata?.commit_hash!==expected.sha||row.latest_stage?.status!=='success'||row.skip_reason||
   typeof row.url!=='string'||row.url.replace(/\/$/,'')!==expected.origin)throw Error('Exact successful '+kind+' deployment metadata mismatch')
 return {id:row.id,environment:row.environment,branch:expected.branch,commit:expected.sha,origin:expected.origin,status:'success',created_on:row.created_on,functions:row.uses_functions===true}
}
export function checkProductionConflicts(rows,old){
 if(!Array.isArray(rows)||!rows.some(row=>row.id===OLD_ID)||!Number.isFinite(Date.parse(old.created_on)))throw Error('Production deployment history incomplete')
 const newer=rows.filter(row=>row.environment==='production'&&row.id!==OLD_ID&&Number.isFinite(Date.parse(row.created_on))&&Date.parse(row.created_on)>=Date.parse(old.created_on))
 const conflict=newer.some(row=>row.latest_stage?.status!=='idle'||!['production_deployments_disabled','commit_message','path_config','branch_config'].includes(row.skip_reason))
 const uncertain=rows.some(row=>row.environment==='production'&&row.id!==OLD_ID&&!Number.isFinite(Date.parse(row.created_on)))
 return {conflicting_newer_production:conflict||uncertain,known_newer_skipped:newer.filter(row=>row.latest_stage?.status==='idle'&&['production_deployments_disabled','commit_message','path_config','branch_config'].includes(row.skip_reason)).length}
}
async function assetManifest(dist){
 if(await realpath(dist)!==dist)throw Error('Unexpected artifact root')
 const entries=await readdir(dist,{recursive:true,withFileTypes:true})
 if(entries.some(e=>e.isSymbolicLink()))throw Error('Unexpected artifact symlink')
 const files=entries.filter(e=>e.isFile()).map(e=>resolve(e.parentPath,e.name).slice(dist.length+1)).sort()
 const fixed=['index.html','offline.html','manifest.webmanifest','service-worker.js','icons/icon-192.png','icons/icon-512.png','icons/maskable-512.png']
 if(files.length!==9||fixed.some(p=>!files.includes(p))||files.filter(p=>/^assets\/[\w.-]+\.js$/.test(p)).length!==1||files.filter(p=>/^assets\/[\w.-]+\.css$/.test(p)).length!==1)throw Error('Unexpected artifact inventory')
 return Object.fromEntries(await Promise.all(files.map(async p=>[p,sha256(await readFile(resolve(dist,p)))])))
}
export async function verifyAssets(origin,manifest,fetcher=fetch){
 if(![OLD_ORIGIN,PREVIEW_ORIGIN,PROJECT_ORIGIN,CANONICAL].includes(origin))throw Error('Unexpected verification origin')
 let count=0,first_failure=null
 // A denial stops additional route probes to this origin.
 for(const [path,hash] of Object.entries(manifest)){
  const route=path==='index.html'?'':path==='offline.html'?'offline':path
  try{
   const r=await get(fetcher,origin+'/'+route)
   const expected=path.endsWith('.html')?'text/html':path.endsWith('.js')?'javascript|ecmascript':path.endsWith('.css')?'text/css':path.endsWith('.png')?'image/png':'json'
   const mime_matches=new RegExp(expected,'i').test(r.headers.get('Content-Type')??'')
   if(!r.ok||!mime_matches){await r.body?.cancel();first_failure={path,http:r.status,mime_matches,hash_matches:false};break}
   const hash_matches=sha256(Buffer.from(await r.arrayBuffer()))===hash
   if(!hash_matches){first_failure={path,http:r.status,mime_matches,hash_matches};break}
   count++
  }catch{first_failure={path,http:null,mime_matches:false,hash_matches:false};break}
 }
 return {files_verified:count,first_failure}
}
async function verifyPreviewGateway(fetcher){
 const results=[]
 for(const [query,status,error] of [['country=US',503,'published_catalog_unavailable'],['country=US&country=GB',400,'invalid_catalog_query']]){
  const r=await get(fetcher,PREVIEW_ORIGIN+'/v1/store/public-catalog?'+query,{Accept:'application/json'})
  const mime_json=/^application\/json(?:\s*;|$)/i.test(r.headers.get('Content-Type')??''),exact_no_store=r.headers.get('Cache-Control')==='no-store'
  let error_matches=false
  if(r.status===status&&mime_json){const reader=r.body?.getReader(),decoder=new TextDecoder('utf-8',{fatal:true});if(reader){let raw='',bytes=0;try{for(;;){const {done,value}=await reader.read();if(done){raw+=decoder.decode();error_matches=JSON.parse(raw)?.error===error;break}bytes+=value.length;if(bytes>16384){await reader.cancel();break}raw+=decoder.decode(value,{stream:true})}}catch{}finally{reader.releaseLock()}}}
  else await r.body?.cancel()
  results.push({http:r.status,expected_http:status,mime_json,exact_no_store,error_matches})
  if(r.status===401||r.status===403||r.status===429)break
 }
 return {checks:results,passed:results.length===2&&results.every(x=>x.http===x.expected_http&&x.mime_json&&x.exact_no_store&&x.error_matches)}
}
function exactRepo(path,expected){
 const r=spawnSync('git',['-C',path,'rev-parse','HEAD'],{encoding:'utf8',stdio:['ignore','pipe','ignore']})
 if(r.status!==0||r.stdout.trim()!==expected)throw Error('Exact repository checkout mismatch')
}
async function main(){
 guard(process.env)
 const baseline=resolve('baseline'),candidate=resolve('candidate')
 exactRepo(baseline,OLD_SHA);exactRepo(candidate,SOURCE)
 const [baselineAssets,expectedAssets]=await Promise.all([assetManifest(resolve(baseline,'apps/web/dist')),assetManifest(resolve(candidate,'apps/web/dist'))])
 const token=process.env.CLOUDFLARE_API_TOKEN
 const project=readProject(await api(fetch,'',token))
 const old=matchDeployment(await api(fetch,'/deployments/'+OLD_ID,token),'old')
 const preview=matchDeployment(await api(fetch,'/deployments/'+PREVIEW_ID,token),'preview')
 const conflicts=checkProductionConflicts(await api(fetch,'/deployments?env=production&per_page=25',token),old)
 const [previewAssets,priorAssets,projectAssets,canonicalAssets]=await Promise.all([
  verifyAssets(PREVIEW_ORIGIN,expectedAssets),verifyAssets(OLD_ORIGIN,baselineAssets),
  verifyAssets(PROJECT_ORIGIN,baselineAssets),verifyAssets(CANONICAL,baselineAssets)])
 const gateway=previewAssets.files_verified===9?await verifyPreviewGateway(fetch):{passed:false,checks:[]}
 const after=readProject(await api(fetch,'',token))
 if(JSON.stringify(after)!==JSON.stringify(project))throw Error('Production configuration changed during read-only preflight')
 const ready=project.automatic_production==='disabled'&&project.safe_disabled_configuration&&!conflicts.conflicting_newer_production&&preview.functions&&previewAssets.files_verified===9&&gateway.passed&&priorAssets.files_verified===9&&projectAssets.files_verified===9&&canonicalAssets.files_verified===9
 console.log(JSON.stringify({project,rollback_anchor:old,exact_preview:preview,conflicts,assets:{preview:previewAssets,prior_immutable:priorAssets,project_alias:projectAssets,canonical_custom_domain:canonicalAssets},gateway,baseline_sha256:baselineAssets,preview_sha256:expectedAssets,
    canonical_unchanged:true,production_release_ready:ready,production_release_performed:false,scope:'read_only_production_preflight'}))
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href)main().catch(()=>{console.error('Exact read-only production preflight unavailable; no production actions performed');process.exitCode=1})
