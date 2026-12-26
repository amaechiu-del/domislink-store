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
