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
      AND orders.sandbox_submission_id IS NOT NULL AND ${access}
    GROUP BY orders.currency ORDER BY orders.currency LIMIT 101`).bind(...args).all()
  if (results.length>100) throw new Error('dashboard_unavailable')
  // Recheck access before returning any information following the second read.
  if (!await db.prepare(`SELECT 1 WHERE ${access}`).bind(...args.slice(0,3)).first()) return null
  return {country_code:country, ...counts, sales:results, scope:'sandbox_recorded_orders'}
}
