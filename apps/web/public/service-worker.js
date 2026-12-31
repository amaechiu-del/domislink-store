/* Cache only immutable, public offline resources; never cache storefront HTML, account data or API responses. */
const CACHE_PREFIX = 'domislink-webstore-offline-'
const CACHE_NAME = CACHE_PREFIX + '__OFFLINE_REVISION__'
const PUBLIC_FILES = ['/offline.html', '/icons/icon-192.png']
self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME)
    for (const path of PUBLIC_FILES) {
      // Pages canonicalizes /offline.html to /offline. Accept only that exact public destination.
      const html = path === '/offline.html'
      const response = await fetch(new Request(path, { cache: 'reload', credentials: 'omit', redirect: html ? 'follow' : 'error' }))
      if (!response.ok) throw new Error('Offline file unavailable')
      const destination = new URL(response.url)
      if (destination.origin !== self.location.origin || destination.search || destination.hash ||
          (destination.pathname !== path && !(html && destination.pathname === '/offline'))) throw new Error('Unexpected offline destination')
      if (!html && response.redirected) throw new Error('Unexpected icon redirect')
      const expected = html ? 'text/html' : 'image/png'
      const contentType = response.headers.get('content-type') || ''
      if (!contentType.startsWith(expected)) throw new Error('Unexpected offline file type')
      // Re-wrap the redirected HTML: a redirected response is not valid for a manual-mode navigation.
      const cached = response.redirected ? new Response(await response.arrayBuffer(), {headers: {'Content-Type': contentType}}) : response
      await cache.put(path, cached)
    }
  })())
})
self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) {
      if (key.startsWith(CACHE_PREFIX) && key !== CACHE_NAME) await caches.delete(key)
    }
    await self.clients.claim()
  })())
})
self.addEventListener('fetch', event => {
  const request = event.request
  const url = new URL(request.url)
  if (request.method !== 'GET' || url.origin !== self.location.origin) return
  if (url.search || request.headers.has('authorization')) return
  if (request.mode === 'navigate' && url.pathname === '/') {
    event.respondWith(fetch(request).catch(async () => {
      const cache = await caches.open(CACHE_NAME)
      return (await cache.match('/offline.html')) || Response.error()
    }))
  } else if (url.pathname === '/icons/icon-192.png' && request.destination === 'image') {
    event.respondWith(fetch(request).catch(async () => {
      const cache = await caches.open(CACHE_NAME)
      return (await cache.match(url.pathname)) || Response.error()
    }))
  }
})
