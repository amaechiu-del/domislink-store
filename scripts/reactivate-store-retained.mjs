import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import {createHash} from 'node:crypto'
import {planDisabledCatalogPreview} from './public-catalog-gateway-preview.mjs'
export const ACCOUNT='03713ca2567633c4ab85e5ab8ef47cde',PROJECT='domislink-store'
export const SOURCE='4f6a56cbbccbccd8e00d87a94ff036ca538fb08e',OLD_SHA='ed7cd4fab88f6c61ac0829af8bfd4a76f1238fdf'
export const OLD_ID='89715a67-9bd7-4670-a6ff-bed0deb8de38',PREVIEW_ID='68755a3d-ec68-4028-a375-f75aa3d9aa71'
const REPO='amaechiu-del/domislink-store',PREVIEW_BRANCH='review/webstore-hosted-preview-pr6-4f6a56c'
const OLD_ORIGIN='https://89715a67.domislink-store.pages.dev',PREVIEW_ORIGIN='https://68755a3d.domislink-store.pages.dev'
const PROJECT_ORIGIN='https://domislink-store.pages.dev',CANONICAL='https://webstore.domislink.com'
const endpoint='https://api.cloudflare.com/client/v4/accounts/'+ACCOUNT+'/pages/projects/'+PROJECT
const TARGET_SHA='16cf8e791c3c4510b9a416e1c3612630dd9ca4ae',TARGET_ID='54fac079-f220-4ae8-a4c7-9fe9fe8c1530',TARGET_ORIGIN='https://54fac079.domislink-store.pages.dev'
const ghMain='https://api.github.com/repos/'+REPO+'/git/ref/heads/main'
const sourceOnlyFiles=['.github/workflows/store-public-release-20270102.yml','scripts/deploy-store-production-pr6.mjs','scripts/deploy-store-production-pr6.test.mjs'].sort()
const expectedAssets=Object.freeze({"assets/index-BI9lPv1q.js":"c1ecd7847f37948839805c9ae9be9917dcecd234fa58dd37f2e0396bc9512ae3","assets/index-CXzeY8ZJ.css":"92d7ed7ec699a88bf6c3986a02001764bc1704eccdf8d16fe052072cbf13b1cd","icons/icon-192.png":"a8a043771bcae5bd306240400342bc4fde35282e2311e1be22f4cd97ac23d72b","icons/icon-512.png":"f6739edbf5538799f28d43b9c18c6b21dcce8ca38049056adb2ced5fac9bc799","icons/maskable-512.png":"f6739edbf5538799f28d43b9c18c6b21dcce8ca38049056adb2ced5fac9bc799","index.html":"4b21513e85908a290270fd0dfb2201606fd09568bca2b5dedd72ec471af81b67","manifest.webmanifest":"70ba4c92f533c054bdbf56869e5d065b91c9309b8dd48c69ab3320e918000698","offline.html":"e325b953a69db123e502f96b2c270f47f8e70dea6a4586d3d37f313dfa8cf25c","service-worker.js":"8a0e4b67cd2a6054d59f83061785986cc7d3fea74ae696e0431a46bcf000af73"})
const baselineAssets=Object.freeze({"assets/index-BrJI5hZj.css":"e7dacd1cd93f8d6a9e04fa718c1081faba247fb44a80e1846ec7206dd2d93ab4","assets/index-CIHRipKm.js":"98478f0ad76bc2c91ccc4447b99b92022a040938451f9aed56ec970d71a16770","icons/icon-192.png":"a8a043771bcae5bd306240400342bc4fde35282e2311e1be22f4cd97ac23d72b","icons/icon-512.png":"f6739edbf5538799f28d43b9c18c6b21dcce8ca38049056adb2ced5fac9bc799","icons/maskable-512.png":"f6739edbf5538799f28d43b9c18c6b21dcce8ca38049056adb2ced5fac9bc799","index.html":"b25dd1e7e9d3ed3f6d9ec45757c383f0239e6105c7154e8b48d3d82cb0585725","manifest.webmanifest":"70ba4c92f533c054bdbf56869e5d065b91c9309b8dd48c69ab3320e918000698","offline.html":"e325b953a69db123e502f96b2c270f47f8e70dea6a4586d3d37f313dfa8cf25c","service-worker.js":"8a0e4b67cd2a6054d59f83061785986cc7d3fea74ae696e0431a46bcf000af73"})
const sha=bytes=>createHash('sha256').update(bytes).digest('hex')
const get=(fetcher,url,headers={})=>fetcher(url,{method:'GET',headers,credentials:'omit',redirect:'error',cache:'no-store',signal:AbortSignal.timeout(15000)})
const immutable=u=>typeof u==='string'&&/^https:\/\/[a-f0-9]{8}\.domislink-store\.pages\.dev\/?$/.test(u)?new URL(u).origin:null
const validOrigin=u=>[PROJECT_ORIGIN,CANONICAL].includes(u)||immutable(u)===u
const sleep=ms=>new Promise(r=>setTimeout(r,ms))
export function requireProject(project,expectedCanonical){
 const plan=planDisabledCatalogPreview(project),s=project?.source?.config
 if(plan.canonical_id!==expectedCanonical||project.production_branch!=='main'||project.source?.type!=='github'||s?.owner!=='amaechiu-del'||s.repo_name!=='domislink-store'||s.production_branch!=='main'||
   s.production_deployments_enabled!==false||s.preview_deployment_setting!=='custom'||!Array.isArray(project.domains)||!project.domains.includes('webstore.domislink.com')||
   [plan.preview,plan.production].some(c=>c.binding_present||c.gate!=='absent'||c.mode!=='absent'))
  throw Error('Production project, canonical, auto-build or disabled configuration guard failed')
 return {automatic_production:false,configuration:{preview:plan.preview,production:plan.production}}
}
export function requirePrior(row,kind){
 const old=kind==='old',id=old?OLD_ID:PREVIEW_ID,environment=old?'production':'preview',branch=old?'main':PREVIEW_BRANCH,commit=old?OLD_SHA:SOURCE,origin=old?OLD_ORIGIN:PREVIEW_ORIGIN
 if(row?.id!==id||row.environment!==environment||row.deployment_trigger?.metadata?.branch!==branch||row.deployment_trigger?.metadata?.commit_hash!==commit||
    row.latest_stage?.status!=='success'||row.skip_reason||immutable(row.url)!==origin||!Number.isFinite(Date.parse(row.created_on))||(!old&&row.uses_functions!==true))
  throw Error('Exact earlier '+kind+' deployment evidence mismatch')
 return row
}
async function api(fetcher,path,token){
 const r=await get(fetcher,endpoint+path,{Authorization:'Bearer '+token,Accept:'application/json'})
 if(!r.ok)throw Error('Pages metadata read failed: HTTP '+r.status)
 const data=await r.json()
 if(data?.success!==true)throw Error('Pages metadata read failed')
 return data.result
}
export function htmlHashMatch(bytes,hash,allowNormalization){
 if(sha(bytes)===hash)return 'raw'
 if(!allowNormalization)return null
 let html
 try{html=new TextDecoder('utf-8',{fatal:true}).decode(bytes)}catch{return null}
 // Comparison only: recognize exactly the two observed Cloudflare-injected scripts.
 // We never remove any other script, emit altered HTML or execute/bypass a challenge.
 const scripts=[...html.matchAll(/<script\b[^>]*>[\s\S]*?<\/script\s*>/gi)]
 const challenges=scripts.filter(m=>!(/\bsrc\s*=/i.test(m[0].slice(0,m[0].indexOf('>'))))&&m[0].includes('window.__CF$cv$params')&&m[0].includes('/cdn-cgi/challenge-platform/'))
 const beacons=scripts.filter(m=>/\bsrc\s*=\s*["']https:\/\/static\.cloudflareinsights\.com\/beacon\.min\.js\/[\w.-]+["']/i.test(m[0].slice(0,m[0].indexOf('>'))))
 if(challenges.length!==1||beacons.length!==1||challenges[0]===beacons[0])return null
 const removed=[challenges[0],beacons[0]].sort((a,b)=>b.index-a.index)
 for(const m of removed)html=html.slice(0,m.index)+html.slice(m.index+m[0].length)
 if(sha(Buffer.from(html))===hash)return 'cloudflare_two_scripts'
 const body=html.replace(/\r?\n(?=<\/body>\s*<\/html>\s*$)/i,'')
 return sha(Buffer.from(body))===hash?'cloudflare_two_scripts_and_newline':null
}
async function readBuffer(response,max=2*1024*1024){
 const len=response.headers.get('Content-Length')
 if(len!==null&&(!/^\d+$/.test(len)||Number(len)>max)){await response.body?.cancel();throw Error('Oversized response')}
 const reader=response.body?.getReader();if(!reader)throw Error('Empty response')
 let size=0;const chunks=[]
 try{for(;;){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>max){await reader.cancel();throw Error('Oversized response')}chunks.push(Buffer.from(value))}return Buffer.concat(chunks)}
 finally{reader.releaseLock()}
}
function classifyHttp(status){return [200,404].includes(status)?'defect':'pending'}
export async function verifyAssets(origin,manifest,fetcher=fetch,{allowNormalization=false}={}){
 if(!validOrigin(origin)||Object.keys(manifest).length!==9)throw Error('Unexpected exact static verification target')
 let files=0,normalized=[]
 for(const [path,hash] of Object.entries(manifest)){
  const route=path==='index.html'?'':path==='offline.html'?'offline':path
  try{
   const r=await get(fetcher,origin+'/'+route)
   const expected=path.endsWith('.html')?'text/html':path.endsWith('.js')?'javascript|ecmascript':path.endsWith('.css')?'text/css':path.endsWith('.png')?'image/png':'json'
   const mime_matches=new RegExp(expected,'i').test(r.headers.get('Content-Type')??'')
   if(r.status!==200||!mime_matches){await r.body?.cancel();return {state:classifyHttp(r.status),files_verified:files,normalized_html:normalized,failure:{path,http:r.status,mime_matches,reason:'http_or_mime'}}}
   const bytes=await readBuffer(r)
   const match=htmlHashMatch(bytes,hash,allowNormalization&&origin===CANONICAL&&path.endsWith('.html'))
   if(!match)return {state:origin===CANONICAL&&path.endsWith('.html')?'pending':'defect',files_verified:files,normalized_html:normalized,failure:{path,http:200,mime_matches:true,reason:'hash_mismatch',observed_sha256:sha(bytes)}}
   if(match!=='raw')normalized.push({path,mode:match})
   files++
  }catch{return {state:'pending',files_verified:files,normalized_html:normalized,failure:{path,http:null,reason:'read_failed'}}}
 }
 return {state:'verified',files_verified:files,normalized_html:normalized}
}
export async function verifyGateway(origin,fetcher=fetch){
 if(!validOrigin(origin))throw Error('Unexpected disabled gateway target')
 const checks=[]
 for(const [query,status,error] of [['country=US',503,'published_catalog_unavailable'],['country=US&country=GB',400,'invalid_catalog_query']]){
  try{
   const r=await get(fetcher,origin+'/v1/store/public-catalog?'+query,{Accept:'application/json'})
   const mime=/^application\/json(?:\s*;|$)/i.test(r.headers.get('Content-Type')??''),cache=r.headers.get('Cache-Control')==='no-store'
   let error_matches=false
   if(r.status===status&&mime){const bytes=await readBuffer(r,16384);try{error_matches=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes))?.error===error}catch{}}
   else await r.body?.cancel()
   checks.push({http:r.status,expected:status,mime_json:mime,exact_no_store:cache,error_matches})
   if(r.status!==status||!mime||!cache||!error_matches){const confirmed=[200,404].includes(r.status)||mime&&[400,405,503].includes(r.status);return {state:confirmed?'defect':'pending',checks}}
  }catch{return {state:'pending',checks}}
 }
 return {state:'verified',checks}
}
export function safeRuntime(config){
 if(!config||typeof config!=='object'||Array.isArray(config))return null
 const flags=Array.isArray(config.compatibility_flags)&&config.compatibility_flags.length<=100&&config.compatibility_flags.every(x=>typeof x==='string'&&/^[a-z0-9_-]{1,80}$/i.test(x))?[...config.compatibility_flags].sort():null
 return {compatibility_date:typeof config.compatibility_date==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(config.compatibility_date)?config.compatibility_date:null,
  compatibility_flags:flags,usage_model:['standard','bundled','unbound'].includes(config.usage_model)?config.usage_model:null,
  fail_open:typeof config.fail_open==='boolean'?config.fail_open:null,always_use_latest_compatibility_date:typeof config.always_use_latest_compatibility_date==='boolean'?config.always_use_latest_compatibility_date:null,
  wrangler_config_hash_present:typeof config.wrangler_config_hash==='string'&&config.wrangler_config_hash.length>0,
  service_binding_count:Object.keys(config.services??{}).length,environment_variable_count:Object.keys(config.env_vars??{}).length}
}

