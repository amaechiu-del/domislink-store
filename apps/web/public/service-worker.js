/* Cache only immutable, public offline resources; never cache storefront HTML, account data or API responses. */
const CACHE_PREFIX = 'domislink-webstore-offline-'
const CACHE_NAME = CACHE_PREFIX + '__OFFLINE_REVISION__'
const PUBLIC_FILES = ['/offline.html', '/icons/icon-192.png']
self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME)
    for (const path of PUBLIC_FILES) {
      const response = await fetch(new Request(path, { cache: 'reload', credentials: 'omit', redirect: 'error' }))
      if (!response.ok) throw new Error('Offline file unavailable')
      const expected = path.endsWith('.html') ? 'text/html' : 'image/png'
      if (!(response.headers.get('content-type') || '').startsWith(expected)) throw new Error('Unexpected offline file type')
      await cache.put(path, response)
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
