import { merchantIdentifier } from './merchant-identifiers.mjs'

export const MAX_INVENTORY_UNITS = 1_000_000

export const latestInventoryRevision = `COALESCE((SELECT MAX(event.revision)
  FROM store_inventory_counts AS event
  WHERE event.tenant_id=draft.tenant_id AND event.merchant_id=draft.merchant_id
    AND event.country_code=draft.country_code AND event.sku=draft.sku),0)`

// One append records both the count and its history. The expected revision rejects
// stale changes. This is merchant stockkeeping only, not order reservation.
export function recordStockCount(db, identity, merchantId, sku, input) {
  const { country_code, expected_revision, units } = input
  if (typeof sku !== 'string' || !merchantIdentifier.test(sku) ||
      typeof country_code !== 'string' || !/^[A-Z]{2}$/.test(country_code) ||
      !Number.isSafeInteger(expected_revision) || expected_revision < 0 ||
      expected_revision >= Number.MAX_SAFE_INTEGER ||
      (units !== null && (!Number.isSafeInteger(units) || units < 0 || units > MAX_INVENTORY_UNITS))) {
    throw new Error('invalid_order')
  }

  return db.prepare(`
    INSERT INTO store_inventory_counts (tenant_id, merchant_id, country_code, sku, revision, units, changed_by)
    SELECT draft.tenant_id, draft.merchant_id, draft.country_code, draft.sku, ?6+1, ?7, ?5
    FROM store_catalog_drafts AS draft
    WHERE draft.tenant_id=?1 AND draft.merchant_id=?2 AND draft.country_code=?3 AND draft.sku=?4
      AND EXISTS (SELECT 1 FROM store_merchant_owners AS owner
        WHERE owner.tenant_id=draft.tenant_id AND owner.merchant_id=draft.merchant_id
          AND owner.buyer_subject=?5 AND owner.active=1)
      AND ${latestInventoryRevision}=?6
    ON CONFLICT (tenant_id, merchant_id, country_code, sku, revision) DO NOTHING
    RETURNING sku,country_code,revision AS stock_revision,units AS stock_units
  `).bind(identity.tenantId, merchantId, country_code, sku, identity.buyerSubject,
    expected_revision, units).first()
}
