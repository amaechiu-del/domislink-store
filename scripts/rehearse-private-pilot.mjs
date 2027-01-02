import assert from 'node:assert/strict'
import {readFile,readdir,realpath} from 'node:fs/promises'
import {resolve,relative,sep} from 'node:path'
import {pathToFileURL} from 'node:url'
import {DatabaseSync} from 'node:sqlite'
import {createHash} from 'node:crypto'
import {createStoreWorker} from '../apps/api/worker.mjs'
import {parseDraftImport,csvRecords} from '../shared/store-draft-import.mjs'
import {selectManifestAsset,confirmManifestFile} from '../shared/store-asset-manifest.mjs'

const firstSku='DL-BIZ-INV-017'
// Historical owner-approved draft/rehearsal terms, not public prices or an
// authorization to deploy. Pin exact minor units independently of the kit's
// self-described CSV digests. The generic inventory loader remains read-only.
const approvedPilotAmounts=Object.freeze({
 'DL-BIZ-INV-017':250000,'DL-BIZ-BK-015':500000,'DL-BIZ-BP-016':350000,
 'DL-BIZ-INVST-037':450000,'DL-BIZ-CUST-038':400000,'DL-BIZ-CASH-039':500000,
 'DL-CRE-ADS-018':300000,'DL-CH-ADM-019':400000,'DL-BIZ-MKT-059':250000
})
const pilotSkus=Object.keys(approvedPilotAmounts).sort()
const sha=bytes=>createHash('sha256').update(bytes).digest('hex')
const sum=(amount,bps)=>Number(BigInt(amount)*BigInt(bps)/10000n)
const fail=msg=>{throw Error(msg)}
async function sourceFile(root,name){
 const file=await realpath(resolve(root,name)),rel=relative(root,file)
 if(!rel||rel==='..'||rel.startsWith('..'+sep))fail('Pilot file outside supplied folder')
 return readFile(file)
}
export async function loadPilot(folder){
 const root=await realpath(folder)
 const manifest=JSON.parse(await sourceFile(root,'pilot-manifest.json'))
 assert.equal(manifest.schema,'domislink-private-pilot-asset-register-v1')
 assert.equal(manifest.scope,'draft-preparation-only')
 assert.equal(manifest.live_checkout,false);assert.equal(manifest.publish,false)
 assert.equal(manifest.country_code,'NG');assert.equal(manifest.currency,'NGN')
 const {agent_bps,platform_bps,merchant_bps}=manifest
 assert.ok([agent_bps,platform_bps,merchant_bps].every(n=>Number.isSafeInteger(n)&&n>=0&&n<=10000))
 assert.equal(agent_bps+platform_bps+merchant_bps,10000)
 const csv=await sourceFile(root,'approved-draft-import.csv')
 assert.equal(sha(csv),manifest.approved_csv_sha256)
 const schedule=await sourceFile(root,'approved-draft-commission-schedule.csv')
 assert.equal(sha(schedule),manifest.approved_commission_sha256)
 const register=(await sourceFile(root,'private-asset-manifest.csv')).toString('utf8')
 const rows=parseDraftImport(csv.toString('utf8'))
 assert.deepEqual(rows.map(row=>row.sku).sort(),pilotSkus)
 assert.deepEqual(manifest.items.map(item=>item.sku).sort(),pilotSkus)
 const [fields,...records]=csvRecords(schedule.toString('utf8').trim())
 assert.equal(records.length,9)
 const scheduleFields=['sku','title','approved_price_ngn','customer_processing_fee','agent_15_percent_ngn','platform_5_percent_ngn','merchant_80_percent_ngn','status']
 assert.deepEqual(fields,scheduleFields)
 assert.ok(records.every(row=>row.length===fields.length))
 const commissions=records.map(values=>Object.fromEntries(fields.map((key,i)=>[key,values[i]])))
 const files=new Map()
 for(const row of rows){
  const item=manifest.items.find(i=>i.sku===row.sku)
  assert.equal(row.country_code,'NG');assert.equal(row.currency,'NGN')
  assert.equal(row.title,item.title);assert.equal(row.amount_minor,item.amount_minor);assert.equal(item.currency,row.currency)
  const c=commissions.filter(r=>r.sku===row.sku)
  assert.equal(c.length,1);assert.equal(c[0].title,row.title)
  assert.equal(c[0].status,'OWNER APPROVED FOR DRAFT AND ISOLATED REHEARSAL ONLY')
  assert.equal(Number(c[0].approved_price_ngn)*100,row.amount_minor)
  assert.equal(Number(c[0].agent_15_percent_ngn)*100,sum(row.amount_minor,agent_bps))
  assert.equal(Number(c[0].platform_5_percent_ngn)*100,sum(row.amount_minor,platform_bps))
  assert.equal(Number(c[0].merchant_80_percent_ngn)*100,row.amount_minor-sum(row.amount_minor,agent_bps)-sum(row.amount_minor,platform_bps))
  const m=selectManifestAsset(register,row.sku)
  assert.equal(item.asset.file,'assets/'+m.filename);assert.equal(item.asset.size_bytes,m.bytes);assert.equal(item.asset.sha256,m.sha256)
  assert.equal(item.asset.content_type,'application/zip')
  const bytes=await sourceFile(root,item.asset.file)
  assert.equal(bytes.subarray(0,2).toString(),'PK')
  await confirmManifestFile(m,new File([bytes],m.filename))
  files.set(row.sku,{manifest:m,bytes})
 }
 return {rows,files,agent_bps,platform_bps}
}
function d1(sql){
 return {prepare(query){const s=sql.prepare(query);return {bind(...values){return {
  async first(){return s.get(...values)??null},async all(){return {results:s.all(...values)}},async run(){return s.run(...values)}
 }}}},async batch(items){sql.exec('BEGIN');try{const results=await Promise.all(items.map(x=>x.run()));sql.exec('COMMIT');return results}catch(e){sql.exec('ROLLBACK');throw e}}}
}
export async function rehearsePrivatePilot(folder){
 const pilot=await loadPilot(folder)
 assert.equal(pilot.agent_bps,1500,'Approved commission split must be 15/5/80')
 assert.equal(pilot.platform_bps,500,'Approved commission split must be 15/5/80')
 for(const row of pilot.rows)assert.equal(row.amount_minor,approvedPilotAmounts[row.sku],'Approved tariff mismatch')
 const sql=new DatabaseSync(':memory:')
 let starts=0,statusReads=0,fileReads=0
 const objects=new Map(),intentsByKey=new Map(),intentsById=new Map()
 try{
  const migrationDir=new URL('../apps/api/migrations/',import.meta.url)
  const migrations=(await readdir(migrationDir)).filter(name=>name.endsWith('.sql')).sort()
  for(const name of migrations)sql.exec(await readFile(new URL(name,migrationDir),'utf8'))
  // All identities and Pay objects below are synthetic local adapters.
  const roles=['owner','reviewer','buyer','agent','other']
  for(const role of roles)sql.prepare("INSERT INTO store_buyer_memberships VALUES('pilot',?,1)").run(role)
  sql.exec("INSERT INTO store_catalog_reviewers VALUES('pilot','reviewer',1); INSERT INTO store_merchant_owners VALUES('pilot','merchant','owner',1)")
  // Same subjects in another tenant must not inherit any purchase or ledger.
  for(const role of ['owner','buyer','agent'])sql.prepare("INSERT INTO store_buyer_memberships VALUES('foreign-pilot',?,1)").run(role)
  sql.exec("INSERT INTO store_reseller_storefronts(tenant_id,agent_subject,slug,state) VALUES('foreign-pilot','agent','fixture-agent','approved')")
  const rowsByProduct=new Map(pilot.rows.map(row=>['fixture-'+row.sku,row]))
  const worker=createStoreWorker(async (url,options)=>{
   const u=new URL(url);assert.equal(u.origin,'https://sso.domislink.com')
   if(u.pathname==='/oauth/userinfo'){
    const role=options.headers.Authorization.slice(7)
    return roles.includes(role)?Response.json({sub:role,aud:'fixture-store-client',email:role+'@example.invalid',email_verified:true}):new Response(null,{status:401})
   }
   assert.equal(u.pathname,'/oauth/token')
   assert.equal(options.body.get('client_id'),'fixture-pay-client')
   return Response.json({access_token:'fixture-token',token_type:'Bearer'})
  })
  const env={STORE_DB:d1(sql),STORE_TENANT_ID:'pilot',STORE_OIDC_CLIENT_ID:'fixture-store-client',
   STORE_CHECKOUT_MODE:'sandbox',STORE_PUBLIC_CATALOG_ENABLED:'true',STORE_RESELLERS_ENABLED:'true',STORE_RESELLER_FINANCE_ENABLED:'true',
   STORE_RESELLER_POLICY_OWNER_SUBJECT:'owner',STORE_MERCHANT_ASSETS_ENABLED:'true',PAY_CLIENT_ID:'fixture-pay-client',PAY_CLIENT_SECRET:'fictional',
   STORE_DOWNLOADS:{async put(key,bytes){objects.set(key,Buffer.from(bytes));return {etag:sha(bytes)}},async get(key){fileReads++;const b=objects.get(key);return b?{etag:sha(b),body:new Response(b).body}:null},async head(key){const b=objects.get(key);return b?{etag:sha(b),size:b.length}:null},async delete(key){objects.delete(key)}},
   PAY_SANDBOX:{async fetch(outbound){
    const u=new URL(outbound.url);assert.equal(u.origin,'https://pay.domislink.com');assert.equal(outbound.headers.get('Authorization'),'Bearer fixture-token')
    if(outbound.method==='POST'){
     starts++;assert.equal(u.pathname,'/v1/application/checkout')
     const data=await outbound.json(),row=rowsByProduct.get(data.product_id)
     assert.ok(row);assert.equal(data.country_code,'NG');assert.equal(data.email,'buyer@example.invalid')
     const admitted=sql.prepare(`SELECT o.sku,o.product_id,o.country_code,o.amount_minor,o.currency,o.buyer_subject,s.buyer_email
      FROM central_pay_orders o JOIN store_sandbox_checkout_sessions s USING(tenant_id,order_id)
      WHERE o.tenant_id='pilot' AND o.idempotency_key=?`).get(data.idempotency_key)
     assert.ok(admitted);assert.deepEqual({...admitted},{sku:row.sku,product_id:data.product_id,country_code:'NG',amount_minor:row.amount_minor,
      currency:'NGN',buyer_subject:'buyer',buyer_email:'buyer@example.invalid'})
     let intent=intentsByKey.get(data.idempotency_key)
     if(!intent){
      intent={id:'fixture-intent-'+row.sku,row,status:'pending'}
      assert.ok(!intentsById.has(intent.id),'Repeated checkout for same fixture SKU')
      intentsByKey.set(data.idempotency_key,intent);intentsById.set(intent.id,intent)
     }
     assert.equal(intent.row.sku,row.sku)
     return Response.json({intent_id:intent.id,authorization_url:'https://checkout.paystack.com/local-fixture'})
    }
    statusReads++
    assert.equal(u.pathname,'/v1/application/payment-status')
    const intent=intentsById.get(u.searchParams.get('intent_id'))
    assert.ok(intent)
    const {row}=intent
    return Response.json({payment:{id:intent.id,status:intent.status,amount_minor:row.amount_minor,currency:'NGN'},
     receipt:{receipt_id:'fixture-receipt-'+row.sku,amount_minor:row.amount_minor,currency:'NGN',occurred_at:'2026-01-01T00:00:00Z',
      external_reference:'fixture',merchant_name:'Fixture merchant'}})
   }}
  }
  const call=(role,path,method='GET',body,headers={},tenant='pilot')=>worker.fetch(new Request('https://webstore.domislink.com/v1/store/'+path,{method,headers:{Authorization:'Bearer '+role,...headers},...(body===undefined?{}:{body})}),{...env,STORE_TENANT_ID:tenant})
  const json=async(role,path,method='GET',data,expected=200,tenant='pilot')=>{
   const res=await call(role,path,method,data===undefined?undefined:JSON.stringify(data),data===undefined?{}:{'Content-Type':'application/json'},tenant)
   assert.equal(res.status,expected,path);return expected===200?res.json():null
  }
  const base='merchants/merchant'
  assert.equal((await json('owner',base+'/draft-import/preview','POST',{rows:pilot.rows})).created,0)
  await json('other',base+'/draft-import/commit','POST',{rows:pilot.rows},409)
  assert.equal((await json('owner',base+'/draft-import/commit','POST',{rows:pilot.rows})).created,9)
  const submissions=new Map()
  for(const row of pilot.rows){
   const sub=await json('owner',base+'/submissions','POST',{sku:row.sku,country_code:'NG'})
   submissions.set(row.sku,sub.submission_id)
   const review='catalog-reviews/'+sub.submission_id
   await json('owner',review,'PUT',{merchant_id:'merchant',decision:'approved'},404)
   await json('reviewer',review,'PUT',{merchant_id:'merchant',decision:'approved'})
   const asset=pilot.files.get(row.sku),m=asset.manifest
   const upload=base+'/assets/'+sub.submission_id
   const headers={'Content-Type':'application/octet-stream','X-Store-Filename':m.filename,'X-Store-Expected-Revision':'0','X-Store-Asset-SKU':m.sku,'X-Store-Asset-Bytes':String(m.bytes),'X-Store-Asset-SHA256':m.sha256}
   assert.equal((await call('other',upload,'PUT',asset.bytes,headers)).status,404)
   assert.equal((await call('owner',upload,'PUT',asset.bytes,headers)).status,200)
   const assetReview='merchant-asset-reviews/merchant/'+sub.submission_id+'/1'
   const inspect=await call('reviewer',assetReview)
   assert.equal(inspect.status,200);assert.equal(sha(Buffer.from(await inspect.arrayBuffer())),m.sha256)
   await json('reviewer',assetReview,'PUT',{decision:'approved'})
   // Local-only Pay product observation, no remote service or actual tariff write.
   sql.prepare("INSERT INTO store_pay_catalog_observations VALUES('pilot','merchant',?,'NG',?,'NGN',1,CURRENT_TIMESTAMP)").run('fixture-'+row.sku,row.amount_minor)
   await json('reviewer',review+'/pay-match','PUT',{merchant_id:'merchant',product_id:'fixture-'+row.sku})
   await json('reviewer',review+'/sandbox-publish','PUT',{merchant_id:'merchant'})
  }
  await json('owner','reseller-policy','POST',{expected_version:0,agent_bps:pilot.agent_bps,platform_bps:pilot.platform_bps})
  await json('agent','reseller-enrollment','POST',{slug:'fixture-agent'})
  await json('reviewer','reseller-reviews/fixture-agent','PUT',{state:'approved'})
  const purchases=[]
  const totals={gross_minor:0,agent_minor:0,platform_minor:0,merchant_minor:0}
  for(const row of pilot.rows){
   const id=crypto.randomUUID(),order='orders/'+id
   const quoteInput={sku:row.sku,country_code:'NG',reseller_slug:'fixture-agent'}
   const quote=await json('buyer',order,'PUT',quoteInput)
   assert.equal(quote.amount_minor,row.amount_minor);assert.equal(quote.currency,'NGN')
   assert.deepEqual(await json('buyer',order,'PUT',quoteInput),quote)
   // A quote is not a purchase. The sandbox intent must be admitted once
   // and pending verification must never create an entitlement.
   assert.equal((await json('buyer',order+'/checkout','POST')).status,'redirect_ready')
   assert.equal((await json('buyer',order+'/checkout','POST')).status,'redirect_ready')
   assert.equal(starts,purchases.length+1)
   await json('buyer',order+'/fulfill','POST',undefined,409)
   await json('buyer',order+'/receipt','GET',undefined,404)
   assert.equal((await call('buyer',order+'/download')).status,404)
   const externalBefore=[starts,statusReads,fileReads]
   for(const [actor,tenant] of [['other','pilot'],['buyer','foreign-pilot']]){
    await json(actor,order+'/checkout','POST',undefined,404,tenant)
    await json(actor,order+'/receipt','GET',undefined,404,tenant)
    await json(actor,order+'/fulfill','POST',undefined,404,tenant)
    assert.equal((await call(actor,order+'/download','GET',undefined,{},tenant)).status,404)
   }
   assert.deepEqual([starts,statusReads,fileReads],externalBefore)
   const intent=intentsById.get('fixture-intent-'+row.sku)
   intent.status='succeeded'
   assert.equal((await json('buyer',order+'/fulfill','POST')).delivery_status,'granted')
   assert.equal((await json('buyer',order+'/fulfill','POST')).delivery_status,'granted')
   const receipt=await json('buyer',order+'/receipt')
   assert.equal(receipt.receipt_id,'fixture-receipt-'+row.sku)
   assert.equal(receipt.amount_minor,row.amount_minor);assert.equal(receipt.currency,'NGN')
   const downloaded=await call('buyer',order+'/download')
   assert.equal(downloaded.status,200);assert.equal(downloaded.headers.get('Cache-Control'),'private, no-store')
   const fileHash=pilot.files.get(row.sku).manifest.sha256
   assert.equal(sha(Buffer.from(await downloaded.arrayBuffer())),fileHash)
   const verifiedExternal=[starts,statusReads,fileReads]
   for(const [actor,tenant] of [['other','pilot'],['buyer','foreign-pilot']]){
    await json(actor,order+'/receipt','GET',undefined,404,tenant)
    assert.equal((await call(actor,order+'/download','GET',undefined,{},tenant)).status,404)
   }
   assert.deepEqual([starts,statusReads,fileReads],verifiedExternal)
   const agent=sum(row.amount_minor,pilot.agent_bps),platform=sum(row.amount_minor,pilot.platform_bps),merchant=row.amount_minor-agent-platform
   totals.gross_minor+=row.amount_minor;totals.agent_minor+=agent;totals.platform_minor+=platform;totals.merchant_minor+=merchant
   purchases.push({id,order,intent,fileHash,sku:row.sku,currency:'NGN',amount_minor:row.amount_minor,
    agent_minor:agent,platform_minor:platform,merchant_minor:merchant,verified_receipt:true,verified_download:true,
    refund_revoked:false,reconciliation_reversed:false})
  }
  assert.equal(starts,9);assert.equal(intentsByKey.size,9);assert.equal(intentsById.size,9)
  assert.equal(sql.prepare('SELECT COUNT(*) n FROM central_pay_orders').get().n,9)
  assert.equal(sql.prepare('SELECT COUNT(*) n FROM store_verified_purchases').get().n,9)
  assert.equal(sql.prepare('SELECT COUNT(*) n FROM store_purchase_entitlements').get().n,9)
  assert.equal(sql.prepare('SELECT COUNT(*) n FROM store_reseller_allocations').get().n,9)
  assert.equal((await json('buyer','purchases')).items.length,9)
  assert.equal((await json('other','purchases')).items.length,0)
  assert.equal((await json('buyer','purchases','GET',undefined,200,'foreign-pilot')).items.length,0)
  assert.equal((await json('buyer','public-catalog?country=NG')).items.length,0)
  const fields=Object.keys(totals)
  const verifyReport=(report,allocated,reversed)=>{
   assert.equal(report.evidence,'sandbox_only');assert.equal(report.payouts_enabled,false)
   assert.equal(report.items.length,1)
   const result=report.items[0]
   assert.equal(result.currency,'NGN')
   assert.equal(result.allocated_orders,allocated.count);assert.equal(result.reversed_orders,reversed.count)
   for(const field of fields){
    assert.equal(result['allocated_'+field],String(allocated[field]))
    assert.equal(result['reversed_'+field],String(reversed[field]))
   }
  }
  const zero=Object.fromEntries(fields.map(field=>[field,0]))
  verifyReport(await json('owner','reseller-reconciliation'),{...totals,count:9},{...zero,count:0})
  const ownerLedger=await json('owner','reseller-ledger')
  assert.equal(ownerLedger.payouts_enabled,false);assert.equal(ownerLedger.items.length,9)
  for(const sale of purchases){
   const entry=ownerLedger.items.find(item=>item.order_id===sale.id)
   assert.ok(entry);assert.equal(entry.state,'allocated')
   assert.equal(entry.gross_minor,sale.amount_minor);assert.equal(entry.agent_minor,sale.agent_minor)
   assert.equal(entry.platform_minor,sale.platform_minor);assert.equal(entry.merchant_minor,sale.merchant_minor)
  }
  const agentReport=await json('agent','reseller-reconciliation')
  assert.equal(agentReport.items[0].allocated_agent_minor,String(totals.agent_minor))
  assert.equal('allocated_gross_minor' in agentReport.items[0],false)
  assert.equal((await json('owner','reseller-reconciliation','GET',undefined,200,'foreign-pilot')).items.length,0)
  assert.equal((await json('agent','reseller-reconciliation','GET',undefined,200,'foreign-pilot')).items.length,0)
  // Refund each fixture separately while all other paid items remain usable.
  const reversed={...zero,count:0}
  for(const [index,sale] of purchases.entries()){
   sale.intent.status='refunded'
   assert.equal((await call('buyer',sale.order+'/download')).status,404)
   assert.equal((await json('buyer',sale.order+'/delivery')).delivery_status,'revoked')
   await json('buyer',sale.order+'/receipt','GET',undefined,404)
   sale.refund_revoked=true
   reversed.count++
   reversed.gross_minor+=sale.amount_minor
   for(const field of fields.filter(field=>field!=='gross_minor'))reversed[field]+=sale[field]
   const allocated=Object.fromEntries(fields.map(field=>[field,totals[field]-reversed[field]]))
   verifyReport(await json('owner','reseller-reconciliation'),{...allocated,count:9-reversed.count},reversed)
   sale.reconciliation_reversed=true
   assert.equal((await json('buyer','purchases')).items.length,9-reversed.count)
   const next=purchases[index+1]
   if(next){
    const stillValid=await call('buyer',next.order+'/download')
    assert.equal(stillValid.status,200);assert.equal(sha(Buffer.from(await stillValid.arrayBuffer())),next.fileHash)
   }
  }
  const finalAgent=await json('agent','reseller-reconciliation')
  assert.equal(finalAgent.items[0].allocated_agent_minor,'0')
  assert.equal(finalAgent.items[0].reversed_agent_minor,String(totals.agent_minor))
  assert.equal(sql.prepare('SELECT COUNT(*) n FROM store_verified_purchases').get().n,9)
  assert.equal(sql.prepare('SELECT COUNT(*) n FROM store_verified_purchases WHERE refunded_at IS NOT NULL').get().n,9)
  assert.equal(sql.prepare('SELECT COUNT(*) n FROM store_purchase_entitlements WHERE revoked_at IS NOT NULL').get().n,9)
  assert.equal(sql.prepare('SELECT COUNT(*) n FROM store_reseller_allocations').get().n,9)
  assert.equal((await json('buyer','purchases')).items.length,0)
  assert.equal((await json('buyer','public-catalog?country=NG')).items.length,0)
  // Only narrow, synthetic aggregate evidence and approved draft tariff fields
  // leave the runner. Never expose raw files, order/intent IDs or buyer data.
  const evidence=purchases.map(({sku,currency,amount_minor,agent_minor,platform_minor,merchant_minor,verified_receipt,verified_download,refund_revoked,reconciliation_reversed})=>
   ({sku,currency,amount_minor,agent_minor,platform_minor,merchant_minor,verified_receipt,verified_download,refund_revoked,reconciliation_reversed}))
  return {evidence:'isolated_fixture_only',migrations:migrations.length,approved_drafts:pilot.rows.length,reviewed_private_assets:objects.size,
   first_invoice:evidence.find(row=>row.sku===firstSku),sales:evidence,totals,checkout_starts:starts,unique_fixture_intents:intentsById.size,
   verified_orders:9,refunded_orders:9,revoked_entitlements:9,cross_tenant_isolation_verified:true,
   sandbox_catalog_listings:sql.prepare('SELECT COUNT(*) n FROM store_catalog WHERE enabled=1').get().n,public_publications:0,remote_calls:0}
 }finally{sql.close();objects.clear();intentsByKey.clear();intentsById.clear()}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
 if(process.argv.length!==3)fail('Usage: node scripts/rehearse-private-pilot.mjs /path/to/private-pilot-folder')
 try{console.log(JSON.stringify(await rehearsePrivatePilot(process.argv[2]),null,2))}catch{console.error('Local pilot rehearsal failed. Inspect the selected private kit and approved evidence locally. No production changes performed.');process.exitCode=1}
}
