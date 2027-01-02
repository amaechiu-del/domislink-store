import {test} from 'node:test'
import assert from 'node:assert/strict'
import {validatePublicCatalog,fetchPublicCatalog,parseStorefrontQuery} from '../apps/web/src/public-catalog.js'
const id=crypto.randomUUID()
const item={public_id:id,title:'Guide',category:'books',description:'Approved',amount_minor:2000,currency:'NGN'}
const page={country_code:'NG',items:[item],next_cursor:null,checkout_enabled:false}
test('public catalogue validates scope, strips extra private fields and never admits checkout',()=>{
 const valid=validatePublicCatalog({...page,items:[{...item,buyer_subject:'private'}]},'NG')
 assert.deepEqual(valid,page)
 for(const bad of [{...page,checkout_enabled:true},{...page,country_code:'US'},{...page,items:[{...item,category:'bad'}]},{...page,items:[item,item]},{...page,next_cursor:crypto.randomUUID()}])assert.throws(()=>validatePublicCatalog(bad,'NG'))
})
test('public catalog rejects HTML fallbacks and uses no cookies or offline cache',async()=>{
 await assert.rejects(fetchPublicCatalog({country:'NG'},null,async()=>new Response('<html/>',{headers:{'Content-Type':'text/html'}})),/not available/)
 assert.deepEqual(await fetchPublicCatalog({country:'NG'},null,async(url,options)=>{
  assert.equal(url,'/v1/store/public-catalog?country=NG')
  assert.equal(options.cache,'no-store')
  assert.equal(options.credentials,'omit')
  return Response.json(page)
 }),page)
})

test('shared storefront link accepts exactly one valid agent and rejects ambiguous or forged values',()=>{
 assert.deepEqual(parseStorefrontQuery(new URLSearchParams()),{agent:null,invalid:false})
 assert.deepEqual(parseStorefrontQuery(new URLSearchParams('agent=lagos-agent')),{agent:'lagos-agent',invalid:false})
 for(const query of ['agent=lagos-agent&agent=other-agent','agent=','agent=../bad','agent=UPPER'])assert.deepEqual(parseStorefrontQuery(new URLSearchParams(query)),{agent:null,invalid:true})
})

test('UI transport distinguishes unavailable catalog, legitimate empty market and unavailable agent',async()=>{
 const empty={...page,items:[]}
 assert.deepEqual(await fetchPublicCatalog({country:'NG'},null,async()=>Response.json(empty)),empty)
 await assert.rejects(fetchPublicCatalog({country:'NG'},null,async()=>Response.json({error:'published_catalog_unavailable'},{status:503})),/not available yet/)
 await assert.rejects(fetchPublicCatalog({country:'NG',agent:'lagos-agent'},null,async()=>Response.json({error:'storefront_unavailable'},{status:404})),/storefront is not currently available/)
 await assert.rejects(fetchPublicCatalog({country:'NG'},null,async()=>Response.json({...page,country_code:'US'})),/could not be verified/)
 await assert.rejects(fetchPublicCatalog({country:'NG',category:'books'},null,async()=>Response.json({...page,items:[{...item,category:'media'}]})),/could not be verified/)
})

test('anonymous pagination is bound to the precise market, category, currency, search and storefront',async()=>{
 const firstId='00000000-0000-4000-8000-000000000001',secondId='00000000-0000-4000-8000-000000000002'
 const query={country:'GB',category:'books',currency:'GBP',q:'  guide  ',agent:'global-agent'}
 const firstItem={...item,public_id:firstId,title:'GBP guide',currency:'GBP'}
 const firstPage={...page,country_code:'GB',agent_slug:'global-agent',items:[firstItem],next_cursor:firstId}
 const secondItem={...firstItem,public_id:secondId}
 const fetcher=async()=>Response.json({...firstPage,items:[secondItem],next_cursor:null})
 const prior=await fetchPublicCatalog(query,null,async()=>Response.json(firstPage))
 let calls=0
 const rejectedFetch=async()=>{calls++;throw Error('must not dispatch')}
 for(const bad of [
  {...query,after:firstId,q:'different'},
  {...query,after:firstId,category:''},
  {...query,after:firstId,currency:'USD'},
  {...query,after:firstId,country:'US'},
  {...query,after:firstId,agent:'another-agent'},
  {...query,after:secondId},
  {...query,after:''},
 ])await assert.rejects(fetchPublicCatalog(bad,prior,rejectedFetch),/Reload the catalog/)
 await assert.rejects(fetchPublicCatalog({...query,after:firstId},null,rejectedFetch),/Reload the catalog/)
 await assert.rejects(fetchPublicCatalog({...query,after:firstId},{...prior},rejectedFetch),/Reload the catalog/)
 assert.equal(calls,0)
 const result=await fetchPublicCatalog({...query,q:'guide',after:firstId},prior,fetcher)
 assert.deepEqual(result.items,[firstItem,secondItem])
 assert.equal(result.next_cursor,null)
 await assert.rejects(fetchPublicCatalog({...query,after:secondId},result,rejectedFetch),/Reload the catalog/)
 assert.equal(calls,0)
})
