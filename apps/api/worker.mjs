import {publicCatalogResponse} from './commerce/public-catalog.mjs'
import { createBuyerEnrollment } from './commerce/buyer-enrollment.mjs'
import {createCommunicationsPreflight} from './commerce/central-communications.mjs'
import { createRegistryReader } from './commerce/central-registry.mjs'
import { storeHealth, storeAccountReadiness,storeAccountClientReadiness,storePilotReadiness } from './commerce/store-health.mjs'
import { createStoreAuthentication, createStoreIdentityVerifier, ssoOrigin } from './commerce/central-sso.mjs'
import { sweepStoreRefunds } from './commerce/purchase-reconciliation.mjs'
import { createPurchaseHandler } from './commerce/purchase-http.mjs'

function createPayClient(env, fetcher) {
  const sandboxCheckout = env.STORE_CHECKOUT_MODE === 'sandbox' &&
    typeof env.PAY_SANDBOX?.fetch === 'function'
  async function requestPay(path, body) {
    if (env.STORE_CHECKOUT_MODE === 'disabled') throw new Error('pay_not_configured')
    if (env.STORE_CHECKOUT_MODE === 'sandbox' && !sandboxCheckout) throw new Error('sandbox_not_configured')
    const { PAY_CLIENT_ID, PAY_CLIENT_SECRET } = env
    if (!PAY_CLIENT_ID || !PAY_CLIENT_SECRET) {
      throw new Error('pay_not_configured')
    }
    const grant = await fetcher(ssoOrigin + '/oauth/token', {
      method: 'POST',
      body: new URLSearchParams({
        grant_type: 'client_credentials',
        client_id: PAY_CLIENT_ID,
        client_secret: PAY_CLIENT_SECRET,
        audience: 'domislink-pay',
        scope: 'pay:lifecycle',
      }),
      redirect: 'manual',
      signal: AbortSignal.timeout(5000),
    })
    if (!grant.ok) throw new Error('pay_token_unavailable')
    const { access_token: token, token_type: type } = await grant.json()
    if (type !== 'Bearer' || typeof token !== 'string' || !token || /[\s,]/.test(token)) {
      throw new Error('pay_token_invalid')
    }
    const url = new URL(path, 'https://pay.domislink.com')
    const options = {
      method: body ? 'POST' : 'GET',
      headers: { Authorization: `Bearer ${token}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
      cache: 'no-store',
      redirect: 'manual',
      signal: AbortSignal.timeout(5000),
    }
    const response = sandboxCheckout
      ? await env.PAY_SANDBOX.fetch(new Request(url, options))
      : await fetcher(url, options)
    if (!response.ok) throw new Error('pay_request_unavailable')
    return response.json()
  }
  return {
    sandboxCheckout,
    pay: {
      paymentStatus: intentId => requestPay('/v1/application/payment-status?' +
        new URLSearchParams({ intent_id: intentId })),
      checkout: sandboxCheckout ? body => requestPay('/v1/application/checkout', body) : undefined,
    },
  }
}

export function createStoreWorker(fetcher = fetch) {
  return {
    async fetch(request, env) {
      const path = new URL(request.url).pathname
      if(path==='/ready/pilot')return storePilotReadiness(request,env)
      if(path==='/ready/account')return storeAccountReadiness(request,env)
      if (path === '/health' || path === '/ready') return storeHealth(request, env)
      if(path==='/v1/store/public-catalog')return publicCatalogResponse(request,env)
      if(path==='/v1/store/account-readiness')return storeAccountClientReadiness(request,env)
      const db = env.STORE_DB
      if(path==='/v1/store/enrollment') return createBuyerEnrollment({
        db, enabled:env.STORE_BUYER_ENROLLMENT_ENABLED==='true',
        verifyIdentity:createStoreIdentityVerifier({clientId:env.STORE_OIDC_CLIENT_ID,tenantId:env.STORE_TENANT_ID,fetcher}),
      })(request)
      const authenticate = createStoreAuthentication({
        db,
        clientId: env.STORE_OIDC_CLIENT_ID,
        tenantId: env.STORE_TENANT_ID,
        fetcher,
      })
      const { pay, sandboxCheckout } = createPayClient(env, fetcher)
      return createPurchaseHandler({
        db, pay, files: env.STORE_DOWNLOADS, authenticate, sandboxCheckout, publicCatalog:env.STORE_PUBLIC_CATALOG_ENABLED==='true', resellers:env.STORE_RESELLERS_ENABLED==='true', resellerFinance:env.STORE_RESELLERS_ENABLED==='true'&&env.STORE_RESELLER_FINANCE_ENABLED==='true', resellerPolicyOwner:env.STORE_RESELLER_POLICY_OWNER_SUBJECT, registry: createRegistryReader(env,fetcher), communications:createCommunicationsPreflight(env),
        merchantAssets: env.STORE_MERCHANT_ASSETS_ENABLED==='true' && typeof env.STORE_DOWNLOADS?.get==='function' && typeof env.STORE_DOWNLOADS?.head==='function' && typeof env.STORE_DOWNLOADS?.put==='function' && typeof env.STORE_DOWNLOADS?.delete==='function',
      })(request)
    },
    async scheduled(_event, env) {
      if (env.STORE_REFUND_SWEEP_ENABLED !== 'true') return
      if (!env.STORE_TENANT_ID) throw new Error('missing_store_tenant')
      const { pay } = createPayClient(env, fetcher)
      const { checked, failed } = await sweepStoreRefunds(env.STORE_DB, pay, env.STORE_TENANT_ID)
      console.info('store_refund_sweep', { checked, failed })
    },
  }
}

export default createStoreWorker()
