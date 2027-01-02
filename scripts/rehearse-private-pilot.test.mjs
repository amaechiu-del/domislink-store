import {test} from 'node:test'
import assert from 'node:assert/strict'
import {mkdtemp,mkdir,writeFile,readFile,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createHash} from 'node:crypto'
import {rehearsePrivatePilot} from './rehearse-private-pilot.mjs'
const hash=b=>createHash('sha256').update(b).digest('hex')
// Independent expectation of approved draft tariffs. Real commercial files
// are not needed for this acceptance fixture; the contents are empty archives.
const amounts={
 'DL-BIZ-BK-015':500000,'DL-BIZ-BP-016':350000,'DL-BIZ-INV-017':250000,
 'DL-CRE-ADS-018':300000,'DL-CH-ADM-019':400000,'DL-BIZ-INVST-037':450000,
 'DL-BIZ-CUST-038':400000,'DL-BIZ-CASH-039':500000,'DL-BIZ-MKT-059':250000
}
async function fixture(t,{override={},agentBps=1500,platformBps=500}={}){
 const root=await mkdtemp(join(tmpdir(),'store-pilot-test-'))
 t.after(()=>rm(root,{recursive:true,force:true}))
 await mkdir(join(root,'assets'))
 const items=[]
 const drafts=['sku,country_code,title,amount_minor,currency,category,description']
 const commission=['sku,title,approved_price_ngn,customer_processing_fee,agent_15_percent_ngn,platform_5_percent_ngn,merchant_80_percent_ngn,status']
 const register=['sku,asset_filename,asset_bytes,asset_sha256']
 for(const [sku,defaultAmount] of Object.entries(amounts)){
  // Empty ZIP with a unique fixture comment; not a commercial product.
  const comment=Buffer.from('synthetic-'+sku),zip=Buffer.alloc(22+comment.length)
  zip.writeUInt32LE(0x06054b50,0);zip.writeUInt16LE(comment.length,20);comment.copy(zip,22)
  const filename=sku+'.zip',file='assets/'+filename,digest=hash(zip),title='Synthetic '+sku
  const amount=override[sku]??defaultAmount,agent=Math.floor(amount*agentBps/10000),platform=Math.floor(amount*platformBps/10000)
  await writeFile(join(root,file),zip)
  items.push({sku,title,amount_minor:amount,currency:'NGN',asset:{file,size_bytes:zip.length,sha256:digest,content_type:'application/zip'}})
  drafts.push([sku,'NG',title,amount,'NGN','templates','Fixture'].join(','))
  commission.push([sku,title,amount/100,'Separate if applicable',agent/100,platform/100,(amount-agent-platform)/100,'OWNER APPROVED FOR DRAFT AND ISOLATED REHEARSAL ONLY'].join(','))
  register.push([sku,filename,zip.length,digest].join(','))
 }
 const csv=drafts.join('\r\n')+'\r\n',schedule=commission.join('\r\n')+'\r\n'
 await writeFile(join(root,'approved-draft-import.csv'),csv)
 await writeFile(join(root,'approved-draft-commission-schedule.csv'),schedule)
 await writeFile(join(root,'private-asset-manifest.csv'),register.join('\r\n')+'\r\n')
 await writeFile(join(root,'pilot-manifest.json'),JSON.stringify({schema:'domislink-private-pilot-asset-register-v1',scope:'draft-preparation-only',country_code:'NG',currency:'NGN',live_checkout:false,publish:false,
  agent_bps:agentBps,platform_bps:platformBps,merchant_bps:10000-agentBps-platformBps,approved_csv_sha256:hash(csv),approved_commission_sha256:hash(schedule),items}))
 return {root,items}
}

test('all nine approved-price fixtures traverse actual Worker checkout, receipts, byte-identical downloads, allocations and refund reversals',async t=>{
 const {root}=await fixture(t)
 const result=await rehearsePrivatePilot(root)
 assert.equal(result.evidence,'isolated_fixture_only')
 assert.ok(result.migrations>=31)
 assert.equal(result.reviewed_private_assets,9);assert.equal(result.approved_drafts,9)
 assert.equal(result.sales.length,9);assert.equal(result.checkout_starts,9);assert.equal(result.unique_fixture_intents,9)
 assert.equal(result.verified_orders,9);assert.equal(result.refunded_orders,9);assert.equal(result.revoked_entitlements,9)
 assert.equal(result.cross_tenant_isolation_verified,true)
 assert.deepEqual(Object.fromEntries(result.sales.map(item=>[item.sku,item.amount_minor])),amounts)
 assert.deepEqual(result.totals,{gross_minor:3400000,agent_minor:510000,platform_minor:170000,merchant_minor:2720000})
 for(const row of result.sales){
  assert.equal(row.agent_minor,row.amount_minor*0.15)
  assert.equal(row.platform_minor,row.amount_minor*0.05)
  assert.equal(row.merchant_minor,row.amount_minor*0.8)
  for(const flag of ['verified_receipt','verified_download','refund_revoked','reconciliation_reversed'])assert.equal(row[flag],true)
  assert.deepEqual(Object.keys(row).sort(),['agent_minor','amount_minor','currency','merchant_minor','platform_minor','reconciliation_reversed','refund_revoked','sku','verified_download','verified_receipt'])
 }
 assert.equal(result.first_invoice.amount_minor,250000);assert.equal(result.first_invoice.agent_minor,37500)
 assert.equal(result.remote_calls,0);assert.equal(result.public_publications,0);assert.equal(result.sandbox_catalog_listings,9)
})

test('changed tariff, changed split or tampered file cannot pass the approved pilot rehearsal',async t=>{
 // Recomputed kit hashes alone cannot authorize a different approved tariff.
 const changed=await fixture(t,{override:{'DL-BIZ-INV-017':10000}})
 await assert.rejects(rehearsePrivatePilot(changed.root),/Approved tariff mismatch/)
 const split=await fixture(t,{agentBps:1400,platformBps:600})
 await assert.rejects(rehearsePrivatePilot(split.root),/Approved commission split/)
 const {root,items}=await fixture(t)
 const file=join(root,items[0].asset.file),tampered=await readFile(file);tampered[tampered.length-1]^=1
 await writeFile(file,tampered)
 await assert.rejects(rehearsePrivatePilot(root),/checksum/)
})
