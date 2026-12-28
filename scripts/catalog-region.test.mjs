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
