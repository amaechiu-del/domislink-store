import {test} from 'node:test'
import assert from 'node:assert/strict'
import {mkdtemp,mkdir,writeFile,rm} from 'node:fs/promises'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {createHash} from 'node:crypto'
import {launchCollection} from '../../web/src/launch-collection.js'
import {serviceSkus} from '../../../shared/store-service-products.mjs'
import {reconcilePrivateRows,auditPrivateInventory} from '../../../scripts/audit-private-inventory.mjs'

const sha=bytes=>createHash('sha256').update(bytes).digest('hex')
const header=['sku','title','category','customer_deliverable','source_reference','source_status','required_before_sale','country_code','currency',
 'amount_minor','stock_or_entitlement','publication_status','asset_filename','asset_bytes','asset_sha256','price_approval','asset_readiness','service_acceptance_state']
const q=value=>'"'+String(value).replaceAll('"','""')+'"'
const csv=(headers,rows)=>[headers.join(','),...rows.map(row=>headers.map(c=>q(row[c]??'')).join(','))].join('\r\n')+'\r\n'
function zip(sku){
 // Unique tiny ZIP containing no commercial data: an empty archive with a
 // fixture comment, exactly as in the existing isolated pilot test.
 const comment=Buffer.from('synthetic-'+sku),bytes=Buffer.alloc(22+comment.length)
 bytes.writeUInt32LE(0x06054b50,0);bytes.writeUInt16LE(comment.length,20);comment.copy(bytes,22)
 return bytes
}
function fixture(){
 const pilotRows=[],items=[],files=new Map(),packages=new Map(),rows=[]
 for(const [index,sku] of [...launchCollection.map(p=>p.sku),...Array.from({length:42},(_,i)=>'DL-FIXTURE-'+String(i+1).padStart(3,'0')),...serviceSkus].entries()){
  const common={sku,title:'Synthetic item '+sku,category:'templates',customer_deliverable:'Fixture only',
   source_reference:'Synthetic test source',source_status:'Not a commercial product',required_before_sale:'All genuine evidence remains required',country_code:'NG',currency:'NGN'}
  if(serviceSkus.includes(sku)){
   rows.push({...common,stock_or_entitlement:'Service-access candidate; pending exact target-app grant',publication_status:'Unpublished; access not activated',
    service_acceptance_state:'Sandbox pending/target-app contract required; generic checkout blocked'})
   continue
  }
  const filename=sku+'.zip',data=zip(sku),manifest={sku,filename,bytes:data.length,sha256:sha(data)}
  packages.set(filename,data)
  if(index<9){
   const minor=10000*(index+1)
   pilotRows.push({sku,title:common.title,category:common.category,country_code:'NG',currency:'NGN',amount_minor:minor,description:'Fixture'})
   items.push({sku,title:common.title,currency:'NGN',amount_minor:minor,asset:{file:'assets/'+filename,size_bytes:data.length,sha256:sha(data),content_type:'application/zip'}})
   files.set(sku,{manifest,bytes:data})
  }
  rows.push({...common,amount_minor:index<9?String(10000*(index+1))+'.0':'',
   stock_or_entitlement:'Digital asset; buyer entitlement not activated',publication_status:index<9?'Unpublished; isolated draft import verified':'Unpublished; private package only',
   asset_filename:filename,asset_bytes:data.length+'.0',asset_sha256:sha(data),price_approval:index<9?'Owner approved for draft and rehearsal only':'Not yet approved',
   asset_readiness:'Fixture archive; not verified content'})
 }
 return {rows,packages,pilot:{rows:pilotRows,files,agent_bps:1500,platform_bps:500},items}
}

test('private master audit reconciles 60 exact inventory records without promoting any candidate',()=>{
 const {rows,pilot}=fixture()
 const result=reconcilePrivateRows(csv(header,rows),pilot)
 assert.equal(result.length,60)
 assert.deepEqual(Object.fromEntries(['pilot','unpriced','service'].map(k=>[k,result.filter(r=>r.kind===k).length])),{pilot:9,unpriced:42,service:9})
 assert.equal(result[0].amountMinor,10000)
 assert.equal(result[9].amountMinor,null)
 assert.equal('filename' in result[51],false)
})

