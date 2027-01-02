import {serviceSkus} from '../../../shared/store-service-products.mjs'
const serviceMarks=serviceSkus.map(()=>'?').join(',')
export const resellerSlug = /^[a-z0-9]+(?:-[a-z0-9]+)*$/
export const validResellerSlug = value => typeof value === 'string' &&
 value.length >= 3 && value.length <= 40 && resellerSlug.test(value)

// Membership is rechecked in the SQL statement; an earlier SSO session
// or approved storefront alone must not restore revoked participation.
export const activeResellerMember=`EXISTS(SELECT 1 FROM store_buyer_memberships AS member
 WHERE member.tenant_id=agent.tenant_id AND member.buyer_subject=agent.agent_subject AND member.active=1)`

const output = 'slug,state'
export const getReseller = (db, identity) => db.prepare(
 `SELECT ${output} FROM store_reseller_storefronts AS agent WHERE tenant_id=? AND agent_subject=? AND ${activeResellerMember}`
).bind(identity.tenantId, identity.buyerSubject).first()

export function enrollReseller(db, identity, input) {
 if (!input || Object.keys(input).length !== 1 || !validResellerSlug(input.slug)) throw new Error('invalid_order')
 return db.prepare(`INSERT INTO store_reseller_storefronts (tenant_id,agent_subject,slug)
 SELECT tenant_id,buyer_subject,? FROM store_buyer_memberships
 WHERE tenant_id=? AND buyer_subject=? AND active=1
 ON CONFLICT DO NOTHING RETURNING ${output}`)
 .bind(input.slug,identity.tenantId,identity.buyerSubject).first()
}

// Reviewer's Central SSO membership must still be active at the moment
// of the read or decision, even if authentication completed earlier.
const isReviewer = `EXISTS (SELECT 1 FROM store_catalog_reviewers reviewer
 JOIN store_buyer_memberships member ON member.tenant_id=reviewer.tenant_id
 AND member.buyer_subject=reviewer.buyer_subject AND member.active=1
 WHERE reviewer.tenant_id=store_reseller_storefronts.tenant_id AND reviewer.buyer_subject=? AND reviewer.active=1)
 AND agent_subject<>?`

export async function pendingResellers(db, identity, after, state='pending') {
 const {results} = await db.prepare(`SELECT ${output} FROM store_reseller_storefronts WHERE tenant_id=?
 AND state=? AND slug>? AND ${isReviewer} ORDER BY slug LIMIT 26`)
 .bind(identity.tenantId,state,after,identity.buyerSubject,identity.buyerSubject).all()
 const items=results.slice(0,25)
 return {items,next_cursor:results.length>25?items.at(-1).slug:null}
}

