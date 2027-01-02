// Accept only bounded, exact aggregate response; malformed or money-like data
// is never displayed as verified referral status.
export const progressColumns=Object.freeze([
 ['awaiting_verification','Awaiting verification'],
 ['verified_unallocated','Verified without allocation'],
 ['allocated','Current test allocations'],
 ['reversed','Reversed test allocations'],
 ['refunded_unallocated','Refunded without allocation'],
 ['needs_review','Needs reconciliation review']
])
export function validateResellerProgress(data){
 const top=['evidence','items','payouts_enabled','scope']
 if(!data||typeof data!=='object'||Array.isArray(data)||Object.keys(data).sort().join(',')!==top.sort().join(',')||data.evidence!=='sandbox_only'||data.scope!=='approved_agent'||data.payouts_enabled!==false||!Array.isArray(data.items)||data.items.length>50)throw Error('Referral status unavailable.')
 const fields=['currency','admitted_checkouts',...progressColumns.map(([key])=>key)],currencies=new Set()
 for(const row of data.items){
  if(!row||typeof row!=='object'||Array.isArray(row)||Object.keys(row).sort().join(',')!==fields.slice().sort().join(',')||typeof row.currency!=='string'||!/^[A-Z]{3}$/.test(row.currency)||currencies.has(row.currency)||!fields.slice(1).every(k=>Number.isSafeInteger(row[k])&&row[k]>=0)||row.admitted_checkouts<1||progressColumns.reduce((n,[k])=>n+BigInt(row[k]),0n)!==BigInt(row.admitted_checkouts))throw Error('Referral status unavailable.')
  currencies.add(row.currency)
 }
 return data
}
