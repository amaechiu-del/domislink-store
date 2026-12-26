// Use a tenant and buyer subject from verified membership and Central SSO.
export async function grantPurchaseEntitlement(db, { tenantId, orderId, buyerSubject }) {
  await db.prepare(`
    INSERT INTO store_purchase_entitlements (
      tenant_id, order_id, buyer_subject, object_key, object_etag, filename
    )
    SELECT order_row.tenant_id, order_row.order_id, order_row.buyer_subject,
      asset.object_key, asset.object_etag, asset.filename
    FROM central_pay_orders AS order_row
    JOIN store_verified_purchases AS purchase USING (tenant_id, order_id)
    JOIN store_download_assets AS asset
      ON asset.tenant_id = order_row.tenant_id AND asset.product_id = order_row.product_id
    WHERE order_row.tenant_id = ? AND order_row.order_id = ? AND order_row.buyer_subject = ?
      AND purchase.refunded_at IS NULL AND purchase.intent_id = order_row.central_intent_id AND purchase.sku = order_row.sku
      AND purchase.amount_minor = order_row.amount_minor AND purchase.currency = order_row.currency
    ON CONFLICT (tenant_id, order_id) DO NOTHING
  `).bind(tenantId, orderId, buyerSubject).run()

  const entitlement = await db.prepare(`
    SELECT order_id FROM store_purchase_entitlements
    WHERE tenant_id = ? AND order_id = ? AND buyer_subject = ? AND revoked_at IS NULL
  `).bind(tenantId, orderId, buyerSubject).first()
  if (!entitlement) throw new Error('download_unavailable')
  return entitlement
}

// Call after authentication. The caller supplies an order ID, never a storage key.
export async function servePurchaseDownload(db, files, { tenantId, orderId, buyerSubject }) {
  const unavailable = () => new Response(null, {
    status: 404,
    headers: { 'Cache-Control': 'private, no-store' },
  })
  const asset = await db.prepare(`
    SELECT object_key, object_etag, filename FROM store_purchase_entitlements
    WHERE tenant_id = ? AND order_id = ? AND buyer_subject = ? AND revoked_at IS NULL
  `).bind(tenantId, orderId, buyerSubject).first()
  if (!asset || !/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,127}$/.test(asset.filename)) return unavailable()

  const object = await files.get(asset.object_key)
  if (!object?.body) return unavailable()
  if (object.etag !== asset.object_etag) {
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
    WHERE grant_row.tenant_id = ? AND grant_row.buyer_subject = ? AND grant_row.revoked_at IS NULL AND purchase.refunded_at IS NULL
      AND grant_row.order_id > ?
    ORDER BY grant_row.order_id LIMIT ?
  `).bind(tenantId, buyerSubject, after, pageSize + 1).all()
  const items = results.slice(0, pageSize)
  return { items, next_cursor: results.length > pageSize ? items.at(-1).order_id : null }
}
