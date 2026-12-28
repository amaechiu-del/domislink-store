export const resellerSlug = /^[a-z0-9]+(?:-[a-z0-9]+)*$/
export const validResellerSlug = value => typeof value === 'string' &&
 value.length >= 3 && value.length <= 40 && resellerSlug.test(value)

const output = 'slug,state'
export const getReseller = (db, identity) => db.prepare(
 `SELECT ${output} FROM store_reseller_storefronts WHERE tenant_id=? AND agent_subject=?`
).bind(identity.tenantId, identity.buyerSubject).first()

export function enrollReseller(db, identity, input) {
 if (!input || Object.keys(input).length !== 1 || !validResellerSlug(input.slug)) throw new Error('invalid_order')
 return db.prepare(`INSERT INTO store_reseller_storefronts (tenant_id,agent_subject,slug)
 VALUES (?,?,?) ON CONFLICT DO NOTHING RETURNING ${output}`)
 .bind(identity.tenantId,identity.buyerSubject,input.slug).first()
}

const isReviewer = `EXISTS (SELECT 1 FROM store_catalog_reviewers
 WHERE tenant_id=store_reseller_storefronts.tenant_id AND buyer_subject=? AND active=1)
 AND agent_subject<>?`

export async function pendingResellers(db, identity, after) {
 const {results} = await db.prepare(`SELECT ${output} FROM store_reseller_storefronts WHERE tenant_id=?
 AND state='pending' AND slug>? AND ${isReviewer} ORDER BY slug LIMIT 26`)
 .bind(identity.tenantId,after,identity.buyerSubject,identity.buyerSubject).all()
 const items=results.slice(0,25)
 return {items,next_cursor:results.length>25?items.at(-1).slug:null}
}

export function decideReseller(db, identity, slug, input) {
 const prior={approved:'pending',rejected:'pending',suspended:'approved'}
 if (!input || Object.keys(input).length !== 1 || !Object.hasOwn(prior,input.state) ||
 !validResellerSlug(slug)) throw new Error('invalid_order')
 return db.prepare(`UPDATE store_reseller_storefronts SET state=?,decided_by=? WHERE tenant_id=?
 AND slug=? AND state=? AND ${isReviewer} RETURNING ${output}`)
 .bind(input.state,identity.buyerSubject,identity.tenantId,slug,prior[input.state],identity.buyerSubject,identity.buyerSubject).first()
}

// Aggregate sandbox evidence only. Do not report revenue, commission, or buyer data.
export async function resellerSales(db,identity,finance=false){
 const own=await getReseller(db,identity)
 if(own?.state!=='approved')return null
 const {results}=await db.prepare(`SELECT orders.country_code,orders.currency,COUNT(*) AS verified_sales
 FROM central_pay_orders orders
 JOIN store_sandbox_checkout_sessions checkout USING(tenant_id,order_id)
 JOIN store_verified_purchases purchase USING(tenant_id,order_id)
 JOIN store_reseller_storefronts agent ON agent.tenant_id=orders.tenant_id AND agent.agent_subject=orders.reseller_subject
 WHERE orders.tenant_id=? AND orders.reseller_subject=? AND agent.state='approved'
 AND purchase.refunded_at IS NULL AND purchase.intent_id=orders.central_intent_id
 AND purchase.sku=orders.sku AND purchase.amount_minor=orders.amount_minor AND purchase.currency=orders.currency
 GROUP BY orders.country_code,orders.currency ORDER BY orders.country_code,orders.currency`)
 .bind(identity.tenantId,identity.buyerSubject).all()
 const policy=finance?await db.prepare('SELECT version FROM store_reseller_fee_policies WHERE tenant_id=? ORDER BY version DESC LIMIT 1').bind(identity.tenantId).first():null
 return {slug:own.slug,evidence:'sandbox_only',commission_configured:!!policy,items:results}
}
