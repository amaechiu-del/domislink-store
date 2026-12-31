import {serviceSkus,serviceName} from '../../../shared/store-service-products.mjs'
const marks=serviceSkus.map(()=>'?').join(',')
const evidence=`SELECT o.order_id,o.sku,p.refunded_at,p.intent_id AS verified,
 CASE WHEN s.order_id IS NULL THEN 0 ELSE 1 END AS sandbox
 FROM central_pay_orders o
 LEFT JOIN store_verified_purchases p ON p.tenant_id=o.tenant_id AND p.order_id=o.order_id
 AND p.intent_id=o.central_intent_id AND p.sku=o.sku AND p.amount_minor=o.amount_minor AND p.currency=o.currency
 LEFT JOIN store_sandbox_checkout_sessions s ON s.tenant_id=o.tenant_id AND s.order_id=o.order_id`
const state=row=>row.refunded_at?'revoked':!row.sandbox?'service_unavailable':!row.verified?'payment_unverified':'service_provisioning_pending'
export async function serviceDeliveryStatus(db,identity,sandboxCheckout){
 const row=await db.prepare(`${evidence} WHERE o.tenant_id=? AND o.order_id=? AND o.buyer_subject=? AND o.sku IN (${marks})`)
 .bind(identity.tenantId,identity.orderId,identity.buyerSubject,...serviceSkus).first()
 if(!row)return null
 return {order_id:row.order_id,delivery_status:sandboxCheckout?state(row):'service_unavailable',access_granted:false,evidence:'sandbox_only'}
}
// Reviewer report is evidence only; no write, no buyer information, and no
// access grant token. Paid access remains pending until an app contract exists.
export async function listServiceReview(db,identity,after){
 const {results}=await db.prepare(`${evidence} WHERE o.tenant_id=? AND o.order_id>? AND o.sku IN (${marks})
 AND s.order_id IS NOT NULL AND p.intent_id IS NOT NULL
 AND EXISTS(SELECT 1 FROM store_catalog_reviewers r WHERE r.tenant_id=o.tenant_id AND r.buyer_subject=? AND r.active=1)
 ORDER BY o.order_id LIMIT 26`).bind(identity.tenantId,after,...serviceSkus,identity.buyerSubject).all()
 const items=results.slice(0,25).map(row=>({order_id:row.order_id,sku:row.sku,service:serviceName(row.sku),state:state(row),access_granted:false}))
 return {evidence:'sandbox_only',items,next_cursor:results.length>25?items.at(-1).order_id:null}
}
