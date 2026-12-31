import {serviceSkus,isServiceCandidate} from '../../../shared/store-service-products.mjs'
const serviceMarks=serviceSkus.map(()=>'?').join(',')
import { merchantIdentifier } from './merchant-catalog.mjs'

export const reviewerAccess = `
  EXISTS (
    SELECT 1 FROM store_catalog_reviewers AS reviewer
    WHERE reviewer.tenant_id = submission.tenant_id AND reviewer.buyer_subject = ? AND reviewer.active = 1
  )
  AND NOT EXISTS (
    SELECT 1 FROM store_merchant_owners AS owner
    WHERE owner.tenant_id = submission.tenant_id AND owner.merchant_id = submission.merchant_id
      AND owner.buyer_subject = ?
  )
`

export async function listReviewQueue(db, { tenantId, buyerSubject }, after) {
  const { results } = await db.prepare(`
    SELECT merchant_id, submission_id, sku, country_code, title, amount_minor, currency, category, description, submitted_at
    FROM store_catalog_submissions AS submission
    WHERE tenant_id = ? AND submission_id > ? AND withdrawn_at IS NULL AND decision IS NULL
      AND ${reviewerAccess}
    ORDER BY submission_id LIMIT 26
  `).bind(tenantId, after, buyerSubject, buyerSubject).all()
  const items = results.slice(0, 25)
  return { items, next_cursor: results.length > 25 ? items.at(-1).submission_id : null }
}

export function recordReviewDecision(db, { tenantId, buyerSubject }, submissionId, { merchant_id, decision }) {
  if (typeof merchant_id !== 'string' || !merchantIdentifier.test(merchant_id) ||
      !['approved', 'rejected'].includes(decision)) throw new Error('invalid_order')

  return db.prepare(`
    UPDATE store_catalog_submissions AS submission
    SET decision = ?, reviewer_subject = ?, reviewed_at = COALESCE(reviewed_at, CURRENT_TIMESTAMP)
    WHERE tenant_id = ? AND merchant_id = ? AND submission_id = ? AND withdrawn_at IS NULL
      AND (decision IS NULL OR (decision = ? AND reviewer_subject = ?))
      AND ${reviewerAccess}
    RETURNING merchant_id, submission_id, decision, reviewed_at
  `).bind(decision, buyerSubject, tenantId, merchant_id, submissionId,
    decision, buyerSubject, buyerSubject, buyerSubject).first()
}

// A match captures staging evidence only. It never writes to the buyer catalog.
export function recordPayCatalogMatch(db, { tenantId, buyerSubject }, submissionId, { merchant_id, product_id }) {
  if ([merchant_id, product_id].some(value => typeof value !== 'string' || !merchantIdentifier.test(value))) {
    throw new Error('invalid_order')
  }
  return db.prepare(`
    INSERT INTO store_catalog_pay_matches (
      tenant_id, merchant_id, submission_id, product_id, observed_at, matched_by
    )
    SELECT submission.tenant_id, submission.merchant_id, submission.submission_id,
      observation.product_id, observation.observed_at, ?
    FROM store_catalog_submissions AS submission
    JOIN store_pay_catalog_observations AS observation USING (tenant_id, merchant_id, country_code)
    WHERE submission.tenant_id = ? AND submission.merchant_id = ? AND submission.submission_id = ?
      AND submission.decision = 'approved' AND submission.withdrawn_at IS NULL
      AND observation.product_id = ? AND observation.enabled = 1
      AND observation.amount_minor = submission.amount_minor AND observation.currency = submission.currency
      AND julianday(observation.observed_at) BETWEEN julianday('now', '-24 hours') AND julianday('now')
      AND ${reviewerAccess} AND UPPER(submission.sku) NOT IN (${serviceMarks})
    ON CONFLICT (tenant_id, merchant_id, submission_id) DO UPDATE SET
      observed_at = excluded.observed_at, matched_by = excluded.matched_by, matched_at = CURRENT_TIMESTAMP
    WHERE store_catalog_pay_matches.product_id = excluded.product_id
      AND julianday(excluded.observed_at) >= julianday(store_catalog_pay_matches.observed_at)
    RETURNING submission_id, product_id, observed_at, matched_at
  `).bind(buyerSubject, tenantId, merchant_id, submissionId, product_id, buyerSubject, buyerSubject,...serviceSkus).first()
}

