import {accountClientQuery} from '../../../shared/store-account-gateway.mjs'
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

// Isolated pilot configuration, schema and read-only storage probe. No
// credentials, row contents, resource identifiers or provider calls are exposed.
export async function storePilotReadiness(request,env){
 const headers={'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}
 if(request.method!=='GET')return new Response(null,{status:405,headers:{...headers,Allow:'GET'}})
 let ready=false
 if(env.STORE_PILOT_READINESS_ENABLED==='true'&&env.STORE_CHECKOUT_MODE==='sandbox'&&env.STORE_REFUND_SWEEP_ENABLED==='false'&&
  env.STORE_MERCHANT_ASSETS_ENABLED==='true'&&env.STORE_RESELLERS_ENABLED==='true'&&
  env.STORE_RESELLER_FINANCE_ENABLED==='true'&&env.STORE_RESELLER_POLICY_OWNER_SUBJECT&&
  env.STORE_TENANT_ID&&env.STORE_OIDC_CLIENT_ID&&env.PAY_CLIENT_ID&&env.PAY_CLIENT_SECRET&&
  typeof env.PAY_SANDBOX?.fetch==='function'&&['get','head','put','delete'].every(key=>typeof env.STORE_DOWNLOADS?.[key]==='function')){
  try{
   for(const statement of [
    'SELECT tenant_id,buyer_subject,active FROM store_buyer_memberships LIMIT 1',
    'SELECT tenant_id,merchant_id,sku FROM store_catalog_drafts LIMIT 1',
    'SELECT tenant_id,submission_id,decision FROM store_catalog_submissions LIMIT 1',
    'SELECT tenant_id,submission_id,revision FROM store_merchant_asset_revisions LIMIT 1',
    'SELECT tenant_id,order_id FROM store_sandbox_checkout_sessions LIMIT 1',
    'SELECT tenant_id,order_id,public_handoff_id FROM central_pay_orders LIMIT 1',
    'SELECT tenant_id,order_id,refunded_at FROM store_verified_purchases LIMIT 1',
    'SELECT tenant_id,order_id,revoked_at FROM store_purchase_entitlements LIMIT 1',
    'SELECT tenant_id,agent_subject,state FROM store_reseller_storefronts LIMIT 1',
    'SELECT tenant_id,version FROM store_reseller_fee_policies LIMIT 1',
    'SELECT tenant_id,order_id FROM store_reseller_allocations LIMIT 1',
   ])await env.STORE_DB.prepare(statement).first()
   // HEAD on an unissued, reserved probe key; no writes or private data reads.
   await env.STORE_DOWNLOADS.head('__store_readiness__/no-object')
   ready=true
  }catch{/* no details in public response */}
 }
 return Response.json({status:ready?'ready':'unavailable',scope:'pilot_configuration_read_only',hosted_signin_verified:false,payment_verified:false,private_delivery_verified:false},{status:ready?200:503,headers})
}


// Configuration evidence only, not proof of live central registration or sign-in.
export async function storeAccountClientReadiness(request,env){
 const headers={'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'}
 if(request.method!=='GET')return new Response(null,{status:405,headers:{...headers,Allow:'GET'}})
 let client
 try{client=accountClientQuery(new URL(request.url))}catch{return new Response(null,{status:400,headers})}
 if(!env.STORE_OIDC_CLIENT_ID||env.STORE_OIDC_CLIENT_ID!==client)return new Response(null,{status:503,headers})
 const ready=await storeAccountReadiness(request,env)
 return ready.status===200?Response.json({status:'ready',scope:'account_configuration',client_match:true,hosted_signin_verified:false},{headers}):new Response(null,{status:503,headers})
}
