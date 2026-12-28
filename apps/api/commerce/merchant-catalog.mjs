import { isStoreCategory } from '../../../shared/store-categories.mjs'
import { merchantIdentifier } from './merchant-identifiers.mjs'
import { latestInventoryRevision } from './merchant-inventory.mjs'

export { merchantIdentifier }

export function saveCatalogDraft(db, identity, merchantId, input) {
  const { sku, country_code, title, amount_minor, currency, category = 'uncategorized', description = '' } = input
  if (typeof sku !== 'string' || !merchantIdentifier.test(sku) ||
      typeof country_code !== 'string' || !/^[A-Z]{2}$/.test(country_code) ||
      typeof currency !== 'string' || !/^[A-Z]{3}$/.test(currency) ||
      typeof title !== 'string' || !title.trim() || title.length > 160 ||
      !isStoreCategory(category) || typeof description !== 'string' || description.length > 400 || /[\u0000-\u0008\u000b-\u001f\u007f]/.test(description) ||
      !Number.isSafeInteger(amount_minor) || amount_minor < 1) throw new Error('invalid_order')

  return db.prepare(`
    INSERT INTO store_catalog_drafts (
      tenant_id, merchant_id, sku, country_code, title, amount_minor, currency, category, description
    )
    SELECT tenant_id, merchant_id, ?, ?, ?, ?, ?, ?, ?
    FROM store_merchant_owners
    WHERE tenant_id = ? AND merchant_id = ? AND buyer_subject = ? AND active = 1
    ON CONFLICT (tenant_id, merchant_id, country_code, sku) DO UPDATE SET
      title = excluded.title, amount_minor = excluded.amount_minor, currency = excluded.currency,
      category = excluded.category, description = excluded.description
    RETURNING sku, country_code, title, amount_minor, currency, category, description
  `).bind(sku, country_code, title.trim(), amount_minor, currency, category, description.trim(),
    identity.tenantId, merchantId, identity.buyerSubject).first()
}

export async function listCatalogDrafts(db, identity, merchantId, countryCode, after) {
  const { results } = await db.prepare(`
    SELECT draft.sku, draft.country_code, draft.title, draft.amount_minor, draft.currency, draft.category, draft.description,
      stock.units AS stock_units, COALESCE(stock.revision,0) AS stock_revision
    FROM store_catalog_drafts AS draft
    LEFT JOIN store_inventory_counts AS stock
      ON stock.tenant_id=draft.tenant_id AND stock.merchant_id=draft.merchant_id
      AND stock.country_code=draft.country_code AND stock.sku=draft.sku
      AND stock.revision=${latestInventoryRevision}
    JOIN store_merchant_owners AS owner
      ON owner.tenant_id=draft.tenant_id AND owner.merchant_id=draft.merchant_id
    WHERE owner.tenant_id = ? AND owner.merchant_id = ? AND owner.buyer_subject = ?
      AND owner.active = 1 AND draft.country_code = ? AND draft.sku > ?
    ORDER BY draft.sku LIMIT 26
  `).bind(identity.tenantId, merchantId, identity.buyerSubject, countryCode, after).all()
  const items = results.slice(0, 25)
  return { items, next_cursor: results.length > 25 ? items.at(-1).sku : null }
}

export async function getMerchantAccess(db, { tenantId, buyerSubject }, after) {
  const { results } = await db.prepare(`
    SELECT merchant_id FROM store_merchant_owners
    WHERE tenant_id = ? AND buyer_subject = ? AND active = 1 AND merchant_id > ?
    ORDER BY merchant_id LIMIT 26
  `).bind(tenantId, buyerSubject, after).all()
  const reviewer = await db.prepare(`
    SELECT 1 AS active FROM store_catalog_reviewers
    WHERE tenant_id = ? AND buyer_subject = ? AND active = 1
  `).bind(tenantId, buyerSubject).first()
  const merchants = results.slice(0, 25).map(row => row.merchant_id)
  return { merchants, reviewer: Boolean(reviewer), next_cursor: results.length > 25 ? merchants.at(-1) : null }
}