export function publishSandboxCatalogItem(db, { tenantId, buyerSubject }, submissionId, { merchant_id }) {
  if (typeof merchant_id !== 'string' || !merchantIdentifier.test(merchant_id)) throw new Error('invalid_order')
  return db.prepare(`
    INSERT INTO store_catalog (
      tenant_id, sku, product_id, country_code, amount_minor, currency, enabled,
      sandbox_submission_id, sandbox_merchant_id, title, category, description, sandbox_visibility_actor, sandbox_visibility_event
    )
    SELECT submission.tenant_id, submission.sku, matched.product_id, submission.country_code,
      submission.amount_minor, submission.currency, 1,
      submission.submission_id, submission.merchant_id, submission.title, submission.category, submission.description, ?, ?
    FROM store_catalog_submissions AS submission
    JOIN store_catalog_pay_matches AS matched USING (tenant_id, merchant_id, submission_id)
    JOIN store_pay_catalog_observations AS observation
      ON observation.tenant_id = submission.tenant_id AND observation.merchant_id = submission.merchant_id
      AND observation.country_code = submission.country_code AND observation.product_id = matched.product_id
    WHERE submission.tenant_id = ? AND submission.merchant_id = ? AND submission.submission_id = ?
      AND submission.decision = 'approved' AND submission.withdrawn_at IS NULL
      AND observation.observed_at = matched.observed_at AND observation.enabled = 1
      AND observation.amount_minor = submission.amount_minor AND observation.currency = submission.currency
      AND julianday(observation.observed_at) BETWEEN julianday('now', '-24 hours') AND julianday('now')
      AND EXISTS (SELECT 1 FROM store_merchant_owners AS merchant_owner
  WHERE merchant_owner.tenant_id=submission.tenant_id AND merchant_owner.merchant_id=submission.merchant_id
    AND merchant_owner.active=1)
      AND ${reviewerAccess} AND UPPER(submission.sku) NOT IN (${serviceMarks})
    ON CONFLICT (tenant_id, sku, country_code) DO UPDATE SET title = excluded.title, category = excluded.category, description = excluded.description, enabled = 1,
      sandbox_visibility_actor = CASE WHEN store_catalog.enabled = 0
        THEN excluded.sandbox_visibility_actor ELSE store_catalog.sandbox_visibility_actor END,
      sandbox_visibility_event = CASE WHEN store_catalog.enabled = 0
        THEN excluded.sandbox_visibility_event ELSE store_catalog.sandbox_visibility_event END
    WHERE store_catalog.sandbox_submission_id = excluded.sandbox_submission_id
      AND store_catalog.sandbox_merchant_id = excluded.sandbox_merchant_id
      AND store_catalog.product_id = excluded.product_id
      AND store_catalog.amount_minor = excluded.amount_minor AND store_catalog.currency = excluded.currency
    RETURNING sku, country_code, title, amount_minor, currency, sandbox_submission_id AS submission_id
  `).bind(buyerSubject, crypto.randomUUID(), tenantId, merchant_id, submissionId, buyerSubject, buyerSubject,...serviceSkus).first()
}

export function pauseSandboxCatalogItem(db, { tenantId, buyerSubject }, submissionId, { merchant_id }) {
  if (typeof merchant_id !== 'string' || !merchantIdentifier.test(merchant_id)) throw new Error('invalid_order')
  return db.prepare(`
    UPDATE store_catalog SET enabled = 0,
      sandbox_visibility_actor = CASE WHEN enabled = 1 THEN ? ELSE sandbox_visibility_actor END,
      sandbox_visibility_event = CASE WHEN enabled = 1 THEN ? ELSE sandbox_visibility_event END
    WHERE tenant_id = ? AND sandbox_merchant_id = ? AND sandbox_submission_id = ?
      AND EXISTS (
        SELECT 1 FROM store_catalog_submissions AS submission
        WHERE submission.tenant_id = store_catalog.tenant_id
          AND submission.merchant_id = store_catalog.sandbox_merchant_id
          AND submission.submission_id = store_catalog.sandbox_submission_id
          AND ${reviewerAccess}
      )
    RETURNING sku, country_code, sandbox_submission_id AS submission_id, enabled
  `).bind(buyerSubject, crypto.randomUUID(), tenantId, merchant_id, submissionId, buyerSubject, buyerSubject).first()
}

