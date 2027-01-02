// Recheck exact-tenant membership in each financial SQL statement. A session
// authenticated before a concurrent membership revocation must not expose
// sandbox reports or create an immutable fee-policy version.
const membershipPredicate=tenant=>`EXISTS(SELECT 1 FROM store_buyer_memberships member
 WHERE member.tenant_id=${tenant} AND member.buyer_subject=? AND member.active=1)`
const policyProjection='version,agent_bps,platform_bps'
export function currentResellerPolicy(db,identity){
 return db.prepare(`SELECT ${policyProjection} FROM store_reseller_fee_policies WHERE tenant_id=?
 AND ${membershipPredicate('store_reseller_fee_policies.tenant_id')} ORDER BY version DESC LIMIT 1`).bind(identity.tenantId,identity.buyerSubject).first()
}
export function configureResellerPolicy(db,identity,input){
 const {expected_version,agent_bps,platform_bps}=input
 if(Object.keys(input).length!==3||![expected_version,agent_bps,platform_bps].every(Number.isSafeInteger)||
 expected_version<0||expected_version>=Number.MAX_SAFE_INTEGER||agent_bps<0||platform_bps<0||agent_bps+platform_bps>10000)throw new Error('invalid_order')
 return db.prepare(`INSERT INTO store_reseller_fee_policies(tenant_id,version,agent_bps,platform_bps,configured_by)
 SELECT ?,?,?,?,? WHERE COALESCE((SELECT MAX(version) FROM store_reseller_fee_policies WHERE tenant_id=?),0)=?
 AND ${membershipPredicate('?')}
 ON CONFLICT DO NOTHING RETURNING ${policyProjection}`).bind(identity.tenantId,expected_version+1,agent_bps,platform_bps,identity.buyerSubject,identity.tenantId,expected_version,identity.tenantId,identity.buyerSubject).first()
}
export async function resellerLedger(db,identity,owner,after){
 const {results}=await db.prepare(`SELECT a.order_id,a.currency,a.agent_minor,a.policy_version,
 CASE WHEN p.refunded_at IS NULL THEN 'allocated' ELSE 'reversed' END AS state
 ${owner?',a.gross_minor,a.platform_minor,a.merchant_minor':''}
 FROM store_reseller_allocations a JOIN store_verified_purchases p USING(tenant_id,order_id)
 WHERE a.tenant_id=? AND a.order_id>? AND ${membershipPredicate('a.tenant_id')} AND (?=1 OR (a.agent_subject=? AND EXISTS(
 SELECT 1 FROM store_reseller_storefronts agent WHERE agent.tenant_id=a.tenant_id AND agent.agent_subject=a.agent_subject AND agent.state='approved')))
 ORDER BY a.order_id LIMIT 26`).bind(identity.tenantId,after,identity.buyerSubject,Number(owner),identity.buyerSubject).all()
 const items=results.slice(0,25)
 return {evidence:'sandbox_only',payouts_enabled:false,items,next_cursor:results.length>25?items.at(-1).order_id:null}
}

// One database snapshot per report. Integer sums remain exact decimal strings;
// never combine different currency codes or label test allocations actual funds.
export async function resellerReconciliation(db,identity,owner){
 const projection=owner?['gross_minor','agent_minor','platform_minor','merchant_minor']:['agent_minor']
 const totals=projection.flatMap(field=>['allocated','reversed'].map(state=>
  `CAST(SUM(CASE WHEN state='${state}' THEN ${field} ELSE 0 END) AS TEXT) AS ${state}_${field}`)).join(',')
 const {results}=await db.prepare(`WITH scoped AS (
 SELECT a.currency,a.gross_minor,a.agent_minor,a.platform_minor,a.merchant_minor,
 CASE WHEN p.refunded_at IS NULL THEN 'allocated' ELSE 'reversed' END AS state
 FROM store_reseller_allocations a JOIN store_verified_purchases p USING(tenant_id,order_id)
 WHERE a.tenant_id=? AND ${membershipPredicate('a.tenant_id')} AND (?=1 OR (a.agent_subject=? AND EXISTS(
 SELECT 1 FROM store_reseller_storefronts agent WHERE agent.tenant_id=a.tenant_id AND agent.agent_subject=a.agent_subject AND agent.state='approved')))
 ) SELECT currency,COUNT(CASE WHEN state='allocated' THEN 1 END) AS allocated_orders,
 COUNT(CASE WHEN state='reversed' THEN 1 END) AS reversed_orders,${totals}
 FROM scoped GROUP BY currency ORDER BY currency`).bind(identity.tenantId,identity.buyerSubject,Number(owner),identity.buyerSubject).all()
 // Positive reversed totals are displayed separately; allocated totals are current test credits.
 return {evidence:'sandbox_only',payouts_enabled:false,scope:owner?'tenant_owner':'approved_agent',items:results}
}

