import {readFile,readdir} from 'node:fs/promises'
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import {createHash} from 'node:crypto'
import {ACCOUNT,PROJECT,BRANCH,existingProject,matchingPreview,verifyHostedPreview} from './deploy-store-preview.mjs'
import {createStagingConfig} from './store-staging-config.mjs'

const api='https://api.cloudflare.com/client/v4/accounts/'
const digest=b=>createHash('sha256').update(b).digest('hex')
const get=(fetcher,url,headers={})=>fetcher(url,{method:'GET',headers,redirect:'manual',cache:'no-store',signal:AbortSignal.timeout(10000)})
export async function anonymousStoreCheck(fetcher=fetch){
 const urls=['https://webstore.domislink.com/','https://domislink-store.pages.dev/','https://sso.domislink.com/.well-known/openid-configuration']
 return Promise.all(urls.map(async url=>{
  try{const r=await get(fetcher,url)
   const result={url,http:r.status}
   if(url.includes('.well-known')&&r.ok){const data=await r.json();result.issuer_matches=data.issuer==='https://sso.domislink.com'}
   return result
  }catch{return {url,http:null}}
 }))
}
async function apiRead(fetcher,url,token){
 const r=await get(fetcher,url,{Authorization:'Bearer '+token})
 if(!r.ok)throw Error('Cloudflare read failed: HTTP '+r.status)
 const data=await r.json()
 if(data.success!==true)throw Error('Cloudflare read failed')
 return data.result
}
export async function verifyStaticPreview({sha,dist,token},fetcher=fetch){
 if(!/^[a-f0-9]{40}$/.test(sha??'')||!token)throw Error('Exact review commit and existing Pages read token required')
 const project=await existingProject({CLOUDFLARE_API_TOKEN:token},fetcher)
 if(project?.name!==PROJECT||project.production_branch!=='main'||(project.source?.config?.production_branch&&project.source.config.production_branch!=='main'))throw Error('Existing Pages project identity mismatch')
 const deployments=await apiRead(fetcher,api+ACCOUNT+'/pages/projects/'+PROJECT+'/deployments?per_page=25',token)
 const preview=Array.isArray(deployments)&&matchingPreview(deployments,sha)
 if(!preview)throw Error('Exact successful review preview not found')
 const verified=await verifyHostedPreview(preview.url,dist,fetcher)
 const origin=new URL(preview.url).origin
 const extra=['index.html','offline.html','icons/icon-512.png','icons/maskable-512.png']
 const expected=new Set([...verified.map(path=>path.replace(/^\//,'')),...extra])
 const local=(await readdir(dist,{recursive:true,withFileTypes:true})).filter(item=>item.isFile()).map(item=>resolve(item.parentPath,item.name).slice(resolve(dist).length+1).replaceAll('\\','/'))
 if(expected.size!==9||local.length!==9||local.some(path=>!expected.has(path)))throw Error('Unexpected local static artifact inventory')
 for(const path of extra){
  const r=await get(fetcher,origin+'/'+(path==='index.html'?'':path==='offline.html'?'offline':path),{'Cache-Control':'no-cache'})
  const mime=path.endsWith('.html')?'text/html':'image/png'
  if(!r.ok||!r.headers.get('content-type')?.startsWith(mime)||digest(Buffer.from(await r.arrayBuffer()))!==digest(await readFile(resolve(dist,path))))throw Error('Hosted static file differs: '+path)
 }
 return {status:'exact_preview_verified',commit:sha,branch:BRANCH,preview:preview.url,files:9}
}
export function validatePilotBindingSettings(input,settings){
 if(settings?.name!==undefined&&settings.name!==input.workerName)throw Error('Worker identity mismatch')
 const expected=createStagingConfig(input,'/local/not-used')
 if(input.enableSandboxCheckout!==true||input.enableMerchantAssets!==true||input.enableResellers!==true||input.enableResellerFinance!==true||input.enablePilotReadiness!==true)throw Error('Explicit pilot flags required')
 const bindings=settings?.bindings
 if(!Array.isArray(bindings)||new Set(bindings.map(b=>b.name)).size!==bindings.length)throw Error('Worker binding list unavailable')
 const find=name=>bindings.find(b=>b.name===name)
 const require=(name,type,field,value)=>{const b=find(name);if(b?.type!==type||b[field]!==value)throw Error('Worker binding does not match: '+name)}
 for(const [name,value] of Object.entries(expected.vars))require(name,'plain_text','text',value)
 require('STORE_DB','d1','id',input.databaseId)
 require('STORE_DOWNLOADS','r2_bucket','bucket_name',input.bucketName)
 require('PAY_SANDBOX','service','service',input.payService)
 if(find('PAY_CLIENT_SECRET')?.type!=='secret_text')throw Error('Required existing Pay sandbox secret missing')
 return {status:'existing_bindings_matched',scope:'configuration_only'}
}
export async function verifyPilotWorker({input,token},fetcher=fetch){
 if(!token)throw Error('Existing scoped Worker read token required')
 createStagingConfig(input,'/local/not-used')
 let url
 try{url=new URL(input.workerOrigin)}catch{throw Error('Explicit existing isolated staging Worker origin required')}
 if(url.protocol!=='https:'||url.username||url.password||url.port||url.pathname!=='/'||url.search||url.hash||
  !/^(?:[a-z0-9-]+-staging|staging-[a-z0-9-]+)\.domislink\.com$/.test(url.hostname))throw Error('Existing DomisLink staging origin required')
 const settings=await apiRead(fetcher,api+input.accountId+'/workers/scripts/'+input.workerName+'/settings',token)
 const config=validatePilotBindingSettings(input,settings)
 const domains=await apiRead(fetcher,api+input.accountId+'/workers/domains?'+new URLSearchParams({hostname:url.hostname,service:input.workerName}),token)
 if(!Array.isArray(domains)||domains.length!==1||domains[0].hostname!==url.hostname||domains[0].service!==input.workerName||domains[0].enabled!==true||domains[0].environment!=='production')throw Error('Existing staging custom domain does not match this isolated Worker')
 const d1=await apiRead(fetcher,api+input.accountId+'/d1/database/'+input.databaseId,token)
 if(d1?.uuid!==input.databaseId||d1?.name!==input.databaseName)throw Error('Existing D1 database identity mismatch')
 const bucket=api+input.accountId+'/r2/buckets/'+input.bucketName+'/domains/'
 const managed=await apiRead(fetcher,bucket+'managed',token)
 const custom=await apiRead(fetcher,bucket+'custom',token)
 if(managed?.enabled!==false||!Array.isArray(custom?.domains)||custom.domains.some(d=>d.enabled!==false))throw Error('Staging R2 bucket public exposure not ruled out')
 const checks=[]
 for(const [path,expected,scope] of [['/health','ok',null],['/ready/account','ready','account_configuration'],['/ready/pilot','ready','pilot_configuration_read_only']]){
  const response=await get(fetcher,url.origin+path);if(!response.ok)throw Error('Hosted staging readiness unavailable: '+path)
  const data=await response.json()
  if(data.status!==expected||(scope&&data.scope!==scope)||(path==='/ready/pilot'&&['hosted_signin_verified','payment_verified','private_delivery_verified'].some(key=>data[key]!==false)))throw Error('Unexpected readiness response: '+path)
  checks.push(path)
 }
 const auth=await get(fetcher,url.origin+'/v1/store/session')
 if(auth.status!==401)throw Error('Unauthenticated session did not fail closed')
 return {...config,private_bucket_configuration:true,checks,anonymousSession:401,signin_verified:false,checkout_verified:false,private_delivery_verified:false}
}
async function main(){
 const [commit,dist,inputPath]=process.argv.slice(2)
 const report={anonymous:await anonymousStoreCheck(),preview:'not_verified',worker:'not_verified'}
 let blocked=false
 if(process.env.STORE_PAGES_READ_TOKEN&&commit&&dist){
  try{report.preview=await verifyStaticPreview({sha:commit,dist,token:process.env.STORE_PAGES_READ_TOKEN})}catch(e){report.preview={status:'blocked',reason:e.message};blocked=true}
 }else {report.preview={status:'blocked',reason:'Exact commit, local dist and existing Pages read token required'};blocked=true}
 if(inputPath&&process.env.STORE_WORKERS_READ_TOKEN){
  try{report.worker=await verifyPilotWorker({input:JSON.parse(await readFile(inputPath,'utf8')),token:process.env.STORE_WORKERS_READ_TOKEN})}catch(e){report.worker={status:'blocked',reason:e.message};blocked=true}
 }else {report.worker={status:'blocked',reason:'Explicit existing staging resource configuration and Worker read token required'};blocked=true}
 report.release_accepted=false
 console.log(JSON.stringify(report,null,2))
 if(blocked)process.exitCode=1
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href)await main()
