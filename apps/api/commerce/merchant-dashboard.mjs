import {serviceSkus} from '../../../shared/store-service-products.mjs'
const serviceMarks=serviceSkus.map((_,i)=>'?'+(i+6)).join(',')
// Warehouse stock is not a reservation. Recorded sales are only verified
// sandbox purchases, not settlements, merchant payouts or real revenue.
const access = `EXISTS (SELECT 1 FROM store_merchant_owners WHERE tenant_id=?1
  AND merchant_id=?2 AND buyer_subject=?3 AND active=1)`
export async function merchantDashboard(db,identity,merchantId,country) {
  const args=[identity.tenantId,merchantId,identity.buyerSubject,country]
  const counts=await db.prepare(`SELECT
    (SELECT COUNT(*) FROM store_catalog_drafts WHERE tenant_id=?1 AND merchant_id=?2 AND country_code=?4) AS drafts,
    (SELECT COUNT(*) FROM store_catalog_submissions WHERE tenant_id=?1 AND merchant_id=?2 AND country_code=?4
      AND decision IS NULL AND withdrawn_at IS NULL) AS awaiting_review,
    (SELECT COUNT(*) FROM store_catalog WHERE tenant_id=?1 AND sandbox_merchant_id=?2 AND country_code=?4
      AND sandbox_submission_id IS NOT NULL AND enabled=1) AS sandbox_listings
    WHERE ${access}`).bind(...args).first()
  if (!counts) return null
  const {results}=await db.prepare(`SELECT orders.currency, COUNT(*) AS orders,
    COUNT(CASE WHEN purchase.intent_id IS NOT NULL AND purchase.refunded_at IS NULL THEN 1 END) AS verified,
    COUNT(CASE WHEN purchase.refunded_at IS NOT NULL THEN 1 END) AS refunded,
    CAST(COALESCE(SUM(CASE WHEN purchase.intent_id IS NOT NULL AND purchase.refunded_at IS NULL
      THEN purchase.amount_minor ELSE 0 END),0) AS TEXT) AS verified_minor,
    CAST(COALESCE(SUM(CASE WHEN purchase.refunded_at IS NOT NULL THEN purchase.amount_minor ELSE 0 END),0) AS TEXT) AS refunded_minor
    FROM central_pay_orders AS orders
    LEFT JOIN store_verified_purchases AS purchase
      ON purchase.tenant_id=orders.tenant_id AND purchase.order_id=orders.order_id
      AND purchase.intent_id=orders.central_intent_id AND purchase.sku=orders.sku
      AND purchase.amount_minor=orders.amount_minor AND purchase.currency=orders.currency
    WHERE orders.tenant_id=?1 AND orders.sandbox_merchant_id=?2 AND orders.country_code=?4
      AND orders.cancelled_at IS NULL AND orders.sandbox_submission_id IS NOT NULL AND ${access}
    GROUP BY orders.currency ORDER BY orders.currency LIMIT 101`).bind(...args).all()
  if (results.length>100) throw new Error('dashboard_unavailable')
  // Recheck access before returning any information following the second read.
  if (!await db.prepare(`SELECT 1 WHERE ${access}`).bind(...args.slice(0,3)).first()) return null
  return {country_code:country, ...counts, sales:results, scope:'sandbox_recorded_orders'}
}

// Merchant fulfillment queue never returns buyer identity, payment references,
// private object keys, or another merchant's orders.
export async function listMerchantFulfillment(db,identity,merchantId,country,after) {
  const {results}=await db.prepare(`SELECT orders.order_id,orders.sku,orders.currency,
    orders.amount_minor,purchase.verified_at,
    CASE WHEN purchase.refunded_at IS NOT NULL THEN 'revoked'
      WHEN orders.sku IN (${serviceMarks}) THEN CASE WHEN checkout.order_id IS NULL THEN 'service_unavailable' WHEN purchase.intent_id IS NULL THEN 'payment_unverified' ELSE 'service_provisioning_pending' END
      WHEN grant_row.revoked_at IS NOT NULL THEN 'revoked'
      WHEN purchase.intent_id IS NULL THEN 'payment_unverified'
      WHEN grant_row.order_id IS NOT NULL THEN 'granted'
      WHEN EXISTS (SELECT 1 FROM store_merchant_asset_revisions AS asset
        WHERE asset.tenant_id=orders.tenant_id AND asset.merchant_id=orders.sandbox_merchant_id
        AND asset.submission_id=orders.sandbox_submission_id AND asset.decision='approved'
        AND (orders.sandbox_asset_revision IS NULL OR asset.revision=orders.sandbox_asset_revision))
      THEN 'claim_required' ELSE 'file_pending' END AS delivery_status
    FROM central_pay_orders AS orders
    LEFT JOIN store_verified_purchases AS purchase
      ON purchase.tenant_id=orders.tenant_id AND purchase.order_id=orders.order_id
      AND purchase.intent_id=orders.central_intent_id AND purchase.sku=orders.sku
      AND purchase.amount_minor=orders.amount_minor AND purchase.currency=orders.currency
    LEFT JOIN store_sandbox_checkout_sessions AS checkout ON checkout.tenant_id=orders.tenant_id AND checkout.order_id=orders.order_id
    LEFT JOIN store_purchase_entitlements AS grant_row ON grant_row.tenant_id=orders.tenant_id
      AND grant_row.order_id=orders.order_id AND grant_row.buyer_subject=orders.buyer_subject
    WHERE orders.tenant_id=?1 AND orders.sandbox_merchant_id=?2 AND orders.country_code=?4
      AND orders.cancelled_at IS NULL AND orders.sandbox_submission_id IS NOT NULL AND orders.order_id>?5 AND ${access}
    ORDER BY orders.order_id LIMIT 26`).bind(identity.tenantId,merchantId,identity.buyerSubject,country,after,...serviceSkus).all()
  const items=results.slice(0,25)
  return {items,next_cursor:results.length>25?items.at(-1).order_id:null}
}
