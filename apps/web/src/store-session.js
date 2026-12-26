const issuer = 'https://sso.domislink.com'
const pendingKey = 'domislink-store-pkce'
const callback = () => new URL('/account', window.location.origin).href

function base64url(bytes) {
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

export async function beginStoreSignIn(clientId) {
  const verifier = base64url(crypto.getRandomValues(new Uint8Array(32)))
  const state = base64url(crypto.getRandomValues(new Uint8Array(32)))
  const nonce = base64url(crypto.getRandomValues(new Uint8Array(32)))
  const challenge = base64url(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))))
  sessionStorage.setItem(pendingKey, JSON.stringify({ verifier, state, createdAt: Date.now() }))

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
      !pending?.state || query.get('state') !== pending.state || !Number.isFinite(age) || age < 0 ||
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
  if (type?.toLowerCase() !== 'bearer' || typeof token !== 'string' || !token || /[\s,]/.test(token)) {
    throw new Error('Sign-in did not complete. Please start again.')
  }
  return token
}

export async function storeRequest(token, path, options = {}) {
  const url = new URL(path, window.location.origin)
  if (url.origin !== window.location.origin || !url.pathname.startsWith('/v1/store/')) {
    throw new Error('Invalid Store path')
  }
  const response = await fetch(url, {
    ...options,
    credentials: 'omit',
    cache: 'no-store',
    redirect: 'error',
    signal: AbortSignal.timeout(15_000),
    headers: { ...options.headers, Authorization: `Bearer ${token}` },
  })
  if (!response.ok) {
    const message = {
      401: 'Your session has ended or this account has no Store access. Sign in again.',
      404: 'This item is unavailable.',
      409: 'The order cannot be completed in its current state.',
    }[response.status] ?? 'The Store could not complete this request. Try again.'
    throw new Error(message)
  }
  return response
}
