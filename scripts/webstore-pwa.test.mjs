import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import vm from 'node:vm'

const root = new URL('../apps/web/public/', import.meta.url)
const manifest = JSON.parse(await readFile(new URL('manifest.webmanifest', root), 'utf8'))
const code = await readFile(new URL('service-worker.js', root), 'utf8')

test('manifest has standalone launch and matching PNG dimensions with a maskable icon', async () => {
  assert.equal(manifest.display, 'standalone')
  assert.equal(manifest.start_url, '/')
  assert.equal(manifest.scope, '/')
  assert.equal(manifest.id, '/')
  assert.ok(manifest.icons.some(i => i.purpose === 'maskable' && i.sizes === '512x512'))
  for (const icon of manifest.icons) {
    assert.match(icon.src, /^\/icons\/[\w-]+\.png$/)
    const png = await readFile(new URL(icon.src.slice(1), root))
    assert.equal(png.subarray(1, 4).toString(), 'PNG')
    assert.equal(png.readUInt32BE(16) + 'x' + png.readUInt32BE(20), icon.sizes)
  }
})

function harness() {
  const handlers = new Map(), cache = new Map(), calls = [], deleted = []
  const origin = 'https://store.example'
  const offline = { ok: true, tag: 'offline', headers: new Headers({'content-type': 'text/html'}) }
  const icon = { ok: true, tag: 'icon', headers: new Headers({'content-type': 'image/png'}) }
  let connected = true
  const scope = {
    URL, Request: class { constructor(path, options) { this.url = new URL(path, origin).href; Object.assign(this, options) } },
    Response, fetch: async req => {
      calls.push(req)
      if (!connected) throw new Error('offline')
      return req.url.endsWith('.png') ? icon : offline
    },
    caches: {open: async () => ({put: async (key, value) => cache.set(key, value), match: async key => cache.get(key)}),
      keys: async () => ['domislink-webstore-offline-v0', 'domislink-webstore-offline-v1', 'unrelated-cache'],
      delete: async key => deleted.push(key)},
    self: {location: {origin}, clients: {claim: async () => {}}, addEventListener: (key, fn) => handlers.set(key, fn)},
  }
  vm.runInNewContext(code, scope)
  async function lifecycle(type) {
    let p
    handlers.get(type)({waitUntil: value => p = value})
    await p
  }
  function request(path, options = {}) {
    let result
    handlers.get('fetch')({request: {url: new URL(path, origin).href, method:'GET', mode:'navigate', headers:new Headers(), ...options},
      respondWith: value => result = value})
    return result
  }
  return {cache,calls,deleted,lifecycle,request,offline, disconnect: () => {connected = false}}
}

test('install caches only two public files with credentials omitted and activation preserves unrelated caches', async () => {
  const h = harness()
  await h.lifecycle('install')
  assert.deepEqual([...h.cache.keys()], ['/offline.html','/icons/icon-192.png'])
  assert.ok(h.calls.every(req => req.credentials === 'omit' && req.redirect === 'error'))
  await h.lifecycle('activate')
  assert.deepEqual(h.deleted,['domislink-webstore-offline-v0'])
})
test('offline fallback is root-only and does not cache online responses', async () => {
  const h = harness()
  await h.lifecycle('install')
  await h.request('/')
  h.disconnect()
  assert.equal(await h.request('/'), h.offline)
  assert.deepEqual([...h.cache.keys()], ['/offline.html','/icons/icon-192.png'])
})
test('account, API, payment, download, query and cross-origin requests are never intercepted', async () => {
  const h = harness()
  await h.lifecycle('install')
  h.disconnect()
  for (const path of ['/account','/api/me','/api/purchases','/downloads/1','/checkout','/?code=secret','https://other.example/']) {
    assert.equal(h.request(path), undefined, path)
  }
  assert.equal(h.request('/', {method:'POST'}), undefined)
  assert.equal(h.request('/', {headers:new Headers({authorization:'Bearer test'})}), undefined)
  assert.equal(h.request('/assets/index.js',{mode:'cors'}), undefined)
})
