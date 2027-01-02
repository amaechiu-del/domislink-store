// Owner-local, read-only discovery. Never deploy, modify bindings, upload
// objects, or execute arbitrary SQL. Keep the report outside the public repo.
import { writeFile, readdir, realpath } from 'node:fs/promises'
import { resolve, dirname, basename } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { PROJECT } from './deploy-store-preview.mjs'

const base='https://api.cloudflare.com/client/v4'
const accountId=/^[a-f0-9]{32}$/
const databaseId=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/
const name=/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,127}$/
const storeName=/(?:^|[-_])(?:store|webstore|marketplace)(?:[-_]|$)/i
const validText=v=>typeof v==='string'&&v.length>0&&v.length<=128&&!/[\u0000-\u001f\u007f]/.test(v)
const enc=encodeURIComponent
const ledgerSQL='SELECT name FROM d1_migrations ORDER BY id'
class ReadError extends Error {constructor(status){super('Cloudflare read unavailable');this.status=status}}
function client(token,fetcher){
 if(!validText(token))throw Error('Existing scoped Cloudflare read token required')
 return async (path,{ledger=false}={})=>{
  if(typeof path!=='string'||!path.startsWith('/')||path.startsWith('//'))throw Error('Invalid API path')
  const response=await fetcher(base+path,{method:ledger?'POST':'GET',
   headers:{Authorization:'Bearer '+token,Accept:'application/json',...(ledger?{'Content-Type':'application/json'}:{})},
   ...(ledger?{body:JSON.stringify({sql:ledgerSQL})}:{}),redirect:'error',cache:'no-store',signal:AbortSignal.timeout(12000)})
  if(!response.ok)throw new ReadError(response.status)
  const data=await response.json()
  if(data.success!==true)throw new ReadError(response.status)
  return data
 }
}
async function list(read,path){
 const rows=[]
 for(let page=1;page<=100;page++){
  const result=await read(path+(path.includes('?')?'&':'?')+'page='+page+'&per_page=50')
  if(!Array.isArray(result.result))throw Error('Unexpected account list response')
  rows.push(...result.result)
  const info=result.result_info
  if(Number.isInteger(info?.total_pages)?page>=info.total_pages:
      Number.isInteger(info?.total_count)?rows.length>=info.total_count:result.result.length<50)return rows
 }
 throw Error('Incomplete paginated inventory')
}
const status=e=>Number.isInteger(e?.status)?'http_'+e.status:'unavailable'
async function visibleWorkers(read,root){
 // The current Workers API returns immutable id AND script name, and is
 // paginated. Do not use its UUID as the legacy settings route script name.
 // The deprecated scripts list does not document page/per_page parameters;
 // treating it as paginated can repeat a large account's full inventory.
 try{
  const rows=await list(read,root+'/workers/workers')
  const names=rows.map(row=>row.name)
  if(names.some(w=>!name.test(w??''))||new Set(names).size!==names.length)throw Error('Invalid modern Worker inventory')
  return {source:'modern',workers:names.map(id=>({id}))}
 }catch(modernError){
  try{
   const result=await read(root+'/workers/scripts')
   if(!Array.isArray(result.result)||result.result.some(x=>!name.test(x.id??''))||new Set(result.result.map(x=>x.id)).size!==result.result.length||
      (Number.isInteger(result.result_info?.total_count)&&result.result_info.total_count>result.result.length)||
      (Number.isInteger(result.result_info?.total_pages)&&result.result_info.total_pages>1))throw Error('Invalid legacy Worker inventory')
   return {source:'legacy_single_response',workers:result.result,modern_status:status(modernError)}
  }catch(legacyError){
   const err=new Error('Worker inventory unavailable')
   err.modern_status=status(modernError)
   err.legacy_status=status(legacyError)
   throw err
  }
 }
}
function gateway(project,environment){
 const p=project?.deployment_configs?.[environment]
 if(!p)return {state:'unknown',service:null}
 const service=p.services?.STORE_CATALOG_API?.service
 return {state:p.env_vars?.STORE_PUBLIC_CATALOG_GATEWAY_ENABLED?.value==='true'?'enabled':
  p.env_vars?.STORE_PUBLIC_CATALOG_GATEWAY_ENABLED?.value==='false'?'disabled':'unset',
  mode:['production','preview'].includes(p.env_vars?.STORE_PUBLIC_CATALOG_GATEWAY_MODE?.value)?p.env_vars.STORE_PUBLIC_CATALOG_GATEWAY_MODE.value:null,
  service:typeof service==='string'&&name.test(service)?service:null}
}
async function inspectWorker(read,root,worker,migrations,includeLedger){
 const evidence={worker,configuration:'unverified',database:null,bucket:null,tenant:null,checkout_mode:null,
  public_catalog_enabled:false,migrations:{status:'not_checked'},private_bucket:false}
 let b
 try{
  const result=(await read(root+'/workers/scripts/'+enc(worker)+'/settings')).result
  const bindings=result?.bindings
  if(!Array.isArray(bindings)||new Set(bindings.map(x=>x.name)).size!==bindings.length)throw Error('Invalid bindings')
  b=Object.fromEntries(bindings.map(x=>[x.name,x]))
 }catch(e){evidence.configuration=status(e);return evidence}
 const db=b.STORE_DB, r2=b.STORE_DOWNLOADS, tenant=b.STORE_TENANT_ID
 // Exact Store binding names are a candidate signature, not proof of ownership.
 evidence.store_binding_signature=Boolean(db||r2||tenant)
 if(db?.type!=='d1'||!databaseId.test(db.id??'')||r2?.type!=='r2_bucket'||!name.test(r2.bucket_name??'')||
    tenant?.type!=='plain_text'||!validText(tenant.text))return evidence
 evidence.configuration='store_bindings_observed';evidence.tenant=tenant.text
 evidence.checkout_mode=['disabled','sandbox','live'].includes(b.STORE_CHECKOUT_MODE?.text)?b.STORE_CHECKOUT_MODE.text:null
 evidence.public_catalog_enabled=b.STORE_PUBLIC_CATALOG_ENABLED?.type==='plain_text'&&b.STORE_PUBLIC_CATALOG_ENABLED.text==='true'
 evidence.database={id:db.id,status:'unverified'}
 evidence.bucket={name:r2.bucket_name,status:'unverified'}
 const dbPath=root+'/d1/database/'+enc(db.id)
 const bucketPath=root+'/r2/buckets/'+enc(r2.bucket_name)+'/domains'
 try{
  const d=(await read(dbPath)).result
  if(d?.uuid!==db.id||!validText(d.name))throw Error('Database identity mismatch')
  evidence.database={id:db.id,name:d.name,status:'identity_matched'}
 }catch(e){evidence.database.status=status(e)}
 try{
  // Inspect both managed and custom domain access, never read object data.
  const managed=(await read(bucketPath+'/managed')).result
  const custom=(await read(bucketPath+'/custom')).result
  if(typeof managed?.enabled!=='boolean'||!Array.isArray(custom?.domains)||
   custom.domains.some(x=>typeof x.enabled!=='boolean'))throw Error('Unknown bucket exposure')
  evidence.private_bucket=managed.enabled===false&&custom.domains.every(x=>!x.enabled)
  evidence.bucket.status=evidence.private_bucket?'public_domains_disabled':'public_domain_enabled'
 }catch(e){evidence.bucket.status=status(e)}
 if(includeLedger&&evidence.database.status==='identity_matched'){
  try{
   const result=(await read(dbPath+'/query',{ledger:true})).result
   if(!Array.isArray(result)||result.length!==1||result[0]?.success!==true||!Array.isArray(result[0].results))throw Error('Ledger unavailable')
   const applied=result[0].results.map(x=>x.name)
   if(applied.some(x=>typeof x!=='string'||!/^\d{4}_[a-z0-9_]+\.sql$/.test(x))||new Set(applied).size!==applied.length)throw Error('Invalid ledger')
   const expected=migrations.slice().sort()
   const missing=expected.filter(x=>!applied.includes(x)),unexpected=applied.filter(x=>!expected.includes(x))
   const orderMatches=applied.every((x,i)=>x===expected[i])
   evidence.migrations={status:!missing.length&&!unexpected.length&&orderMatches?'exact':'review_required',
    applied_count:applied.length,missing,unexpected,order_matches:orderMatches}
  }catch(e){evidence.migrations={status:status(e)}}
 }
 return evidence
}
export async function discoverStoreBackend({token,migrations,includeLedger=false,inspectAllBindings=false},fetcher=fetch){
 if(!Array.isArray(migrations)||!migrations.length||migrations.some(x=>typeof x!=='string'||!/^\d{4}_[a-z0-9_]+\.sql$/.test(x))||new Set(migrations).size!==migrations.length)throw Error('Expected exact local migration filenames')
 const read=client(token,fetcher)
 const accounts=await list(read,'/accounts')
 if(accounts.some(x=>!accountId.test(x.id??''))||new Set(accounts.map(x=>x.id)).size!==accounts.length)throw Error('Invalid account inventory')
 const report={scope:'read_only_discovery',account_count:accounts.length,accounts:[],activation_authorized:false,release_accepted:false}
 for(const {id} of accounts){
  const root='/accounts/'+id
  const entry={account_id:id,pages:{status:'unverified'},worker_scan:'unverified',candidates:[]}
  try{
   const project=(await read(root+'/pages/projects/'+PROJECT)).result
   if(project?.name!==PROJECT||project.production_branch!=='main')throw Error('Unexpected Pages identity')
   entry.pages={status:'project_matched',production:gateway(project,'production'),preview:gateway(project,'preview')}
  }catch(e){entry.pages.status=status(e)}
  try{
   const inventory=inspectAllBindings?await visibleWorkers(read,root):{workers:await list(read,root+'/workers/scripts')}
   const {workers}=inventory
   if(inventory.source)entry.worker_inventory_source=inventory.source
   if(inventory.modern_status)entry.modern_inventory_status=inventory.modern_status
   if(workers.some(x=>!name.test(x.id??''))||new Set(workers.map(x=>x.id)).size!==workers.length)throw Error('Invalid Worker inventory')
   const bound=[entry.pages.production?.service,entry.pages.preview?.service].filter(Boolean)
   const candidates=workers.map(x=>x.id).filter(w=>storeName.test(w)||bound.includes(w))
   // Do not claim differently named Workers were inspected.
   entry.worker_scan='named_and_gateway_bound_candidates'
   entry.worker_count=workers.length
   entry.uninspected_worker_count=workers.length-candidates.length
   entry.unresolved_gateway_services=bound.filter(w=>!workers.some(x=>x.id===w))
   if(inspectAllBindings){
    // Read each visible Worker's settings, including non-Store names. No source,
    // unrelated secret values, database rows or object contents are requested.
    entry.worker_scan='all_visible_worker_bindings'
    entry.uninspected_worker_count=0
    entry.non_store_binding_count=0
    entry.unverified_binding_count=0
    for(const worker of workers.map(w=>w.id)){
     const evidence=await inspectWorker(read,root,worker,migrations,includeLedger)
     if(candidates.includes(worker)||evidence.store_binding_signature===true)entry.candidates.push(evidence)
     if(evidence.store_binding_signature===false)entry.non_store_binding_count++
     if(evidence.store_binding_signature===undefined)entry.unverified_binding_count++
    }
   }else for(const worker of candidates)entry.candidates.push(await inspectWorker(read,root,worker,migrations,includeLedger))
  }catch(e){
   entry.worker_scan=status(e)
   if(e.modern_status)entry.modern_inventory_status=e.modern_status
   if(e.legacy_status)entry.legacy_inventory_status=e.legacy_status
  }
  if(inspectAllBindings){
   // Metadata only. A first-page inventory does not establish complete scope
   // or authorize operating an unbound database or bucket.
   for(const [key,path] of [['d1_inventory',root+'/d1/database?page=1&per_page=50'],['r2_inventory',root+'/r2/buckets?per_page=50']]){
    try{
     const result=(await read(path)).result
     const rows=key==='r2_inventory'?result?.buckets:result
     if(!Array.isArray(rows))throw Error('Invalid storage inventory')
     entry[key]={status:'read',first_page_count:rows.length,store_name_count:rows.filter(x=>typeof x.name==='string'&&storeName.test(x.name)).length,scope_complete:false}
    }catch(e){entry[key]={status:status(e)}}
   }
  }
  report.accounts.push(entry)
 }
 return report
}
async function main(){
 const [output,...flags]=process.argv.slice(2)
 if(!output||flags.some(x=>x!=='--ledger')||flags.length>1)throw Error('Usage: node scripts/discover-store-backend.mjs <private-output.json> [--ledger]')
 // Refuse to leave real resource identifiers in the source repository.
 const requested=resolve(output)
 const destination=resolve(await realpath(dirname(requested)),basename(requested))
 const repo=await realpath(fileURLToPath(new URL('../',import.meta.url)))
 if(destination===repo||destination.startsWith(repo+'/'))throw Error('Write discovery report outside repository')
 const migrations=(await readdir(new URL('../apps/api/migrations/',import.meta.url))).filter(x=>x.endsWith('.sql'))
 const report=await discoverStoreBackend({token:process.env.STORE_WORKERS_READ_TOKEN,migrations,includeLedger:flags.includes('--ledger')})
 await writeFile(destination,JSON.stringify(report,null,2)+'\n',{mode:0o600,flag:'wx'})
 console.log(JSON.stringify({accounts:report.account_count,pages_projects:report.accounts.filter(x=>x.pages.status==='project_matched').length,
  candidates:report.accounts.reduce((n,x)=>n+x.candidates.length,0),activation_authorized:false,release_accepted:false}))
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
 try{await main()}catch(e){console.error('Discovery blocked: '+(e instanceof ReadError?status(e):'review token, inputs and private output path'));process.exitCode=1}
}