const expectedRuntime={"preview":{"compatibility_date":"2026-06-01","compatibility_flags":[],"usage_model":"standard","fail_open":true,"always_use_latest_compatibility_date":false,"wrangler_config_hash_present":false,"service_binding_count":0,"environment_variable_count":2},"production":{"compatibility_date":"2026-06-01","compatibility_flags":[],"usage_model":"standard","fail_open":true,"always_use_latest_compatibility_date":false,"wrangler_config_hash_present":false,"service_binding_count":0,"environment_variable_count":2}}
export function guard(env){
 if(env.GITHUB_REPOSITORY!==REPO||env.GITHUB_EVENT_NAME!=='push'||env.GITHUB_REF!=='refs/heads/review/store-hosted-gateway-readonly'||env.EVENT_BEFORE!=='addf200a8c5f7d3f2e916ed9501f3f8f58aa1603'||env.GITHUB_RUN_ATTEMPT!=='1'||env.CLOUDFLARE_ACCOUNT_ID!==ACCOUNT||!env.CLOUDFLARE_API_TOKEN||!env.GH_READ_TOKEN)throw Error('Exact one-time reactivation guard failed')
}
function stable(v){return v&&typeof v==='object'?(Array.isArray(v)?v.map(stable):Object.fromEntries(Object.keys(v).sort().map(k=>[k,stable(v[k])]))):v}
export function checkedProject(project,id){
 requireProject(project,id)
 const runtime={preview:safeRuntime(project.deployment_configs.preview),production:safeRuntime(project.deployment_configs.production)}
 if(JSON.stringify(runtime)!==JSON.stringify(expectedRuntime)||project.source.config.deployments_enabled!==true||!project.preview_script_name||!project.production_script_name)throw Error('Project runtime no longer matches verified disabled configuration')
 // Fingerprint only in memory; do not print or expose credentials or environment values.
 return sha(JSON.stringify(stable({deployment_configs:project.deployment_configs,source:project.source,domains:project.domains,preview_script_name:project.preview_script_name,production_script_name:project.production_script_name})))
}
export function requireTarget(row){
 if(row?.id!==TARGET_ID||row.environment!=='production'||row.deployment_trigger?.metadata?.branch!=='main'||row.deployment_trigger?.metadata?.commit_hash!==TARGET_SHA||row.latest_stage?.status!=='success'||row.skip_reason||row.uses_functions!==true||immutable(row.url)!==TARGET_ORIGIN||!Number.isFinite(Date.parse(row.created_on)))throw Error('Exact retained successful production target unavailable')
 return row
}
export function requireInventory(rows,old,target){
 if(!Array.isArray(rows)||!rows.some(r=>r.id===OLD_ID)||!rows.some(r=>r.id===TARGET_ID)||Date.parse(target.created_on)<=Date.parse(old.created_on))throw Error('Production inventory incomplete')
 const conflicts=rows.filter(r=>r.environment==='production'&&![OLD_ID,TARGET_ID].includes(r.id)&&(!Number.isFinite(Date.parse(r.created_on))||Date.parse(r.created_on)>=Date.parse(old.created_on)))
 if(conflicts.some(r=>r.deployment_trigger?.metadata?.branch!=='main'||r.deployment_trigger?.metadata?.commit_hash!==TARGET_SHA||r.latest_stage?.status!=='idle'||!['production_deployments_disabled','commit_message'].includes(r.skip_reason)))throw Error('Competing production deployment or unexpected inventory')
}
async function verifyMain(env,fetcher){
 const r=await get(fetcher,ghMain,{Authorization:'Bearer '+env.GH_READ_TOKEN,Accept:'application/vnd.github+json'})
 if(!r.ok||(await r.json())?.object?.sha!==TARGET_SHA)throw Error('GitHub main changed or cannot verify')
}
export async function verifyPair(origin,fetcher){
 const assets=await verifyAssets(origin,expectedAssets,fetcher,{allowNormalization:origin===CANONICAL})
 // Never probe another endpoint at this origin following access denial or uncertain access.
 const gateway=assets.state==='verified'?await verifyGateway(origin,fetcher):{state:'pending',checks:[]}
 return {assets,gateway}
}
function pairVerified(x){return x.assets.state==='verified'&&x.gateway.state==='verified'}
function pairDefect(x){return x.assets.state==='defect'||x.gateway.state==='defect'}
async function activate(env,id,fetcher){
 if(![OLD_ID,TARGET_ID].includes(id))throw Error('Invalid target')
 const r=await fetcher(endpoint+'/deployments/'+id+'/rollback',{method:'POST',headers:{Authorization:'Bearer '+env.CLOUDFLARE_API_TOKEN,Accept:'application/json'},redirect:'error',signal:AbortSignal.timeout(15000)})
 if(!r.ok)throw Error('Official activation response failed; inspect canonical, never retry')
 const data=await r.json()
 if(data?.success!==true||data.result?.id!==id)throw Error('Activation response uncertain; inspect canonical, never retry')
}
export async function execute(env,fetcher=fetch,wait=sleep,emit=x=>console.log(JSON.stringify(x))){
 guard(env);const token=env.CLOUDFLARE_API_TOKEN
 const getProject=id=>api(fetcher,'',token).then(p=>checkedProject(p,id))
 const getOld=()=>api(fetcher,'/deployments/'+OLD_ID,token).then(r=>requirePrior(r,'old'))
 const getTarget=()=>api(fetcher,'/deployments/'+TARGET_ID,token).then(requireTarget)
 const inventory=async()=>requireInventory(await api(fetcher,'/deployments?env=production&per_page=25',token),await getOld(),await getTarget())
 const fingerprint=await getProject(OLD_ID)
 await verifyMain(env,fetcher);await inventory()
 const prior=await verifyAssets(OLD_ORIGIN,baselineAssets,fetcher),candidate=await verifyPair(TARGET_ORIGIN,fetcher)
 if(prior.state!=='verified'||!pairVerified(candidate))throw Error('Exact immutable preflight failed; no activation')
 await inventory();await verifyMain(env,fetcher)
 if(await getProject(OLD_ID)!==fingerprint)throw Error('Project configuration changed before activation')
 emit({preflight_exact:true,old:OLD_ID,target:TARGET_ID,main:TARGET_SHA,candidate,rollback_anchor:prior,activation_method:'official_pages_rollback_to_retained_newer',new_upload:false})
 await activate(env,TARGET_ID,fetcher)
 emit({activation_response_confirmed:true,target:TARGET_ID,verification_pending:true})
 // Give propagation a full minute before public checks. No retries for denial or uncertainty.
 await wait(60000)
 if(await getProject(TARGET_ID)!==fingerprint)throw Error('Activated project settings changed; stop')
 const proof={}
 for(const [key,origin] of [['immutable',TARGET_ORIGIN],['project_alias',PROJECT_ORIGIN],['canonical_custom_domain',CANONICAL]]){
  let result=await verifyPair(origin,fetcher)
  if(pairDefect(result)){await wait(30000);result=await verifyPair(origin,fetcher)}
  proof[key]=result
 }
 emit({post_activation_proof:proof,target:TARGET_ID})
 const defect=Object.values(proof).some(pairDefect)
 let rollback=false
 if(defect){
  await verifyMain(env,fetcher);await inventory()
  if(await getProject(TARGET_ID)!==fingerprint)throw Error('Exact activated project changed; conditional rollback stopped')
  await activate(env,OLD_ID,fetcher)
  await wait(5000)
  if(await getProject(OLD_ID)!==fingerprint)throw Error('Rollback metadata changed; inspect')
  rollback=true
 }else{
  await verifyMain(env,fetcher);await inventory()
  if(await getProject(TARGET_ID)!==fingerprint)throw Error('Project configuration changed after activation')
 }
 const accepted=!defect&&Object.values(proof).every(pairVerified)
 return {reactivated:true,target:TARGET_ID,rollback_id:OLD_ID,current:rollback?OLD_ID:TARGET_ID,production_commit:rollback?OLD_SHA:TARGET_SHA,rollback_performed:rollback,confirmed_defect:defect,release_accepted:accepted,canonical_pending:!accepted&&!defect,proof,new_upload:false,bindings_flags_data_payments_changed:false}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href)execute(process.env).then(r=>{console.log(JSON.stringify(r));if(!r.release_accepted)process.exitCode=1}).catch(e=>{console.error(typeof e?.message==='string'&&/^(Exact|Project|GitHub|Competing|Production|Official|Activation|Activated|Rollback)/.test(e.message)?e.message:'Guarded reactivation stopped; inspect canonical, do not repeat');process.exitCode=1})
