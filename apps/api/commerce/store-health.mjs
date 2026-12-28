export async function storeHealth(request, env) {
  const headers = { 'Cache-Control': 'no-store' }
  if (request.method !== 'GET') return new Response(null, { status: 405, headers: { ...headers, Allow: 'GET' } })

  if (new URL(request.url).pathname === '/health') {
    return Response.json({ status: 'ok' }, { headers })
  }

  let ready = false
  if (env.STORE_TENANT_ID && env.STORE_OIDC_CLIENT_ID && env.PAY_CLIENT_ID && env.PAY_CLIENT_SECRET &&
      typeof env.STORE_DOWNLOADS?.get === 'function' &&
      (env.STORE_CHECKOUT_MODE !== 'sandbox' || typeof env.PAY_SANDBOX?.fetch === 'function')) {
    try {
      await env.STORE_DB.prepare('SELECT event_id FROM store_sandbox_catalog_audit LIMIT 1').first()
      ready = true
    } catch {
      // Report readiness without exposing a binding label or configuration value.
    }
  }
  return Response.json({ status: ready ? 'ready' : 'unavailable' }, { status: ready ? 200 : 503, headers })
}

// Configuration/schema readiness only, not proof of successful hosted sign-in.
// Do not report checkout or file readiness from this endpoint.
export async function storeAccountReadiness(request,env) {
  const headers={'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}
  if(request.method!=='GET')return new Response(null,{status:405,headers:{...headers,Allow:'GET'}})
  let ready=false
  if(env.STORE_TENANT_ID && env.STORE_OIDC_CLIENT_ID){
    try{
      for(const statement of [
        'SELECT tenant_id,buyer_subject,active FROM store_buyer_memberships LIMIT 1',
        'SELECT category,description FROM store_catalog LIMIT 1',
        'SELECT locale,currency FROM store_buyer_preferences LIMIT 1',
      ]) await env.STORE_DB.prepare(statement).first()
      ready=true
    }catch{/* fail closed without exposing SQL or binding details */}
  }
  return Response.json({status:ready?'ready':'unavailable',scope:'account_configuration'},{headers,status:ready?200:503})
}
