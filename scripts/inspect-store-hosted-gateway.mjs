import {pathToFileURL} from 'node:url'
import {resolve} from 'node:path'
// Pinned to the prior verified release's account/project; no upload code imported.
export const ACCOUNT='03713ca2567633c4ab85e5ab8ef47cde'
const PROJECT='domislink-store', BRANCH='review/ca-com0001-0030-store'
import {planDisabledCatalogPreview} from './public-catalog-gateway-preview.mjs'

// This is a bounded diagnostic of the already uploaded review candidate, not a release.
export const DIAGNOSTIC_BRANCH='review/store-hosted-gateway-readonly'
export const REVIEW_SHA='5bda01e1892d38956488aa388142079ae26a0fd3'
const PREVIEW='https://451690ba.domislink-store.pages.dev'
const CANONICAL='https://webstore.domislink.com'
const PRODUCTION_ID='89715a67-9bd7-4670-a6ff-bed0deb8de38'
const base='https://api.cloudflare.com/client/v4/accounts/'+ACCOUNT+'/pages/projects/'+PROJECT
const knownErrors=new Set(['published_catalog_unavailable','invalid_catalog_query','storefront_unavailable','not_found','method_not_allowed'])
function requireTarget(env){
 if(env.GITHUB_REPOSITORY!=='amaechiu-del/domislink-store'||env.GITHUB_REF!=='refs/heads/'+DIAGNOSTIC_BRANCH||
 env.CLOUDFLARE_ACCOUNT_ID!==ACCOUNT||!env.CLOUDFLARE_API_TOKEN)throw Error('Exact diagnostic target or existing Pages token unavailable')
}
const request=(fetcher,url,headers={})=>fetcher(url,{method:'GET',headers,redirect:'error',cache:'no-store',credentials:'omit',signal:AbortSignal.timeout(15000)})
async function apiRead(fetcher,url,token){
 const r=await request(fetcher,url,{Authorization:'Bearer '+token,Accept:'application/json'})
 if(!r.ok)throw Error('Cloudflare project read failed: HTTP '+r.status)
 const data=await r.json()
 if(data?.success!==true)throw Error('Cloudflare project read failed')
 return data.result
}
async function knownError(response){
 if(response.ok||!response.body)return null
 const length=response.headers.get('Content-Length')
 if(length!==null&&(!/^\d+$/.test(length)||Number(length)>16384)){await response.body.cancel();return null}
 const reader=response.body.getReader(),decoder=new TextDecoder('utf-8',{fatal:true})
 let bytes=0,raw=''
 try{
   for(;;){const {done,value}=await reader.read()
    if(done){raw+=decoder.decode();break}
    bytes+=value.length
    if(bytes>16384){await reader.cancel();return null}
    raw+=decoder.decode(value,{stream:true})
   }
   const error=JSON.parse(raw)?.error
   return knownErrors.has(error)?error:'unrecognized'
 }catch{return 'invalid_json'}finally{reader.releaseLock()}
}
async function probe(fetcher,origin,path){
 try{
  const response=await request(fetcher,origin+path,{Accept:'application/json'})
  const ct=response.headers.get('Content-Type')??''
  const mime=/^application\/json(?:\s*;|$)/i.test(ct)?'json':/^text\/html(?:\s*;|$)/i.test(ct)?'html':ct?'other':'missing'
  const cache=response.headers.get('Cache-Control')??''
  const error=mime==='json'?await knownError(response):null
  if(response.body&&!response.body.locked&&!response.bodyUsed)await response.body.cancel()
  return {http:response.status,mime,no_store:cache.split(',').some(v=>v.trim().toLowerCase()==='no-store'),
          exact_no_store:cache==='no-store',error}
 }catch{return {http:null,mime:'unavailable',no_store:false,exact_no_store:false,error:null}}
}
export async function inspectHostedGateway(env,fetcher=fetch){
 requireTarget(env)
 const project=await apiRead(fetcher,base,env.CLOUDFLARE_API_TOKEN)
 if(project?.source?.config?.production_branch&&project.source.config.production_branch!=='main')throw Error('Unexpected Pages source production branch')
 if(project?.source?.config?.owner&&project.source.config.owner!=='amaechiu-del')throw Error('Unexpected Pages repository owner')
 if(project?.source?.config?.repo_name&&project.source.config.repo_name!=='domislink-store')throw Error('Unexpected Pages repository')
 const plan=planDisabledCatalogPreview(project)
 if(plan.canonical_id!==PRODUCTION_ID)throw Error('Production deployment changed since approved evidence; diagnostic stopped')
 const deployments=await apiRead(fetcher,base+'/deployments?per_page=25',env.CLOUDFLARE_API_TOKEN)
 const deployment=Array.isArray(deployments)&&deployments.find(row=>row?.environment==='preview'&&row.deployment_trigger?.metadata?.branch===BRANCH&&row.deployment_trigger?.metadata?.commit_hash===REVIEW_SHA&&row.latest_stage?.status==='success'&&typeof row.url==='string'&&row.url.replace(/\/$/,'')===PREVIEW)
 if(!deployment||deployment.url.replace(/\/$/,'')!==PREVIEW)throw Error('Exact previously uploaded immutable preview unavailable')
 const canonicalUnbound=plan.production.binding_present===false&&['absent','disabled'].includes(plan.production.gate)
 const skipped={http:null,mime:'skipped_unverified_binding',no_store:false,exact_no_store:false,error:null}
 const [valid,duplicate,productionCatalog,productionSession]=await Promise.all([
  probe(fetcher,PREVIEW,'/v1/store/public-catalog?country=US'),
  probe(fetcher,PREVIEW,'/v1/store/public-catalog?country=US&country=GB'),
  canonicalUnbound?probe(fetcher,CANONICAL,'/v1/store/public-catalog?country=US'):skipped,
  canonicalUnbound?probe(fetcher,CANONICAL,'/v1/store/session'):skipped
 ])
 const validResponse=valid.http===503&&valid.mime==='json'&&valid.error==='published_catalog_unavailable'
 const duplicateResponse=duplicate.http===400&&duplicate.mime==='json'&&duplicate.error==='invalid_catalog_query'
 return {review_commit:REVIEW_SHA,preview:PREVIEW,project:PROJECT,production_branch:'main',custom_domain_listed:Array.isArray(project.domains)&&project.domains.includes('webstore.domislink.com'),
  configuration:{preview:plan.preview,production:plan.production},prior_canonical_matched:true,
  preview_valid:valid,preview_duplicate:duplicate,production_catalog:productionCatalog,production_session:productionSession,
  original_disabled_gate_pass:validResponse&&valid.exact_no_store&&duplicateResponse,
  disabled_no_store_contract_pass:validResponse&&valid.no_store&&duplicateResponse,
  release_accepted:false,scope:'read_only_diagnostic_no_activation'}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
 inspectHostedGateway(process.env).then(r=>console.log(JSON.stringify(r))).catch(e=>{
  // All explicit preflight errors are bounded strings; never echo a raw network error.
  const message=typeof e?.message==='string'&&/^(Exact |Unexpected |Production |Cloudflare |Pages |Existing |Canonical )/.test(e.message)?e.message:'Read-only diagnostic unavailable'
  console.error(message);process.exitCode=1
 })
}