export function decideReseller(db, identity, slug, input) {
 const prior={approved:'pending',rejected:'pending',suspended:'approved'}
 if (!input || Object.keys(input).length !== 1 || !Object.hasOwn(prior,input.state) ||
 !validResellerSlug(slug)) throw new Error('invalid_order')
 return db.prepare(`UPDATE store_reseller_storefronts SET state=?,decided_by=? WHERE tenant_id=?
 AND slug=? AND state=? AND ${isReviewer}
 AND (?<>'approved' OR EXISTS (SELECT 1 FROM store_buyer_memberships member
 WHERE member.tenant_id=store_reseller_storefronts.tenant_id AND member.buyer_subject=store_reseller_storefronts.agent_subject AND member.active=1))
 RETURNING ${output}`)
 .bind(input.state,identity.buyerSubject,identity.tenantId,slug,prior[input.state],identity.buyerSubject,identity.buyerSubject,input.state).first()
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
 WHERE orders.tenant_id=? AND orders.reseller_subject=? AND agent.state='approved' AND ${activeResellerMember}
 AND purchase.refunded_at IS NULL AND purchase.intent_id=orders.central_intent_id
 AND purchase.sku=orders.sku AND purchase.amount_minor=orders.amount_minor AND purchase.currency=orders.currency
 GROUP BY orders.country_code,orders.currency ORDER BY orders.country_code,orders.currency`)
 .bind(identity.tenantId,identity.buyerSubject).all()
 const policy=finance?await db.prepare('SELECT version FROM store_reseller_fee_policies WHERE tenant_id=? ORDER BY version DESC LIMIT 1').bind(identity.tenantId).first():null
 return {slug:own.slug,evidence:'sandbox_only',commission_configured:!!policy,items:results}
}

const publicId=/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/
const curationOutput='curated_public_ids,curation_revision'
const curationView=row=>{
 if(!row)return null
 const public_ids=JSON.parse(row.curated_public_ids),details=JSON.parse(row.selected_items??'[]')
 const byId=new Map(details.map(item=>[item.public_id,item]))
 return {public_ids,revision:row.curation_revision,selected_items:(public_ids??[]).map(id=>{
  const item=byId.get(id)
  return item?.title!==null&&typeof item?.title==='string'?{public_id:id,available:true,title:item.title}:{public_id:id,available:false}
 })}
}

export async function readResellerCuration(db,identity){
 return curationView(await db.prepare(`SELECT ${curationOutput},
 (SELECT json_group_array(json_object('public_id',chosen.value,'title',s.title))
 FROM json_each(agent.curated_public_ids) chosen
 LEFT JOIN store_catalog_submissions s ON s.tenant_id=agent.tenant_id AND s.public_id=chosen.value
 AND s.public_visible=1 AND s.public_consent=1 AND s.decision='approved' AND s.withdrawn_at IS NULL
 AND UPPER(s.sku) NOT IN (${serviceMarks})
 AND EXISTS(SELECT 1 FROM store_merchant_owners o WHERE o.tenant_id=s.tenant_id AND o.merchant_id=s.merchant_id AND o.active=1)) AS selected_items
 FROM store_reseller_storefronts agent WHERE tenant_id=? AND agent_subject=? AND state='approved' AND ${activeResellerMember}`).bind(...serviceSkus,identity.tenantId,identity.buyerSubject).first())
}
export async function saveResellerCuration(db,identity,input){
 const {public_ids,expected_revision}=input
 if(Object.keys(input).length!==2||!Number.isSafeInteger(expected_revision)||expected_revision<0||expected_revision>=Number.MAX_SAFE_INTEGER||
 (public_ids!==null&&(!Array.isArray(public_ids)||!public_ids.length||public_ids.length>20||
  new Set(public_ids).size!==public_ids.length||public_ids.some(id=>typeof id!=='string'||!publicId.test(id)))))throw new Error('invalid_order')
 const encoded=public_ids===null?null:JSON.stringify(public_ids)
 const saved=await db.prepare(`UPDATE store_reseller_storefronts AS agent
 SET curated_public_ids=?,curation_revision=curation_revision+1
 WHERE tenant_id=? AND agent_subject=? AND state='approved' AND ${activeResellerMember} AND curation_revision=?
 AND NOT EXISTS(SELECT 1 FROM json_each(?) chosen WHERE NOT EXISTS(
 SELECT 1 FROM store_catalog_submissions s WHERE s.tenant_id=agent.tenant_id AND s.public_id=chosen.value
 AND s.public_visible=1 AND s.public_consent=1 AND s.decision='approved' AND s.withdrawn_at IS NULL
 AND UPPER(s.sku) NOT IN (${serviceMarks})
 AND EXISTS(SELECT 1 FROM store_merchant_owners o WHERE o.tenant_id=s.tenant_id AND o.merchant_id=s.merchant_id AND o.active=1)))
 RETURNING ${curationOutput}`).bind(encoded,identity.tenantId,identity.buyerSubject,expected_revision,encoded,...serviceSkus).first()
 return saved?readResellerCuration(db,identity):null
}
