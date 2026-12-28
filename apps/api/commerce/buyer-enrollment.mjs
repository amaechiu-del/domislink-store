// Explicit opt-in uses the existing Central SSO identity and fixed Store tenant.
// Never resurrect suspended membership or activate orphaned privileged roles.
const noPrivilege = `
  NOT EXISTS (SELECT 1 FROM store_merchant_owners WHERE tenant_id=?1 AND buyer_subject=?2)
  AND NOT EXISTS (SELECT 1 FROM store_catalog_reviewers WHERE tenant_id=?1 AND buyer_subject=?2)`
const noMembership = `NOT EXISTS (SELECT 1 FROM store_buyer_memberships WHERE tenant_id=?1 AND buyer_subject=?2)`

function reply(status,data) {
  const headers={'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'}
  return data ? Response.json(data,{status,headers}) : new Response(null,{status,headers})
}
function verifiedEmail(value) {
  return typeof value==='string' && value.length<=254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)
}

export function createBuyerEnrollment({db,verifyIdentity,enabled=false}) {
  return async request=>{
    if(!enabled) return reply(404)
    if(!['GET','POST'].includes(request.method))
      return new Response(null,{status:405,headers:{Allow:'GET, POST','Cache-Control':'private, no-store'}})
    if(new URL(request.url).search||request.body!==null) return reply(400)
    const token=/^Bearer ([^\s,]+)$/i.exec(request.headers.get('Authorization')??'')?.[1]
    if(!token || token.length>16384) return reply(401)
    try {
      const identity=await verifyIdentity(token)
      if(!identity) return reply(401)
      if(!verifiedEmail(identity.verifiedEmail)) return reply(403)
      const args=[identity.tenantId,identity.buyerSubject]
      const active=()=>db.prepare('SELECT active FROM store_buyer_memberships WHERE tenant_id=?1 AND buyer_subject=?2').bind(...args).first()
      if((await active())?.active===1) return request.method==='GET'?reply(200,{eligible:false,member:true}):reply(204)
      if(request.method==='GET'){
        const eligible=await db.prepare(`SELECT 1 AS allowed WHERE ${noMembership} AND ${noPrivilege}`).bind(...args).first()
        return eligible?reply(200,{eligible:true,member:false}):reply(403)
      }
      // Atomic allow-list predicate prevents a race with suspension or role assignment.
      await db.prepare(`INSERT INTO store_buyer_memberships(tenant_id,buyer_subject,active)
        SELECT ?1,?2,1 WHERE ${noMembership} AND ${noPrivilege}
        ON CONFLICT DO NOTHING`).bind(...args).run()
      return (await active())?.active===1?reply(204):reply(403)
    } catch {
      return reply(503)
    }
  }
}
