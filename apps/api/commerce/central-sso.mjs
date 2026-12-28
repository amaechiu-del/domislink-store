export const ssoOrigin = 'https://sso.domislink.com'

export function createStoreIdentityVerifier({ clientId, tenantId, fetcher = fetch }) {
  return async function verifyIdentity(token) {
    if (!clientId || !tenantId) throw new Error('identity_not_configured')
    const response = await fetcher(ssoOrigin + '/oauth/userinfo', {
      headers: { Authorization: `Bearer ${token}` },
      cache: 'no-store',
      redirect: 'manual',
      signal: AbortSignal.timeout(5000),
    })
    if (response.status === 401 || response.status === 403) return null
    if (!response.ok) throw new Error('identity_service_unavailable')

    const { sub, aud, email, email_verified } = await response.json()
    if (aud !== clientId || typeof sub !== 'string' || !sub || sub.length > 255 ||
        sub.trim() !== sub || /[\u0000-\u001f\u007f]/.test(sub)) return null
    return { tenantId, buyerSubject: sub, verifiedEmail: email_verified === true ? email : null }
  }
}

export function createStoreAuthentication({ db, clientId, tenantId, fetcher = fetch }) {
  const verifyIdentity = createStoreIdentityVerifier({ clientId, tenantId, fetcher })
  return async function authenticate(token) {
    const identity = await verifyIdentity(token)
    if (!identity) return null
    const membership = await db.prepare(`
      SELECT 1 AS allowed FROM store_buyer_memberships
      WHERE tenant_id = ? AND buyer_subject = ? AND active = 1
    `).bind(identity.tenantId, identity.buyerSubject).first()
    return membership ? identity : null
  }
}
