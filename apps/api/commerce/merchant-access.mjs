const revision = `COALESCE((SELECT MAX(event.revision) FROM store_merchant_access_history AS event
 WHERE event.tenant_id=app.tenant_id AND event.merchant_id=app.application_id),0)`
// Only onboarding-created, single-owner merchant accounts are managed here.
// Existing independently provisioned multi-owner merchants are not altered.
const manageable = `app.status='approved'
 AND EXISTS (SELECT 1 FROM store_catalog_reviewers AS reviewer
   WHERE reviewer.tenant_id=app.tenant_id AND reviewer.buyer_subject=? AND reviewer.active=1)
 AND app.applicant_subject<>?
 AND owner.buyer_subject=app.applicant_subject
 AND NOT EXISTS (SELECT 1 FROM store_merchant_owners AS other
   WHERE other.tenant_id=app.tenant_id AND other.merchant_id=app.application_id
     AND other.buyer_subject<>app.applicant_subject)`
const ownerJoin = `JOIN store_merchant_owners AS owner
 ON owner.tenant_id=app.tenant_id AND owner.merchant_id=app.application_id`

export async function listManagedMerchants(db, identity, after) {
  const {results}=await db.prepare(`SELECT app.application_id AS merchant_id, app.display_name,
      app.country_code, owner.active, ${revision} AS revision
    FROM store_merchant_applications AS app ${ownerJoin}
    WHERE app.tenant_id=? AND app.application_id>? AND ${manageable}
    ORDER BY app.application_id LIMIT 26`)
    .bind(identity.tenantId,after,identity.buyerSubject,identity.buyerSubject).all()
  const items=results.slice(0,25)
  return {items,next_cursor:results.length>25?items.at(-1).merchant_id:null}
}

export function changeMerchantAccess(db, identity, merchantId, input) {
  const {active,expected_revision}=input
  if (![0,1].includes(active) || !Number.isSafeInteger(expected_revision) ||
      expected_revision<0 || expected_revision>=Number.MAX_SAFE_INTEGER ||
      Object.keys(input).some(key=>!['active','expected_revision'].includes(key))) throw new Error('invalid_order')
  return db.prepare(`INSERT INTO store_merchant_access_history(tenant_id,merchant_id,revision,active,actor_subject)
    SELECT app.tenant_id,app.application_id,?+1,?,?
    FROM store_merchant_applications AS app ${ownerJoin}
    WHERE app.tenant_id=? AND app.application_id=? AND ${manageable}
      AND owner.active<>? AND ${revision}=?
      AND (?=0 OR EXISTS (SELECT 1 FROM store_buyer_memberships
       WHERE tenant_id=app.tenant_id AND buyer_subject=app.applicant_subject AND active=1))
    ON CONFLICT(tenant_id,merchant_id,revision) DO NOTHING
    RETURNING merchant_id,active,revision,changed_at`)
    .bind(expected_revision,active,identity.buyerSubject,identity.tenantId,merchantId,
      identity.buyerSubject,identity.buyerSubject,active,expected_revision,active).first()
}
