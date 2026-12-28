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
