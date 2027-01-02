import {spawnSync} from 'node:child_process'
import {readFile,readdir,realpath} from 'node:fs/promises'
import {resolve,relative} from 'node:path'
import {pathToFileURL} from 'node:url'
import {createHash} from 'node:crypto'
import {planDisabledCatalogPreview} from './public-catalog-gateway-preview.mjs'

const ACCOUNT='03713ca2567633c4ab85e5ab8ef47cde',PROJECT='domislink-store',REPO='amaechiu-del/domislink-store'
const DIAGNOSTIC_REF='refs/heads/review/store-hosted-gateway-readonly'
const BRANCH='review/webstore-hosted-preview-pr6-4f6a56c'
const SOURCE='4f6a56cbbccbccd8e00d87a94ff036ca538fb08e',WRAPPER='a1cc6b7604772c2abb28affe9b49fe4083e6844a'
const PROD='89715a67-9bd7-4670-a6ff-bed0deb8de38'
const accountApi='https://api.cloudflare.com/client/v4/accounts/'+ACCOUNT
const endpoint=accountApi+'/pages/projects/'+PROJECT
const isName=v=>typeof v==='string'&&/^[a-z0-9][a-z0-9_-]{0,127}$/.test(v)
const storeName=v=>isName(v)&&/(?:^|[-_])(?:store|webstore)(?:[-_]|$)/.test(v)
const immutable=v=>typeof v==='string'&&/^https:\/\/[a-f0-9]{8}\.domislink-store\.pages\.dev\/?$/.test(v)?new URL(v).origin:null
const digest=bytes=>createHash('sha256').update(bytes).digest('hex')
const get=(fetcher,url,headers={})=>fetcher(url,{method:'GET',headers,credentials:'omit',cache:'no-store',redirect:'error',signal:AbortSignal.timeout(15000)})
function guard(env){
 if(env.GITHUB_REPOSITORY!==REPO||env.GITHUB_REF!==DIAGNOSTIC_REF||env.CLOUDFLARE_ACCOUNT_ID!==ACCOUNT||!env.CLOUDFLARE_API_TOKEN)
  throw Error('Exact read-only inspection target or existing credential unavailable')
}
async function api(fetcher,url,token){
 if(!url.startsWith(accountApi+'/'))throw Error('Unexpected private API target')
 const response=await get(fetcher,url,{Authorization:'Bearer '+token,Accept:'application/json'})
 if(!response.ok){await response.body?.cancel();return {http:response.status,result:null}}
 const data=await response.json()
 return {http:response.status,result:data?.success===true?data.result:null}
}
function checkedProject(project){
 const plan=planDisabledCatalogPreview(project)
 if(plan.canonical_id!==PROD||project.source?.config?.production_branch&&project.source.config.production_branch!=='main'||
  project.source?.config?.owner&&project.source.config.owner!=='amaechiu-del'||project.source?.config?.repo_name&&project.source.config.repo_name!==REPO.split('/')[1])
  throw Error('Canonical target no longer matches prior evidence')
 return plan
}
export function deploymentSummary(rows){
 if(!Array.isArray(rows))throw Error('Pages deployment inventory unavailable')
 return rows.filter(row=>row?.environment==='preview'&&row.deployment_trigger?.metadata?.branch===BRANCH).map(row=>{
  const sha=row.deployment_trigger.metadata.commit_hash
  const status=row.latest_stage?.status
  const allowed=['success','failure','active','idle','canceled','cancelled','skipped','queued','terminated','running','pending']
  return {id:typeof row.id==='string'&&/^[a-f0-9-]{36}$/.test(row.id)?row.id:null,
   origin:immutable(row.url),
   commit:typeof sha==='string'&&/^[a-f0-9]{40}$/.test(sha)?sha:null,
   exact_candidate:[SOURCE,WRAPPER].includes(sha),
   status:allowed.includes(status)?status:'not_verified',
   created_on:typeof row.created_on==='string'&&/^[0-9T:.+Z-]{10,40}$/.test(row.created_on)?row.created_on:null,
   skip_reason:['commit_message','path_config','branch_config','preview_deployments_disabled','superseded_queued_build','production_deployments_disabled'].includes(row.skip_reason)?row.skip_reason:null}
 })
}
function choose(deployments){
 const successes=deployments.filter(row=>row.exact_candidate&&row.status==='success'&&row.origin&&row.id)
 if(successes.length!==1)return null
 return successes[0]
}
const allowedBindings=new Set(['STORE_DB','STORE_DOWNLOADS','STORE_TENANT_ID','STORE_OIDC_CLIENT_ID','STORE_PUBLIC_CATALOG_ENABLED','STORE_CHECKOUT_MODE','STORE_BUYER_ENROLLMENT_ENABLED','STORE_MERCHANT_ASSETS_ENABLED','STORE_RESELLERS_ENABLED','STORE_RESELLER_FINANCE_ENABLED','STORE_REFUND_SWEEP_ENABLED','STORE_PILOT_READINESS_ENABLED','STORE_RESELLER_POLICY_OWNER_SUBJECT','STORE_REGISTRY_ENABLED','STORE_COMMUNICATIONS_ENABLED','PAY_SANDBOX','PAY_CLIENT_SECRET','REGISTRY','COMMUNICATIONS'])
export function projectWorkerBindings(settings){
 if(!Array.isArray(settings?.bindings))return null
 const bindings=settings.bindings.filter(b=>allowedBindings.has(b?.name)).map(b=>{
  const row={name:b.name,type:typeof b.type==='string'&&/^[a-z0-9_]{1,40}$/.test(b.type)?b.type:'unknown'}
  if(b.name==='STORE_DB'&&row.type==='d1'&&typeof b.id==='string'&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(b.id))row.database_id=b.id
  if(b.name==='STORE_DOWNLOADS'&&row.type==='r2_bucket'&&isName(b.bucket_name))row.bucket_name=b.bucket_name
  if(row.type==='plain_text'&&b.name==='STORE_CHECKOUT_MODE')row.state=['disabled','sandbox','live'].includes(b.text)?b.text:'unverified'
  if(row.type==='plain_text'&&b.name.startsWith('STORE_')&&b.name.endsWith('_ENABLED'))row.state=['true','false'].includes(b.text)?b.text:'unverified'
  return row
 })
 return {bindings,source_contract_match:bindings.some(b=>b.name==='STORE_DB'&&b.type==='d1'&&b.database_id)&&bindings.some(b=>b.name==='STORE_TENANT_ID'&&b.type==='plain_text')}
}
export async function inspectWorkers(token,fetcher=fetch){
 const scripts=await api(fetcher,accountApi+'/workers/scripts',token)
 if(!Array.isArray(scripts.result))return {inventory_http:scripts.http,candidates:[],mapping_verified:false}
 const names=[...new Set(scripts.result.map(row=>row?.id??row?.name).filter(storeName))].sort()
 if(names.length>8)return {inventory_http:scripts.http,candidate_limit_exceeded:true,mapping_verified:false}
 const candidates=[]
 for(const name of names){
  const settings=await api(fetcher,accountApi+'/workers/scripts/'+encodeURIComponent(name)+'/settings',token)
  const projected=projectWorkerBindings(settings.result)
  const entry={name,settings_http:settings.http,...projected}
  if(projected?.source_contract_match){
   const domains=await api(fetcher,accountApi+'/workers/domains?'+new URLSearchParams({service:name}),token)
   entry.domains_http=domains.http
   if(Array.isArray(domains.result))entry.domains=domains.result.filter(d=>d.service===name&&typeof d.hostname==='string'&&/^[a-z0-9.-]+\.domislink\.com$/.test(d.hostname)).map(d=>({hostname:d.hostname,environment:isName(d.environment)?d.environment:'unverified',enabled:d.enabled===true}))
  }
  candidates.push(entry)
 }
 return {inventory_http:scripts.http,candidates,mapping_verified:false,note:'Worker bindings only; D1 and R2 inventory permissions not granted by this token'}
}
async function manifest(dist){
 if(await realpath(dist)!==dist)throw Error('Unexpected candidate artifact path')
 const entries=await readdir(dist,{recursive:true,withFileTypes:true})
 if(entries.some(e=>e.isSymbolicLink()))throw Error('Unexpected artifact symlink')
 const files=entries.filter(e=>e.isFile()).map(e=>relative(dist,resolve(e.parentPath,e.name)).replaceAll('\\','/')).sort()
 const fixed=['index.html','offline.html','manifest.webmanifest','service-worker.js','icons/icon-192.png','icons/icon-512.png','icons/maskable-512.png']
 if(files.length!==9||fixed.some(p=>!files.includes(p))||files.filter(p=>/^assets\/[\w.-]+\.js$/.test(p)).length!==1||files.filter(p=>/^assets\/[\w.-]+\.css$/.test(p)).length!==1)throw Error('Unexpected candidate static file inventory')
 return Object.fromEntries(await Promise.all(files.map(async p=>[p,digest(await readFile(resolve(dist,p)))])))
}
async function verifyPublic(fetcher,origin,assets){
 const details={}
 for(const [path,hash] of Object.entries(assets)){
  const route=path==='index.html'?'':path==='offline.html'?'offline':path
  const r=await get(fetcher,origin+'/'+route)
  const type=r.headers.get('Content-Type')??'',expected=path.endsWith('.html')?'text/html':path.endsWith('.js')?'javascript|ecmascript':path.endsWith('.css')?'text/css':path.endsWith('.png')?'image/png':'json'
  details[path]={http:r.status,mime_matches:new RegExp(expected,'i').test(type),hash_matches:false}
  if(r.ok&&details[path].mime_matches)details[path].hash_matches=digest(Buffer.from(await r.arrayBuffer()))===hash
  else await r.body?.cancel()
 }
 const gateway=[]
 for(const [query,status,error] of [['country=US',503,'published_catalog_unavailable'],['country=US&country=GB',400,'invalid_catalog_query']]){
  const r=await get(fetcher,origin+'/v1/store/public-catalog?'+query,{Accept:'application/json'})
  const json=/^application\/json(?:\s*;|$)/i.test(r.headers.get('Content-Type')??'')
  let error_matches=false
  if(r.status===status&&json){
   const reader=r.body?.getReader(),decoder=new TextDecoder('utf8',{fatal:true})
   if(reader){let raw='',bytes=0;try{for(;;){const {done,value}=await reader.read();if(done){raw+=decoder.decode();error_matches=JSON.parse(raw)?.error===error;break}bytes+=value.length;if(bytes>16384){await reader.cancel();break}raw+=decoder.decode(value,{stream:true})}}catch{}finally{reader.releaseLock()}}
  }else await r.body?.cancel()
  gateway.push({http:r.status,mime_json:json,exact_no_store:r.headers.get('Cache-Control')==='no-store',error_matches,expected_http:status})
 }
 return {assets:details,files_verified:Object.values(details).filter(x=>x.http===200&&x.mime_matches&&x.hash_matches).length,gateway,
  gateway_verified:gateway.every(x=>x.http===x.expected_http&&x.mime_json&&x.exact_no_store&&x.error_matches)}
}
async function main(){
 guard(process.env)
 const candidate=resolve(process.argv[2]??'candidate')
 const git=spawnSync('git',['-C',candidate,'rev-parse','HEAD'],{encoding:'utf8',stdio:['ignore','pipe','ignore']})
 if(git.status!==0||git.stdout.trim()!==SOURCE)throw Error('Exact candidate checkout mismatch')
 const assets=await manifest(resolve(candidate,'apps/web/dist'))
 const token=process.env.CLOUDFLARE_API_TOKEN
 const project=await api(fetch,endpoint,token),plan=checkedProject(project.result)
 const inv=await api(fetch,endpoint+'/deployments?per_page=25',token)
 const rows=deploymentSummary(inv.result),selected=choose(rows)
 const workers=await inspectWorkers(token)
 let proof=null,proof_error=null
 if(selected)try{proof=await verifyPublic(fetch,selected.origin,assets)}catch{proof_error='Hosted immutable verification unavailable'}
 const after=checkedProject((await api(fetch,endpoint,token)).result)
 if(JSON.stringify(after)!==JSON.stringify(plan))throw Error('Pages configuration changed during read-only inspection')
 console.log(JSON.stringify({target_branch:BRANCH,source_commit:SOURCE,wrapper_commit:WRAPPER,configuration:{preview:plan.preview,production:plan.production},canonical_unchanged:true,
  existing_deployments:rows,selected,proof,proof_error,workers,preview_verified:!!proof&&proof.files_verified===9&&proof.gateway_verified,release_accepted:false,scope:'read_only_no_upload'}))
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href)main().catch(()=>{console.error('Exact read-only deployment inspection unavailable; no changes made');process.exitCode=1})
