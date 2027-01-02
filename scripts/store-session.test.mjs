import assert from 'node:assert/strict'
import {test} from 'node:test'
import {beginStoreSignIn, finishStoreSignIn, verifyStoreSession, storeRequest,verifyAccountReadiness} from '../apps/web/src/store-session.js'

function setup(t) {
  const old = {window:globalThis.window, sessionStorage:globalThis.sessionStorage, fetch:globalThis.fetch}
  const storage = new Map()
  const browser = { location:{origin:'https://store.example',href:'https://store.example/account',assign(url){this.href=url.href}},history:{replaceState(_a,_b,path){browser.location.href='https://store.example'+path}} }
  globalThis.window = browser
  globalThis.fetch=async(url,options)=>{
    if(new URL(url).pathname!=='/v1/store/account-readiness')throw Error('unexpected fetch')
    assert.equal(options.credentials,'omit')
    return Response.json({status:'ready',scope:'account_configuration',client_match:true,hosted_signin_verified:false})
  }
  Object.defineProperty(globalThis,'sessionStorage',{configurable:true,writable:true,value:{setItem:(k,v)=>storage.set(k,v),getItem:k=>storage.get(k)??null,removeItem:k=>storage.delete(k)}})
  t.after(()=>{globalThis.window=old.window;globalThis.sessionStorage=old.sessionStorage;globalThis.fetch=old.fetch})
  return {browser,storage}
}

test('PKCE callback is consumed once and bound to client and exact redirect', async t => {
  const {browser,storage}=setup(t)
  await beginStoreSignIn('store-client')
  const auth=new URL(browser.location.href)
  assert.equal(auth.origin,'https://sso.domislink.com')
  assert.equal(auth.searchParams.get('code_challenge_method'),'S256')
  assert.equal(auth.searchParams.get('redirect_uri'),'https://store.example/account')
  const state=auth.searchParams.get('state')
  const prior=[...storage.values()][0]
  browser.location.href='https://store.example/account?code=abc&state='+state
  let called=0
  globalThis.fetch=async (url,options)=>{
    called++
    assert.equal(url,'https://sso.domislink.com/oauth/token')
    assert.equal(options.body.get('code_verifier'),JSON.parse(prior).verifier)
    assert.equal(options.body.get('client_id'),'store-client')
    return Response.json({access_token:'valid-token',token_type:'Bearer'})
  }
  assert.equal(await finishStoreSignIn('store-client'),'valid-token')
  assert.equal(called,1)
  assert.equal(storage.size,0)
  assert.equal(browser.location.href,'https://store.example/account')
  browser.location.href='https://store.example/account?code=abc&state='+state
  await assert.rejects(finishStoreSignIn('store-client'))
  assert.equal(called,1)
})
test('callback rejects wrong client, wrong issuer and blank code before token exchange', async t => {
  const {browser}=setup(t)
  const readiness=globalThis.fetch
  globalThis.fetch=async(url,options)=>{if(new URL(url).pathname==='/v1/store/account-readiness')return readiness(url,options);throw new Error('unexpected outbound exchange')}
  for(const [code,client,issuer] of [['code','other',''],['code','store-client','&iss=https://evil.example'],['','store-client','']]) {
    await beginStoreSignIn('store-client')
    const state=new URL(browser.location.href).searchParams.get('state')
    browser.location.href='https://store.example/account?code='+code+'&state='+state+issuer
    await assert.rejects(finishStoreSignIn(client),/Sign-in did not complete/)
  }
})
test('session verification rejects HTML fallback, unknown session, and inactive membership', async t => {
  setup(t)
  globalThis.fetch=async()=>new Response('<html>app</html>',{headers:{'Content-Type':'text/html'}})
  await assert.rejects(verifyStoreSession('valid-token'),/not connected/)
  globalThis.fetch=async()=>Response.json({authenticated:true})
  await assert.rejects(verifyStoreSession('valid-token'),/not connected/)
  globalThis.fetch=async()=>new Response(null,{status:401})
  await assert.rejects(verifyStoreSession('valid-token'),error=>error.status===401)
  globalThis.fetch=async(url,options)=>{
    assert.equal(url.origin,'https://store.example')
    assert.equal(url.pathname,'/v1/store/session')
    assert.equal(options.headers.get('authorization'),'Bearer valid-token')
    assert.equal(options.credentials,'omit')
    assert.equal(options.cache,'no-store')
    return Response.json({authenticated:true,sandbox_checkout:false})
  }
  assert.deepEqual(await verifyStoreSession('valid-token'),{token:'valid-token',sandboxCheckout:false})
  await assert.rejects(storeRequest('valid-token','https://evil.example/v1/store/session'))
})

