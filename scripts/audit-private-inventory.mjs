// Private, read-only owner inventory audit. Never import this module into the
// browser or a deployed Worker: it reads unreleased product inputs.
import {readFile,realpath,stat} from 'node:fs/promises'
import {resolve,dirname,basename} from 'node:path'
import {createHash} from 'node:crypto'
import {pathToFileURL} from 'node:url'
import {csvRecords} from '../shared/store-draft-import.mjs'
import {isStoreCategory} from '../shared/store-categories.mjs'
import {serviceSkus} from '../shared/store-service-products.mjs'
import {maxAssetBytes} from '../shared/store-asset-manifest.mjs'
import {launchCollection} from '../apps/web/src/launch-collection.js'
import {loadPilot} from './rehearse-private-pilot.mjs'

const required=['sku','title','category','customer_deliverable','source_reference','source_status',
 'required_before_sale','country_code','currency','amount_minor','stock_or_entitlement',
 'publication_status','asset_filename','asset_bytes','asset_sha256','price_approval',
 'asset_readiness','service_acceptance_state']
const pilotSkus=new Set(launchCollection.map(p=>p.sku))
const serviceIds=new Set(serviceSkus)
const digestPattern=/^[a-f0-9]{64}$/
const skuPattern=/^[A-Z0-9][A-Z0-9-]{0,127}$/
const zipPattern=/^[A-Za-z0-9][A-Za-z0-9._-]{0,123}\.zip$/i
const integer=/^[1-9]\d*(?:\.0+)?$/
const digest=bytes=>createHash('sha256').update(bytes).digest('hex')
const fail=message=>{throw new Error(message)}
const bounded=(s,n=4000)=>typeof s==='string'&&s.trim().length>0&&s.length<=n&&!/[\u0000-\u001f\u007f]/.test(s)
const positiveInt=s=>integer.test(s)&&Number.isSafeInteger(Number(s))?Number(s):null
const knownPublication=s=>[
 'Unpublished — private package only','Unpublished; private package only',
 'Unpublished; isolated draft import verified','Unpublished; access not activated'
].includes(s)

export function reconcilePrivateRows(csv,pilot){
 if(typeof csv!=='string'||Buffer.byteLength(csv)>256*1024)fail('Missing or oversized private inventory')
 const [headers,...records]=csvRecords(csv.replace(/^\uFEFF/,'').trim())
 if(!headers||new Set(headers).size!==headers.length||required.some(h=>!headers.includes(h))||records.length!==60)fail('Expected complete 60-SKU inventory with required columns')
 if(!pilot||pilot.rows?.length!==9||pilot.files?.size!==9||
  pilot.agent_bps!==1500||pilot.platform_bps!==500)fail('Pilot split or approved-row inventory mismatch')
 const approved=new Map(pilot.rows.map(row=>[row.sku,row]))
 if(approved.size!==9||[...pilotSkus].some(sku=>!approved.has(sku)))fail('Approved pilot SKU set mismatch')
 const seen=new Set(),filenames=new Set(),rows=[]
 for(const values of records){
  if(values.length!==headers.length)fail('Malformed inventory record')
  const r=Object.fromEntries(headers.map((h,i)=>[h,values[i]]))
  const {sku,title,category,country_code,currency}=r
  if(!skuPattern.test(sku)||seen.has(sku)||!bounded(title,160)||!isStoreCategory(category)||
   country_code!=='NG'||currency!=='NGN'||!['customer_deliverable','source_reference','source_status','required_before_sale'].every(h=>bounded(r[h]))||
   !knownPublication(r.publication_status))fail('Invalid or nonprivate inventory record')
  seen.add(sku)
  const isService=serviceIds.has(sku)
  const a=approved.get(sku)
  if(isService){
   if([r.asset_filename,r.asset_bytes,r.asset_sha256,r.amount_minor,r.price_approval,r.asset_readiness].some(Boolean)||
    r.stock_or_entitlement!=='Service-access candidate; pending exact target-app grant'||
    r.publication_status!=='Unpublished; access not activated'||
    r.service_acceptance_state!=='Sandbox pending/target-app contract required; generic checkout blocked')fail('Service requires exact target-app grant; generic entitlement forbidden')
   rows.push({sku,kind:'service'})
   continue
  }
  const filename=r.asset_filename,bytes=positiveInt(r.asset_bytes),sha256=r.asset_sha256
  if(!zipPattern.test(filename)||filenames.has(filename.toLowerCase())||!bytes||bytes>maxAssetBytes||
   !digestPattern.test(sha256)||!bounded(r.asset_readiness)||
   r.stock_or_entitlement!=='Digital asset; buyer entitlement not activated'||
   r.publication_status==='Unpublished; access not activated'||r.service_acceptance_state)fail('File package manifest or release state mismatch')
  filenames.add(filename.toLowerCase())
  let amountMinor=null
  if(a){
   amountMinor=positiveInt(r.amount_minor)
   const approvedFile=pilot.files.get(sku)?.manifest
   if(!amountMinor||a.amount_minor!==amountMinor||a.title!==title||a.category!==category||
    a.country_code!==country_code||a.currency!==currency||
    !approvedFile||approvedFile.filename!==filename||approvedFile.bytes!==bytes||
    approvedFile.sha256!==sha256||r.price_approval!=='Owner approved for draft and rehearsal only'||
    r.publication_status!=='Unpublished; isolated draft import verified')fail('Private pilot amount, identity or asset differs from approved source')
  }else if(r.amount_minor||!['Not yet approved','Not approved; excluded from pilot'].includes(r.price_approval)||
   r.publication_status==='Unpublished; isolated draft import verified')fail('Unapproved candidate cannot have approved draft price or status')
  rows.push({sku,kind:a?'pilot':'unpriced',filename,bytes,sha256,amountMinor})
 }
 if([...serviceIds,...pilotSkus].some(sku=>!seen.has(sku))||rows.filter(r=>r.kind==='pilot').length!==9||
  rows.filter(r=>r.kind==='unpriced').length!==42||rows.filter(r=>r.kind==='service').length!==9)fail('Inventory group counts differ from source baseline')
 return rows
}

