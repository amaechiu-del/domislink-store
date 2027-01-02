import assert from 'node:assert/strict'
import {test} from 'node:test'
import {DatabaseSync} from 'node:sqlite'
import {readdirSync,readFileSync} from 'node:fs'
import {createStoreWorker} from '../worker.mjs'

function fixture(t,adapters){
 const sql=new DatabaseSync(':memory:')
 t.after(()=>sql.close())
 const root=new URL('../migrations/',import.meta.url)
 for(const name of readdirSync(root).filter(name=>name.endsWith('.sql')).sort())sql.exec(readFileSync(new URL(name,root),'utf8'))
 sql.exec(`INSERT INTO store_buyer_memberships VALUES('a','alice',1),('a','bob',1),('b','alice',1);
 INSERT INTO store_catalog(tenant_id,sku,product_id,country_code,amount_minor,currency,enabled) VALUES ('a','guide','guide-v1','NG',250000,'NGN',1);
 INSERT INTO store_download_assets VALUES('a','guide-v1','private/first','etag-first','guide.zip'),('a','other-product','private/other','etag-other','other.zip');`)
 const db={prepare(query){const statement=sql.prepare(query);return {
  async first(){return statement.get()??null},
  bind(...args){return {async first(){return statement.get(...args)??null},async all(){return {results:statement.all(...args)}},async run(){return statement.run(...args)}}}
 }},async batch(items){sql.exec('BEGIN');try{const results=await Promise.all(items.map(item=>item.run()));sql.exec('COMMIT');return results}catch(error){sql.exec('ROLLBACK');throw error}}}
 const worker=createStoreWorker(async(url,options)=>{
  const u=new URL(url)
  // Synthetic adapters reject every external call.
  assert.equal(u.origin,'https://sso.domislink.com')
  if(u.pathname==='/oauth/userinfo')return Response.json({sub:options.headers.Authorization.slice(7),aud:'fixture-store',email:'alice@example.invalid',email_verified:true})
  assert.equal(u.pathname,'/oauth/token')
  return Response.json({access_token:'fixture-pay-token',token_type:'Bearer'})
 })
 const calls={checkout:0,status:0}
 const env={STORE_DB:db,STORE_TENANT_ID:'a',STORE_OIDC_CLIENT_ID:'fixture-store',STORE_CHECKOUT_MODE:'sandbox',
  PAY_CLIENT_ID:'fixture-pay',PAY_CLIENT_SECRET:'fixture-only',PAY_SANDBOX:{async fetch(request){
   const u=new URL(request.url);assert.equal(u.origin,'https://pay.domislink.com')
   if(request.method==='POST'){
    assert.equal(u.pathname,'/v1/application/checkout');calls.checkout++
    await adapters.checkout?.(sql,request)
    return Response.json({intent_id:'fixture-intent',authorization_url:'https://checkout.paystack.com/local-fixture'})
   }
   assert.equal(u.pathname,'/v1/application/payment-status');calls.status++
   assert.equal(u.searchParams.get('intent_id'),'fixture-intent')
   await adapters.status?.(sql,request)
   return Response.json({payment:{id:'fixture-intent',status:adapters.paymentStatus??'pending',amount_minor:250000,currency:'NGN'}})
  }},STORE_DOWNLOADS:{get(){assert.fail('checkout and claims do not read files')}}}
 const orderId=crypto.randomUUID(),path='/v1/store/orders/'+orderId
 const call=(suffix='',method='POST',body,actor='alice',tenant='a')=>worker.fetch(new Request('https://webstore.domislink.com'+path+suffix,{
  method,headers:{Authorization:'Bearer '+actor,...(body?{'Content-Type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{})
 }),{...env,STORE_TENANT_ID:tenant})
 const quote=()=>call('','PUT',{sku:'guide',country_code:'NG'})
 return {sql,call,quote,calls}
}

test('checkout must not bind an intent to a different quote after the sandbox adapter responds',async t=>{
 const {sql,call,quote,calls}=fixture(t,{checkout(sql){sql.exec("UPDATE central_pay_orders SET amount_minor=500000")}})
 assert.equal((await quote()).status,200)
 const response=await call('/checkout')
 assert.ok(response.status>=400,'changed quote must not return a Pay URL')
 assert.equal(await response.text(),'')
 assert.equal(sql.prepare('SELECT central_intent_id FROM central_pay_orders').get().central_intent_id,null)
 assert.equal(sql.prepare('SELECT checkout_url FROM store_sandbox_checkout_sessions').get().checkout_url,null)
 assert.deepEqual(calls,{checkout:1,status:0})
})

test('checkout must not release a stored Pay URL after ownership changes during the status lookup',async t=>{
 const {sql,call,quote,calls}=fixture(t,{status(sql){sql.exec("UPDATE central_pay_orders SET buyer_subject='bob'")}})
 assert.equal((await quote()).status,200)
 const response=await call('/checkout')
 assert.ok(response.status>=400)
 assert.equal(await response.text(),'')
 assert.deepEqual(calls,{checkout:1,status:1})
 assert.equal(sql.prepare('SELECT central_intent_id FROM central_pay_orders').get().central_intent_id,'fixture-intent')
 assert.equal((await call('/checkout','POST',undefined,'alice','b')).status,404)
 assert.deepEqual(calls,{checkout:1,status:1})
})

test('a verified provider response cannot create a grant for a replacement product or SKU',async t=>{
 const {sql,call,quote,calls}=fixture(t,{paymentStatus:'succeeded',status(sql){sql.exec("UPDATE central_pay_orders SET sku='replacement-guide',product_id='other-product'")}})
 assert.equal((await quote()).status,200)
 sql.exec("UPDATE central_pay_orders SET central_intent_id='fixture-intent'; INSERT INTO store_sandbox_checkout_sessions(tenant_id,order_id,buyer_email) SELECT tenant_id,order_id,'alice@example.invalid' FROM central_pay_orders")
 const response=await call('/fulfill')
 assert.ok(response.status>=400,'must fail before recording a different purchase')
 assert.equal(await response.text(),'')
 assert.deepEqual(calls,{checkout:0,status:1})
 assert.equal(sql.prepare('SELECT COUNT(*) n FROM store_verified_purchases').get().n,0)
 assert.equal(sql.prepare('SELECT COUNT(*) n FROM store_purchase_entitlements').get().n,0)
 assert.equal(sql.prepare('SELECT COUNT(*) n FROM store_reseller_allocations').get().n,0)
})

test('sandbox checkout does not inspect an already-bound intent without a sandbox admission record',async t=>{
 const {sql,call,quote,calls}=fixture(t,{paymentStatus:'succeeded'})
 assert.equal((await quote()).status,200)
 sql.exec("UPDATE central_pay_orders SET central_intent_id='fixture-intent'")
 const response=await call('/checkout')
 assert.ok(response.status>=400)
 assert.equal(await response.text(),'')
 assert.deepEqual(calls,{checkout:0,status:0})
})
