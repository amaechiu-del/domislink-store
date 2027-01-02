import {ACCOUNT_READINESS_PATH,validStoreClientId} from '../../../shared/store-account-gateway.mjs'
const issuer = 'https://sso.domislink.com'
const pendingKey = 'domislink-store-pkce'
const callback = () => new URL('/account', window.location.origin).href
export const productHandoffKey='domislink-store-product-handoff'
const publicProductId=/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/
const validHandoff=value=>value&&typeof value.public_id==='string'&&publicProductId.test(value.public_id)&&typeof value.country_code==='string'&&/^[A-Z]{2}$/.test(value.country_code)&&(value.agent_slug===null||validStoreReferral(value.agent_slug))
export function carryProductHandoff(query,storage){
 if(query.has('product')){
  const agents=query.getAll('agent')
  const value={public_id:query.get('product'),country_code:query.get('country'),agent_slug:agents.length===1?agents[0]:null}
  if(query.getAll('product').length!==1||query.getAll('country').length!==1||agents.length>1||!validHandoff(value)){storage.removeItem(productHandoffKey);return null}
  storage.setItem(productHandoffKey,JSON.stringify(value))
  if(!value.agent_slug)storage.removeItem(storeReferralKey)
  return value
 }
 try{const value=JSON.parse(storage.getItem(productHandoffKey));return validHandoff(value)?value:null}catch{return null}
}
export const storeReferralKey='domislink-store-referral'
export const validStoreReferral=value=>typeof value==='string'&&value.length>=3&&value.length<=40&&/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(value)
export function carryStoreReferral(query,storage){
 const entries=query.getAll('agent')
 if(entries.length){if(entries.length===1&&validStoreReferral(entries[0]))storage.setItem(storeReferralKey,entries[0]);else storage.removeItem(storeReferralKey)}
 const saved=storage.getItem(storeReferralKey)
 return validStoreReferral(saved)?saved:null
}
const validToken = token => typeof token === 'string' && token.length > 0 && token.length <= 16384 && !/[\s,]/.test(token)

function base64url(bytes) {
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

export async function verifyAccountReadiness(clientId) {
 const unavailable='Store account service is not connected. Please try again later.'
 if(!validStoreClientId(clientId))throw new Error(unavailable)
 try{
  const response=await fetch(new URL(ACCOUNT_READINESS_PATH+'?'+new URLSearchParams({client_id:clientId}),window.location.origin),{
   method:'GET',credentials:'omit',cache:'no-store',redirect:'error',signal:AbortSignal.timeout(10000),
  })
  if(response.status!==200||response.redirected||!/^application\/json(?:\s*;|$)/i.test(response.headers.get('Content-Type')??''))throw Error()
  const data=await response.json()
  if(data?.status!=='ready'||data.scope!=='account_configuration'||data.client_match!==true||data.hosted_signin_verified!==false)throw Error()
  return true
 }catch{throw new Error(unavailable)}
}
export async function beginStoreSignIn(clientId) {
  // Configuration preflight prevents redirection from an unavailable static account.
  await verifyAccountReadiness(clientId)
  carryStoreReferral(new URL(window.location.href).searchParams,sessionStorage)
  const verifier = base64url(crypto.getRandomValues(new Uint8Array(32)))
  const state = base64url(crypto.getRandomValues(new Uint8Array(32)))
  const nonce = base64url(crypto.getRandomValues(new Uint8Array(32)))
  const challenge = base64url(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))))
  sessionStorage.setItem(pendingKey, JSON.stringify({ verifier, state, clientId, redirectUri: callback(), createdAt: Date.now() }))

  const url = new URL('/oauth/authorize', issuer)
  url.search = new URLSearchParams({
    response_type: 'code', client_id: clientId, redirect_uri: callback(),
    scope: 'openid email', state, nonce, code_challenge: challenge, code_challenge_method: 'S256',
  })
  window.location.assign(url)
}

