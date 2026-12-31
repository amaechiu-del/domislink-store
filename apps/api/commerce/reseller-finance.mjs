const policyProjection='version,agent_bps,platform_bps'
export function currentResellerPolicy(db,identity){
 return db.prepare(`SELECT ${policyProjection} FROM store_reseller_fee_policies WHERE tenant_id=? ORDER BY version DESC LIMIT 1`).bind(identity.tenantId).first()
}
export function configureResellerPolicy(db,identity,input){
 const {expected_version,agent_bps,platform_bps}=input
 if(Object.keys(input).length!==3||![expected_version,agent_bps,platform_bps].every(Number.isSafeInteger)||
 expected_version<0||expected_version>=Number.MAX_SAFE_INTEGER||agent_bps<0||platform_bps<0||agent_bps+platform_bps>10000)throw new Error('invalid_order')
 return db.prepare(`INSERT INTO store_reseller_fee_policies(tenant_id,version,agent_bps,platform_bps,configured_by)
 SELECT ?,?,?,?,? WHERE COALESCE((SELECT MAX(version) FROM store_reseller_fee_policies WHERE tenant_id=?),0)=?
 ON CONFLICT DO NOTHING RETURNING ${policyProjection}`).bind(identity.tenantId,expected_version+1,agent_bps,platform_bps,identity.buyerSubject,identity.tenantId,expected_version).first()
}
export async function resellerLedger(db,identity,owner,after){
 const {results}=await db.prepare(`SELECT a.order_id,a.currency,a.agent_minor,a.policy_version,
 CASE WHEN p.refunded_at IS NULL THEN 'allocated' ELSE 'reversed' END AS state
 ${owner?',a.gross_minor,a.platform_minor,a.merchant_minor':''}
 FROM store_reseller_allocations a JOIN store_verified_purchases p USING(tenant_id,order_id)
 WHERE a.tenant_id=? AND a.order_id>? AND (?=1 OR (a.agent_subject=? AND EXISTS(
 SELECT 1 FROM store_reseller_storefronts agent WHERE agent.tenant_id=a.tenant_id AND agent.agent_subject=a.agent_subject AND agent.state='approved')))
 ORDER BY a.order_id LIMIT 26`).bind(identity.tenantId,after,Number(owner),identity.buyerSubject).all()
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
 WHERE a.tenant_id=? AND (?=1 OR (a.agent_subject=? AND EXISTS(
 SELECT 1 FROM store_reseller_storefronts agent WHERE agent.tenant_id=a.tenant_id AND agent.agent_subject=a.agent_subject AND agent.state='approved')))
 ) SELECT currency,COUNT(CASE WHEN state='allocated' THEN 1 END) AS allocated_orders,
 COUNT(CASE WHEN state='reversed' THEN 1 END) AS reversed_orders,${totals}
 FROM scoped GROUP BY currency ORDER BY currency`).bind(identity.tenantId,Number(owner),identity.buyerSubject).all()
 // Positive reversed totals are displayed separately; allocated totals are current test credits.
 return {evidence:'sandbox_only',payouts_enabled:false,scope:owner?'tenant_owner':'approved_agent',items:results}
}
