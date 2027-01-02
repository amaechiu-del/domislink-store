import {orderSnapshotSelect,orderSnapshotWhere,orderSnapshotArgs} from './order-snapshot.mjs'
import {eligiblePublicSelection,publicSelectionArgs,validPublicProductId} from './public-product-handoff.mjs'
import {isServiceCandidate} from '../../../shared/store-service-products.mjs'
import {validResellerSlug} from './reseller-storefronts.mjs'
// Call from an authenticated backend with a tenant from verified membership.
// Pay checkout accepts a single configured product per intent.
export async function createPayOrder(db, { tenantId, orderId, sku, countryCode, buyerSubject, sandboxCheckout = false, resellerSlug = null, resellerFinance=false,publicId=null }) {
  if (![tenantId, orderId, sku].every(value => typeof value === 'string' &&
      value.trim() === value && value.length > 0 && value.length <= 128) ||
      typeof buyerSubject !== 'string' || !buyerSubject || buyerSubject.length > 255 ||
      typeof countryCode !== 'string' || !/^[A-Z]{2}$/.test(countryCode)) {
    throw new Error('invalid_order')
  }

  if(publicId!==null&&(!sandboxCheckout||!validPublicProductId(publicId)))throw Error('invalid_order')
  if(isServiceCandidate(sku))throw new Error('service_checkout_unavailable')
  if (resellerSlug !== null && !validResellerSlug(resellerSlug)) throw new Error('invalid_order')

  // Snapshot the configured price and persist the key before any call to Pay.
  await db.prepare(`
    INSERT INTO central_pay_orders (
      tenant_id, order_id, sku, product_id, country_code, idempotency_key, amount_minor, currency, buyer_subject, sandbox_submission_id, sandbox_merchant_id, sandbox_asset_revision, reseller_subject, reseller_slug,reseller_policy_version,public_handoff_id
    )
    SELECT tenant_id, ?, sku, product_id, country_code, ?, amount_minor, currency, ?, sandbox_submission_id, sandbox_merchant_id,
      (SELECT MAX(revision) FROM store_merchant_asset_revisions AS asset WHERE asset.tenant_id=store_catalog.tenant_id
        AND asset.merchant_id=store_catalog.sandbox_merchant_id AND asset.submission_id=store_catalog.sandbox_submission_id
        AND asset.decision='approved'), agent.agent_subject, agent.slug, CASE WHEN ?=1 AND agent.agent_subject IS NOT NULL AND sandbox_merchant_id IS NOT NULL THEN (SELECT MAX(version) FROM store_reseller_fee_policies WHERE tenant_id=store_catalog.tenant_id) END, ?
    FROM store_catalog
    LEFT JOIN (SELECT a.tenant_id AS agent_tenant,a.agent_subject,a.slug FROM store_reseller_storefronts a
      JOIN store_buyer_memberships m ON m.tenant_id=a.tenant_id AND m.buyer_subject=a.agent_subject AND m.active=1
      WHERE a.state='approved' AND a.slug=? AND a.agent_subject<>?) AS agent ON agent.agent_tenant=store_catalog.tenant_id
    WHERE tenant_id = ? AND sku = ? AND country_code = ? AND enabled = 1 AND (sandbox_submission_id IS NULL OR ? = 1) AND (? IS NULL OR agent.agent_subject IS NOT NULL)
      AND (?=0 OR agent.agent_subject IS NULL OR (sandbox_merchant_id IS NOT NULL AND EXISTS (SELECT 1 FROM store_reseller_fee_policies p WHERE p.tenant_id=store_catalog.tenant_id)))
      AND (? IS NULL OR ${eligiblePublicSelection})
    ON CONFLICT (tenant_id, order_id) DO NOTHING
  `).bind(orderId, crypto.randomUUID(), buyerSubject, Number(sandboxCheckout&&resellerFinance),publicId,resellerSlug,buyerSubject, tenantId, sku, countryCode, Number(sandboxCheckout),resellerSlug,Number(sandboxCheckout&&resellerFinance),publicId,...publicSelectionArgs(publicId,resellerSlug,buyerSubject)).run()

  const order = await db.prepare(`
    SELECT order_id, sku, country_code, amount_minor, currency, buyer_subject, cancelled_at,reseller_slug,public_handoff_id
    FROM central_pay_orders
    WHERE tenant_id = ? AND order_id = ?
  `).bind(tenantId, orderId).first()

  if (!order) throw new Error('product_unavailable')
  if(order.public_handoff_id!==publicId)throw Error('order_conflict')
  if(publicId!==null){
    const current=await db.prepare(`SELECT 1 FROM store_catalog WHERE tenant_id=? AND sku=? AND country_code=? AND enabled=1 AND ${eligiblePublicSelection}
      AND EXISTS(SELECT 1 FROM central_pay_orders o WHERE o.tenant_id=store_catalog.tenant_id AND o.order_id=? AND o.buyer_subject=? AND o.sandbox_submission_id=store_catalog.sandbox_submission_id AND o.sandbox_merchant_id=store_catalog.sandbox_merchant_id AND o.product_id=store_catalog.product_id AND o.amount_minor=store_catalog.amount_minor AND o.currency=store_catalog.currency)`).bind(tenantId,sku,countryCode,...publicSelectionArgs(publicId,resellerSlug,buyerSubject),orderId,buyerSubject).first()
    if(!current)throw Error('product_unavailable')
  }
  const { buyer_subject, cancelled_at, reseller_slug,public_handoff_id, ...quote } = order
  if (buyer_subject !== buyerSubject || order.sku !== sku || order.country_code !== countryCode || reseller_slug !== resellerSlug) {
    throw new Error('order_conflict')
  }
  if(cancelled_at) throw new Error('order_cancelled')
  return {...quote,...(reseller_slug?{reseller_slug}:{}),...(public_handoff_id?{public_id:public_handoff_id}:{})}
}