// Private, agent-only status of admitted sandbox checkout records. No Pay calls,
// buyer/order identifiers, revenue amounts, payout or unadmitted quote counts.
// Membership, attribution and every count are resolved in one SQL snapshot.
export async function resellerProgress(db,identity){
 const {results}=await db.prepare(`WITH authorized AS (
 SELECT agent.tenant_id,agent.agent_subject,agent.slug
 FROM store_reseller_storefronts agent JOIN store_buyer_memberships member
 ON member.tenant_id=agent.tenant_id AND member.buyer_subject=agent.agent_subject AND member.active=1
 WHERE agent.tenant_id=? AND agent.agent_subject=? AND agent.state='approved'
 ), scoped AS (
 SELECT o.currency,
 CASE
 WHEN o.cancelled_at IS NOT NULL OR o.reseller_slug IS NOT auth.slug THEN 'needs_review'
 WHEN p.order_id IS NOT NULL AND (p.intent_id IS NOT o.central_intent_id OR p.sku IS NOT o.sku OR p.amount_minor IS NOT o.amount_minor OR p.currency IS NOT o.currency) THEN 'needs_review'
 WHEN a.order_id IS NOT NULL AND (p.order_id IS NULL OR a.agent_subject IS NOT o.reseller_subject OR a.merchant_id IS NOT o.sandbox_merchant_id OR a.policy_version IS NOT o.reseller_policy_version OR a.currency IS NOT o.currency OR a.gross_minor IS NOT o.amount_minor) THEN 'needs_review'
 WHEN p.order_id IS NULL THEN 'awaiting_verification'
 WHEN o.reseller_policy_version IS NOT NULL AND a.order_id IS NULL THEN 'needs_review'
 WHEN p.refunded_at IS NOT NULL AND a.order_id IS NOT NULL THEN 'reversed'
 WHEN p.refunded_at IS NOT NULL THEN 'refunded_unallocated'
 WHEN a.order_id IS NOT NULL THEN 'allocated'
 ELSE 'verified_unallocated' END AS state
 FROM authorized auth JOIN central_pay_orders o ON o.tenant_id=auth.tenant_id AND o.reseller_subject=auth.agent_subject
 JOIN store_sandbox_checkout_sessions s ON s.tenant_id=o.tenant_id AND s.order_id=o.order_id
 LEFT JOIN store_verified_purchases p ON p.tenant_id=o.tenant_id AND p.order_id=o.order_id
 LEFT JOIN store_reseller_allocations a ON a.tenant_id=o.tenant_id AND a.order_id=o.order_id
 ), grouped AS (
 SELECT currency,COUNT(*) AS admitted_checkouts,
 COUNT(CASE WHEN state='awaiting_verification' THEN 1 END) AS awaiting_verification,
 COUNT(CASE WHEN state='verified_unallocated' THEN 1 END) AS verified_unallocated,
 COUNT(CASE WHEN state='allocated' THEN 1 END) AS allocated,
 COUNT(CASE WHEN state='reversed' THEN 1 END) AS reversed,
 COUNT(CASE WHEN state='refunded_unallocated' THEN 1 END) AS refunded_unallocated,
 COUNT(CASE WHEN state='needs_review' THEN 1 END) AS needs_review
 FROM scoped GROUP BY currency
 ) SELECT grouped.* FROM authorized LEFT JOIN grouped ON 1=1 ORDER BY currency LIMIT 51`).bind(identity.tenantId,identity.buyerSubject).all()
 if(!results.length)return null
 if(results.length>50)throw new Error('progress_unavailable')
 const items=results.filter(row=>row.currency!==null)
 return {evidence:'sandbox_only',scope:'approved_agent',payouts_enabled:false,items}
}
