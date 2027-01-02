import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import {planDisabledCatalogPreview} from './public-catalog-gateway-preview.mjs'
const ACCOUNT='03713ca2567633c4ab85e5ab8ef47cde',PROJECT='domislink-store',OLD_ID='89715a67-9bd7-4670-a6ff-bed0deb8de38'
const REJECTED_ID='54fac079-f220-4ae8-a4c7-9fe9fe8c1530',PREVIEW_ID='68755a3d-ec68-4028-a375-f75aa3d9aa71'
const REJECTED_ORIGIN='https://54fac079.domislink-store.pages.dev',PREVIEW_ORIGIN='https://68755a3d.domislink-store.pages.dev'
const endpoint='https://api.cloudflare.com/client/v4/accounts/'+ACCOUNT+'/pages/projects/'+PROJECT
const get=(fetcher,url,headers={})=>fetcher(url,{method:'GET',headers,redirect:'error',cache:'no-store',credentials:'omit',signal:AbortSignal.timeout(15000)})
function guard(env){
 if(env.GITHUB_REPOSITORY!=='amaechiu-del/domislink-store'||env.GITHUB_REF!=='refs/heads/review/store-hosted-gateway-readonly'||env.CLOUDFLARE_ACCOUNT_ID!==ACCOUNT||!env.CLOUDFLARE_API_TOKEN)
  throw Error('Exact read-only rollback inspection target unavailable')
}
async function api(fetcher,path,token){
 const r=await get(fetcher,endpoint+path,{Authorization:'Bearer '+token,Accept:'application/json'})
 if(!r.ok)throw Error('Existing Pages metadata read failed')
 const d=await r.json();if(d?.success!==true)throw Error('Existing Pages metadata read failed')
 return d.result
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
function checkedProject(project){
 const plan=planDisabledCatalogPreview(project)
 if(plan.canonical_id!==OLD_ID||project.source?.config?.production_deployments_enabled!==false||
   project.source?.config?.owner!=='amaechiu-del'||project.source?.config?.repo_name!==PROJECT||
   plan.production.binding_present||!['absent','disabled'].includes(plan.production.gate))throw Error('Prior rollback or disabled configuration no longer verified')
 return {canonical_id:plan.canonical_id,automatic_production:false,configuration:{preview:plan.preview,production:plan.production},
   runtime:{preview:safeRuntime(project.deployment_configs.preview),production:safeRuntime(project.deployment_configs.production)},
   preview_script_exists:typeof project.preview_script_name==='string'&&project.preview_script_name.length>0,
   production_script_exists:typeof project.production_script_name==='string'&&project.production_script_name.length>0}
}
export function reviewedDeployment(row,kind){
 const rejected=kind==='rejected',id=rejected?REJECTED_ID:PREVIEW_ID,origin=rejected?REJECTED_ORIGIN:PREVIEW_ORIGIN,branch=rejected?'main':'review/webstore-hosted-preview-pr6-4f6a56c',
 commit=rejected?'16cf8e791c3c4510b9a416e1c3612630dd9ca4ae':'4f6a56cbbccbccd8e00d87a94ff036ca538fb08e',environment=rejected?'production':'preview'
 if(row?.id!==id||row.environment!==environment||row.deployment_trigger?.metadata?.branch!==branch||
   row.deployment_trigger?.metadata?.commit_hash!==commit||row.latest_stage?.status!=='success'||row.skip_reason||row.uses_functions!==true||
   typeof row.url!=='string'||row.url.replace(/\/$/,'')!==origin)throw Error('Exact retained reviewed deployment not found')
 return {id,origin,branch,commit,environment,functions:true,status:'success',runtime_snapshot:safeRuntime(row.deployment_config??row.config)}
}
async function errorMatch(r,expected){
 const reader=r.body?.getReader(),decoder=new TextDecoder('utf-8',{fatal:true})
 if(!reader)return false
 let raw='',bytes=0
 try{for(;;){const {done,value}=await reader.read();if(done){raw+=decoder.decode();return JSON.parse(raw)?.error===expected}bytes+=value.length;if(bytes>16384){await reader.cancel();return false}raw+=decoder.decode(value,{stream:true})}}
 catch{return false}finally{reader.releaseLock()}
}
export async function checkGateway(origin,fetcher=fetch){
 if(![REJECTED_ORIGIN,PREVIEW_ORIGIN].includes(origin))throw Error('Unexpected reviewed immutable origin')
 const checks=[]
 for(const [query,status,error] of [['country=US',503,'published_catalog_unavailable'],['country=US&country=GB',400,'invalid_catalog_query']]){
  try{const r=await get(fetcher,origin+'/v1/store/public-catalog?'+query,{Accept:'application/json'})
   const ct=r.headers.get('content-type')??'',mime=/^application\/json(?:\s*;|$)/i.test(ct)?'json':/^text\/html(?:\s*;|$)/i.test(ct)?'html':ct?'other':'missing'
   const error_matches=r.status===status&&mime==='json'?await errorMatch(r,error):false
   if(!r.bodyUsed&&!r.body?.locked)await r.body?.cancel()
   checks.push({http:r.status,expected_http:status,mime,exact_no_store:r.headers.get('Cache-Control')==='no-store',error_matches})
   if([401,403,429].includes(r.status))break
  }catch{checks.push({http:null,expected_http:status,mime:'unavailable',exact_no_store:false,error_matches:false});break}
 }
 return {checks,passed:checks.length===2&&checks.every(x=>x.http===x.expected_http&&x.mime==='json'&&x.exact_no_store&&x.error_matches)}
}
export async function inspect(env,fetcher=fetch){
 guard(env);const token=env.CLOUDFLARE_API_TOKEN
 const p=checkedProject(await api(fetcher,'',token))
 const rejected=reviewedDeployment(await api(fetcher,'/deployments/'+REJECTED_ID,token),'rejected')
 const rejectedGateway=await checkGateway(REJECTED_ORIGIN,fetcher)
 let comparison=null
 if(!rejectedGateway.passed){
   const preview=reviewedDeployment(await api(fetcher,'/deployments/'+PREVIEW_ID,token),'preview')
   comparison={deployment:preview,gateway:await checkGateway(PREVIEW_ORIGIN,fetcher)}
 }
 const after=checkedProject(await api(fetcher,'',token))
 if(JSON.stringify(after)!==JSON.stringify(p))throw Error('Rollback configuration changed during read-only check')
 return {rollback_still_canonical:true,github_main_commit:'16cf8e791c3c4510b9a416e1c3612630dd9ca4ae',live_source_commit:'ed7cd4fab88f6c61ac0829af8bfd4a76f1238fdf',
   project:p,rejected,rejected_gateway:rejectedGateway,comparison,release_accepted:false,scope:'read_only_rejected_deployment'}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href)
 inspect(process.env).then(r=>console.log(JSON.stringify(r))).catch(()=>{console.error('Read-only rejected deployment check unavailable; no changes made');process.exitCode=1})
