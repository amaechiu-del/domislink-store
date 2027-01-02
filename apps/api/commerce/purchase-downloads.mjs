import {serviceSkus} from '../../../shared/store-service-products.mjs'
const serviceMarks=serviceSkus.map(()=>'?').join(',')
// Use a tenant and buyer subject from verified membership and Central SSO.
export async function grantPurchaseEntitlement(db, { tenantId, orderId, buyerSubject }) {
  await db.prepare(`
    INSERT INTO store_purchase_entitlements (
      tenant_id, order_id, buyer_subject, object_key, object_etag, filename
    )
    SELECT order_row.tenant_id, order_row.order_id, order_row.buyer_subject,
      COALESCE(merchant_asset.object_key,asset.object_key), COALESCE(merchant_asset.object_etag,asset.object_etag), COALESCE(merchant_asset.filename,asset.filename)
    FROM central_pay_orders AS order_row
    JOIN store_verified_purchases AS purchase USING (tenant_id, order_id)
    LEFT JOIN store_download_assets AS asset
      ON asset.tenant_id = order_row.tenant_id AND asset.product_id = order_row.product_id
      AND order_row.sandbox_merchant_id IS NULL
    LEFT JOIN store_merchant_asset_revisions AS merchant_asset ON merchant_asset.tenant_id=order_row.tenant_id
      AND merchant_asset.merchant_id=order_row.sandbox_merchant_id AND merchant_asset.submission_id=order_row.sandbox_submission_id
      AND merchant_asset.decision='approved'
      AND merchant_asset.revision=COALESCE(order_row.sandbox_asset_revision,
        (SELECT MIN(revision) FROM store_merchant_asset_revisions AS first_asset
          WHERE first_asset.tenant_id=order_row.tenant_id AND first_asset.merchant_id=order_row.sandbox_merchant_id
            AND first_asset.submission_id=order_row.sandbox_submission_id AND first_asset.decision='approved'))
    WHERE order_row.tenant_id = ? AND order_row.order_id = ? AND order_row.buyer_subject = ?
      AND purchase.refunded_at IS NULL AND purchase.intent_id = order_row.central_intent_id AND purchase.sku = order_row.sku
      AND purchase.amount_minor = order_row.amount_minor AND purchase.currency = order_row.currency
      AND UPPER(order_row.sku) NOT IN (${serviceMarks})
      AND (asset.product_id IS NOT NULL OR merchant_asset.submission_id IS NOT NULL)
    ON CONFLICT (tenant_id, order_id) DO NOTHING
  `).bind(tenantId, orderId, buyerSubject,...serviceSkus).run()

  const entitlement = await db.prepare(`
    SELECT grant_row.order_id FROM store_purchase_entitlements AS grant_row
    JOIN store_verified_purchases AS purchase USING (tenant_id, order_id)
    JOIN central_pay_orders AS orders USING (tenant_id, order_id)
    WHERE grant_row.tenant_id = ? AND grant_row.order_id = ? AND grant_row.buyer_subject = ?
      AND grant_row.revoked_at IS NULL AND purchase.refunded_at IS NULL
      AND UPPER(orders.sku) NOT IN (${serviceMarks})
      AND orders.buyer_subject=grant_row.buyer_subject AND purchase.intent_id=orders.central_intent_id
      AND purchase.sku=orders.sku AND purchase.amount_minor=orders.amount_minor AND purchase.currency=orders.currency
  `).bind(tenantId, orderId, buyerSubject,...serviceSkus).first()
  if (!entitlement) throw new Error('download_unavailable')
  return entitlement
}

// Call after authentication. The caller supplies an order ID, never a storage key.
export async function servePurchaseDownload(db, files, { tenantId, orderId, buyerSubject }) {
  const unavailable = () => new Response(null, {
    status: 404,
    headers: { 'Cache-Control': 'private, no-store' },
  })
  const readGrant = () => db.prepare(`
    SELECT grant_row.object_key, grant_row.object_etag, grant_row.filename
    FROM store_purchase_entitlements AS grant_row
    JOIN store_verified_purchases AS purchase USING (tenant_id, order_id)
    JOIN central_pay_orders AS orders USING (tenant_id, order_id)
    WHERE grant_row.tenant_id = ? AND grant_row.order_id = ? AND grant_row.buyer_subject = ?
      AND grant_row.revoked_at IS NULL AND purchase.refunded_at IS NULL
      AND UPPER(orders.sku) NOT IN (${serviceMarks})
      AND orders.buyer_subject=grant_row.buyer_subject AND purchase.intent_id=orders.central_intent_id
      AND purchase.sku=orders.sku AND purchase.amount_minor=orders.amount_minor AND purchase.currency=orders.currency
  `).bind(tenantId, orderId, buyerSubject,...serviceSkus).first()
  const asset = await readGrant()
  if (!asset || !/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,127}$/.test(asset.filename)) return unavailable()

  const object = await files.get(asset.object_key)
  if (!object?.body) return unavailable()
  if (object.etag !== asset.object_etag) {
    await object.body.cancel()
    return unavailable()
  }

  // A refund or grant revocation may have arrived while storage was responding.
  const current = await readGrant().catch(() => null)
  if (!current || current.object_key !== asset.object_key || current.object_etag !== asset.object_etag ||
      current.filename !== asset.filename) {
    await object.body.cancel()
    return unavailable()
  }

  return new Response(object.body, {
    headers: {
      'Cache-Control': 'private, no-store',
      'Content-Type': 'application/octet-stream',
      'Content-Disposition': `attachment; filename="${asset.filename}"`,
      'X-Content-Type-Options': 'nosniff',
    },
  })
}

