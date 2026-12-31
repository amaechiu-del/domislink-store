export function orderTotal(items, catalog) {
 if (!Array.isArray(items) || !items.length || items.length > 100 || !(catalog instanceof Map)) throw new Error('invalid order');
 let total=0, currency, merchant; const seen=new Set();
 for(const item of items){
  if(!item || typeof item.id!=='string' || seen.has(item.id) || !Number.isSafeInteger(item.quantity) || item.quantity<1 || item.quantity>100) throw new Error('invalid item');
  seen.add(item.id); const p=catalog.get(item.id);
  if(!p || p.enabled!==true || !Number.isSafeInteger(p.amount_minor) || p.amount_minor<1 || !/^[A-Z]{3}$/.test(p.currency) || typeof p.merchant_id!=='string' || !p.merchant_id) throw new Error('unavailable product');
  currency ??= p.currency; merchant ??= p.merchant_id;
  if(currency!==p.currency || merchant!==p.merchant_id) throw new Error('mixed checkout');
  total+=p.amount_minor*item.quantity;
  if(!Number.isSafeInteger(total)) throw new Error('amount overflow');
 }
 return {amount_minor:total,currency,merchant_id:merchant};
}
