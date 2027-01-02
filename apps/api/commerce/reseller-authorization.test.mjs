import test from 'node:test'
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {readFileSync,readdirSync} from 'node:fs'
import {createPurchaseHandler} from './purchase-http.mjs'

function fixture(t){
 const sql=new DatabaseSync(':memory:')
 t.after(()=>sql.close())
 const migrations=new URL('../migrations/',import.meta.url)
 for(const file of readdirSync(migrations).filter(f=>f.endsWith('.sql')).sort())sql.exec(readFileSync(new URL(file,migrations),'utf8'))
 sql.exec(`
 INSERT INTO store_buyer_memberships VALUES
 ('tenant-a','owner-a',1),('tenant-a','agent-a',1),('tenant-a','reviewer',1),('tenant-a','candidate',1),
 ('tenant-b','owner-a',1),('tenant-b','agent-a',1),('tenant-b','reviewer',1);
 INSERT INTO store_catalog_reviewers VALUES('tenant-a','reviewer',1),('tenant-b','reviewer',1);
 INSERT INTO store_reseller_storefronts(tenant_id,agent_subject,slug,state) VALUES
 ('tenant-a','agent-a','approved-agent','approved'),('tenant-a','candidate','pending-agent','pending'),
 ('tenant-b','agent-a','other-agent','approved');
 INSERT INTO store_reseller_fee_policies VALUES('tenant-a',1,1500,500,'owner-a');
 INSERT INTO central_pay_orders(tenant_id,order_id,sku,product_id,country_code,idempotency_key,central_intent_id,amount_minor,currency,buyer_subject,reseller_subject,reseller_slug,reseller_policy_version,sandbox_merchant_id)
 VALUES('tenant-a','order-1','demo','product','US','key-1','intent-1',10000,'USD','buyer','agent-a','approved-agent',1,'merchant');
 INSERT INTO store_sandbox_checkout_sessions(tenant_id,order_id,buyer_email) VALUES('tenant-a','order-1','private@example.invalid');
 INSERT INTO store_verified_purchases(tenant_id,order_id,intent_id,sku,amount_minor,currency) VALUES('tenant-a','order-1','intent-1','demo',10000,'USD');`)
 assert.equal(sql.prepare('SELECT agent_minor FROM store_reseller_allocations').get().agent_minor,1500)
 const deactivate=subject=>sql.prepare("UPDATE store_buyer_memberships SET active=0 WHERE tenant_id='tenant-a' AND buyer_subject=?").run(subject)
 let revokeAfterResellerLookup=false
 const db={prepare(query){return {bind(...args){return {
  async first(){
   const row=sql.prepare(query).get(...args)??null
   if(revokeAfterResellerLookup&&query.includes('SELECT slug,state FROM store_reseller_storefronts AS agent')){
    revokeAfterResellerLookup=false
    deactivate('agent-a')
   }
   return row
  },
  async all(){return {results:sql.prepare(query).all(...args)}}
 }}}}}
 let revokeDuringAuth=false
 const authenticate=async token=>{
  const allowed=sql.prepare("SELECT active FROM store_buyer_memberships WHERE tenant_id='tenant-a' AND buyer_subject=?").get(token)
  if(allowed?.active!==1)return null
  // Model an identity that passed the real membership check before a
  // concurrent revocation. No privileged statement may treat it as current.
  if(revokeDuringAuth)deactivate(token)
  return {tenantId:'tenant-a',buyerSubject:token}
 }
 const handle=createPurchaseHandler({db,authenticate,resellers:true,resellerFinance:true,resellerPolicyOwner:'owner-a',sandboxCheckout:true})
 const call=(token,path,method='GET',body)=>handle(new Request('https://store.example/v1/store/'+path,{method,headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},...(body?{body:JSON.stringify(body)}:{})}))
 return {sql,call,stale:()=>{revokeDuringAuth=true},revokeAfterLookup:()=>{revokeAfterResellerLookup=true},reactivate:subject=>sql.prepare("UPDATE store_buyer_memberships SET active=1 WHERE tenant_id='tenant-a' AND buyer_subject=?").run(subject)}
}

test('a revoked reviewer cannot inspect or decide reseller enrollments using a previously authenticated identity',async t=>{
 const {sql,call,stale,reactivate}=fixture(t)
 assert.equal((await (await call('reviewer','reseller-reviews')).json()).items.length,1)
 stale()
 assert.deepEqual((await (await call('reviewer','reseller-reviews')).json()).items,[])
 reactivate('reviewer')
 assert.equal((await call('reviewer','reseller-reviews/pending-agent','PUT',{state:'approved'})).status,404)
 assert.equal(sql.prepare("SELECT state FROM store_reseller_storefronts WHERE tenant_id='tenant-a' AND slug='pending-agent'").get().state,'pending')
 assert.equal(sql.prepare("SELECT active FROM store_buyer_memberships WHERE tenant_id='tenant-b' AND buyer_subject='reviewer'").get().active,1)
})

test('a revoked owner cannot read sandbox allocations, fee policy or reconciliation, or record a new policy version',async t=>{
 const {sql,call,stale,reactivate}=fixture(t)
 assert.equal((await (await call('owner-a','reseller-ledger')).json()).items[0].gross_minor,10000)
 assert.equal((await (await call('owner-a','reseller-reconciliation')).json()).items[0].allocated_gross_minor,'10000')
 assert.equal((await (await call('owner-a','reseller-policy')).json()).policy.version,1)
 stale()
 assert.deepEqual((await (await call('owner-a','reseller-ledger')).json()).items,[])
 reactivate('owner-a')
 assert.deepEqual((await (await call('owner-a','reseller-reconciliation')).json()).items,[])
 reactivate('owner-a')
 assert.equal((await (await call('owner-a','reseller-policy')).json()).policy,null)
 reactivate('owner-a')
 assert.equal((await call('owner-a','reseller-policy','POST',{expected_version:1,agent_bps:100,platform_bps:200})).status,409)
 assert.equal(sql.prepare('SELECT COUNT(*) n FROM store_reseller_fee_policies').get().n,1)
 assert.equal(sql.prepare('SELECT COUNT(*) n FROM store_reseller_allocations').get().n,1)
 assert.equal(sql.prepare("SELECT active FROM store_buyer_memberships WHERE tenant_id='tenant-b' AND buyer_subject='owner-a'").get().active,1)
})

test('a revoked approved agent cannot inspect stale ledger or reconciliation even when approved before the report query',async t=>{
 const {sql,call,stale,reactivate}=fixture(t)
 const prior=await (await call('agent-a','reseller-ledger')).json()
 assert.equal(prior.items[0].agent_minor,1500)
 assert.equal(Object.hasOwn(prior.items[0],'gross_minor'),false)
 stale()
 assert.deepEqual((await (await call('agent-a','reseller-ledger')).json()).items,[])
 reactivate('agent-a')
 const {call:nextCall, revokeAfterLookup}=fixture(t)
 revokeAfterLookup()
 assert.deepEqual((await (await nextCall('agent-a','reseller-reconciliation')).json()).items,[])
 assert.equal(sql.prepare('SELECT COUNT(*) n FROM store_reseller_allocations').get().n,1)
})
