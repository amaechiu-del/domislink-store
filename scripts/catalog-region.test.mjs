import { test } from 'node:test'
import assert from 'node:assert/strict'
import { normalizeCountry, validateCatalogPage, catalogQuoteCountry } from '../apps/web/src/catalog-region.js'
const item = (sku, currency='NGN') => ({sku, currency, amount_minor: 10000})
const page = (country_code, items, next_cursor=null) => ({country_code, items, next_cursor})
test('country input is normalized without guessing a market', () => {
  assert.equal(normalizeCountry(' ng '), 'NG')
  for (const value of ['NGA','', '1G',null]) assert.throws(() => normalizeCountry(value))
})
test('country mismatch and stale quote are rejected', () => {
  const ng = validateCatalogPage(page('NG',[item('a')]), 'NG')
  assert.equal(catalogQuoteCountry(ng, 'NG', 'a'), 'NG')
  assert.throws(() => catalogQuoteCountry(ng,'GB','a'))
  assert.throws(() => catalogQuoteCountry(ng,'NG','b'))
  assert.throws(() => validateCatalogPage(page('GB',[item('b','GBP')]),'NG'))
  assert.throws(() => validateCatalogPage(page('GB',[item('b','GBP')]),'GB',ng))
})
test('valid paging preserves exact minor units and original currency', () => {
  const ng = validateCatalogPage(page('NG',[item('a')],'a'),'NG')
  const joined = validateCatalogPage(page('NG',[item('b','USD')]),'NG',ng)
  assert.deepEqual(joined.items,[item('a'),item('b','USD')])
  assert.throws(() => validateCatalogPage(page('NG',[item('a')]),'NG',ng))
  assert.throws(() => validateCatalogPage(page('NG',[item('b')],'x'),'NG',ng))
})
test('invalid money fields, duplicates and empty continuation fail closed', () => {
  for (const items of [[{...item('a'),amount_minor:1.5}],[{...item('a'),amount_minor:-1}],[item('a','??')],[item('a'),item('a')]]) {
    assert.throws(() => validateCatalogPage(page('NG',items),'NG'))
  }
  assert.throws(() => validateCatalogPage(page('NG',[],'a'),'NG'))
})

test('fresh quote validation rejects wrong order, market, SKU and invalid prices; highlights changed prices',async()=>{
 const {validateOrderQuote}=await import('../apps/web/src/catalog-region.js')
 const context={id:'order',sku:'a',country:'NG',listing:item('a')}
 const quote={order_id:'order',sku:'a',country_code:'NG',currency:'NGN',amount_minor:10000}
 assert.equal(validateOrderQuote(quote,context).priceChanged,false)
 assert.equal(validateOrderQuote({...quote,amount_minor:12000},context).priceChanged,true)
 assert.equal(validateOrderQuote({...quote,currency:'USD'},context).priceChanged,true)
 for(const changed of [{order_id:'other'},{country_code:'US'},{sku:'b'},{amount_minor:0},{amount_minor:12.9},{currency:'USDx'}])assert.throws(()=>validateOrderQuote({...quote,...changed},context))
})


test('cart snapshots one offer per market/SKU, replaces viewed prices, and never merges currencies',async()=>{
 const {addCartLine,removeCartLine,cartQuoteSource,CART_LIMIT}=await import('../apps/web/src/shopping-cart.js')
 const offer=page('GB',[{...item('tool','GBP'),title:'Tool'}])
 let cart=addCartLine([],offer,'GB','tool')
 assert.deepEqual(cart,[{country_code:'GB',sku:'tool',title:'Tool',amount_minor:10000,currency:'GBP',referral:null}])
 cart=addCartLine(cart,page('GB',[{...item('tool','GBP'),amount_minor:12000}]),'GB','tool')
 assert.equal(cart.length,1)
 assert.equal(cart[0].amount_minor,12000)
 cart=addCartLine(cart,page('US',[item('tool','USD')]),'US','tool','demo-agent')
 assert.equal(cart.length,2)
 assert.equal(cart[0].currency,'GBP')
 assert.equal(cart[1].currency,'USD')
 assert.deepEqual(cartQuoteSource(cart[1],'demo-agent'),{country_code:'US',items:[{sku:'tool',title:'tool',amount_minor:10000,currency:'USD'}],next_cursor:null})
 assert.throws(()=>cartQuoteSource(cart[1],null),/referral changed/i)
 assert.deepEqual(removeCartLine(cart,cart[0]),[cart[1]])
 assert.throws(()=>addCartLine(cart,offer,'US','tool'),/country/i)
 assert.throws(()=>addCartLine(cart,page('GB',[{...item('bad'),available:0}]),'GB','bad'),/cannot/)
 assert.throws(()=>addCartLine(cart,page('GB',[{...item('bad'),amount_minor:1.5}]),'GB','bad'),/cannot/)
 let full=[]
 for(let i=0;i<CART_LIMIT;i++)full=addCartLine(full,page('GB',[item('sku-'+i)]),'GB','sku-'+i)
 assert.throws(()=>addCartLine(full,page('GB',[item('overflow')]),'GB','overflow'),/full/)
 assert.equal(addCartLine(full,page('GB',[item('sku-0')]),'GB','sku-0').length,CART_LIMIT)
})

test('unfinished quote retries reuse exact selection ID while another cart item is quoted',async()=>{
 const {getQuoteAttempt}=await import('../apps/web/src/shopping-cart.js')
 const attempts=new Map()
 let sequence=0
 const create=()=>String(++sequence)
 const selection={sku:'tool',country:'GB',referral:null,publicId:null}
 const first=getQuoteAttempt(attempts,selection,create)
 const other=getQuoteAttempt(attempts,{...selection,sku:'other'},create)
 assert.notEqual(other.id,first.id)
 assert.deepEqual(getQuoteAttempt(attempts,selection,create),first)
 for(const overrides of [{country:'US'},{referral:'demo-agent'},{publicId:'another'}]){
  assert.notEqual(getQuoteAttempt(attempts,{...selection,...overrides},create).id,first.id)
 }
 attempts.delete(first.key)
 assert.notEqual(getQuoteAttempt(attempts,selection,create).id,first.id)
})

test('cart cannot add service subscriptions before provisioning is verified',async()=>{
 const {addCartLine}=await import('../apps/web/src/shopping-cart.js')
 const {serviceSkus}=await import('../shared/store-service-products.mjs')
 for(const sku of serviceSkus) assert.throws(()=>addCartLine([],page('GB',[item(sku)]),'GB',sku),/cannot/)
})
