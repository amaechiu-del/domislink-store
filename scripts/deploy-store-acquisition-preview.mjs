import {spawnSync} from 'node:child_process'
import {readFile,realpath,writeFile} from 'node:fs/promises'
import {resolve} from 'node:path'
import {fileURLToPath,pathToFileURL} from 'node:url'
import {createHash} from 'node:crypto'
import {ACCOUNT,PROJECT,existingProject,verifyHostedPreview} from './deploy-store-preview.mjs'
import {gatewayRoutes,planDisabledCatalogPreview,planDisabledAccountPreview,verifyDisabledCatalogPreview,verifyDisabledAccountPreview} from './public-catalog-gateway-preview.mjs'

const root=fileURLToPath(new URL('../',import.meta.url)).replace(/\/$/,'')
export const BRANCH='review/webstore-acquisition-20270102'
const REPO='amaechiu-del/domislink-store'
const endpoint='https://api.cloudflare.com/client/v4/accounts/'+ACCOUNT+'/pages/projects/'+PROJECT
const digest=bytes=>createHash('sha256').update(bytes).digest('hex')
const immutable=value=>typeof value==='string'&&/^https:\/\/[a-f0-9]{8}\.domislink-store\.pages\.dev\/?$/.test(value)?new URL(value).origin:null
const get=(fetcher,url,headers={})=>fetcher(url,{method:'GET',headers,credentials:'omit',redirect:'error',cache:'no-store',signal:AbortSignal.timeout(15000)})
export function validateAcquisitionRef(env,head){
 if(env.GITHUB_REPOSITORY!==REPO||env.GITHUB_REF!=='refs/heads/'+BRANCH||env.GITHUB_EVENT_NAME!=='push'||env.GITHUB_RUN_ATTEMPT!=='1'||env.CLOUDFLARE_ACCOUNT_ID!==ACCOUNT||!env.CLOUDFLARE_API_TOKEN||env.STORE_PREVIEW_UPLOAD_ENABLED!=='true'||!(/^[a-f0-9]{40}$/.test(head??''))||head!==env.GITHUB_SHA||env.VITE_STORE_OIDC_CLIENT_ID||env.VITE_STORE_SANDBOX_CHECKOUT)throw Error('Acquisition preview target is not authorized')
}
export function validateAcquisitionProject(project){
 const catalog=planDisabledCatalogPreview(project),identity=planDisabledAccountPreview(project),config=project?.source?.config
 if(project?.source?.type!=='github'||config?.owner!=='amaechiu-del'||config?.repo_name!=='domislink-store'||config.production_branch!=='main'||config.production_deployments_enabled!==false||!project.domains?.includes('webstore.domislink.com')||catalog.canonical_id!==identity.canonical_id)throw Error('Existing Pages project is not the guarded target')
 if([catalog.preview,catalog.production,identity.preview,identity.production].some(x=>x.binding_present||x.gate!=='absent'||x.mode!=='absent'))throw Error('Catalogue or identity configuration changed; stop')
 if(Object.keys(project.deployment_configs.preview.services??{}).length||Object.keys(project.deployment_configs.production.services??{}).length)throw Error('Unexpected service binding; stop')
 return {canonical:catalog.canonical_id}
}
export function findExactAcquisitionPreview(rows,head){
 if(!Array.isArray(rows))throw Error('Preview deployment inventory unavailable')
 const matches=rows.filter(row=>row.environment==='preview'&&row.deployment_trigger?.metadata?.branch===BRANCH&&row.deployment_trigger?.metadata?.commit_hash===head&&!row.skip_reason)
 if(matches.length>1)throw Error('Duplicate acquisition preview deployments; stop')
 if(!matches.length)return null
 const row=matches[0]
 if(row.latest_stage?.status!=='success'||!immutable(row.url)||row.uses_functions!==true)throw Error('Existing preview not verified; do not retry upload')
 return row
}
async function rows(env){
 const r=await get(fetch,endpoint+'/deployments?per_page=25',{Authorization:'Bearer '+env.CLOUDFLARE_API_TOKEN})
 if(!r.ok)throw Error('Existing preview inventory unavailable')
 const j=await r.json();if(j.success!==true||!Array.isArray(j.result))throw Error('Existing preview inventory unavailable');return j.result
}
async function verifyExtras(origin,dist){
 // The existing helper validates JS/CSS, manifest, worker, 192 icon and offline.
 // Verify the remaining three artifacts byte-for-byte on immutable preview only.
 for(const [path,route] of [['index.html',''],['icons/icon-512.png','icons/icon-512.png'],['icons/maskable-512.png','icons/maskable-512.png']]){
  const r=await get(fetch,origin+'/'+route);if(!r.ok||!(r.headers.get('content-type')??'').startsWith(path.endsWith('.html')?'text/html':'image/png')||digest(Buffer.from(await r.arrayBuffer()))!==digest(await readFile(resolve(dist,path))))throw Error('Exact preview artifact mismatch: '+path)
 }
}
async function main(){
 const env=process.env,head=spawnSync('git',['rev-parse','HEAD'],{cwd:root,encoding:'utf8'}).stdout?.trim()
 validateAcquisitionRef(env,head)
 const prior=validateAcquisitionProject(await existingProject(env))
 const dist=resolve(root,'apps/web/dist');if(await realpath(dist)!==dist)throw Error('Unexpected static output')
 let row=findExactAcquisitionPreview(await rows(env),head)
 if(!row){
  if(spawnSync('node',[resolve(root,'scripts/verify-pages-preview.mjs')],{cwd:root,stdio:'inherit'}).status!==0)throw Error('Public artifact validation failed')
  await writeFile(resolve(dist,'_routes.json'),JSON.stringify(gatewayRoutes)+'\n',{flag:'wx'})
  const args=['--offline','--yes','wrangler@4.170.0','pages','deploy',dist,'--project-name',PROJECT,'--branch',BRANCH,'--commit-hash',head]
  if(spawnSync('npx',args,{cwd:root,stdio:'inherit',env}).status!==0)throw Error('Preview upload uncertain; stop without retry')
  for(let i=0;i<5&&!row;i++){
   row=findExactAcquisitionPreview(await rows(env),head)
   if(!row)await new Promise(r=>setTimeout(r,2000))
  }
  if(!row)throw Error('Exact preview metadata unavailable; do not reupload')
 }
 const origin=immutable(row.url)
 await verifyHostedPreview(origin,dist);await verifyExtras(origin,dist)
 const catalog=await verifyDisabledCatalogPreview(origin),account=await verifyDisabledAccountPreview(origin)
 const after=validateAcquisitionProject(await existingProject(env));if(after.canonical!==prior.canonical)throw Error('Canonical production changed during preview; stop')
 console.log(JSON.stringify({preview:origin,commit:head,verified_static_files:9,...catalog,...account,production_unchanged:true,checkout_enabled:false}))
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href)main().catch(e=>{console.error(e.message);process.exitCode=1})
