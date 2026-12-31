import {eligiblePublicSelection,publicSelectionArgs} from './public-product-handoff.mjs'
import {isServiceCandidate} from '../../../shared/store-service-products.mjs'
function authorizationUrl(value) {
  if (typeof value !== 'string') return null
  try {
    const url = new URL(value)
    return url.origin === 'https://checkout.paystack.com' && !url.username && !url.password
      ? url.href : null
  } catch {
    return null
  }
}

// New admission requires the exact original catalog identity, current price
// and visibility for ALL quotes, not only merchant sandbox publications.
const quoteStillAvailable = `orders.cancelled_at IS NULL AND EXISTS (
 SELECT 1 FROM store_catalog AS catalog
 WHERE catalog.tenant_id=orders.tenant_id AND catalog.sku=orders.sku
   AND catalog.country_code=orders.country_code AND catalog.product_id=orders.product_id
   AND catalog.enabled=1 AND catalog.amount_minor=orders.amount_minor AND catalog.currency=orders.currency
   AND catalog.sandbox_submission_id IS orders.sandbox_submission_id
   AND catalog.sandbox_merchant_id IS orders.sandbox_merchant_id)`

export async function startSandboxCheckout(db, pay, { tenantId, orderId, buyerSubject, verifiedEmail }) {
  const order = await db.prepare(`
    SELECT orders.sku, orders.product_id, orders.country_code, orders.idempotency_key,
      orders.central_intent_id, orders.amount_minor, orders.currency, orders.cancelled_at,
      orders.public_handoff_id,orders.reseller_slug,orders.sandbox_submission_id,orders.sandbox_merchant_id
    FROM central_pay_orders AS orders
    WHERE orders.tenant_id = ? AND orders.order_id = ? AND orders.buyer_subject = ?
  `).bind(tenantId, orderId, buyerSubject).first()
  if (!order) throw new Error('download_unavailable')
  if(isServiceCandidate(order.sku))throw new Error('service_checkout_unavailable')
  if(order.cancelled_at) throw new Error('order_cancelled')

  const requirePublicHandoff=async()=>{
    if(!order.public_handoff_id)return
    const available=await db.prepare(`SELECT 1 FROM store_catalog
      WHERE tenant_id=? AND sku=? AND country_code=? AND product_id=? AND enabled=1 AND amount_minor=? AND currency=?
      AND sandbox_submission_id=? AND sandbox_merchant_id=? AND ${eligiblePublicSelection}`)
      .bind(tenantId,order.sku,order.country_code,order.product_id,order.amount_minor,order.currency,order.sandbox_submission_id,order.sandbox_merchant_id,
        ...publicSelectionArgs(order.public_handoff_id,order.reseller_slug,buyerSubject)).first()
    if(!available)throw Error('checkout_unavailable')
  }
  await requirePublicHandoff()
  let intentId = order.central_intent_id
  if (!intentId) {
    if (typeof verifiedEmail !== 'string' || verifiedEmail.length > 254 ||
        !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(verifiedEmail)) {
      throw new Error('verified_email_required')
    }
    await db.prepare(`
      INSERT INTO store_sandbox_checkout_sessions (tenant_id, order_id, buyer_email)
      SELECT orders.tenant_id, orders.order_id, ?
      FROM central_pay_orders AS orders
      WHERE orders.tenant_id = ? AND orders.order_id = ? AND orders.buyer_subject = ?
        AND ${quoteStillAvailable}
      ON CONFLICT (tenant_id, order_id) DO NOTHING
    `).bind(verifiedEmail, tenantId, orderId, buyerSubject).run()
    const session = await db.prepare(`
      SELECT session.buyer_email FROM store_sandbox_checkout_sessions AS session
      JOIN central_pay_orders AS orders USING (tenant_id,order_id)
      WHERE session.tenant_id = ? AND session.order_id = ? AND orders.buyer_subject = ?
        AND ${quoteStillAvailable}
    `).bind(tenantId, orderId, buyerSubject).first()
    if (!session) throw new Error('checkout_unavailable')
    await requirePublicHandoff()
    const result = await pay.checkout({
      product_id: order.product_id,
      country_code: order.country_code,
      idempotency_key: order.idempotency_key,
      email: session.buyer_email,
    })
    intentId = result?.intent_id
    if (typeof intentId !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9._:-]{2,127}$/.test(intentId)) {
      throw new Error('checkout_intent_missing')
    }
    const checkoutUrl = authorizationUrl(result.authorization_url)
    await db.batch([
      db.prepare(`
        UPDATE central_pay_orders SET central_intent_id = ?
        WHERE tenant_id = ? AND order_id = ? AND buyer_subject = ? AND central_intent_id IS NULL
      `).bind(intentId, tenantId, orderId, buyerSubject),
      db.prepare(`
        UPDATE store_sandbox_checkout_sessions SET checkout_url = COALESCE(checkout_url, ?)
        WHERE tenant_id = ? AND order_id = ? AND EXISTS (
          SELECT 1 FROM central_pay_orders WHERE tenant_id = ? AND order_id = ?
            AND buyer_subject = ? AND central_intent_id = ?
        )
      `).bind(checkoutUrl, tenantId, orderId, tenantId, orderId, buyerSubject, intentId),
    ])
  }

  const bound = await db.prepare(`
    SELECT central_intent_id FROM central_pay_orders
    WHERE tenant_id = ? AND order_id = ? AND buyer_subject = ?
  `).bind(tenantId, orderId, buyerSubject).first()
  if (bound?.central_intent_id !== intentId) throw new Error('checkout_binding_conflict')

  const { payment } = await pay.paymentStatus(intentId)
  if (payment?.id !== intentId || payment.amount_minor !== order.amount_minor ||
      payment.currency !== order.currency) throw new Error('checkout_price_mismatch')
  if (payment.status !== 'pending') return { status: 'check_order' }
  await requirePublicHandoff()

  const session = await db.prepare(`
    SELECT checkout_url FROM store_sandbox_checkout_sessions WHERE tenant_id = ? AND order_id = ?
  `).bind(tenantId, orderId).first()
  const checkoutUrl = authorizationUrl(session?.checkout_url)
  return checkoutUrl ? { status: 'redirect_ready', checkout_url: checkoutUrl } : { status: 'pending' }
}