async function boundedFile(path,maxBytes){
 const info=await stat(path)
 if(!info.isFile()||info.size<1||info.size>maxBytes)fail('Invalid input file size or type')
 const bytes=await readFile(path)
 if(bytes.length!==info.size||bytes.length>maxBytes)fail('Input file changed while reading')
 return bytes
}
async function pathInFolder(folder,filename){
 const path=await realpath(resolve(folder,filename))
 if(dirname(path)!==folder||basename(path)!==filename)fail('Package path must remain inside selected private folder')
 return path
}
async function pinnedRead(path,expected,maxBytes){
 if(typeof expected!=='string'||!digestPattern.test(expected))fail('Supply independently recorded SHA-256 for each evidence source')
 const bytes=await boundedFile(path,maxBytes)
 if(digest(bytes)!==expected)fail('Evidence source SHA-256 mismatch')
 return bytes
}
export async function auditPrivateInventory({inventoryPath,inventorySha256,assetFolder,pilotFolder,pilotManifestSha256}){
 const inventory=await pinnedRead(inventoryPath,inventorySha256,256*1024)
 const pilotRoot=await realpath(pilotFolder),manifestPath=await pathInFolder(pilotRoot,'pilot-manifest.json')
 await pinnedRead(manifestPath,pilotManifestSha256,128*1024)
 const pilot=await loadPilot(pilotRoot)
 await pinnedRead(manifestPath,pilotManifestSha256,128*1024)
 const rows=reconcilePrivateRows(inventory.toString('utf8'),pilot)
 const packageRoot=await realpath(assetFolder)
 let checked=0
 for(const {kind,filename,bytes,sha256} of rows){
  if(kind==='service')continue
  const archive=await boundedFile(await pathInFolder(packageRoot,filename),maxAssetBytes)
  if(archive.length!==bytes||digest(archive)!==sha256||archive.length<22||
   ![0x04034b50,0x06054b50].includes(archive.readUInt32LE(0)))fail('Private package byte/ZIP signature mismatch')
  checked++
 }
 return {inventory_rows:rows.length,matched_private_packages:checked,approved_draft_prices:9,unpriced_private_packages:42,
  blocked_service_candidates:9,all_unpublished:true,owner_approval_verified:false,content_rights_verified:false,
  hosted_delivery_verified:false,live_checkout_enabled:false,publications:0}
}

if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
 const [inventoryPath,assetFolder,pilotFolder,inventorySha256,pilotManifestSha256,...extra]=process.argv.slice(2)
 if(extra.length||![inventoryPath,assetFolder,pilotFolder,inventorySha256,pilotManifestSha256].every(Boolean)){
  console.error('Usage: node scripts/audit-private-inventory.mjs <inventory.csv> <all-51-private-zips-folder> <pilot-kit-folder> <independently-recorded-inventory-sha256> <independently-recorded-pilot-manifest-sha256>')
  process.exitCode=1
 }else{
  // Print only aggregate evidence; never emit private paths, evidence digests
  // in logs, underlying file bytes, commercial prices or stack traces.
  try{
   console.log(JSON.stringify(await auditPrivateInventory({inventoryPath,assetFolder,pilotFolder,inventorySha256,pilotManifestSha256})))
  }catch{console.error('Private inventory audit failed. Inspect the selected files and approved evidence locally. No orders, uploads, or publications performed.');process.exitCode=1}
 }
}
