import {spawnSync} from 'node:child_process'
import {realpath,readFile,writeFile} from 'node:fs/promises'
import {createHash} from 'node:crypto'
import {verifyPreview} from './verify-pages-preview.mjs'
import {gatewayRoutes,planDisabledCatalogPreview,verifyDisabledCatalogPreview,planDisabledAccountPreview,verifyDisabledAccountPreview} from './public-catalog-gateway-preview.mjs'
import {resolve} from 'node:path'
import {pathToFileURL,fileURLToPath} from 'node:url'

export const ACCOUNT='03713ca2567633c4ab85e5ab8ef47cde'
export const PROJECT='domislink-store'
export const BRANCH='review/ca-com0001-0030-store'
const root=fileURLToPath(new URL('../',import.meta.url))
const endpoint='https://api.cloudflare.com/client/v4/accounts/'+ACCOUNT+'/pages/projects/'+PROJECT
const safeLabel=value=>typeof value==='string'&&/^[a-zA-Z0-9._/-]{1,160}$/.test(value)?value:'missing-or-unexpected'
export function validateTarget(project,env){
 if(env.GITHUB_REF!=='refs/heads/'+BRANCH||env.GITHUB_REPOSITORY!=='amaechiu-del/domislink-store'||
    env.CLOUDFLARE_ACCOUNT_ID!==ACCOUNT||!env.CLOUDFLARE_API_TOKEN||
    !/^[a-f0-9]{40}$/.test(env.GITHUB_SHA??''))throw new Error('Unexpected or unconfigured review deployment target')
 if(project?.name!==PROJECT||project.production_branch!=='main'||
   (project.source?.config?.production_branch && project.source.config.production_branch!=='main'))
   throw new Error('Existing Pages project or production branch does not match: '+JSON.stringify({name:safeLabel(project?.name),production_branch:safeLabel(project?.production_branch),source_production_branch:safeLabel(project?.source?.config?.production_branch)}))
 return ['pages','deploy',resolve(root,'apps/web/dist'),'--project-name',PROJECT,'--branch',BRANCH,'--commit-hash',env.GITHUB_SHA]
}
export async function existingProject(env,fetcher=fetch){
 // Never query another account or log secrets.
 const response=await fetcher(endpoint,{headers:{Authorization:'Bearer '+env.CLOUDFLARE_API_TOKEN},
   redirect:'error',signal:AbortSignal.timeout(15000)})
 if(!response.ok)throw new Error('Pages project verification failed: HTTP '+response.status)
 const result=await response.json()
 if(result?.success!==true)throw new Error('Pages project verification failed')
 return result.result
}
export function matchingPreview(deployments,sha){
 return deployments.find(row=> {
   if(row.environment!=='preview'||row.deployment_trigger?.metadata?.branch!==BRANCH||
      row.deployment_trigger?.metadata?.commit_hash!==sha||row.latest_stage?.status!=='success')return false
   try {const url=new URL(row.url);return url.protocol==='https:'&&
     url.hostname.endsWith('.'+PROJECT+'.pages.dev')&&!url.username&&!url.password}catch{return false}
 })
}
export async function verifyHostedPreview(url,dist,fetcher=fetch){
 const artifact=await verifyPreview(dist)
 const paths=[...artifact.assets.map(path=>path.split(/[?#]/,1)[0]),
   '/manifest.webmanifest','/service-worker.js','/icons/icon-192.png']
 const origin=new URL(url).origin
 const rootResponse=await fetcher(origin+'/',{redirect:'error',headers:{'User-Agent':'Mozilla/5.0','Cache-Control':'no-cache'},signal:AbortSignal.timeout(15000)})
 if(!rootResponse.ok||!rootResponse.headers.get('content-type')?.includes('text/html'))throw new Error('Preview HTML unavailable')
 const html=await rootResponse.text()
 if(!artifact.assets.every(path=>html.includes(path)))throw new Error('Preview HTML does not reference the exact build')
 const digest=bytes=>createHash('sha256').update(bytes).digest('hex')
 for(const path of paths){
   const assetUrl=new URL(path,origin+'/')
   if(assetUrl.origin!==origin)throw new Error('Cross-origin preview asset rejected')
   const response=await fetcher(assetUrl.href,{redirect:'error',headers:{'User-Agent':'Mozilla/5.0','Cache-Control':'no-cache'},signal:AbortSignal.timeout(15000)})
   const type=response.headers.get('content-type')??''
   const expected=path.endsWith('.js')?/javascript|ecmascript/:path.endsWith('.css')?/text\/css/:path.endsWith('.png')?/image\/png/:/json/
   if(!response.ok||!expected.test(type))throw new Error('Preview asset unavailable or incorrect type: '+path)
   if(digest(Buffer.from(await response.arrayBuffer()))!==digest(await readFile(resolve(dist,path.replace(/^\//,'')))))
     throw new Error('Preview asset differs from tested build: '+path)
 }
 const offline=await fetcher(origin+'/offline',{redirect:'error',headers:{'User-Agent':'Mozilla/5.0','Cache-Control':'no-cache'},signal:AbortSignal.timeout(15000)})
 if(!offline.ok||!offline.headers.get('content-type')?.startsWith('text/html')||digest(Buffer.from(await offline.arrayBuffer()))!==digest(await readFile(resolve(dist,'offline.html'))))throw new Error('Hosted canonical offline collection differs from tested build')
 return paths
}
async function main(){
 const env=process.env
 // Verify ref, repo, token presence and account before any network call.
 validateTarget({name:PROJECT,production_branch:'main'},env)
 const project=await existingProject(env)
 const args=validateTarget(project,env)
 const plan=planDisabledCatalogPreview(project)
 const account=planDisabledAccountPreview(project)
 console.log(JSON.stringify({public_catalog_binding_inventory:{preview:plan.preview,production:plan.production},account_binding_inventory:{preview:account.preview,production:account.production},canonical_id:plan.canonical_id}))
 const dist=resolve(root,'apps/web/dist')
 if(await realpath(dist)!==dist)throw new Error('Unexpected build output path')
 const built=spawnSync('node',[resolve(root,'scripts/verify-pages-preview.mjs')],{cwd:root,stdio:'inherit'})
 if(built.status!==0)throw new Error('Static build verification failed')
 // Only the exact public-catalogue and identity paths invoke Functions. Keep the static build
 // inventory unchanged until the validated preview deployment step.
 await writeFile(resolve(dist,'_routes.json'),JSON.stringify(gatewayRoutes)+'\n',{flag:'wx'})
 const upload=spawnSync('npx',['--offline','--yes','wrangler@4.170.0',...args],{cwd:root,stdio:'inherit',env})
 if(upload.status!==0)throw new Error('Pages preview upload failed')
 // Confirm immutable preview evidence rather than infer success from stdout.
 const response=await fetch(endpoint+'/deployments?per_page=25',{headers:{Authorization:'Bearer '+env.CLOUDFLARE_API_TOKEN},
   redirect:'error',signal:AbortSignal.timeout(15000)})
 if(!response.ok)throw new Error('Upload completed but deployment inventory could not be verified')
 const result=await response.json()
 const deployment=result.success===true&&Array.isArray(result.result)?matchingPreview(result.result,env.GITHUB_SHA):null
 if(!deployment)throw new Error('Upload completed but exact successful preview is not yet visible')
 const assets=await verifyHostedPreview(deployment.url,dist)
 const gateway=await verifyDisabledCatalogPreview(deployment.url)
 const identityGateway=await verifyDisabledAccountPreview(deployment.url)
 const after=await existingProject(env)
 if(after.canonical_deployment?.id!==plan.canonical_id)throw new Error('Canonical production changed during preview verification')
 console.log(JSON.stringify({preview:deployment.url,deployment_id:deployment.id,commit:env.GITHUB_SHA,assets,...gateway,...identityGateway,canonical_unchanged:true}))
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
 main().catch(error=>{console.error(error.message);process.exitCode=1})
}
