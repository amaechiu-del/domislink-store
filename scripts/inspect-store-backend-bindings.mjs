import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import {planDisabledCatalogPreview} from './public-catalog-gateway-preview.mjs'
const ACCOUNT='03713ca2567633c4ab85e5ab8ef47cde',PROJECT='domislink-store',REPO='amaechiu-del/domislink-store'
const DIAGNOSTIC_REF='refs/heads/review/store-hosted-gateway-readonly'
const BRANCH='review/webstore-hosted-preview-pr6-4f6a56c'
const SOURCE='4f6a56cbbccbccd8e00d87a94ff036ca538fb08e',WRAPPER='a1cc6b7604772c2abb28affe9b49fe4083e6844a'
const PROD='54fac079-f220-4ae8-a4c7-9fe9fe8c1530'
const accountApi='https://api.cloudflare.com/client/v4/accounts/'+ACCOUNT
const endpoint=accountApi+'/pages/projects/'+PROJECT
const isName=v=>typeof v==='string'&&/^[a-z0-9][a-z0-9_-]{0,127}$/.test(v)
const storeName=v=>isName(v)&&/(?:^|[-_])(?:store|webstore)(?:[-_]|$)/.test(v)
const immutable=v=>typeof v==='string'&&/^https:\/\/[a-f0-9]{8}\.domislink-store\.pages\.dev\/?$/.test(v)?new URL(v).origin:null
const get=(fetcher,url,headers={})=>fetcher(url,{method:'GET',headers,credentials:'omit',cache:'no-store',redirect:'error',signal:AbortSignal.timeout(15000)})
function guard(env){
 if(env.GITHUB_REPOSITORY!==REPO||env.GITHUB_REF!==DIAGNOSTIC_REF||env.CLOUDFLARE_ACCOUNT_ID!==ACCOUNT||!env.CLOUDFLARE_API_TOKEN||env.GITHUB_EVENT_NAME!=='push'||env.GITHUB_RUN_ATTEMPT!=='1'||env.EVENT_BEFORE!=='639f357b4bdd467e98b48fc94313402d2e341155')
  throw Error('Exact read-only inspection target or existing credential unavailable')
}
async function api(fetcher,url,token){
 if(!url.startsWith(accountApi+'/'))throw Error('Unexpected private API target')
 const response=await get(fetcher,url,{Authorization:'Bearer '+token,Accept:'application/json'})
 if(!response.ok){await response.body?.cancel();return {http:response.status,result:null}}
 const data=await response.json()
 return {http:response.status,result:data?.success===true?data.result:null,page_count:Number.isSafeInteger(data?.result_info?.total_pages)?data.result_info.total_pages:null,total_count:Number.isSafeInteger(data?.result_info?.total_count)?data.result_info.total_count:null}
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

export async function scan(token,fetcher=fetch){
 const scripts=await api(fetcher,accountApi+'/workers/scripts',token)
 if(!Array.isArray(scripts.result))return {inventory_http:scripts.http,complete:false,scanned:0,candidates:[]}
 const names=scripts.result.map(r=>r?.id??r?.name)
 if(names.length>100||names.some(n=>!isName(n))||new Set(names).size!==names.length)throw Error('Unexpected Worker inventory; stop before bindings')
 // Search all returned names, including generic Workers, using metadata GET only.
 // Do not log any unrelated worker names, settings, variable values, or secrets.
 const candidates=[],statuses={},failed=[],partial=[]
 let scanned=0
 for(let i=0;i<names.length;i+=3){
   await Promise.all(names.slice(i,i+3).map(async name=>{
     let settings
     try{settings=await api(fetcher,accountApi+'/workers/scripts/'+encodeURIComponent(name)+'/settings',token)}catch{settings={http:null,result:null}}
     const key=String(settings.http);statuses[key]=(statuses[key]??0)+1
     const projected=projectWorkerBindings(settings.result)
     if(!projected){failed.push(name);return}
     scanned++
     const hints=projected.bindings.filter(b=>b.name.startsWith('STORE_'))
     if(hints.length===0)return
     if(!projected.source_contract_match){partial.push({name,bindings:hints});return}
     const entry={name,settings_http:settings.http,...projected}
     const raw=settings.result.bindings
     entry.tenant_configured=raw.some(b=>b?.name==='STORE_TENANT_ID'&&b.type==='plain_text'&&typeof b.text==='string'&&b.text.trim().length>0)
     entry.oidc_client_configured=raw.some(b=>b?.name==='STORE_OIDC_CLIENT_ID'&&b.type==='plain_text'&&typeof b.text==='string'&&b.text.trim().length>0)
     const domains=await api(fetcher,accountApi+'/workers/domains?'+new URLSearchParams({service:name}),token)
     entry.domains_http=domains.http
     if(Array.isArray(domains.result))entry.domains=domains.result.filter(d=>d.service===name&&typeof d.hostname==='string'&&/^[a-z0-9.-]+\.domislink\.com$/.test(d.hostname)).map(d=>({hostname:d.hostname,environment:isName(d.environment)?d.environment:'unverified',enabled:d.enabled===true}))
     candidates.push(entry)
   }))
   // Stop on authorization/rate limit responses rather than repeatedly interrogating denied metadata.
   if(statuses['401']||statuses['403']||statuses['429'])break
 }
 return {inventory_http:scripts.http,inventory_count:names.length,scanned,settings_status_counts:statuses,complete:scanned===names.length&&(scripts.page_count===null||scripts.page_count<=1)&&(scripts.total_count===null||scripts.total_count===names.length),pagination:{total_pages:scripts.page_count,total_count:scripts.total_count},candidates,partial,failed_count:failed.length,not_scanned_count:names.length-scanned-failed.length,resource_ownership_verified:false}
}
async function checkStore(token,fetcher){
 const p=await api(fetcher,endpoint,token)
 if(!p.result)throw Error('Existing Pages project read unavailable')
 const plan=planDisabledCatalogPreview(p.result)
 if(plan.canonical_id!==PROD||p.result.source?.config?.production_deployments_enabled!==false||p.result.source?.config?.owner!=='amaechiu-del'||p.result.source?.config?.repo_name!==PROJECT||p.result.production_branch!=='main'||[plan.preview,plan.production].some(c=>c.binding_present||c.gate!=='absent'||c.mode!=='absent'))throw Error('Production mapping changed; do not scan')
 return {canonical:plan.canonical_id,preview:plan.preview,production:plan.production,auto_production:false}
}
export async function inspect(env,fetcher=fetch){
 guard(env)
 const before=await checkStore(env.CLOUDFLARE_API_TOKEN,fetcher)
 const result=await scan(env.CLOUDFLARE_API_TOKEN,fetcher)
 const after=await checkStore(env.CLOUDFLARE_API_TOKEN,fetcher)
 if(JSON.stringify(before)!==JSON.stringify(after))throw Error('Project changed during read-only scan')
 return {project:before,primary_account:ACCOUNT,worker_inventory:result,scope:'metadata_get_only',secondary_account_not_queried:true,production_writes:false,resource_queries_not_repeated:'prior D1 HTTP 401 and R2 HTTP 403; resource ownership remains unverified'}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href)
 inspect(process.env).then(r=>console.log(JSON.stringify(r))).catch(()=>{console.error('Read-only Worker inventory unavailable; no changes made');process.exitCode=1})
