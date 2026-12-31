import { merchantIdentifier } from './merchant-catalog.mjs'

const fields = 'submission_id, sku, country_code, title, amount_minor, currency, category, description, submitted_at, withdrawn_at, decision, reviewed_at, public_consent, public_visible, public_revision'

export async function submitDraft(db, identity, merchantId, { sku, country_code }) {
  if (typeof sku !== 'string' || !merchantIdentifier.test(sku) ||
      typeof country_code !== 'string' || !/^[A-Z]{2}$/.test(country_code)) throw new Error('invalid_order')
  const scope = [identity.tenantId, merchantId, identity.buyerSubject]
  await db.prepare(`
    INSERT INTO store_catalog_submissions (
      tenant_id, merchant_id, submission_id, sku, country_code, title, amount_minor, currency, category, description
    )
    SELECT draft.tenant_id, draft.merchant_id, ?, draft.sku, draft.country_code,
      draft.title, draft.amount_minor, draft.currency, draft.category, draft.description
    FROM store_catalog_drafts AS draft
    JOIN store_merchant_owners AS owner USING (tenant_id, merchant_id)
    WHERE owner.tenant_id = ? AND owner.merchant_id = ? AND owner.buyer_subject = ?
      AND owner.active = 1 AND draft.country_code = ? AND draft.sku = ?
    ON CONFLICT (tenant_id, merchant_id, country_code, sku) WHERE withdrawn_at IS NULL AND decision IS NOT 'rejected' DO NOTHING
  `).bind(crypto.randomUUID(), ...scope, country_code, sku).run()

  return db.prepare(`
    SELECT ${fields} FROM store_catalog_submissions AS submission
    JOIN store_merchant_owners AS owner USING (tenant_id, merchant_id)
    WHERE owner.tenant_id = ? AND owner.merchant_id = ? AND owner.buyer_subject = ?
      AND owner.active = 1 AND submission.country_code = ? AND submission.sku = ?
      AND submission.withdrawn_at IS NULL AND submission.decision IS NOT 'rejected'
  `).bind(...scope, country_code, sku).first()
}

export async function listSubmissions(db, identity, merchantId, countryCode, after) {
  const { results } = await db.prepare(`
    SELECT ${fields} FROM store_catalog_submissions AS submission
    JOIN store_merchant_owners AS owner USING (tenant_id, merchant_id)
    WHERE owner.tenant_id = ? AND owner.merchant_id = ? AND owner.buyer_subject = ?
      AND owner.active = 1 AND submission.country_code = ? AND submission.submission_id > ?
    ORDER BY submission.submission_id LIMIT 26
  `).bind(identity.tenantId, merchantId, identity.buyerSubject, countryCode, after).all()
  const items = results.slice(0, 25)
  return { items, next_cursor: results.length > 25 ? items.at(-1).submission_id : null }
}

export function withdrawSubmission(db, identity, merchantId, submissionId) {
  return db.prepare(`
    UPDATE store_catalog_submissions
    SET withdrawn_at = COALESCE(withdrawn_at, CURRENT_TIMESTAMP)
    WHERE tenant_id = ? AND merchant_id = ? AND submission_id = ? AND decision IS NULL
      AND EXISTS (
        SELECT 1 FROM store_merchant_owners WHERE tenant_id = ? AND merchant_id = ?
          AND buyer_subject = ? AND active = 1
      )
    RETURNING ${fields}
  `).bind(identity.tenantId, merchantId, submissionId,
    identity.tenantId, merchantId, identity.buyerSubject).first()
}