export async function listSandboxCatalogAudit(db, { tenantId, buyerSubject }, after) {
  const { results } = await db.prepare(`
    SELECT event_id, merchant_id, submission_id, sku, country_code, action, occurred_at
    FROM store_sandbox_catalog_audit AS submission
    WHERE tenant_id = ? AND event_id > ? AND ${reviewerAccess}
    ORDER BY event_id LIMIT 26
  `).bind(tenantId, after, buyerSubject, buyerSubject).all()
  const items = results.slice(0, 25)
  return { items, next_cursor: results.length > 25 ? String(items.at(-1).event_id) : null }
}

export async function listApprovedSandboxSubmissions(db, { tenantId, buyerSubject }, after) {
  const { results } = await db.prepare(`
    SELECT submission.merchant_id, submission.submission_id, submission.sku, submission.title,
      submission.country_code, submission.amount_minor, submission.currency, submission.category, submission.description,
      matched.product_id AS matched_product_id,
      CASE WHEN NOT EXISTS (SELECT 1 FROM store_merchant_owners AS merchant_owner
  WHERE merchant_owner.tenant_id=submission.tenant_id AND merchant_owner.merchant_id=submission.merchant_id
    AND merchant_owner.active=1) THEN 'merchant_suspended'
        WHEN matched.product_id IS NULL THEN 'match_required'
        WHEN observation.product_id IS NULL OR observation.enabled <> 1 THEN 'pay_product_unavailable'
        WHEN observation.amount_minor <> submission.amount_minor OR observation.currency <> submission.currency THEN 'price_mismatch'
        WHEN observation.observed_at <> matched.observed_at OR
          julianday(observation.observed_at) IS NULL OR
          julianday(observation.observed_at) NOT BETWEEN julianday('now','-24 hours') AND julianday('now') THEN 'refresh_match'
        WHEN occupied.sku IS NOT NULL AND (occupied.sandbox_submission_id IS NOT submission.submission_id OR
          occupied.sandbox_merchant_id IS NOT submission.merchant_id OR occupied.product_id IS NOT matched.product_id OR
          occupied.amount_minor IS NOT submission.amount_minor OR occupied.currency IS NOT submission.currency) THEN 'sku_conflict'
        ELSE 'ready' END AS publication_readiness,
      CASE WHEN catalog.sandbox_submission_id IS NULL THEN 'unpublished'
        WHEN catalog.enabled = 1 THEN 'published' ELSE 'paused' END AS visibility
    FROM store_catalog_submissions AS submission
    LEFT JOIN store_catalog_pay_matches AS matched USING (tenant_id, merchant_id, submission_id)
    LEFT JOIN store_pay_catalog_observations AS observation
      ON observation.tenant_id=submission.tenant_id AND observation.merchant_id=submission.merchant_id
      AND observation.country_code=submission.country_code AND observation.product_id=matched.product_id
    LEFT JOIN store_catalog AS occupied ON occupied.tenant_id=submission.tenant_id
      AND occupied.country_code=submission.country_code AND occupied.sku=submission.sku
    LEFT JOIN store_catalog AS catalog ON catalog.tenant_id = submission.tenant_id
      AND catalog.sandbox_merchant_id = submission.merchant_id
      AND catalog.sandbox_submission_id = submission.submission_id
      AND catalog.country_code = submission.country_code AND catalog.sku = submission.sku
    WHERE submission.tenant_id = ? AND submission.submission_id > ?
      AND submission.withdrawn_at IS NULL AND submission.decision = 'approved'
      AND ${reviewerAccess}
    ORDER BY submission.submission_id LIMIT 26
  `).bind(tenantId, after, buyerSubject, buyerSubject).all()
  const items = results.slice(0, 25).map(row=>isServiceCandidate(row.sku)?{...row,publication_readiness:'service_contract_required'}:row)
  return { items, next_cursor: results.length > 25 ? items.at(-1).submission_id : null }
}
