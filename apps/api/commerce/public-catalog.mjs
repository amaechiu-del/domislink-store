import {serviceSkus} from '../../../shared/store-service-products.mjs'
const serviceMarks=serviceSkus.map(()=>'?').join(',')
import {validResellerSlug} from './reseller-storefronts.mjs'
import {isStoreCategory} from '../../../shared/store-categories.mjs'
import {merchantIdentifier} from './merchant-identifiers.mjs'
import {reviewerAccess} from './catalog-review.mjs'

const activeMerchant=`EXISTS(SELECT 1 FROM store_merchant_owners AS owner
 WHERE owner.tenant_id=submission.tenant_id AND owner.merchant_id=submission.merchant_id AND owner.active=1)`
const ownerAccess=`EXISTS(SELECT 1 FROM store_merchant_owners AS owner
 WHERE owner.tenant_id=submission.tenant_id AND owner.merchant_id=submission.merchant_id AND owner.buyer_subject=? AND owner.active=1)`
const output='submission_id, public_consent, public_visible, public_revision'
const validRevision=value=>Number.isSafeInteger(value)&&value>=0&&value<Number.MAX_SAFE_INTEGER
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/

export function setPublicConsent(db,identity,merchantId,submissionId,input){
 const {consent,expected_revision}=input
 if(![0,1].includes(consent)||!validRevision(expected_revision)||Object.keys(input).some(key=>!['consent','expected_revision'].includes(key)))throw new Error('invalid_order')
 return db.prepare(`UPDATE store_catalog_submissions AS submission
  SET public_consent=?,public_visible=0,public_revision=public_revision+1,public_actor=?
  WHERE tenant_id=? AND merchant_id=? AND submission_id=? AND public_revision=?
    AND withdrawn_at IS NULL AND decision IS NOT 'rejected' AND public_consent<>?
    AND ${ownerAccess}
  RETURNING ${output}`).bind(consent,identity.buyerSubject,identity.tenantId,merchantId,submissionId,expected_revision,consent,identity.buyerSubject).first()
}

export async function listPublicReviewQueue(db,identity,after){
 const {results}=await db.prepare(`SELECT merchant_id,submission_id,sku,title,country_code,category,description,
  amount_minor,currency,public_consent,public_visible,public_revision
  FROM store_catalog_submissions AS submission WHERE tenant_id=? AND submission_id>?
  AND decision='approved' AND withdrawn_at IS NULL AND public_consent=1
  AND ${reviewerAccess} ORDER BY submission_id LIMIT 26`)
 .bind(identity.tenantId,after,identity.buyerSubject,identity.buyerSubject).all()
 const items=results.slice(0,25)
 return {items,next_cursor:results.length>25?items.at(-1).submission_id:null}
}

export function setPublicVisibility(db,identity,submissionId,input){
 const {merchant_id,visible,expected_revision}=input
 if(typeof merchant_id!=='string'||!merchantIdentifier.test(merchant_id)||![0,1].includes(visible)||
    !validRevision(expected_revision)||Object.keys(input).some(key=>!['merchant_id','visible','expected_revision'].includes(key)))throw new Error('invalid_order')
 return db.prepare(`UPDATE store_catalog_submissions AS submission
  SET public_visible=?,public_id=CASE WHEN ?=1 THEN COALESCE(public_id,?) ELSE public_id END,
    public_revision=public_revision+1,public_actor=?
  WHERE tenant_id=? AND merchant_id=? AND submission_id=? AND public_revision=?
    AND decision='approved' AND withdrawn_at IS NULL AND public_consent=1 AND public_visible<>?
    AND (?=0 OR ${activeMerchant}) AND ${reviewerAccess}
    AND (?=0 OR UPPER(submission.sku) NOT IN (${serviceMarks}))
  RETURNING ${output}`)
 .bind(visible,visible,crypto.randomUUID(),identity.buyerSubject,identity.tenantId,merchant_id,submissionId,
   expected_revision,visible,visible,identity.buyerSubject,identity.buyerSubject,visible,...serviceSkus).first()
}

// Public discovery has one configured tenant, not a tenant chosen by the browser.
// This endpoint never reads files, identity records, Pay, or buyer orders.
export async function publicCatalogResponse(request,env){
 const headers={'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}
 const reply=(status,data)=>data?Response.json(data,{status,headers}):new Response(null,{status,headers})
 if(env.STORE_PUBLIC_CATALOG_ENABLED!=='true')return reply(404)
 if(request.method!=='GET')return new Response(null,{status:405,headers:{...headers,Allow:'GET'}})
 if(!env.STORE_TENANT_ID)return reply(503)
 const params=new URL(request.url).searchParams
 const keys=['country','q','category','currency','after','agent']
 if([...params.keys()].some(key=>!keys.includes(key))||keys.some(key=>params.getAll(key).length>1))return reply(400)
 const country=params.get('country'),category=params.get('category')??'',currency=params.get('currency')??'',after=params.get('after')??'',q=(params.get('q')??'').trim()
 if(!/^[A-Z]{2}$/.test(country??'')||(category&&!isStoreCategory(category))||(currency&&!/^[A-Z]{3}$/.test(currency))||
  (after&&!uuid.test(after))||q.length>100||/[\u0000-\u001f\u007f]/.test(q))return reply(400)
 const agent=params.get('agent')
 if(agent!==null){
  if(env.STORE_RESELLERS_ENABLED!=='true')return reply(404)
  if(!validResellerSlug(agent))return reply(400)
 }
 try{
  if(agent && !await env.STORE_DB.prepare(
   "SELECT slug FROM store_reseller_storefronts WHERE tenant_id=? AND slug=? AND state='approved'"
  ).bind(env.STORE_TENANT_ID,agent).first())return reply(404)
  const {results}=await env.STORE_DB.prepare(`SELECT public_id,title,category,description,amount_minor,currency
   FROM store_catalog_submissions AS submission
   WHERE tenant_id=? AND country_code=? AND public_id>? AND public_visible=1 AND public_consent=1
   AND decision='approved' AND withdrawn_at IS NULL AND ${activeMerchant}
   AND UPPER(submission.sku) NOT IN (${serviceMarks})
   ${agent?`AND EXISTS (SELECT 1 FROM store_reseller_storefronts WHERE tenant_id=submission.tenant_id AND slug=? AND state='approved' AND (curated_public_ids IS NULL OR EXISTS(SELECT 1 FROM json_each(curated_public_ids) WHERE value=submission.public_id)))`:''}
   AND (?='' OR category=?) AND (?='' OR currency=?)
   AND (?='' OR instr(lower(title),lower(?))>0 OR instr(lower(description),lower(?))>0)
   ORDER BY public_id LIMIT 26`).bind(env.STORE_TENANT_ID,country,after,...serviceSkus,...(agent?[agent]:[]),category,category,currency,currency,q,q,q).all()
  const items=results.slice(0,25)
  return reply(200,{country_code:country,items,next_cursor:results.length>25?items.at(-1).public_id:null,checkout_enabled:false,...(agent?{agent_slug:agent}:{})})
 }catch{return reply(503)}
}