test('audit rejects duplicate SKU, changed draft price, wrong title, split, service artifact or unapproved price, and publication',()=>{
 for(const mutate of [
  r=>{r[1].sku=r[0].sku},
  r=>{r[0].amount_minor='99999'},
  r=>{r[0].title='Different item'},
  r=>{r[0].asset_sha256='0'.repeat(64)},
  r=>{r[9].asset_filename=r[0].asset_filename},
  r=>{r[9].asset_filename='../outside.zip'},
  r=>{r[9].amount_minor='10000'},
  r=>{r[9].currency='USD'},
  r=>{r[9].required_before_sale=''},
  r=>{r[9].publication_status='Published'},
  r=>{r[9].publication_status='Unpublished; isolated draft import verified'},
  r=>{r[51].asset_filename='fake.zip'},
  r=>{r[51].service_acceptance_state='Ready'}
 ]){
  const {rows,pilot}=fixture();mutate(rows)
  assert.throws(()=>reconcilePrivateRows(csv(header,rows),pilot))
 }
 const {rows,pilot}=fixture()
 assert.throws(()=>reconcilePrivateRows(csv(header,rows),{...pilot,agent_bps:1400}),/split/)
 assert.throws(()=>reconcilePrivateRows(csv(header,rows.slice(0,-1)),pilot),/60-SKU/)
})

test('audit reads actual selected fixture ZIP bytes and pinned sources; changed package or pin fails',async t=>{
 const root=await mkdtemp(join(tmpdir(),'inventory-audit-test-'))
 t.after(()=>rm(root,{recursive:true,force:true}))
 const all=join(root,'all'),pilotRoot=join(root,'pilot')
 await mkdir(all);await mkdir(pilotRoot);await mkdir(join(pilotRoot,'assets'))
 const {rows,packages,pilot,items}=fixture()
 for(const [filename,bytes] of packages)await writeFile(join(all,filename),bytes)
 for(const {manifest,bytes} of pilot.files.values())await writeFile(join(pilotRoot,'assets',manifest.filename),bytes)
 const drafts=csv(['sku','country_code','title','amount_minor','currency','category','description'],pilot.rows)
 const commission=csv(['sku','title','approved_price_ngn','customer_processing_fee','agent_15_percent_ngn','platform_5_percent_ngn','merchant_80_percent_ngn','status'],
  pilot.rows.map(row=>({sku:row.sku,title:row.title,approved_price_ngn:row.amount_minor/100,customer_processing_fee:'Separate if applicable',
   agent_15_percent_ngn:row.amount_minor/100*0.15,platform_5_percent_ngn:row.amount_minor/100*0.05,merchant_80_percent_ngn:row.amount_minor/100*0.8,
   status:'OWNER APPROVED FOR DRAFT AND ISOLATED REHEARSAL ONLY'})))
 const register=csv(['sku','asset_filename','asset_bytes','asset_sha256'],[...pilot.files.values()].map(({manifest:m})=>({sku:m.sku,asset_filename:m.filename,asset_bytes:m.bytes,asset_sha256:m.sha256})))
 await writeFile(join(pilotRoot,'approved-draft-import.csv'),drafts)
 await writeFile(join(pilotRoot,'approved-draft-commission-schedule.csv'),commission)
 await writeFile(join(pilotRoot,'private-asset-manifest.csv'),register)
 const pilotManifest=JSON.stringify({schema:'domislink-private-pilot-asset-register-v1',scope:'draft-preparation-only',country_code:'NG',currency:'NGN',
  live_checkout:false,publish:false,agent_bps:1500,platform_bps:500,merchant_bps:8000,approved_csv_sha256:sha(drafts),approved_commission_sha256:sha(commission),items})
 await writeFile(join(pilotRoot,'pilot-manifest.json'),pilotManifest)
 const master=csv(header,rows),inventoryPath=join(root,'master.csv')
 await writeFile(inventoryPath,master)
 const args={inventoryPath,inventorySha256:sha(master),assetFolder:all,pilotFolder:pilotRoot,pilotManifestSha256:sha(pilotManifest)}
 const result=await auditPrivateInventory(args)
 assert.deepEqual(result,{inventory_rows:60,matched_private_packages:51,approved_draft_prices:9,unpriced_private_packages:42,
  blocked_service_candidates:9,all_unpublished:true,owner_approval_verified:false,content_rights_verified:false,hosted_delivery_verified:false,
  live_checkout_enabled:false,publications:0})
 await assert.rejects(auditPrivateInventory({...args,inventorySha256:'0'.repeat(64)}),/SHA-256 mismatch/)
 await assert.rejects(auditPrivateInventory({...args,pilotManifestSha256:'0'.repeat(64)}),/SHA-256 mismatch/)
 const filename=rows[9].asset_filename,changed=Buffer.from(packages.get(filename))
 changed[changed.length-1]^=1
 await writeFile(join(all,filename),changed)
 await assert.rejects(auditPrivateInventory(args),/byte\/ZIP signature mismatch/)
})
