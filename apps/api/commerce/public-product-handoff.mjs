import {validResellerSlug} from './reseller-storefronts.mjs'
import {serviceSkus} from '../../../shared/store-service-products.mjs'
export const validPublicProductId=value=>typeof value==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(value)
const marks=serviceSkus.map(()=>'?').join(',')
// Exact public submission and current private sandbox listing, with an approved
// delivery file. This predicate is reused atomically at quote insertion.
export const eligiblePublicSelection=`EXISTS(SELECT 1 FROM store_catalog_submissions s
 WHERE s.tenant_id=store_catalog.tenant_id AND s.submission_id=store_catalog.sandbox_submission_id
 AND s.merchant_id=store_catalog.sandbox_merchant_id AND s.sku=store_catalog.sku
 AND s.country_code=store_catalog.country_code AND s.amount_minor=store_catalog.amount_minor AND s.currency=store_catalog.currency
 AND s.public_id=? AND s.public_visible=1 AND s.public_consent=1 AND s.decision='approved' AND s.withdrawn_at IS NULL
 AND UPPER(s.sku) NOT IN (${marks})
 AND EXISTS(SELECT 1 FROM store_merchant_owners o WHERE o.tenant_id=s.tenant_id AND o.merchant_id=s.merchant_id AND o.active=1)
 AND EXISTS(SELECT 1 FROM store_merchant_asset_revisions a WHERE a.tenant_id=s.tenant_id AND a.merchant_id=s.merchant_id AND a.submission_id=s.submission_id AND a.decision='approved')
 AND (? IS NULL OR EXISTS(SELECT 1 FROM store_reseller_storefronts agent JOIN store_buyer_memberships m ON m.tenant_id=agent.tenant_id AND m.buyer_subject=agent.agent_subject AND m.active=1
 WHERE agent.tenant_id=s.tenant_id AND agent.slug=? AND agent.state='approved' AND agent.agent_subject<>?
 AND (agent.curated_public_ids IS NULL OR EXISTS(SELECT 1 FROM json_each(agent.curated_public_ids) WHERE value=s.public_id)))))`
export const publicSelectionArgs=(id,agent,buyer)=>[id,...serviceSkus,agent,agent,buyer]
export async function resolvePublicProduct(db,identity,{publicId,country,agent}){
 if(!validPublicProductId(publicId)||!/^[A-Z]{2}$/.test(country??'')||(agent!==null&&!validResellerSlug(agent)))throw Error('invalid_order')
 const row=await db.prepare(`SELECT sku,amount_minor,currency,title,category,description FROM store_catalog
 WHERE tenant_id=? AND country_code=? AND enabled=1 AND ${eligiblePublicSelection}`)
 .bind(identity.tenantId,country,...publicSelectionArgs(publicId,agent,identity.buyerSubject)).first()
 return row?{public_id:publicId,country_code:country,agent_slug:agent,status:'sandbox_quote_available',item:row}:null
}
