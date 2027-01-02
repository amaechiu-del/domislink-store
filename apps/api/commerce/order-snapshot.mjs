// All immutable commercial identity fields used by the Store's quote. A
// provider call is an asynchronous boundary: no later binding, verification,
// or checkout disclosure may use a different persisted quote snapshot.
const columns=['sku','product_id','country_code','idempotency_key','amount_minor','currency','buyer_subject',
 'sandbox_submission_id','sandbox_merchant_id','sandbox_asset_revision','reseller_subject','reseller_slug',
 'reseller_policy_version','public_handoff_id','cancelled_at']

export const orderSnapshotSelect=columns.map(field=>'orders.'+field).join(', ')
export const orderSnapshotWhere='orders.tenant_id = ? AND orders.order_id = ? AND '+
 columns.map(field=>'orders.'+field+' IS ?').join(' AND ')
export const orderSnapshotArgs=(tenantId,orderId,order)=>[tenantId,orderId,...columns.map(field=>order[field])]
