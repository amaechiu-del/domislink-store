import {catalogQuoteCountry} from './catalog-region.js'
import {isServiceCandidate} from '../../../shared/store-service-products.mjs'
import {validStoreReferral} from './store-session.js'

export const CART_LIMIT = 20
const ATTEMPT_LIMIT = 64
export function cartLineKey(line) {
  return JSON.stringify([line.country_code,line.sku])
}

// A cart stores only a viewed offer; it creates no order and never reserves
// stock or fixes the payable price. The backend quotes each item independently.
export function addCartLine(cart,source,selectedCountry,sku,referral=null) {
  const country=catalogQuoteCountry(source,selectedCountry,sku)
  const item=source.items.find(entry=>entry.sku===sku)
  if (isServiceCandidate(sku)||typeof sku!=='string'||!sku||sku.length>128||
      !Number.isSafeInteger(item.amount_minor)||item.amount_minor<1||
      !/^[A-Z]{3}$/.test(item.currency)||item.available===0||
      (referral!==null&&!validStoreReferral(referral))) {
    throw Error('This offer cannot be added to the cart.')
  }
  const line={country_code:country,sku, title:typeof item.title==='string'&&item.title?item.title.slice(0,200):sku,
    amount_minor:item.amount_minor,currency:item.currency,referral}
  const index=cart.findIndex(entry=>cartLineKey(entry)===cartLineKey(line))
  if(index>=0)return cart.map((entry,i)=>i===index?line:entry)
  if(cart.length>=CART_LIMIT)throw Error('Cart is full. Remove or quote an item first.')
  return [...cart,line]
}

export function removeCartLine(cart,line) {
  const key=cartLineKey(line)
  return cart.filter(entry=>cartLineKey(entry)!==key)
}

// Keep the selected market and attribution explicit; changing the active
// storefront must not silently reattribute an item selected elsewhere.
export function cartQuoteSource(line,activeReferral) {
  if(line.referral!==activeReferral)throw Error('The referral changed. Remove this item and add it again.')
  return {country_code:line.country_code,items:[{sku:line.sku,title:line.title,amount_minor:line.amount_minor,currency:line.currency}],next_cursor:null}
}

// Retain uncertain order IDs by exact selection, even when moving between
// different items. Retry uses the same original idempotency key server-side.
// Memory only, cleared at sign-out; no private data in persistent storage.
export function getQuoteAttempt(attempts,selection,createId=()=>crypto.randomUUID()) {
  const key=JSON.stringify([selection.sku,selection.country,selection.referral,selection.publicId])
  if(!attempts.has(key)){
    if(attempts.size>=ATTEMPT_LIMIT)throw Error('Too many unfinished quotes. Review your order history before creating another.')
    attempts.set(key,{...selection,id:createId()})
  }
  return {key,...attempts.get(key)}
}