// Only include active downloads owned by this buyer. Storage keys stay private.
export async function listPurchaseDownloads(db, { tenantId, buyerSubject }, after) {
  const pageSize = 25
  const { results } = await db.prepare(`
    SELECT grant_row.order_id, purchase.sku, purchase.verified_at, grant_row.filename
    FROM store_purchase_entitlements AS grant_row
    JOIN store_verified_purchases AS purchase USING (tenant_id, order_id)
    JOIN central_pay_orders AS orders USING (tenant_id, order_id)
    WHERE grant_row.tenant_id = ? AND grant_row.buyer_subject = ? AND grant_row.revoked_at IS NULL AND purchase.refunded_at IS NULL
      AND orders.buyer_subject=grant_row.buyer_subject AND purchase.intent_id=orders.central_intent_id
      AND purchase.sku=orders.sku AND purchase.amount_minor=orders.amount_minor AND purchase.currency=orders.currency
      AND UPPER(orders.sku) NOT IN (${serviceMarks}) AND grant_row.order_id > ?
    ORDER BY grant_row.order_id LIMIT ?
  `).bind(tenantId, buyerSubject,...serviceSkus, after, pageSize + 1).all()
  const items = results.slice(0, pageSize)
  return { items, next_cursor: results.length > pageSize ? items.at(-1).order_id : null }
}

// A buyer can distinguish a recorded payment from available delivery without
// exposing asset identifiers. The actual download still revalidates Pay and R2.
export function getDeliveryStatus(db,{tenantId,buyerSubject,orderId}) {
  return db.prepare(`
    SELECT orders.order_id,
      CASE WHEN purchase.refunded_at IS NOT NULL OR grant_row.revoked_at IS NOT NULL THEN 'revoked'
        WHEN purchase.intent_id IS NULL THEN 'payment_unverified'
        WHEN grant_row.order_id IS NOT NULL THEN 'granted'
        WHEN asset.product_id IS NOT NULL OR merchant_asset.submission_id IS NOT NULL THEN 'claim_required'
        ELSE 'file_pending' END AS delivery_status
    FROM central_pay_orders AS orders
    LEFT JOIN store_verified_purchases AS purchase
      ON purchase.tenant_id=orders.tenant_id AND purchase.order_id=orders.order_id
      AND purchase.intent_id=orders.central_intent_id AND purchase.sku=orders.sku
      AND purchase.amount_minor=orders.amount_minor AND purchase.currency=orders.currency
    LEFT JOIN store_purchase_entitlements AS grant_row
      ON grant_row.tenant_id=orders.tenant_id AND grant_row.order_id=orders.order_id
      AND grant_row.buyer_subject=orders.buyer_subject
    LEFT JOIN store_download_assets AS asset
      ON asset.tenant_id=orders.tenant_id AND asset.product_id=orders.product_id AND orders.sandbox_merchant_id IS NULL
    LEFT JOIN store_merchant_asset_revisions AS merchant_asset ON merchant_asset.tenant_id=orders.tenant_id
      AND merchant_asset.merchant_id=orders.sandbox_merchant_id AND merchant_asset.submission_id=orders.sandbox_submission_id
      AND merchant_asset.decision='approved'
      AND merchant_asset.revision=COALESCE(orders.sandbox_asset_revision,
        (SELECT MIN(revision) FROM store_merchant_asset_revisions AS first_asset
          WHERE first_asset.tenant_id=orders.tenant_id AND first_asset.merchant_id=orders.sandbox_merchant_id
            AND first_asset.submission_id=orders.sandbox_submission_id AND first_asset.decision='approved'))
    WHERE orders.tenant_id=? AND orders.order_id=? AND orders.buyer_subject=?
  `).bind(tenantId,orderId,buyerSubject).first()
}
