const fields = 'application_id, display_name, country_code, status, created_at, reviewed_at'
const reviewer = `EXISTS (
  SELECT 1 FROM store_catalog_reviewers WHERE tenant_id = app.tenant_id
    AND buyer_subject = ? AND active = 1
) AND app.applicant_subject <> ?`
const activeApplicant = `EXISTS (
  SELECT 1 FROM store_buyer_memberships WHERE tenant_id = app.tenant_id
    AND buyer_subject = app.applicant_subject AND active = 1
)`
function page(rows) {
  const items = rows.slice(0,25)
  return {items, next_cursor: rows.length > 25 ? items.at(-1).application_id : null}
}
export async function listOwnApplications(db, identity, after) {
  const {results} = await db.prepare(`SELECT ${fields}
    FROM store_merchant_applications WHERE tenant_id=? AND applicant_subject=? AND application_id>?
    ORDER BY application_id LIMIT 26`).bind(identity.tenantId,identity.buyerSubject,after).all()
  return page(results)
}
export async function submitMerchantApplication(db, identity, input) {
  const {display_name, country_code} = input
  if (typeof display_name !== 'string' || !display_name.trim() || display_name.trim().length > 120 ||
      /[\u0000-\u001f\u007f]/.test(display_name) || typeof country_code !== 'string' || !/^[A-Z]{2}$/.test(country_code) ||
      Object.keys(input).some(key => !['display_name','country_code'].includes(key))) throw new Error('invalid_order')
  const saved = await db.prepare(`
    INSERT INTO store_merchant_applications (tenant_id,application_id,applicant_subject,display_name,country_code)
    SELECT tenant_id,?,buyer_subject,?,? FROM store_buyer_memberships
    WHERE tenant_id=? AND buyer_subject=? AND active=1
    ON CONFLICT(tenant_id,applicant_subject) WHERE status IN ('pending','approved')
    DO NOTHING RETURNING ${fields}
  `).bind(crypto.randomUUID(),display_name.trim(),country_code,identity.tenantId,identity.buyerSubject).first()
  if (saved) return saved
  const existing = await db.prepare(`SELECT ${fields} FROM store_merchant_applications AS app
    WHERE tenant_id=? AND applicant_subject=? AND status IN ('pending','approved') AND ${activeApplicant}`)
    .bind(identity.tenantId,identity.buyerSubject).first()
  if (!existing) return null
  if (existing.display_name !== display_name.trim() || existing.country_code !== country_code) throw new Error('application_conflict')
  return existing
}
export async function listMerchantReviewQueue(db, identity, after) {
  const {results} = await db.prepare(`SELECT ${fields} FROM store_merchant_applications AS app
    WHERE tenant_id=? AND application_id>? AND status='pending' AND ${reviewer} AND ${activeApplicant}
    ORDER BY application_id LIMIT 26`).bind(identity.tenantId,after,identity.buyerSubject,identity.buyerSubject).all()
  return page(results)
}
export async function decideMerchantApplication(db, identity, applicationId, input) {
  if (!['approved','rejected'].includes(input.decision) || Object.keys(input).some(key=>key!=='decision')) throw new Error('invalid_order')
  return db.prepare(`UPDATE store_merchant_applications AS app
    SET status=?,reviewer_subject=?,reviewed_at=COALESCE(reviewed_at,CURRENT_TIMESTAMP)
    WHERE tenant_id=? AND application_id=? AND (status='pending' OR (status=? AND reviewer_subject=?))
      AND ${reviewer} AND ${activeApplicant}
    RETURNING ${fields}`).bind(input.decision,identity.buyerSubject,identity.tenantId,applicationId,input.decision,
    identity.buyerSubject,identity.buyerSubject,identity.buyerSubject).first()
}