// Reconcile through the server-side Pay SDK using the authenticated tenant.
// This records the verified purchase. Download authorization is a separate concern.
export async function recordVerifiedPurchase(db, sdk, { tenantId, orderId, buyerSubject }) {
  const order = await db.prepare(`
    SELECT orders.central_intent_id, ${orderSnapshotSelect} FROM central_pay_orders AS orders
    WHERE orders.tenant_id = ? AND orders.order_id = ?
  `).bind(tenantId, orderId).first()
  if (!order?.central_intent_id || order.cancelled_at !== null ||
      (buyerSubject !== undefined && order.buyer_subject !== buyerSubject)) throw new Error('order_not_bound')

  const { payment } = await sdk.paymentStatus(order.central_intent_id)
  if (payment?.id !== order.central_intent_id || payment.status !== 'succeeded' ||
      payment.amount_minor !== order.amount_minor || payment.currency !== order.currency) {
    throw new Error('payment_not_verified')
  }

  // Match the exact purchased SKU, product, buyer, attribution and commercial
  // snapshot again in both the write and readback. A matching payment amount
  // alone must never create a purchase for a replacement product or buyer.
  const snapshot=orderSnapshotArgs(tenantId,orderId,order)
  await db.prepare(`
    INSERT INTO store_verified_purchases (tenant_id, order_id, intent_id, sku, amount_minor, currency)
    SELECT orders.tenant_id, orders.order_id, orders.central_intent_id, orders.sku, orders.amount_minor, orders.currency
    FROM central_pay_orders AS orders WHERE ${orderSnapshotWhere}
      AND orders.central_intent_id = ?
    ON CONFLICT (tenant_id, order_id) DO NOTHING
  `).bind(...snapshot,payment.id).run()

  const purchase = await db.prepare(`
    SELECT purchase.order_id, purchase.intent_id, purchase.sku, purchase.amount_minor,
      purchase.currency, purchase.verified_at
    FROM store_verified_purchases AS purchase
    JOIN central_pay_orders AS orders USING (tenant_id, order_id)
    WHERE ${orderSnapshotWhere}
      AND purchase.intent_id = ? AND purchase.amount_minor = ? AND purchase.currency = ?
      AND orders.central_intent_id = purchase.intent_id AND orders.sku = purchase.sku
      AND orders.amount_minor = purchase.amount_minor AND orders.currency = purchase.currency
  `).bind(...snapshot,payment.id,payment.amount_minor,payment.currency).first()
  if (!purchase) throw new Error('purchase_binding_conflict')
  return purchase
}

