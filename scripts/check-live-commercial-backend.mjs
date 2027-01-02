// Read-only live evidence. Public Actions output contains only fixed status
// labels, booleans and counts, never API bodies, identifiers or credentials.
import {readdir} from 'node:fs/promises'
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import {ACCOUNT,PROJECT} from './deploy-store-preview.mjs'
import {OLD_ID,verifyGateway} from './deploy-store-production-acquisition.mjs'
import {discoverStoreBackend} from './discover-store-backend.mjs'

const api='https://api.cloudflare.com/client/v4'
const root='/accounts/'+ACCOUNT
const project=root+'/pages/projects/'+PROJECT
const canonical='https://webstore.domislink.com'
const release='c9aeb12aa62b92c5350575982a710f999c0fa4c9'
const branch='review/webstore-commercial-backend-discovery'
const repository='amaechiu-del/domislink-store'
const status=v=>typeof v==='string'&&/^(?:http_[1-5][0-9]{2}|unavailable|not_checked|exact|review_required|identity_matched|project_matched|store_bindings_observed|named_and_gateway_bound_candidates|all_visible_worker_bindings|public_domains_disabled|public_domain_enabled|unverified)$/.test(v)?v:'unavailable'
const bool=v=>typeof v==='boolean'?v:null
const count=v=>Number.isSafeInteger(v)&&v>=0?v:null
const inventory=v=>({status:v?.status==='read'?'read':status(v?.status),first_page_count:count(v?.first_page_count),store_name_count:count(v?.store_name_count),scope_complete:false})
const gate=v=>v==='true'?'enabled':v==='false'?'disabled':v===undefined?'absent':'unknown'
const mode=v=>['preview','production'].includes(v)?v:v===undefined?'absent':'unknown'
const domainStatus=v=>['active','pending','initializing','deactivated','blocked','error','verifying'].includes(v)?v:'unknown'
const routeInfo=(p,service,enabled,m)=>({
 configuration_present:!!p,
 binding_present:typeof p?.services?.[service]?.service==='string'&&!!p.services[service].service,
 gate:p?gate(p.env_vars?.[enabled]?.value):'unknown',
 mode:p?mode(p.env_vars?.[m]?.value):'unknown'
})
const config=p=>({
 catalog:routeInfo(p,'STORE_CATALOG_API','STORE_PUBLIC_CATALOG_GATEWAY_ENABLED','STORE_PUBLIC_CATALOG_GATEWAY_MODE'),
 account:routeInfo(p,'STORE_ACCOUNT_API','STORE_ACCOUNT_GATEWAY_ENABLED','STORE_ACCOUNT_GATEWAY_MODE')
})
const sameProject=p=>p?.name===PROJECT&&p.production_branch==='main'&&p.source?.config?.owner==='amaechiu-del'&&p.source?.config?.repo_name===PROJECT
class Unavailable extends Error{constructor(code){super('metadata unavailable');this.code=code}}
const unavailable=e=>Number.isInteger(e?.code)&&e.code>=100&&e.code<=599?'http_'+e.code:'unavailable'
async function metadata(token,path,fetcher){
 if(!token)throw new Unavailable()
 const r=await fetcher(api+path,{method:'GET',headers:{Authorization:'Bearer '+token,Accept:'application/json'},redirect:'error',cache:'no-store',signal:AbortSignal.timeout(15000)})
 if(!r.ok)throw new Unavailable(r.status)
 const v=await r.json()
 if(v?.success!==true)throw new Unavailable(r.status)
 return v.result
}
async function read(token,path,fetcher,transform){
 try{return {status:'read',...transform(await metadata(token,path,fetcher))}}
 catch(e){return {status:unavailable(e)}}
}
function firstPage(rows){
 if(!Array.isArray(rows))throw Error('Unexpected inventory')
 return {first_page_count:rows.length,scope_complete:false}
}
export function sanitizeDiscovery(report){
 return {
  account_count:count(report.account_count),
  accounts:report.accounts.map(a=>({
   pages_status:status(a.pages?.status),
   worker_scan:status(a.worker_scan),
   worker_inventory_source:['modern','legacy_single_response'].includes(a.worker_inventory_source)?a.worker_inventory_source:null,
   modern_inventory_status:status(a.modern_inventory_status),
   legacy_inventory_status:status(a.legacy_inventory_status),
   worker_count:count(a.worker_count),
   uninspected_worker_count:count(a.uninspected_worker_count),
   non_store_binding_count:count(a.non_store_binding_count),
   unverified_binding_count:count(a.unverified_binding_count),
   d1_inventory:inventory(a.d1_inventory),r2_inventory:inventory(a.r2_inventory),
   unresolved_gateway_service_count:count(a.unresolved_gateway_services?.length),
   candidates:a.candidates.map(c=>({
    configuration:status(c.configuration),tenant_configured:typeof c.tenant==='string'&&!!c.tenant,
    database_status:status(c.database?.status),bucket_status:status(c.bucket?.status),
    private_bucket:bool(c.private_bucket),checkout_mode:['disabled','sandbox','live'].includes(c.checkout_mode)?c.checkout_mode:null,
    public_catalog_enabled:bool(c.public_catalog_enabled),ledger_status:status(c.migrations?.status),
    applied_migrations:count(c.migrations?.applied_count)
   }))
  })),
  activation_authorized:false
 }
}
export async function checkLive({pagesToken,workersToken,migrations},fetcher=fetch){
 const p=await read(pagesToken,project,fetcher,p=>{
  if(!sameProject(p))throw Error('Wrong project')
  const d=p.canonical_deployment
  return {project_matched:true,expected_commit:d?.deployment_trigger?.metadata?.commit_hash===release,
   canonical_deployment_success:d?.latest_stage?.status==='success',canonical_uses_functions:bool(d?.uses_functions),
   canonical_domain_attached:Array.isArray(p.domains)&&p.domains.includes('webstore.domislink.com'),
   production:config(p.deployment_configs?.production),preview:config(p.deployment_configs?.preview)}
 })
 const [domain,rollback,workers,d1,r2]=await Promise.all([
  read(pagesToken,project+'/domains/webstore.domislink.com',fetcher,d=>({domain_matched:d?.name==='webstore.domislink.com',domain_status:domainStatus(d?.status),verification_status:domainStatus(d?.verification_data?.status),validation_status:domainStatus(d?.validation_data?.status)})),
  read(pagesToken,project+'/deployments/'+OLD_ID,fetcher,d=>({rollback_id_matched:d?.id===OLD_ID,production:d?.environment==='production',successful:d?.latest_stage?.status==='success'})),
  read(pagesToken,root+'/workers/scripts?page=1&per_page=50',fetcher,firstPage),
  read(pagesToken,root+'/d1/database?page=1&per_page=50',fetcher,firstPage),
  read(pagesToken,root+'/r2/buckets?per_page=50',fetcher,d=>firstPage(d?.buckets))
 ])
 let discovery={status:'existing_scoped_token_not_configured'}
 if(workersToken){
  try{discovery={status:'read',...sanitizeDiscovery(await discoverStoreBackend({token:workersToken,migrations,includeLedger:true,inspectAllBindings:true},fetcher))}}
  catch(e){discovery={status:Number.isInteger(e?.status)?status('http_'+e.status):'unavailable'}}
 }
 let public_gateway={state:'pending',checks:[]},root_http=null
 try{const r=await fetcher(canonical+'/',{method:'GET',redirect:'error',cache:'no-store',signal:AbortSignal.timeout(15000)});root_http=r.status;await r.body?.cancel()}catch{}
 try{const r=await verifyGateway(canonical,fetcher);public_gateway={state:r.state,checks:r.checks.map(c=>({path:c.path,http:c.http,expected:c.expected,mime_json:c.mime_json,exact_no_store:c.exact_no_store,error_matches:c.error_matches}))}}catch{}
 return {read_only:true,production_project:p,domain,rollback,primary_pages_credential_scope:{workers,d1,r2},scoped_backend_discovery:discovery,public:{root_http,gateway:public_gateway},backup_verified:false,release_accepted:false,mutations:0}
}
async function main(){
 if(process.env.GITHUB_REPOSITORY!==repository||process.env.GITHUB_REF!=='refs/heads/'+branch||process.env.GITHUB_EVENT_NAME!=='push'||process.env.GITHUB_RUN_ATTEMPT!=='1'||process.env.EVENT_BEFORE!=='aab57664e5066a262bfcbe5a9b04d6b9a2bf74c5')throw Error('Read-only workflow guard')
 const migrations=(await readdir(new URL('../apps/api/migrations/',import.meta.url))).filter(x=>x.endsWith('.sql'))
 const result=await checkLive({pagesToken:process.env.STORE_PAGES_PREVIEW_TOKEN,workersToken:process.env.STORE_WORKERS_READ_TOKEN,migrations})
 console.log('LIVE_BACKEND_EVIDENCE '+JSON.stringify(result))
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
 try{await main()}catch{console.error('Live read-only check failed before safe evidence was produced');process.exitCode=1}
}
