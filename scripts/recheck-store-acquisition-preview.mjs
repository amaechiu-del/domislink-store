// Read-only follow-up for the already-uploaded exact customer-acquisition preview.
// No Wrangler, upload, mutation, secret logging, service binding or activation.
import {spawnSync} from 'node:child_process'
import {readFile} from 'node:fs/promises'
import {resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import {createHash} from 'node:crypto'
import {ACCOUNT,PROJECT,existingProject,verifyHostedPreview} from './deploy-store-preview.mjs'
import {BRANCH,validateAcquisitionProject,findExactAcquisitionPreview} from './deploy-store-acquisition-preview.mjs'
import {verifyDisabledCatalogPreview,verifyDisabledAccountPreview} from './public-catalog-gateway-preview.mjs'
const root=fileURLToPath(new URL('../',import.meta.url)).replace(/\/$/,'')
const source='7f92e2ec32a40df6a0464a14fffa5095e1ec515d'
const preview='https://fa7c196b.domislink-store.pages.dev'
const expectedCanonical='4729afcf-a3a1-4aa2-9950-679d83556f5e'
const allowed=['.github/workflows/store-acquisition-preview-recheck-20270102.yml','scripts/recheck-store-acquisition-preview.mjs']
const digest=b=>createHash('sha256').update(b).digest('hex')
const git=(...args)=>{const r=spawnSync('git',args,{cwd:root,encoding:'utf8'});if(r.status!==0)throw Error('Review source verification failed');return r.stdout.trim()}
async function main(){
 const env=process.env,head=git('rev-parse','HEAD')
 if(env.GITHUB_REPOSITORY!=='amaechiu-del/domislink-store'||env.GITHUB_REF!=='refs/heads/'+BRANCH||env.GITHUB_EVENT_NAME!=='push'||env.GITHUB_RUN_ATTEMPT!=='1'||env.GITHUB_SHA!==head||env.CLOUDFLARE_ACCOUNT_ID!==ACCOUNT||!env.CLOUDFLARE_API_TOKEN||git('rev-parse','HEAD^')!==source||JSON.stringify(git('diff','--name-only',source,head).split('\n').sort())!==JSON.stringify(allowed)||env.VITE_STORE_OIDC_CLIENT_ID||env.VITE_STORE_SANDBOX_CHECKOUT)throw Error('Read-only source/ref guard failed')
 const first=validateAcquisitionProject(await existingProject(env));if(first.canonical!==expectedCanonical)throw Error('Canonical production is not the reviewed release')
 const r=await fetch('https://api.cloudflare.com/client/v4/accounts/'+ACCOUNT+'/pages/projects/'+PROJECT+'/deployments?per_page=25',{method:'GET',headers:{Authorization:'Bearer '+env.CLOUDFLARE_API_TOKEN},redirect:'error',cache:'no-store',signal:AbortSignal.timeout(15000)})
 if(!r.ok)throw Error('Existing deployment inventory unavailable')
 const data=await r.json(),row=data.success===true&&findExactAcquisitionPreview(data.result,source)
 if(!row||new URL(row.url).origin!==preview)throw Error('Exact earlier preview not found; no upload attempted')
 const dist=resolve(root,'apps/web/dist');await verifyHostedPreview(preview,dist)
 for(const [p,route] of [['index.html',''],['icons/icon-512.png','icons/icon-512.png'],['icons/maskable-512.png','icons/maskable-512.png']]){
  const response=await fetch(preview+'/'+route,{method:'GET',redirect:'error',cache:'no-store',signal:AbortSignal.timeout(15000)})
  if(!response.ok||!(response.headers.get('content-type')??'').startsWith(p.endsWith('.html')?'text/html':'image/png')||digest(Buffer.from(await response.arrayBuffer()))!==digest(await readFile(resolve(dist,p))))throw Error('Preview artifact differs: '+p)
 }
 const catalog=await verifyDisabledCatalogPreview(preview),account=await verifyDisabledAccountPreview(preview)
 const after=validateAcquisitionProject(await existingProject(env));if(after.canonical!==expectedCanonical)throw Error('Canonical production changed while checking')
 console.log(JSON.stringify({preview,preview_commit:source,review_commit:head,verified_files:9,...catalog,...account,canonical_unchanged:true,upload_performed:false}))
}
main().catch(e=>{console.error(e.message);process.exitCode=1})