export async function finishStoreSignIn(clientId) {
  const url = new URL(window.location.href)
  const query = url.searchParams
  if (!['code', 'state', 'error'].some(key => query.has(key))) return null

  window.history.replaceState(null, '', '/account')
  const saved = sessionStorage.getItem(pendingKey)
  sessionStorage.removeItem(pendingKey)
  const pending = saved ? JSON.parse(saved) : null
  const age = Date.now() - pending?.createdAt
  if (query.has('error') || query.getAll('state').length !== 1 || query.getAll('code').length !== 1 ||
      !pending?.state || query.get('state') !== pending.state || pending.clientId !== clientId || pending.redirectUri !== callback() ||
      !query.get('code') || (query.has('iss') && (query.getAll('iss').length !== 1 || query.get('iss') !== issuer)) || !Number.isFinite(age) || age < 0 ||
      age > 10 * 60_000 || !/^[A-Za-z0-9_-]{43}$/.test(pending.verifier)) {
    throw new Error('Sign-in did not complete. Please start again.')
  }

  const response = await fetch(issuer + '/oauth/token', {
    method: 'POST',
    body: new URLSearchParams({
      grant_type: 'authorization_code', client_id: clientId, redirect_uri: callback(),
      code: query.get('code'), code_verifier: pending.verifier,
    }),
    redirect: 'error',
    cache: 'no-store',
    signal: AbortSignal.timeout(10_000),
  })
  if (!response.ok) throw new Error('Sign-in did not complete. Please start again.')
  const { access_token: token, token_type: type } = await response.json()
  if (typeof type !== 'string' || type.toLowerCase() !== 'bearer' || !validToken(token)) {
    throw new Error('Sign-in did not complete. Please start again.')
  }
  return token
}

export async function storeRequest(token, path, options = {}) {
  if (!validToken(token)) throw new Error('Sign in again.')
  const url = new URL(path, window.location.origin)
  if (url.origin !== window.location.origin || !url.pathname.startsWith('/v1/store/')) {
    throw new Error('Invalid Store path')
  }
  const headers = new Headers(options.headers)
  headers.set('Authorization', `Bearer ${token}`)
  const response = await fetch(url, {
    ...options,
    credentials: 'omit',
    cache: 'no-store',
    redirect: 'error',
    signal: AbortSignal.timeout(15_000),
    headers,
  })
  if (!response.ok) {
    const message = {
      401: 'Your session has ended or this account has no Store access. Sign in again.',
      404: 'This item is unavailable.',
      409: 'The order cannot be completed in its current state.',
    }[response.status] ?? 'The Store could not complete this request. Try again.'
    const error = new Error(message)
    error.status = response.status
    throw error
  }
  return response
}

// Verify Store membership at the same-origin Worker before showing any private UI.
export async function verifyStoreSession(token) {
  const response = await storeRequest(token, '/v1/store/session')
  if (!response.headers.get('Content-Type')?.toLowerCase().startsWith('application/json')) throw new Error('Store account service is not connected.')
  const result = await response.json()
  if (result?.authenticated !== true || typeof result.sandbox_checkout !== 'boolean') throw new Error('Store account service is not connected.')
  return { token, sandboxCheckout: result.sandbox_checkout, ...(result.resellers===true?{resellers:true}:{}), ...(result.reseller_finance===true?{resellerFinance:true,policyOwner:result.reseller_policy_owner===true}:{}), ...(result.public_catalog===true?{publicCatalog:true}:{}), ...(result.merchant_assets === true && result.sandbox_checkout ? { merchantAssets: true } : {}) }
}

// Only an explicit click can create the buyer membership. Keep the pending token
// in memory, not localStorage or the service worker, until the join is confirmed.
export async function prepareStoreSession(token) {
  try { return await verifyStoreSession(token) }
  catch (error) {
    if(error.status!==401) throw error
    try {
      const response=await storeRequest(token,'/v1/store/enrollment')
      if(!response.headers.get('Content-Type')?.toLowerCase().startsWith('application/json')) throw error
      const state=await response.json()
      if(state?.eligible===true && state.member===false) return {enrollmentToken:token}
    } catch { throw error }
    throw error
  }
}

export async function enrollStoreBuyer(token) {
  const response=await storeRequest(token,'/v1/store/enrollment',{method:'POST'})
  if(response.status!==204) throw new Error('Store enrollment could not be verified.')
  return verifyStoreSession(token)
}
