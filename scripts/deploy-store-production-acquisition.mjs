import {spawnSync} from 'node:child_process'
import {readFile,readdir,realpath,writeFile} from 'node:fs/promises'
import {resolve,relative} from 'node:path'
import {pathToFileURL} from 'node:url'
import {createHash} from 'node:crypto'
import {verifyPreview} from './verify-pages-preview.mjs'
import {planDisabledCatalogPreview,planDisabledAccountPreview,gatewayRoutes} from './public-catalog-gateway-preview.mjs'

export const ACCOUNT='03713ca2567633c4ab85e5ab8ef47cde',PROJECT='domislink-store'
export const SOURCE='7826ab7397632be9c476d0e8a3da122108765b18',OLD_SHA='1901ed692b6c0176f2fde6b26f5c1888bda113a9'
export const PREVIEW_SHA='7f92e2ec32a40df6a0464a14fffa5095e1ec515d'
export const OLD_ID='4729afcf-a3a1-4aa2-9950-679d83556f5e'
const REPO='amaechiu-del/domislink-store',PREVIEW_BRANCH='review/webstore-acquisition-20270102'
const OLD_ORIGIN='https://4729afcf.domislink-store.pages.dev',PREVIEW_ORIGIN='https://fa7c196b.domislink-store.pages.dev'
const PROJECT_ORIGIN='https://domislink-store.pages.dev',CANONICAL='https://webstore.domislink.com'
const endpoint='https://api.cloudflare.com/client/v4/accounts/'+ACCOUNT+'/pages/projects/'+PROJECT
const ghMain='https://api.github.com/repos/'+REPO+'/git/ref/heads/main'
const sourceOnlyFiles=['.github/workflows/store-public-acquisition-release-20270102.yml','scripts/deploy-store-production-acquisition.mjs','scripts/deploy-store-production-acquisition.test.mjs'].sort()
const expectedAssets=Object.freeze({"assets/index-BlLZd-vE.js":"9ac12b0612a49252686f1e7e95303ac9c48ec72a3dc799af4f47023f34d49fa3","assets/index-DhuEixrN.css":"b29377e9ed4f90c77561b191a06d3ee03226bf69b1dda627c3778293aa0151c7","icons/icon-192.png":"a8a043771bcae5bd306240400342bc4fde35282e2311e1be22f4cd97ac23d72b","icons/icon-512.png":"f6739edbf5538799f28d43b9c18c6b21dcce8ca38049056adb2ced5fac9bc799","icons/maskable-512.png":"f6739edbf5538799f28d43b9c18c6b21dcce8ca38049056adb2ced5fac9bc799","index.html":"bb5f32356368727bc93a6a759d3bbaefab659e7d0f6910b03b276526c3b822a9","manifest.webmanifest":"70ba4c92f533c054bdbf56869e5d065b91c9309b8dd48c69ab3320e918000698","offline.html":"4b1dd21ff34de181dfb89fba827d184d7614b8b91304908366108386698d0a55","service-worker.js":"b89e385cddcc54c66b9de9e4735be7c6525289dfe3d67b4dacd7f9b0d0063ff7"})
const baselineAssets=Object.freeze({"assets/index-CfMtTZQQ.js":"53d0a6280339e3a7375e5a223be0e0056175eb50ba81aca9a7d8d5bc0ab7ca6f","assets/index-lUUqKQOs.css":"ec052690821faeac9205a53ab0c6662ebe5d11bbb433df0d2de3e1761896c683","icons/icon-192.png":"a8a043771bcae5bd306240400342bc4fde35282e2311e1be22f4cd97ac23d72b","icons/icon-512.png":"f6739edbf5538799f28d43b9c18c6b21dcce8ca38049056adb2ced5fac9bc799","icons/maskable-512.png":"f6739edbf5538799f28d43b9c18c6b21dcce8ca38049056adb2ced5fac9bc799","index.html":"d194281c67e859324ef672d4815403a54a60a031d2e850c7a28089eab264ab81","manifest.webmanifest":"70ba4c92f533c054bdbf56869e5d065b91c9309b8dd48c69ab3320e918000698","offline.html":"4b1dd21ff34de181dfb89fba827d184d7614b8b91304908366108386698d0a55","service-worker.js":"b89e385cddcc54c66b9de9e4735be7c6525289dfe3d67b4dacd7f9b0d0063ff7"})
const sha=bytes=>createHash('sha256').update(bytes).digest('hex')
const get=(fetcher,url,headers={})=>fetcher(url,{method:'GET',headers,credentials:'omit',redirect:'error',cache:'no-store',signal:AbortSignal.timeout(15000)})
const immutable=u=>typeof u==='string'&&/^https:\/\/[a-f0-9]{8}\.domislink-store\.pages\.dev\/?$/.test(u)?new URL(u).origin:null
const validOrigin=u=>[PROJECT_ORIGIN,CANONICAL].includes(u)||immutable(u)===u
const sleep=ms=>new Promise(r=>setTimeout(r,ms))
export function requireReleaseGuard(env,{head,parents,files,clean,message}){
 if(env.GITHUB_RUN_ATTEMPT!=='1'||env.GITHUB_REPOSITORY!==REPO||env.GITHUB_EVENT_NAME!=='push'||env.GITHUB_REF!=='refs/heads/main'||env.EVENT_BEFORE!==OLD_SHA||
 !env.CLOUDFLARE_API_TOKEN||!env.GH_READ_TOKEN||env.CLOUDFLARE_ACCOUNT_ID!==ACCOUNT||head!==env.GITHUB_SHA||!(/^[a-f0-9]{40}$/.test(head??''))||
 JSON.stringify(parents)!==JSON.stringify([OLD_SHA,SOURCE])||!clean||!message.startsWith('[CF-Pages-Skip]')||
 JSON.stringify([...files].sort())!==JSON.stringify(sourceOnlyFiles))throw Error('Exact production release source/ref/event guard failed')
}
function stable(v){return v&&typeof v==='object'?(Array.isArray(v)?v.map(stable):Object.fromEntries(Object.keys(v).sort().map(k=>[k,stable(v[k])]))):v}
export function requireProject(project,expectedCanonical){
 const catalog=planDisabledCatalogPreview(project),account=planDisabledAccountPreview(project),s=project?.source?.config
 if(catalog.canonical_id!==expectedCanonical||account.canonical_id!==expectedCanonical||project.production_branch!=='main'||project.source?.type!=='github'||s?.owner!=='amaechiu-del'||s.repo_name!=='domislink-store'||s.production_branch!=='main'||
   s.production_deployments_enabled!==false||s.deployments_enabled!==true||s.preview_deployment_setting!=='custom'||!Array.isArray(project.domains)||!project.domains.includes('webstore.domislink.com')||
   [catalog.preview,catalog.production,account.preview,account.production].some(c=>c.binding_present||c.gate!=='absent'||c.mode!=='absent'))
  throw Error('Production project, canonical, auto-build or disabled configuration guard failed')
 const runtime=Object.values(project.deployment_configs).filter(c=>c&&typeof c==='object')
 if(runtime.length!==2||runtime.some(c=>c.compatibility_date!=='2026-06-01'||!Array.isArray(c.compatibility_flags)||c.compatibility_flags.length!==0||c.usage_model!=='standard'||c.fail_open!==true||c.always_use_latest_compatibility_date!==false||Object.keys(c.services??{}).length!==0||Object.keys(c.env_vars??{}).length!==2||c.wrangler_config_hash))
  throw Error('Production runtime no longer matches verified disabled configuration')
 // Compare all relevant observed values in memory, never emit credentials/values or fingerprint.
 const fingerprint=sha(JSON.stringify(stable({deployment_configs:project.deployment_configs,source:project.source,domains:project.domains,preview_script_name:project.preview_script_name,production_script_name:project.production_script_name})))
 return {automatic_production:false,configuration:{catalog:{preview:catalog.preview,production:catalog.production},account:{preview:account.preview,production:account.production}},fingerprint}
}
function requireSameProject(project,id,fingerprint){const p=requireProject(project,id);if(p.fingerprint!==fingerprint)throw Error('Production project configuration changed');return p}
export function requirePrior(row,kind){
 const old=kind==='old',id=old?OLD_ID:row?.id,environment=old?'production':'preview',branch=old?'main':PREVIEW_BRANCH,commit=old?OLD_SHA:PREVIEW_SHA,origin=old?OLD_ORIGIN:PREVIEW_ORIGIN
 if(!/^[a-f0-9-]{36}$/.test(id??'')||row?.id!==id||row.environment!==environment||row.deployment_trigger?.metadata?.branch!==branch||row.deployment_trigger?.metadata?.commit_hash!==commit||
    row.latest_stage?.status!=='success'||row.skip_reason||immutable(row.url)!==origin||!Number.isFinite(Date.parse(row.created_on))||row.uses_functions!==true)
  throw Error('Exact earlier '+kind+' deployment evidence mismatch')
 return row
}
export function findReviewPreview(rows){
 if(!Array.isArray(rows))throw Error('Exact preview inventory unavailable')
 const candidates=rows.filter(row=>row.environment==='preview'&&row.deployment_trigger?.metadata?.branch===PREVIEW_BRANCH&&row.deployment_trigger?.metadata?.commit_hash===PREVIEW_SHA&&!row.skip_reason)
 if(candidates.length!==1)throw Error('Exact preview deployment not unique')
 return requirePrior(candidates[0],'preview')
}
export function validateReviewDiff(files){
 const expected=['.github/workflows/store-acquisition-preview-recheck-20270102.yml','scripts/recheck-store-acquisition-preview.mjs']
 if(JSON.stringify([...files].sort())!==JSON.stringify(expected))throw Error('Exact preview review-only changes differ')
}
async function verifyReviewRun(env){
 const url='https://api.github.com/repos/'+REPO+'/actions/runs/53290757507'
 const r=await get(fetch,url,{Authorization:'Bearer '+env.GH_READ_TOKEN,Accept:'application/vnd.github+json'})
 if(!r.ok)throw Error('Exact read-only hosted acceptance run inaccessible')
 const run=await r.json()
 if(run.head_sha!==SOURCE||run.conclusion!=='success'||run.status!=='completed'||run.event!=='push'||run.name!=='Webstore existing acquisition preview read-only acceptance')throw Error('Exact read-only hosted acceptance not successful')
}
export function requireNoConflict(rows,prior,head){
 if(!Array.isArray(rows)||!rows.some(row=>row.id===OLD_ID))throw Error('Current production inventory incomplete')
 const newer=rows.filter(row=>row.environment==='production'&&row.id!==OLD_ID&&(!Number.isFinite(Date.parse(row.created_on))||Date.parse(row.created_on)>=Date.parse(prior.created_on)))
 if(newer.some(row=>row.deployment_trigger?.metadata?.branch!=='main'||row.deployment_trigger?.metadata?.commit_hash!==head||
    row.latest_stage?.status!=='idle'||!['production_deployments_disabled','commit_message'].includes(row.skip_reason)))
  throw Error('Another or non-skipped production deployment exists')
 return true
}
export function exactNewDeployment(rows,head){
 if(!Array.isArray(rows))throw Error('Production deployment inventory unavailable')
 const matches=rows.filter(row=>row.environment==='production'&&row.deployment_trigger?.metadata?.branch==='main'&&row.deployment_trigger?.metadata?.commit_hash===head&&!row.skip_reason)
 if(matches.length>1)throw Error('Multiple production deployments for exact release; stop')
 if(matches.length===0||matches[0].latest_stage?.status!=='success')return null
 const row=matches[0]
 if(!/^[a-f0-9-]{36}$/.test(row.id??'')||!immutable(row.url)||row.uses_functions!==true)throw Error('Exact production release metadata invalid')
 return row
}
async function api(fetcher,path,token){
 const r=await get(fetcher,endpoint+path,{Authorization:'Bearer '+token,Accept:'application/json'})
 if(!r.ok)throw Error('Pages metadata read failed: HTTP '+r.status)
 const data=await r.json()
 if(data?.success!==true)throw Error('Pages metadata read failed')
 return data.result
}
async function verifyMain(env,fetcher=fetch){
 const r=await get(fetcher,ghMain,{Authorization:'Bearer '+env.GH_READ_TOKEN,Accept:'application/vnd.github+json'})
 if(!r.ok||((await r.json())?.object?.sha)!==env.GITHUB_SHA)throw Error('GitHub main changed or cannot verify')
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
export async function verifyGateway(origin,fetcher=fetch,{prior=false}={}){
 if(!validOrigin(origin))throw Error('Unexpected disabled gateway target')
 const expected=[
  ['/v1/store/public-catalog?country=US',503,'published_catalog_unavailable','no-store'],
  ['/v1/store/public-catalog?country=US&country=GB',400,'invalid_catalog_query','no-store']
 ]
 if(!prior)expected.push(
  ['/v1/store/account-readiness?client_id=fixture-only',503,'store_account_unavailable','private, no-store'],
  ['/v1/store/session',503,'store_account_unavailable','private, no-store'],
  ['/v1/store/enrollment',503,'store_account_unavailable','private, no-store'],
  ['/v1/store/account-readiness?client_id=fixture-only&client_id=other',400,'invalid_account_query','private, no-store'])
 const checks=[]
 for(const [path,status,error,cacheExpected] of expected){
  try{
   const r=await get(fetcher,origin+path,{Accept:'application/json'})
   const mime=/^application\/json(?:\s*;|$)/i.test(r.headers.get('Content-Type')??''),cache=r.headers.get('Cache-Control')===cacheExpected
   let error_matches=false
   if(r.status===status&&mime){const bytes=await readBuffer(r,16384);try{error_matches=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes))?.error===error}catch{}}
   else await r.body?.cancel()
   checks.push({path,http:r.status,expected:status,mime_json:mime,exact_no_store:cache,error_matches})
   if(r.status!==status||!mime||!cache||!error_matches){const confirmed=[200,404].includes(r.status)||mime&&[400,405,503].includes(r.status);return {state:confirmed?'defect':'pending',checks}}
  }catch{return {state:'pending',checks}}
 }
 return {state:'verified',checks}
}
async function verifyPublicPair(target,assets){
 const a=await verifyAssets(target,assets,fetch,{allowNormalization:target===CANONICAL})
 const g=a.state==='verified'?await verifyGateway(target):{state:'pending',checks:[]}
 return {assets:a,gateway:g}
}
const isDefect=v=>v.assets.state==='defect'||v.gateway.state==='defect'
async function manifest(dist){
 if(await realpath(dist)!==dist)throw Error('Unexpected release artifact root')
 const verified=await verifyPreview(dist)
 const paths=new Set(['index.html','offline.html','manifest.webmanifest','service-worker.js','icons/icon-192.png','icons/icon-512.png','icons/maskable-512.png',
  ...verified.assets.map(p=>p.replace(/^\//,'').split(/[?#]/,1)[0])])
 const entries=await readdir(dist,{recursive:true,withFileTypes:true})
 const files=entries.filter(e=>e.isFile()).map(e=>relative(dist,resolve(e.parentPath,e.name)).replaceAll('\\','/'))
 if(paths.size!==9||files.length!==9||files.some(p=>!paths.has(p))||entries.some(e=>e.isSymbolicLink()))throw Error('Unexpected exact artifact inventory')
 const actual=Object.fromEntries(await Promise.all([...paths].sort().map(async p=>[p,sha(await readFile(resolve(dist,p)))])))
 if(JSON.stringify(actual)!==JSON.stringify(expectedAssets))throw Error('Local candidate differs from nine verified preview SHA256 values')
 return actual
}
function cmd(args){
 const r=spawnSync('git',args,{encoding:'utf8',stdio:['ignore','pipe','ignore']})
 if(r.status!==0)throw Error('Unable to verify exact Git source')
 return r.stdout.trim()
}
async function waitForExactProduction(env){
 for(let i=0;i<8;i++){
  const rows=await api(fetch,'/deployments?env=production&per_page=25',env.CLOUDFLARE_API_TOKEN),row=exactNewDeployment(rows,env.GITHUB_SHA)
  const project=await api(fetch,'',env.CLOUDFLARE_API_TOKEN),id=project.canonical_deployment?.id
  if(id!==OLD_ID&&!rows.some(d=>d.id===id&&d.environment==='production'&&d.deployment_trigger?.metadata?.branch==='main'&&d.deployment_trigger?.metadata?.commit_hash===env.GITHUB_SHA&&!d.skip_reason))throw Error('Unexpected competing canonical deployment; stop')
  if(row&&id===row.id){requireProject(project,row.id);return row}
  await sleep(3500)
 }
 throw Error('Exact canonical production release cannot yet be confirmed')
}
async function requireNoOtherProduction(env,row,prior){
 const rows=await api(fetch,'/deployments?env=production&per_page=25',env.CLOUDFLARE_API_TOKEN)
 if(exactNewDeployment(rows,env.GITHUB_SHA)?.id!==row.id)throw Error('Exact production release inventory changed')
 requireNoConflict(rows.filter(r=>r.id!==row.id),prior,env.GITHUB_SHA)
}
async function rollbackConfirmedDefect(env,row,fingerprint){
 // This rollback is separately authorized only for a verified actual defect, never for a network denial.
 await verifyMain(env)
 const current=await api(fetch,'',env.CLOUDFLARE_API_TOKEN);requireSameProject(current,row.id,fingerprint)
 const old=requirePrior(await api(fetch,'/deployments/'+OLD_ID,env.CLOUDFLARE_API_TOKEN),'old')
 await requireNoOtherProduction(env,row,old)
 const response=await fetch(endpoint+'/deployments/'+OLD_ID+'/rollback',{method:'POST',headers:{Authorization:'Bearer '+env.CLOUDFLARE_API_TOKEN,Accept:'application/json'},redirect:'error',signal:AbortSignal.timeout(15000)})
 if(!response.ok||(await response.json())?.success!==true)throw Error('Guarded rollback response unsuccessful; inspect production')
 await sleep(5000);const after=await api(fetch,'',env.CLOUDFLARE_API_TOKEN);requireSameProject(after,OLD_ID,fingerprint)
 return true
}
async function main(){
 const env=process.env,head=cmd(['rev-parse','HEAD']),parents=cmd(['rev-list','--parents','-n','1','HEAD']).split(' ').slice(1),
 files=cmd(['diff','--name-only',SOURCE,'HEAD']).split('\n').filter(Boolean)
 requireReleaseGuard(env,{head,parents,files,clean:cmd(['status','--porcelain','--untracked-files=no'])==='',message:cmd(['show','-s','--format=%B','HEAD'])})
 validateReviewDiff(cmd(['diff','--name-only',PREVIEW_SHA,SOURCE]).split('\n').filter(Boolean))
 const root=resolve('.'),dist=resolve(root,'apps/web/dist'),assets=await manifest(dist)
 await verifyReviewRun(env)
 await verifyMain(env)
 const p=requireProject(await api(fetch,'',env.CLOUDFLARE_API_TOKEN),OLD_ID),
 prior=requirePrior(await api(fetch,'/deployments/'+OLD_ID,env.CLOUDFLARE_API_TOKEN),'old'),
 review=findReviewPreview(await api(fetch,'/deployments?env=preview&per_page=25',env.CLOUDFLARE_API_TOKEN))
 requireNoConflict(await api(fetch,'/deployments?env=production&per_page=25',env.CLOUDFLARE_API_TOKEN),prior,head)
 const checks=await Promise.all([verifyAssets(review.url.replace(/\/$/,''),assets),verifyAssets(OLD_ORIGIN,baselineAssets),verifyAssets(PROJECT_ORIGIN,baselineAssets),verifyGateway(PREVIEW_ORIGIN),verifyGateway(OLD_ORIGIN),verifyGateway(PROJECT_ORIGIN)])
 if(checks.some(x=>x.state!=='verified'))throw Error('Exact prior immutable or candidate comparison failed; no upload')
 // Canonical OLD HTML was separately captured and compared by the authorized release coordinator.
 // Do not repeat a known CI-only access denial to that baseline; canonical post-release is tested below.
 requireSameProject(await api(fetch,'',env.CLOUDFLARE_API_TOKEN),OLD_ID,p.fingerprint)
 requireNoConflict(await api(fetch,'/deployments?env=production&per_page=25',env.CLOUDFLARE_API_TOKEN),prior,head)
 await verifyMain(env)
 console.log(JSON.stringify({exact_release_commit:head,review_source:SOURCE,rollback_id:OLD_ID,preview_id:review.id,canonical_before:OLD_ID,configuration:p.configuration,automatic_production:false,preflight_exact:true}))
 if(JSON.stringify(gatewayRoutes)!==JSON.stringify({version:1,include:['/v1/store/public-catalog','/v1/store/account-readiness','/v1/store/session','/v1/store/enrollment'],exclude:[]}))throw Error('Unexpected exact four-route manifest')
 await writeFile(resolve(dist,'_routes.json'),JSON.stringify(gatewayRoutes)+'\n',{flag:'wx'})
 const deployEnv={...env};delete deployEnv.GH_READ_TOKEN
 const deploy=spawnSync('npx',['--offline','--yes','wrangler@4.170.0','pages','deploy',dist,'--project-name',PROJECT,'--branch','main','--commit-hash',head],{cwd:root,env:deployEnv,stdio:'inherit'})
 if(deploy.status!==0)throw Error('Guarded upload outcome uncertain; no retry')
 console.log(JSON.stringify({upload_completed:true,production_commit:head,rollback_id:OLD_ID,verification_pending:true}))
 const row=await waitForExactProduction(env),origin=immutable(row.url)
 console.log(JSON.stringify({canonical_deployment:row.id,immutable:origin,verification_pending:true}))
 await sleep(90000)
 requireSameProject(await api(fetch,'',env.CLOUDFLARE_API_TOKEN),row.id,p.fingerprint)
 const proof={},targets=[['immutable',origin],['project_alias',PROJECT_ORIGIN],['canonical_custom_domain',CANONICAL]]
 for(const [key,target] of targets)proof[key]=await verifyPublicPair(target,assets)
 const defects=targets.filter(([key])=>isDefect(proof[key]))
 if(defects.length){
  console.log(JSON.stringify({propagation_recheck: defects.map(([key])=>key),first_proof:proof}))
  await sleep(30000)
  for(const [key,target] of defects)proof[key]=await verifyPublicPair(target,assets)
 }
 console.log(JSON.stringify({post_upload_proof:proof,deployment_id:row.id}))
 const defect=Object.values(proof).some(v=>v.assets.state==='defect'||v.gateway.state==='defect')
 let rolledBack=false
 if(defect){try{rolledBack=await rollbackConfirmedDefect(env,row,p.fingerprint)}catch{console.error('Guarded rollback unable to verify; production needs inspection')}}
 else {await verifyMain(env);await requireNoOtherProduction(env,row,prior);requireSameProject(await api(fetch,'',env.CLOUDFLARE_API_TOKEN),row.id,p.fingerprint)}
 const accepted=!defect&&Object.values(proof).every(v=>v.assets.state==='verified'&&v.gateway.state==='verified')
 console.log(JSON.stringify({production_commit:head,review_source:SOURCE,deployment_id:row.id,immutable:origin,rollback_id:OLD_ID,
  production_deployed:true,rollback_performed:rolledBack,confirmed_defect:defect,release_accepted:accepted,canonical_pending:!accepted&&!defect,proof,
  binding_changes_performed:false,checkout_enabled:false,product_publication_changed:false}))
 if(!accepted)process.exitCode=1
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
 main().catch(error=>{const m=typeof error?.message==='string'&&/^(Exact |Current |Another |Production |GitHub |Unexpected |Existing |Pages |Local |Unable |Guarded |Multiple )/.test(error.message)?error.message:'Guarded release blocked; inspect canonical before retry';console.error(m);process.exitCode=1})
}
