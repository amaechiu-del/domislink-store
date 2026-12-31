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
const pilotSkus=['DL-BIZ-BK-015','DL-BIZ-BP-016',firstSku,'DL-CRE-ADS-018','DL-CH-ADM-019','DL-BIZ-INVST-037','DL-BIZ-CUST-038','DL-BIZ-CASH-039','DL-BIZ-MKT-059'].sort()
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
 const sql=new DatabaseSync(':memory:')
 let starts=0,providerState='pending',objects=new Map()
 try{
  const migrationDir=new URL('../apps/api/migrations/',import.meta.url)
  const migrations=(await readdir(migrationDir)).filter(name=>name.endsWith('.sql')).sort()
  for(const name of migrations)sql.exec(await readFile(new URL(name,migrationDir),'utf8'))
  // All identities and Pay objects below are synthetic local adapters.
  const roles=['owner','reviewer','buyer','agent','other']
  for(const role of roles)sql.prepare("INSERT INTO store_buyer_memberships VALUES('pilot',?,1)").run(role)
  sql.exec("INSERT INTO store_catalog_reviewers VALUES('pilot','reviewer',1); INSERT INTO store_merchant_owners VALUES('pilot','merchant','owner',1)")
  const invoice=pilot.rows.find(r=>r.sku===firstSku)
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
   STORE_DOWNLOADS:{async put(key,bytes){objects.set(key,Buffer.from(bytes));return {etag:sha(bytes)}},async get(key){const b=objects.get(key);return b?{etag:sha(b),body:new Response(b).body}:null},async head(key){const b=objects.get(key);return b?{etag:sha(b),size:b.length}:null},async delete(key){objects.delete(key)}},
   PAY_SANDBOX:{async fetch(outbound){
    const u=new URL(outbound.url);assert.equal(u.origin,'https://pay.domislink.com');assert.equal(outbound.headers.get('Authorization'),'Bearer fixture-token')
    if(outbound.method==='POST'){
     starts++;assert.equal(u.pathname,'/v1/application/checkout')
     const data=await outbound.json();assert.equal(data.product_id,'fixture-'+firstSku);assert.equal(data.country_code,'NG');assert.equal(data.email,'buyer@example.invalid')
     assert.equal(data.idempotency_key,sql.prepare('SELECT idempotency_key FROM central_pay_orders').get().idempotency_key)
     return Response.json({intent_id:'fixture-invoice-intent',authorization_url:'https://checkout.paystack.com/local-fixture'})
    }
    assert.equal(u.pathname,'/v1/application/payment-status');assert.equal(u.searchParams.get('intent_id'),'fixture-invoice-intent')
    return Response.json({payment:{id:'fixture-invoice-intent',status:providerState,amount_minor:invoice.amount_minor,currency:'NGN'},
     receipt:{receipt_id:'fixture-receipt',amount_minor:invoice.amount_minor,currency:'NGN',occurred_at:'2026-01-01T00:00:00Z',external_reference:'fixture',merchant_name:'Fixture merchant'}})
   }}
  }
  const call=(role,path,method='GET',body,headers={})=>worker.fetch(new Request('https://webstore.domislink.com/v1/store/'+path,{method,headers:{Authorization:'Bearer '+role,...headers},...(body===undefined?{}:{body})}),env)
  const json=async(role,path,method='GET',data,expected=200)=>{
   const res=await call(role,path,method,data===undefined?undefined:JSON.stringify(data),data===undefined?{}:{'Content-Type':'application/json'})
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
  const id=crypto.randomUUID(),order='orders/'+id
  const quote=await json('buyer',order,'PUT',{sku:firstSku,country_code:'NG',reseller_slug:'fixture-agent'})
  assert.equal(quote.amount_minor,invoice.amount_minor)
  assert.equal((await json('buyer',order+'/checkout','POST')).status,'redirect_ready')
  assert.equal((await json('buyer',order+'/checkout','POST')).status,'redirect_ready')
  assert.equal(starts,1)
  await json('buyer',order+'/fulfill','POST',undefined,409)
  providerState='succeeded'
  assert.equal((await json('buyer',order+'/fulfill','POST')).delivery_status,'granted')
  assert.equal((await json('buyer',order+'/fulfill','POST')).delivery_status,'granted')
  const receipt=await json('buyer',order+'/receipt')
  assert.equal(receipt.amount_minor,invoice.amount_minor)
  await json('other',order+'/receipt','GET',undefined,404)
  const downloaded=await call('buyer',order+'/download')
  assert.equal(downloaded.status,200);assert.equal(downloaded.headers.get('Cache-Control'),'private, no-store')
  assert.equal(sha(Buffer.from(await downloaded.arrayBuffer())),pilot.files.get(firstSku).manifest.sha256)
  assert.equal((await call('other',order+'/download')).status,404)
  const agent=sum(invoice.amount_minor,pilot.agent_bps),platform=sum(invoice.amount_minor,pilot.platform_bps),merchant=invoice.amount_minor-agent-platform
  const report=(await json('owner','reseller-reconciliation')).items[0]
  assert.deepEqual([report.allocated_gross_minor,report.allocated_agent_minor,report.allocated_platform_minor,report.allocated_merchant_minor],[invoice.amount_minor,agent,platform,merchant].map(String))
  assert.equal((await json('agent','reseller-reconciliation')).items[0].allocated_agent_minor,String(agent))
  providerState='refunded'
  assert.equal((await call('buyer',order+'/download')).status,404)
  assert.equal((await json('buyer',order+'/delivery')).delivery_status,'revoked')
  await json('buyer',order+'/receipt','GET',undefined,404)
  const reversal=(await json('owner','reseller-reconciliation')).items[0]
  assert.equal(reversal.allocated_orders,0);assert.equal(reversal.reversed_orders,1)
  assert.equal(reversal.reversed_gross_minor,String(invoice.amount_minor))
  assert.equal(reversal.reversed_agent_minor,String(agent))
  assert.equal(sql.prepare('SELECT COUNT(*) n FROM store_verified_purchases').get().n,1)
  assert.equal(sql.prepare('SELECT COUNT(*) n FROM store_reseller_allocations').get().n,1)
  assert.equal((await json('buyer','purchases')).items.length,0)
  assert.equal((await json('buyer','public-catalog?country=NG')).items.length,0)
  return {evidence:'isolated_fixture_only',migrations:migrations.length,approved_drafts:pilot.rows.length,reviewed_private_assets:objects.size,
   first_invoice:{sku:firstSku,currency:'NGN',amount_minor:invoice.amount_minor,agent_minor:agent,platform_minor:platform,merchant_minor:merchant,verified_receipt:true,verified_download:true,refund_revoked:true,reconciliation_reversed:true},
   checkout_starts:starts,verified_orders:1,sandbox_catalog_listings:sql.prepare('SELECT COUNT(*) n FROM store_catalog WHERE enabled=1').get().n,public_publications:0,remote_calls:0}
 }finally{sql.close();objects.clear()}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
 if(process.argv.length!==3)fail('Usage: node scripts/rehearse-private-pilot.mjs /path/to/private-pilot-folder')
 try{console.log(JSON.stringify(await rehearsePrivatePilot(process.argv[2]),null,2))}catch(e){console.error('Local pilot rehearsal failed: '+e.message);process.exitCode=1}
}
