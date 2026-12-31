const member=`EXISTS (SELECT 1 FROM store_buyer_memberships AS member
 WHERE member.tenant_id=?1 AND member.buyer_subject=?2 AND member.active=1)`
const visible=`catalog.enabled=1 AND (catalog.sandbox_submission_id IS NULL OR ?5=1)`
export async function listSavedProducts(db,identity,country,after,sandboxCheckout) {
 const {results}=await db.prepare(`SELECT saved.sku,saved.saved_at,
    CASE WHEN ${visible} THEN 1 ELSE 0 END AS available,
    CASE WHEN ${visible} THEN catalog.title ELSE NULL END AS title,
    CASE WHEN ${visible} THEN catalog.amount_minor ELSE NULL END AS amount_minor,
    CASE WHEN ${visible} THEN catalog.currency ELSE NULL END AS currency,
    CASE WHEN ${visible} THEN catalog.category ELSE NULL END AS category,
    CASE WHEN ${visible} THEN catalog.description ELSE NULL END AS description
    FROM store_saved_products AS saved
    LEFT JOIN store_catalog AS catalog USING(tenant_id,country_code,sku)
    WHERE saved.tenant_id=?1 AND saved.buyer_subject=?2 AND saved.country_code=?3 AND saved.sku>?4 AND ${member}
    ORDER BY saved.sku LIMIT 26`).bind(identity.tenantId,identity.buyerSubject,country,after,Number(sandboxCheckout)).all()
 const items=results.slice(0,25)
 return {country_code:country,items,next_cursor:results.length>25?items.at(-1).sku:null}
}
export async function saveProduct(db,identity,country,sku,sandboxCheckout){
 const args=[identity.tenantId,identity.buyerSubject,country,sku,Number(sandboxCheckout)]
 await db.prepare(`INSERT INTO store_saved_products(tenant_id,buyer_subject,country_code,sku)
   SELECT ?1,?2,?3,?4 FROM store_catalog AS catalog
   WHERE catalog.tenant_id=?1 AND catalog.country_code=?3 AND catalog.sku=?4 AND ${visible} AND ${member}
   AND (SELECT COUNT(*) FROM store_saved_products WHERE tenant_id=?1 AND buyer_subject=?2)<200
   ON CONFLICT DO NOTHING`).bind(...args).run()
 return db.prepare(`SELECT saved.sku FROM store_saved_products AS saved
   JOIN store_catalog AS catalog USING(tenant_id,country_code,sku)
   WHERE saved.tenant_id=?1 AND saved.buyer_subject=?2 AND saved.country_code=?3 AND saved.sku=?4
     AND ${visible} AND ${member}`).bind(...args).first()
}
export function removeProduct(db,identity,country,sku){
 return db.prepare(`DELETE FROM store_saved_products WHERE tenant_id=?1 AND buyer_subject=?2
 AND country_code=?3 AND sku=?4 AND ${member}`)
 .bind(identity.tenantId,identity.buyerSubject,country,sku).run()
}