test('global-account enrollment requires explicit confirmation and re-verifies membership',async t=>{
 setup(t)
 const {prepareStoreSession,enrollStoreBuyer}=await import('../apps/web/src/store-session.js')
 let joined=false
 let writes=0
 globalThis.fetch=async(url,options)=>{
  if(url.pathname==='/v1/store/session')return joined?Response.json({authenticated:true,sandbox_checkout:false}):new Response(null,{status:401})
  assert.equal(url.pathname,'/v1/store/enrollment')
  assert.equal(options.headers.get('authorization'),'Bearer valid-token')
  if(options.method==='POST'){writes++;joined=true;return new Response(null,{status:204})}
  return Response.json({eligible:true,member:false})
 }
 assert.deepEqual(await prepareStoreSession('valid-token'),{enrollmentToken:'valid-token'})
 assert.equal(writes,0)
 assert.deepEqual(await enrollStoreBuyer('valid-token'),{token:'valid-token',sandboxCheckout:false})
 assert.equal(writes,1)
 assert.deepEqual(await prepareStoreSession('valid-token'),{token:'valid-token',sandboxCheckout:false})
})


test('referral persists through fixed SSO callback and rejects duplicate or invalid inputs',async()=>{
 const {carryStoreReferral}=await import('../apps/web/src/store-session.js')
 const map=new Map(),storage={getItem:k=>map.get(k),setItem:(k,v)=>map.set(k,v),removeItem:k=>map.delete(k)}
 assert.equal(carryStoreReferral(new URLSearchParams('agent=lagos-agent'),storage),'lagos-agent')
 assert.equal(carryStoreReferral(new URLSearchParams('code=abc&state=def'),storage),'lagos-agent')
 assert.equal(carryStoreReferral(new URLSearchParams('agent=x&agent=y'),storage),null)
 assert.equal(carryStoreReferral(new URLSearchParams('agent=%2Fforged'),storage),null)
})

test('shared product keeps exact public selection across SSO callback and clears stale central referral',async t=>{
 const {storage}=setup(t)
 const {carryProductHandoff,productHandoffKey,storeReferralKey}=await import('../apps/web/src/store-session.js')
 const id=crypto.randomUUID()
 const query=new URLSearchParams({product:id,country:'NG',agent:'fixture-agent'})
 const expected={public_id:id,country_code:'NG',agent_slug:'fixture-agent'}
 assert.deepEqual(carryProductHandoff(query,sessionStorage),expected)
 assert.deepEqual(carryProductHandoff(new URLSearchParams('code=fixture&state=fixture'),sessionStorage),expected)
 storage.set(storeReferralKey,'old-agent')
 assert.deepEqual(carryProductHandoff(new URLSearchParams({product:id,country:'US'}),sessionStorage),{...expected,country_code:'US',agent_slug:null})
 assert.equal(storage.has(storeReferralKey),false)
 assert.equal(carryProductHandoff(new URLSearchParams('product='+id+'&country=NG&agent=a&agent=b'),sessionStorage),null)
 assert.equal(storage.has(productHandoffKey),false)
})


test('browser sign-in does not begin when account service is missing or client configuration cannot be verified',async t=>{
 const {browser,storage}=setup(t)
 for(const fake of [
  ()=>new Response('<html>static fallback</html>',{headers:{'Content-Type':'text/html'}}),
  ()=>Response.json({error:'store_account_unavailable'},{status:503}),
  ()=>Response.json({status:'ready',scope:'account_configuration',client_match:false,hosted_signin_verified:false}),
  ()=>Response.json({status:'ready',scope:'account_configuration',client_match:true,hosted_signin_verified:true}),
 ]){
  globalThis.fetch=async(url,options)=>{
   assert.equal(new URL(url).origin,'https://store.example')
   assert.equal(new URL(url).searchParams.get('client_id'),'store-client')
   assert.equal(options.credentials,'omit')
   return fake()
  }
  await assert.rejects(beginStoreSignIn('store-client'),/not connected/)
  assert.equal(browser.location.href,'https://store.example/account')
  assert.equal(storage.size,0)
 }
 await assert.rejects(verifyAccountReadiness('invalid client'),/not connected/)
})
