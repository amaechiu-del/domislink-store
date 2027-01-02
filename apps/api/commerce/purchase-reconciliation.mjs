// Scope every Pay lookup to a verified purchase owned by the current buyer.
export async function reconcileBuyerPurchase(db, pay, { tenantId, buyerSubject, orderId }) {
  const purchase = await db.prepare(`
    SELECT purchase.intent_id, purchase.sku, purchase.amount_minor, purchase.currency
    FROM store_verified_purchases AS purchase
    JOIN central_pay_orders AS orders USING (tenant_id, order_id)
    WHERE purchase.refunded_at IS NULL AND purchase.tenant_id = ? AND purchase.order_id = ? AND orders.buyer_subject = ?
      AND purchase.intent_id = orders.central_intent_id AND purchase.sku = orders.sku
      AND purchase.amount_minor = orders.amount_minor AND purchase.currency = orders.currency
  `).bind(tenantId, orderId, buyerSubject).first()
  if (!purchase) return null

  const { payment, receipt } = await pay.paymentStatus(purchase.intent_id)
  if (payment?.id !== purchase.intent_id || payment.currency !== purchase.currency ||
      payment.amount_minor !== purchase.amount_minor) throw new Error('payment_not_verified')

  if (payment.status === 'refunded') {
    await db.batch([
      db.prepare(`
        UPDATE store_verified_purchases SET refunded_at = CURRENT_TIMESTAMP
        WHERE tenant_id = ? AND order_id = ? AND intent_id = ? AND refunded_at IS NULL
          AND sku = ? AND amount_minor = ? AND currency = ?
          AND EXISTS (
            SELECT 1 FROM central_pay_orders WHERE tenant_id = ? AND order_id = ?
              AND buyer_subject = ? AND central_intent_id = ? AND sku = ? AND amount_minor = ? AND currency = ?
          )
      `).bind(
        tenantId, orderId, purchase.intent_id, purchase.sku, purchase.amount_minor, purchase.currency,
        tenantId, orderId, buyerSubject, purchase.intent_id, purchase.sku, purchase.amount_minor, purchase.currency,
      ),
      db.prepare(`
        UPDATE store_purchase_entitlements SET revoked_at = CURRENT_TIMESTAMP
        WHERE tenant_id = ? AND order_id = ? AND buyer_subject = ? AND revoked_at IS NULL
          AND EXISTS (
            SELECT 1 FROM store_verified_purchases AS purchase
            JOIN central_pay_orders AS orders USING (tenant_id, order_id)
            WHERE purchase.tenant_id = ? AND purchase.order_id = ?
              AND purchase.intent_id = ? AND purchase.sku = ? AND purchase.amount_minor = ?
              AND purchase.currency = ? AND purchase.refunded_at IS NOT NULL
              AND orders.buyer_subject = ? AND orders.central_intent_id = purchase.intent_id
              AND orders.sku = purchase.sku AND orders.amount_minor = purchase.amount_minor
              AND orders.currency = purchase.currency
          )
      `).bind(tenantId, orderId, buyerSubject, tenantId, orderId, purchase.intent_id,
        purchase.sku, purchase.amount_minor, purchase.currency, buyerSubject),
    ])
    return null
  }
  if (payment.status !== 'succeeded') throw new Error('payment_not_verified')

  const order = await db.prepare(`
    SELECT orders.order_id FROM central_pay_orders AS orders
    JOIN store_verified_purchases AS purchase USING (tenant_id, order_id)
    WHERE orders.tenant_id = ? AND orders.order_id = ? AND orders.buyer_subject = ?
      AND purchase.intent_id = ? AND purchase.sku = ? AND purchase.amount_minor = ? AND purchase.currency = ?
      AND purchase.refunded_at IS NULL AND purchase.intent_id = orders.central_intent_id
      AND purchase.sku = orders.sku AND purchase.amount_minor = orders.amount_minor AND purchase.currency = orders.currency
  `).bind(tenantId, orderId, buyerSubject, purchase.intent_id, purchase.sku, purchase.amount_minor, purchase.currency).first()
  if (!order) throw new Error('payment_not_verified')

  return {
    receipt: receipt && receipt.amount_minor === purchase.amount_minor && receipt.currency === purchase.currency
      ? publicReceipt(receipt, orderId) : null,
  }
}

function publicReceipt(receipt, orderId) {
  const { receipt_id, amount_minor, currency, occurred_at, external_reference, merchant_name } = receipt
  if (typeof receipt_id !== 'string' || !receipt_id || typeof occurred_at !== 'string' ||
      typeof external_reference !== 'string' || typeof merchant_name !== 'string') return null
  return { order_id: orderId, receipt_id, amount_minor, currency, occurred_at, external_reference, merchant_name }
}

// Visit a small page each run. Failed lookups are retried on the next pass.
export async function sweepStoreRefunds(db, pay, tenantId) {
  const pageSize = 5
  await db.prepare(`
    INSERT INTO store_refund_sweep_state (tenant_id) VALUES (?)
    ON CONFLICT (tenant_id) DO NOTHING
  `).bind(tenantId).run()
  const state = await db.prepare(`
    SELECT after_order_id, revision FROM store_refund_sweep_state WHERE tenant_id = ?
  `).bind(tenantId).first()
  const { results } = await db.prepare(`
    SELECT purchase.order_id, orders.buyer_subject
    FROM store_verified_purchases AS purchase
    JOIN central_pay_orders AS orders USING (tenant_id, order_id)
    WHERE purchase.tenant_id = ? AND purchase.refunded_at IS NULL AND purchase.order_id > ?
      AND orders.buyer_subject IS NOT NULL
    ORDER BY purchase.order_id LIMIT ?
  `).bind(tenantId, state.after_order_id, pageSize).all()

  let failed = 0
  for (const row of results) {
    try {
      await reconcileBuyerPurchase(db, pay, {
        tenantId, orderId: row.order_id, buyerSubject: row.buyer_subject,
      })
    } catch {
      failed++
    }
  }
  const next = results.length === pageSize ? results.at(-1).order_id : ''
  await db.prepare(`
    UPDATE store_refund_sweep_state SET after_order_id = ?, revision = revision + 1
    WHERE tenant_id = ? AND revision = ?
  `).bind(next, tenantId, state.revision).run()
  return { checked: results.length, failed }
}