export async function listStoreCatalog(db, { tenantId, countryCode, after, sandboxCheckout = false, search = '', currency = '', category = '' }) {
  const { results } = await db.prepare(`
    SELECT sku, amount_minor, currency, title, category, description
    FROM store_catalog
    WHERE tenant_id = ? AND country_code = ? AND enabled = 1 AND sku > ? AND (sandbox_submission_id IS NULL OR ? = 1)
    AND (? = '' OR currency=?) AND (? = '' OR category=?)
    AND (? = '' OR instr(lower(sku),lower(?)) > 0 OR instr(lower(COALESCE(title,'')),lower(?)) > 0 OR instr(lower(description),lower(?)) > 0)
    ORDER BY sku LIMIT 26
  `).bind(tenantId, countryCode, after, Number(sandboxCheckout), currency, currency, category, category, search, search, search, search).all()
  const items = results.slice(0, 25).map(({ title, ...item }) => title ? { ...item, title } : item)
  return { country_code: countryCode, items, next_cursor: results.length > 25 ? items.at(-1).sku : null }
}

const buyerOrdersQuery = `
    SELECT orders.order_id, orders.sku, orders.country_code, orders.amount_minor, orders.currency,
      CASE
        WHEN purchase.refunded_at IS NOT NULL THEN 'refunded'
        WHEN purchase.intent_id IS NOT NULL THEN 'verified'
        WHEN orders.central_intent_id IS NOT NULL THEN 'awaiting_verification'
        WHEN orders.cancelled_at IS NOT NULL THEN 'cancelled'
        WHEN EXISTS (SELECT 1 FROM store_sandbox_checkout_sessions AS session WHERE session.tenant_id=orders.tenant_id AND session.order_id=orders.order_id) THEN 'checkout_started'
        ELSE 'quoted'
      END AS status
    FROM central_pay_orders AS orders
    LEFT JOIN store_verified_purchases AS purchase
      ON purchase.tenant_id = orders.tenant_id AND purchase.order_id = orders.order_id
      AND purchase.intent_id = orders.central_intent_id AND purchase.sku = orders.sku
      AND purchase.amount_minor = orders.amount_minor AND purchase.currency = orders.currency
    WHERE orders.tenant_id = ? AND orders.buyer_subject = ?
`

export function getBuyerOrder(db, { tenantId, buyerSubject, orderId }) {
  return db.prepare(buyerOrdersQuery + ' AND orders.order_id = ?')
    .bind(tenantId, buyerSubject, orderId).first()
}


export async function listBuyerOrders(db, { tenantId, buyerSubject }, after) {
  const { results } = await db.prepare(buyerOrdersQuery + `
    AND orders.order_id > ? ORDER BY orders.order_id LIMIT 26
  `).bind(tenantId, buyerSubject, after).all()
  const items = results.slice(0, 25)
  return { items, next_cursor: results.length > 25 ? items.at(-1).order_id : null }
}

// A cancellation is a historical marker, never a deletion or refund. Session
// admission and cancellation are mutually exclusive atomic D1 predicates.
export async function cancelUnstartedQuote(db,context) {
  const {tenantId,buyerSubject,orderId}=context
  await db.prepare(`UPDATE central_pay_orders AS orders
    SET cancelled_at=COALESCE(cancelled_at,CURRENT_TIMESTAMP)
    WHERE tenant_id=?1 AND buyer_subject=?2 AND order_id=?3
      AND central_intent_id IS NULL AND NOT EXISTS (
        SELECT 1 FROM store_sandbox_checkout_sessions AS session
        WHERE session.tenant_id=orders.tenant_id AND session.order_id=orders.order_id
      )`).bind(tenantId,buyerSubject,orderId).run()
  const order=await getBuyerOrder(db,context)
  if(!order) return null
  if(order.status!=='cancelled') throw new Error('checkout_already_started')
  return order
}
