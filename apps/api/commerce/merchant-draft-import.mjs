import {validateDraftBatch} from '../../../shared/store-draft-import.mjs'

const input=`WITH incoming AS (
 SELECT json_extract(value,'$.sku') sku,json_extract(value,'$.country_code') country_code,
 json_extract(value,'$.title') title,json_extract(value,'$.amount_minor') amount_minor,
 json_extract(value,'$.currency') currency,json_extract(value,'$.category') category,
 json_extract(value,'$.description') description FROM json_each(?)
), authorized AS (
 SELECT tenant_id,merchant_id FROM store_merchant_owners
 WHERE tenant_id=? AND merchant_id=? AND buyer_subject=? AND active=1
), eligible AS (
 SELECT authorized.tenant_id,authorized.merchant_id FROM authorized
 WHERE NOT EXISTS (SELECT 1 FROM incoming i WHERE
 EXISTS(SELECT 1 FROM store_catalog_drafts d WHERE d.tenant_id=authorized.tenant_id AND d.merchant_id=authorized.merchant_id AND lower(d.sku)=lower(i.sku) AND d.country_code=i.country_code)
 OR EXISTS(SELECT 1 FROM store_catalog_submissions s WHERE s.tenant_id=authorized.tenant_id AND s.merchant_id=authorized.merchant_id AND lower(s.sku)=lower(i.sku) AND s.country_code=i.country_code)
 OR EXISTS(SELECT 1 FROM store_catalog c WHERE c.tenant_id=authorized.tenant_id AND lower(c.sku)=lower(i.sku) AND c.country_code=i.country_code))
)`

// Preview and commit share the gate. The one SQL statement is atomic, including
// checking all collisions, authorization and inserts. No review or public rows change.
export async function importMerchantDrafts(db,identity,merchantId,body,commit){
 if(!body||Object.keys(body).length!==1||!Object.hasOwn(body,'rows'))throw new Error('invalid_order')
 const rows=validateDraftBatch(body.rows)
 const params=[JSON.stringify(rows),identity.tenantId,merchantId,identity.buyerSubject]
 if(!commit){
  const state=await db.prepare(input+` SELECT (SELECT COUNT(*) FROM authorized) authorized,
  (SELECT COUNT(*) FROM eligible) eligible`).bind(...params).first()
  if(!state.authorized)return null
  if(!state.eligible)throw new Error('draft_import_conflict')
  return {rows,created:0}
 }
 const {results}=await db.prepare(input+`
 INSERT INTO store_catalog_drafts(tenant_id,merchant_id,sku,country_code,title,amount_minor,currency,category,description)
 SELECT e.tenant_id,e.merchant_id,i.sku,i.country_code,i.title,i.amount_minor,i.currency,i.category,i.description
 FROM eligible e CROSS JOIN incoming i
 RETURNING sku,country_code,title,amount_minor,currency,category,description`).bind(...params).all()
 if(results.length!==rows.length)throw new Error('draft_import_conflict')
 return {rows:results,created:results.length}
}
