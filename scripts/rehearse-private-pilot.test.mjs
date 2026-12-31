import {test} from 'node:test'
import assert from 'node:assert/strict'
import {mkdtemp,mkdir,writeFile,readFile,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createHash} from 'node:crypto'
import {rehearsePrivatePilot} from './rehearse-private-pilot.mjs'
const hash=b=>createHash('sha256').update(b).digest('hex')
const skus=['DL-BIZ-BK-015','DL-BIZ-BP-016','DL-BIZ-INV-017','DL-CRE-ADS-018','DL-CH-ADM-019','DL-BIZ-INVST-037','DL-BIZ-CUST-038','DL-BIZ-CASH-039','DL-BIZ-MKT-059']
test('private pilot runner exercises actual Worker lifecycle with synthetic input and rejects tampering',async t=>{
 const root=await mkdtemp(join(tmpdir(),'store-pilot-test-'))
 t.after(()=>rm(root,{recursive:true,force:true}))
 await mkdir(join(root,'assets'))
 const items=[]
 const drafts=['sku,country_code,title,amount_minor,currency,category,description']
 const commission=['sku,title,approved_price_ngn,customer_processing_fee,agent_15_percent_ngn,platform_5_percent_ngn,merchant_80_percent_ngn,status']
 const register=['sku,asset_filename,asset_bytes,asset_sha256']
 for(const sku of skus){
  // Empty ZIP with a unique fixture comment; not a commercial product.
  const comment=Buffer.from('synthetic-'+sku),zip=Buffer.alloc(22+comment.length)
  zip.writeUInt32LE(0x06054b50,0);zip.writeUInt16LE(comment.length,20);comment.copy(zip,22)
  const filename=sku+'.zip',file='assets/'+filename,digest=hash(zip),title='Synthetic '+sku
  await writeFile(join(root,file),zip)
  items.push({sku,title,amount_minor:10000,currency:'NGN',asset:{file,size_bytes:zip.length,sha256:digest,content_type:'application/zip'}})
  drafts.push([sku,'NG',title,10000,'NGN','templates','Fixture'].join(','))
  commission.push([sku,title,100,'Separate if applicable',15,5,80,'OWNER APPROVED FOR DRAFT AND ISOLATED REHEARSAL ONLY'].join(','))
  register.push([sku,filename,zip.length,digest].join(','))
 }
 const csv=drafts.join('\r\n')+'\r\n',schedule=commission.join('\r\n')+'\r\n'
 await writeFile(join(root,'approved-draft-import.csv'),csv)
 await writeFile(join(root,'approved-draft-commission-schedule.csv'),schedule)
 await writeFile(join(root,'private-asset-manifest.csv'),register.join('\r\n')+'\r\n')
 await writeFile(join(root,'pilot-manifest.json'),JSON.stringify({schema:'domislink-private-pilot-asset-register-v1',scope:'draft-preparation-only',country_code:'NG',currency:'NGN',live_checkout:false,publish:false,agent_bps:1500,platform_bps:500,merchant_bps:8000,approved_csv_sha256:hash(csv),approved_commission_sha256:hash(schedule),items}))
 const result=await rehearsePrivatePilot(root)
 assert.equal(result.reviewed_private_assets,9);assert.equal(result.approved_drafts,9)
 assert.equal(result.first_invoice.amount_minor,10000);assert.equal(result.first_invoice.agent_minor,1500)
 assert.equal(result.first_invoice.refund_revoked,true);assert.equal(result.remote_calls,0);assert.equal(result.public_publications,0);assert.equal(result.sandbox_catalog_listings,9)
 const file=join(root,items[0].asset.file),tampered=await readFile(file);tampered[tampered.length-1]^=1
 await writeFile(file,tampered)
 await assert.rejects(rehearsePrivatePilot(root),/checksum/)
})
