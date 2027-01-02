import { startSandboxCheckout } from './sandbox-checkout.mjs'
import { sweepStoreRefunds } from './purchase-reconciliation.mjs'
import { createStoreWorker } from '../worker.mjs'
import { createPurchaseHandler } from './purchase-http.mjs'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'
import { grantPurchaseEntitlement, servePurchaseDownload } from './purchase-downloads.mjs'
import { createPayOrder, recordVerifiedPurchase } from './pay-orders.mjs'

function fixture(t) {
  const sql = new DatabaseSync(':memory:')
  t.after(() => sql.close())
  sql.exec(readFileSync(new URL('../migrations/0001_central_pay_orders.sql', import.meta.url), 'utf8'))
  sql.exec(readFileSync(new URL('../migrations/0002_verified_pay_purchases.sql', import.meta.url), 'utf8'))
  sql.exec(readFileSync(new URL('../migrations/0003_purchase_entitlements.sql', import.meta.url), 'utf8'))
  sql.exec(readFileSync(new URL('../migrations/0004_store_memberships.sql', import.meta.url), 'utf8'))
  sql.exec(readFileSync(new URL('../migrations/0005_purchase_library_index.sql', import.meta.url), 'utf8'))
  sql.exec(readFileSync(new URL('../migrations/0006_sandbox_checkout_sessions.sql', import.meta.url), 'utf8'))
  sql.exec(readFileSync(new URL('../migrations/0007_refund_reconciliation.sql', import.meta.url), 'utf8'))
  sql.exec(readFileSync(new URL('../migrations/0008_buyer_order_history.sql', import.meta.url), 'utf8'))
  sql.exec(readFileSync(new URL('../migrations/0009_merchant_catalog_drafts.sql', import.meta.url), 'utf8'))
  sql.exec(readFileSync(new URL('../migrations/0010_catalog_submissions.sql', import.meta.url), 'utf8'))
  sql.exec(readFileSync(new URL('../migrations/0011_catalog_review_decisions.sql', import.meta.url), 'utf8'))
  sql.exec(readFileSync(new URL('../migrations/0012_pay_catalog_matches.sql', import.meta.url), 'utf8'))
  sql.exec(readFileSync(new URL('../migrations/0013_sandbox_catalog_publication.sql', import.meta.url), 'utf8'))
  sql.exec(readFileSync(new URL('../migrations/0014_sandbox_checkout_admission.sql', import.meta.url), 'utf8'))
  sql.exec(readFileSync(new URL('../migrations/0015_sandbox_catalog_audit.sql', import.meta.url), 'utf8'))
  sql.exec(readFileSync(new URL('../migrations/0016_merchant_inventory_counts.sql', import.meta.url), 'utf8'))
  sql.exec(readFileSync(new URL('../migrations/0017_merchant_onboarding.sql', import.meta.url), 'utf8'))
  sql.exec(readFileSync(new URL('../migrations/0018_merchant_access_history.sql', import.meta.url), 'utf8'))
  sql.exec(readFileSync(new URL('../migrations/0019_merchant_sales_attribution.sql', import.meta.url), 'utf8'))
  sql.exec(readFileSync(new URL('../migrations/0020_private_merchant_assets.sql', import.meta.url), 'utf8'))
  sql.exec(readFileSync(new URL('../migrations/0021_merchant_asset_revisions.sql', import.meta.url), 'utf8'))
  sql.exec(readFileSync(new URL('../migrations/0022_store_preferences.sql', import.meta.url), 'utf8'))
  sql.exec(readFileSync(new URL('../migrations/0023_buyer_saved_products.sql', import.meta.url), 'utf8'))
  sql.exec(readFileSync(new URL('../migrations/0024_catalog_discovery_metadata.sql', import.meta.url), 'utf8'))
  sql.exec(readFileSync(new URL('../migrations/0025_order_quote_cancellation.sql', import.meta.url), 'utf8'))
  sql.exec(readFileSync(new URL('../migrations/0026_public_catalog_visibility.sql', import.meta.url), 'utf8'))
  for(const name of ['0027_reseller_storefronts.sql','0028_reseller_quote_attribution.sql','0029_reseller_financial_policy.sql','0030_reseller_curated_products.sql','0031_public_handoff_quote_snapshot.sql']) sql.exec(readFileSync(new URL('../migrations/'+name,import.meta.url),'utf8'))
  sql.exec(`INSERT INTO store_catalog (tenant_id, sku, product_id, country_code, amount_minor, currency, enabled) VALUES
    ('tenant-a', 'demo', 'pay-product-a', 'NG', 2500, 'NGN', 1),
    ('tenant-a', 'disabled', 'pay-product-b', 'NG', 3000, 'NGN', 0),
    ('tenant-b', 'demo', 'pay-product-c', 'NG', 4000, 'NGN', 1)`)
  const db = {
    async batch(statements) {
      sql.exec('BEGIN')
      try {
        const results = await Promise.all(statements.map(statement => statement.run()))
        sql.exec('COMMIT')
        return results
      } catch (error) {
        sql.exec('ROLLBACK')
        throw error
      }
    },
    prepare(query) {
      const statement = sql.prepare(query)
      return {
        async first() { return statement.get() ?? null },
        bind(...args) {
          return {
            async run() { return statement.run(...args) },
            async first() { return statement.get(...args) ?? null },
            async all() { return { results: statement.all(...args) } },
          }
        },
      }
    },
  }
  return { db, sql }
}

const request = { tenantId: 'tenant-a', orderId: 'order-1', sku: 'demo', countryCode: 'NG', buyerSubject: 'buyer-a' }

test('snapshots configured pricing and preserves the key across retries and catalog changes', async t => {
  const { db, sql } = fixture(t)
  const first = await createPayOrder(db, { ...request, amount_minor: 1, currency: 'USD' })
  assert.deepEqual({ ...first }, {
    order_id: 'order-1', sku: 'demo', country_code: 'NG', amount_minor: 2500, currency: 'NGN',
  })
  const rows = sql.prepare('SELECT * FROM central_pay_orders')
  const [original] = rows.all()
  assert.equal(original.product_id, 'pay-product-a')
  assert.ok(original.idempotency_key)
  sql.exec("UPDATE store_catalog SET amount_minor = 5000, enabled = 0 WHERE tenant_id = 'tenant-a'")
  assert.deepEqual(await createPayOrder(db, request), first)
  assert.deepEqual(rows.all(), [original])
})

test('isolates orders by tenant and rejects disabled or conflicting requests', async t => {
  const { db } = fixture(t)
  await assert.rejects(createPayOrder(db, { ...request, sku: 'disabled' }), /product_unavailable/)
  await createPayOrder(db, request)
  await assert.rejects(createPayOrder(db, { ...request, sku: 'disabled' }), /order_conflict/)
  assert.equal((await createPayOrder(db, { ...request, tenantId: 'tenant-b' })).amount_minor, 4000)
  await assert.rejects(createPayOrder(db, { ...request, tenantId: 'tenant-c' }), /product_unavailable/)
})

test('concurrent retries create one row and one idempotency key', async t => {
  const { db, sql } = fixture(t)
  const [first, second] = await Promise.all([createPayOrder(db, request), createPayOrder(db, request)])
  assert.deepEqual(first, second)
  assert.equal(sql.prepare('SELECT COUNT(*) AS count FROM central_pay_orders').get().count, 1)
})

const succeededPayment = {
  id: 'pay-intent', status: 'succeeded', amount_minor: 2500, currency: 'NGN',
}

test('records one verified purchase across concurrent retries', async t => {
  const { db, sql } = fixture(t)
  await createPayOrder(db, request)
  sql.exec("UPDATE central_pay_orders SET central_intent_id = 'pay-intent'")
  const sdk = { async paymentStatus(id) {
    assert.equal(id, succeededPayment.id)
    return { payment: succeededPayment }
  } }
  const first = recordVerifiedPurchase(db, sdk, request)
  const second = recordVerifiedPurchase(db, sdk, request)
  const [purchase, retry] = await Promise.all([first, second])
  assert.deepEqual(purchase, retry)
  assert.equal(purchase.amount_minor, 2500)
  assert.equal(purchase.sku, 'demo')
  assert.equal(sql.prepare('SELECT COUNT(*) AS count FROM store_verified_purchases').get().count, 1)
})

test('rejects unbound, foreign, pending and mismatched payments', async t => {
  const { db, sql } = fixture(t)
  await createPayOrder(db, request)
  const noCall = { paymentStatus() { assert.fail('must not query Pay for an unbound order') } }
  await assert.rejects(recordVerifiedPurchase(db, noCall, request), /order_not_bound/)
  sql.exec("UPDATE central_pay_orders SET central_intent_id = 'pay-intent'")
  await assert.rejects(recordVerifiedPurchase(db, noCall, { ...request, tenantId: 'tenant-b' }), /order_not_bound/)

  for (const mismatch of [{ id: 'wrong' }, { status: 'pending' }, { amount_minor: 1 }, { currency: 'USD' }]) {
    const sdk = { async paymentStatus() { return { payment: { ...succeededPayment, ...mismatch } } } }
    await assert.rejects(recordVerifiedPurchase(db, sdk, request), /payment_not_verified/)
  }
  assert.equal(sql.prepare('SELECT COUNT(*) AS count FROM store_verified_purchases').get().count, 0)
})

test('rejects a binding changed while awaiting Pay', async t => {
  const { db, sql } = fixture(t)
  await createPayOrder(db, request)
  sql.exec("UPDATE central_pay_orders SET central_intent_id = 'pay-intent'")
  const sdk = { async paymentStatus() {
    sql.exec("UPDATE central_pay_orders SET central_intent_id = 'different-intent'")
    return { payment: succeededPayment }
  } }
  await assert.rejects(recordVerifiedPurchase(db, sdk, request), /purchase_binding_conflict/)
  assert.equal(sql.prepare('SELECT COUNT(*) AS count FROM store_verified_purchases').get().count, 0)
})

async function downloadFixture(t) {
  const { db, sql } = fixture(t)
  await createPayOrder(db, request)
  sql.exec(`UPDATE central_pay_orders SET central_intent_id = 'pay-intent';
    INSERT INTO store_download_assets VALUES
      ('tenant-a', 'pay-product-a', 'private/v1', 'etag-v1', 'guide.pdf')`)
  const verify = () => recordVerifiedPurchase(db, {
    async paymentStatus() { return { payment: succeededPayment } },
  }, request)
  return { db, sql, verify }
}

test('only the original buyer can obtain an entitlement after a verified payment', async t => {
  const { db, sql, verify } = await downloadFixture(t)
  const otherBuyer = { ...request, buyerSubject: 'buyer-b' }
  await assert.rejects(createPayOrder(db, otherBuyer), /order_conflict/)
  await assert.rejects(grantPurchaseEntitlement(db, request), /download_unavailable/)
  await verify()
  await assert.rejects(grantPurchaseEntitlement(db, otherBuyer), /download_unavailable/)
  await assert.rejects(grantPurchaseEntitlement(db, { ...request, tenantId: 'tenant-b' }), /download_unavailable/)
  const grants = await Promise.all([
    grantPurchaseEntitlement(db, request), grantPurchaseEntitlement(db, request),
  ])
  assert.deepEqual(grants[0], grants[1])
  sql.exec("UPDATE store_purchase_entitlements SET revoked_at = CURRENT_TIMESTAMP")
  await assert.rejects(grantPurchaseEntitlement(db, request), /download_unavailable/)
})

test('legacy buyerless orders cannot be claimed', async t => {
  const { db, sql, verify } = await downloadFixture(t)
  sql.exec('UPDATE central_pay_orders SET buyer_subject = NULL')
  await assert.rejects(verify(), /order_not_bound/)
  // Internal historical reconciliation may retain a verified buyerless
  // purchase, but a buyer-scoped request cannot claim it.
  await recordVerifiedPurchase(db,{async paymentStatus(){return {payment:succeededPayment}}},
    {tenantId:request.tenantId,orderId:request.orderId})
  await assert.rejects(createPayOrder(db, request), /order_conflict/)
  await assert.rejects(grantPurchaseEntitlement(db, request), /download_unavailable/)
})

test('streams only the entitled object version and prevents caching', async t => {
  const { db, sql, verify } = await downloadFixture(t)
  await verify()
  await grantPurchaseEntitlement(db, request)
  sql.exec("UPDATE store_download_assets SET object_key = 'private/v2', object_etag = 'etag-v2'")
  const files = { async get(key) {
    assert.equal(key, 'private/v1')
    return { etag: 'etag-v1', body: new Response('guide').body }
  } }
  const response = await servePurchaseDownload(db, files, request)
  assert.equal(response.status, 200)
  assert.equal(response.headers.get('content-disposition'), 'attachment; filename="guide.pdf"')
  assert.equal(response.headers.get('cache-control'), 'private, no-store')
  assert.equal(await response.text(), 'guide')
  const wrongVersion = { async get() {
    return { etag: 'wrong', body: new Response('other bytes').body }
  } }
  assert.equal((await servePurchaseDownload(db, wrongVersion, request)).status, 404)

  const noRead = { get() { assert.fail('must not read private storage') } }
  assert.equal((await servePurchaseDownload(db, noRead, { ...request, buyerSubject: 'buyer-b' })).status, 404)
  sql.exec("UPDATE store_purchase_entitlements SET revoked_at = CURRENT_TIMESTAMP")
  assert.equal((await servePurchaseDownload(db, noRead, request)).status, 404)
})

test('HTTP claim and download use the verified bearer identity and ignore supplied ownership', async t => {
  const { db } = await downloadFixture(t)
  let payCalls = 0
  let fileReads = 0
  const handler = createPurchaseHandler({
    db,
    authenticate: async token => ({
      original: { tenantId: 'tenant-a', buyerSubject: 'buyer-a' },
      other: { tenantId: 'tenant-a', buyerSubject: 'buyer-b' },
      foreign: { tenantId: 'tenant-b', buyerSubject: 'buyer-a' },
    })[token],
    pay: { async paymentStatus() { payCalls++; return { payment: succeededPayment } } },
    files: { async get() {
      fileReads++
      return { etag: 'etag-v1', body: new Response('guide').body }
    } },
  })
  const call = (action, method, token) => handler(new Request(
    `https://store.example/v1/store/orders/order-1/${action}?tenantId=tenant-a&buyerSubject=buyer-a`,
    { method, headers: token ? { Authorization: `Bearer ${token}` } : {} },
  ))

  assert.equal((await call('claim', 'GET', 'original')).status, 405)
  assert.equal((await call('claim', 'POST')).status, 401)
  assert.equal((await call('claim', 'POST', 'invalid')).status, 401)
  assert.equal((await call('claim', 'POST', 'other')).status, 404)
  assert.equal((await call('claim', 'POST', 'foreign')).status, 404)
  assert.equal(payCalls, 0)
  assert.equal((await call('download', 'GET', 'original')).status, 404)
  assert.equal((await call('claim', 'POST', 'original')).status, 204)
  assert.equal((await call('download', 'GET', 'other')).status, 404)
  assert.equal(fileReads, 0)
  const download = await call('download', 'GET', 'original')
  assert.equal(download.status, 200)
  assert.equal(download.headers.get('cache-control'), 'private, no-store')
  assert.equal(await download.text(), 'guide')
})

test('HTTP claim rejects pending payment and fails closed if a dependency is unavailable', async t => {
  const { db } = await downloadFixture(t)
  const claim = new Request('https://store.example/v1/store/orders/order-1/claim', {
    method: 'POST', headers: { Authorization: 'Bearer fixture' },
  })
  const pending = createPurchaseHandler({
    db,
    authenticate: async () => request,
    pay: { async paymentStatus() { return { payment: { ...succeededPayment, status: 'pending' } } } },
  })
  assert.equal((await pending(claim)).status, 409)
  const offline = createPurchaseHandler({
    db,
    authenticate: async () => { throw new Error('identity service unavailable') },
  })
  const failure = await offline(claim)
  assert.equal(failure.status, 503)
  assert.equal(await failure.text(), '')
})

test('Worker uses Central SSO audience and active membership before Pay or R2', async t => {
  const { db, sql } = await downloadFixture(t)
  sql.exec("INSERT INTO store_buyer_memberships VALUES ('tenant-a', 'buyer-a', 1)")
  let grants = 0
  let reads = 0
  const worker = createStoreWorker(async (input, options) => {
    const { origin, pathname, searchParams } = new URL(input)
    assert.equal(options.redirect, 'manual')
    if (origin === 'https://sso.domislink.com' && pathname === '/oauth/userinfo') {
      const aud = options.headers.Authorization === 'Bearer foreign-token' ? 'other-client' : 'store-client'
      return Response.json({ sub: 'buyer-a', aud })
    }
    if (origin === 'https://sso.domislink.com' && pathname === '/oauth/token') {
      grants++
      assert.equal(options.body.get('grant_type'), 'client_credentials')
      assert.equal(options.body.get('audience'), 'domislink-pay')
      assert.equal(options.body.get('scope'), 'pay:lifecycle')
      return Response.json({ access_token: 'service-token', token_type: 'Bearer' })
    }
    assert.equal(origin + pathname, 'https://pay.domislink.com/v1/application/payment-status')
    assert.equal(searchParams.get('intent_id'), 'pay-intent')
    assert.equal(options.headers.Authorization, 'Bearer service-token')
    return Response.json({ payment: succeededPayment })
  })
  const env = {
    STORE_DB: db,
    STORE_TENANT_ID: 'tenant-a',
    STORE_OIDC_CLIENT_ID: 'store-client',
    PAY_CLIENT_ID: 'fixture-client',
    PAY_CLIENT_SECRET: 'fixture-secret',
    STORE_DOWNLOADS: { async get() {
      reads++
      return { etag: 'etag-v1', body: new Response('guide').body }
    } },
  }
  const call = (action, method, token = 'buyer-token') => worker.fetch(new Request(
    `https://store.example/v1/store/orders/order-1/${action}`,
    { method, headers: { Authorization: `Bearer ${token}` } },
  ), env)
  assert.equal((await call('claim', 'POST', 'foreign-token')).status, 401)
  assert.equal(grants, 0)
  assert.equal((await call('claim', 'POST')).status, 204)
  assert.equal(grants, 1)
  assert.equal(await (await call('download', 'GET')).text(), 'guide')
  sql.exec("UPDATE store_buyer_memberships SET active = 0")
  assert.equal((await call('download', 'GET')).status, 401)
  assert.equal(reads, 1)
})

test('HTTP purchase library paginates and hides foreign, revoked and storage records', async t => {
  const { db, sql } = fixture(t)
  sql.exec(`
    WITH RECURSIVE ids(n) AS (VALUES (1) UNION ALL SELECT n + 1 FROM ids WHERE n < 29)
    INSERT INTO central_pay_orders (
      tenant_id, order_id, sku, product_id, country_code, idempotency_key,
      central_intent_id, amount_minor, currency, buyer_subject
    )
    SELECT 'tenant-a', printf('order-%02d', n), 'demo', 'pay-product-a', 'NG',
      'key-' || n, 'intent-' || n, 2500, 'NGN',
      CASE n WHEN 29 THEN 'buyer-b' ELSE 'buyer-a' END FROM ids;
    INSERT INTO store_verified_purchases (tenant_id, order_id, intent_id, sku, amount_minor, currency)
    SELECT tenant_id, order_id, central_intent_id, sku, amount_minor, currency FROM central_pay_orders;
    INSERT INTO store_purchase_entitlements (
      tenant_id, order_id, buyer_subject, object_key, object_etag, filename, revoked_at
    )
    SELECT tenant_id, order_id, buyer_subject, 'private-key', 'private-etag', 'guide.pdf',
      CASE order_id WHEN 'order-28' THEN CURRENT_TIMESTAMP ELSE NULL END FROM central_pay_orders;
  `)
  const handle = createPurchaseHandler({
    db,
    authenticate: async () => ({ tenantId: 'tenant-a', buyerSubject: 'buyer-a' }),
  })
  const get = (query = '', headers = { Authorization: 'Bearer fixture' }) => handle(
    new Request('https://store.example/v1/store/purchases' + query, { headers }),
  )
  assert.equal((await get('', {})).status, 401)
  assert.equal((await get('?after=one&after=two')).status, 400)
  const response = await get()
  assert.equal(response.headers.get('cache-control'), 'private, no-store')
  const first = await response.json()
  assert.equal(first.items.length, 25)
  assert.equal(first.next_cursor, 'order-25')
  assert.deepEqual(Object.keys(first.items[0]), ['order_id', 'sku', 'verified_at', 'filename'])
  const second = await (await get('?after=' + first.next_cursor)).json()
  assert.deepEqual(second.items.map(item => item.order_id), ['order-26', 'order-27'])
  assert.equal(second.next_cursor, null)
})

test('sandbox checkout starts once and releases the stored URL only for a matching Pay price', async t => {
  const { db, sql } = fixture(t)
  await createPayOrder(db, request)
  sql.exec("INSERT INTO store_buyer_memberships VALUES ('tenant-a', 'buyer-a', 1)")
  let starts = 0
  let amount = 1
  const worker = createStoreWorker(async (url, options) => {
    assert.equal(new URL(url).hostname, 'sso.domislink.com')
    if (new URL(url).pathname === '/oauth/userinfo') {
      const sub = options.headers.Authorization === 'Bearer foreign' ? 'buyer-b' : 'buyer-a'
      return Response.json({ sub, aud: 'store-client', email: 'buyer@example.test', email_verified: true })
    }
    return Response.json({ access_token: 'service-token', token_type: 'Bearer' })
  })
  const env = {
    STORE_DB: db, STORE_TENANT_ID: 'tenant-a', STORE_OIDC_CLIENT_ID: 'store-client',
    PAY_CLIENT_ID: 'fixture', PAY_CLIENT_SECRET: 'fixture',
    PAY_SANDBOX: { async fetch(outbound) {
      if (outbound.method === 'POST') {
        starts++
        assert.equal(new URL(outbound.url).pathname, '/v1/application/checkout')
        const expectedKey = sql.prepare('SELECT idempotency_key FROM central_pay_orders').get().idempotency_key
        assert.deepEqual(await outbound.json(), {
          product_id: 'pay-product-a', country_code: 'NG', idempotency_key: expectedKey,
          email: 'buyer@example.test',
        })
        return Response.json({ intent_id: 'sandbox-intent', authorization_url: 'https://checkout.paystack.com/fixture' })
      }
      return Response.json({
        payment: { id: 'sandbox-intent', amount_minor: amount, status: 'pending', currency: 'NGN' },
      })
    } },
  }
  const call = (token = 'buyer', body) => worker.fetch(
    new Request('https://store.example/v1/store/orders/order-1/checkout', {
      method: 'POST', headers: { Authorization: `Bearer ${token}` }, body,
    }), env,
  )
  assert.equal((await call()).status, 404)
  env.STORE_CHECKOUT_MODE = 'sandbox'
  assert.equal((await call('foreign')).status, 401)
  assert.equal(starts, 0)
  assert.equal((await call('buyer', '{"email":"other@example.test"}')).status, 409)
  amount = 2500
  assert.deepEqual(await (await call()).json(), {
    status: 'redirect_ready', checkout_url: 'https://checkout.paystack.com/fixture',
  })
  assert.equal(starts, 1)
})

test('HTTP download fails closed during a Pay outage without revoking a grant', async t => {
  const { db, sql, verify } = await downloadFixture(t)
  await verify()
  await grantPurchaseEntitlement(db, request)
  const handler = createPurchaseHandler({
    db,
    authenticate: async () => request,
    pay: { async paymentStatus() { throw new Error('pay_unavailable') } },
    files: { get() { assert.fail('must not open private storage without a current Pay result') } },
  })
  const response = await handler(new Request('https://store.example/v1/store/orders/order-1/download', {
    headers: { Authorization: 'Bearer fixture' },
  }))
  assert.equal(response.status, 503)
  assert.equal(sql.prepare('SELECT revoked_at FROM store_purchase_entitlements').get().revoked_at, null)
})

test('refund sweep advances past failures and retries after wrapping', async t => {
  const { db, sql } = fixture(t)
  sql.exec(`
    WITH RECURSIVE ids(n) AS (VALUES (1) UNION ALL SELECT n+1 FROM ids WHERE n < 6)
    INSERT INTO central_pay_orders (
      tenant_id, order_id, sku, product_id, country_code, idempotency_key,
      central_intent_id, amount_minor, currency, buyer_subject
    )
    SELECT 'tenant-a', 'order-' || n, 'demo', 'pay-product-a', 'NG', 'key-' || n,
      'intent-' || n, 2500, 'NGN', 'buyer-a' FROM ids;
    INSERT INTO store_verified_purchases (tenant_id, order_id, intent_id, sku, amount_minor, currency)
    SELECT tenant_id, order_id, central_intent_id, sku, amount_minor, currency FROM central_pay_orders;
  `)
  let unavailable = true
  const pay = { async paymentStatus(id) {
    if (id === 'intent-1' && unavailable) throw new Error('offline')
    return { payment: { id, status: 'refunded', amount_minor: 2500, currency: 'NGN' } }
  } }
  assert.deepEqual(await sweepStoreRefunds(db, pay, 'tenant-a'), { checked: 5, failed: 1 })
  assert.deepEqual(await sweepStoreRefunds(db, pay, 'tenant-a'), { checked: 1, failed: 0 })
  unavailable = false
  assert.deepEqual(await sweepStoreRefunds(db, pay, 'tenant-a'), { checked: 1, failed: 0 })
  assert.equal(sql.prepare('SELECT COUNT(*) AS count FROM store_verified_purchases WHERE refunded_at IS NULL').get().count, 0)
})

test('merchant draft access follows active ownership and never publishes to the buyer catalog', async t => {
  const { db, sql } = fixture(t)
  sql.exec("INSERT INTO store_merchant_owners VALUES ('tenant-a', 'merchant-a', 'buyer-a', 1)")
  const call = (token, method, body) => createPurchaseHandler({
    db,
    authenticate: async () => ({ tenantId: 'tenant-a', buyerSubject: token }),
  })(new Request('https://store.example/v1/store/merchants/merchant-a/drafts?country=NG', {
    method, headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' }, body,
  }))
  const draft = { sku: 'draft', country_code: 'NG', title: 'First draft', amount_minor: 1200, currency: 'NGN', category: 'uncategorized', description: '' }
  const body = JSON.stringify({ ...draft, enabled: true, product_id: 'ignored' })
  assert.equal((await call('buyer-b', 'PUT', body)).status, 404)
  assert.deepEqual(await (await call('buyer-a', 'PUT', body)).json(), draft)
  const updated = { ...draft, amount_minor: 1300 }
  assert.deepEqual(await (await call('buyer-a', 'PUT', JSON.stringify(updated))).json(), updated)
  assert.deepEqual(await (await call('buyer-a', 'GET')).json(), { items: [{ ...updated, stock_units: null, stock_revision: 0 }], next_cursor: null })
  assert.deepEqual(await (await call('buyer-b', 'GET')).json(), { items: [], next_cursor: null })
  assert.equal(sql.prepare("SELECT COUNT(*) AS count FROM store_catalog WHERE sku = 'draft'").get().count, 0)
  sql.exec("UPDATE store_merchant_owners SET active = 0")
  assert.equal((await call('buyer-a', 'PUT', body)).status, 404)
  assert.deepEqual(await (await call('buyer-a', 'GET')).json(), { items: [], next_cursor: null })
})

test('merchant submissions keep a stable review snapshot across edits, retries and withdrawal', async t => {
  const { db, sql } = fixture(t)
  sql.exec(`
    INSERT INTO store_merchant_owners VALUES ('tenant-a', 'merchant-a', 'buyer-a', 1);
    INSERT INTO store_catalog_drafts(tenant_id,merchant_id,sku,country_code,title,amount_minor,currency) VALUES ('tenant-a', 'merchant-a', 'draft', 'NG', 'Draft', 1200, 'NGN')
  `)
  const handler = createPurchaseHandler({
    db,
    authenticate: async token => ({ tenantId: 'tenant-a', buyerSubject: token }),
  })
  const call = (suffix = '?country=NG', method = 'GET', buyer = 'buyer-a', body) => handler(
    new Request('https://store.example/v1/store/merchants/merchant-a/submissions' + suffix, {
      method, headers: { Authorization: 'Bearer ' + buyer, 'Content-Type': 'application/json' }, body,
    }),
  )
  const draft = JSON.stringify({ sku: 'draft', country_code: 'NG', amount_minor: 1, enabled: true })
  assert.equal((await call('', 'POST', 'buyer-b', draft)).status, 404)
  const submitted = await (await call('', 'POST', 'buyer-a', draft)).json()
  assert.equal(submitted.amount_minor, 1200)
  sql.exec("UPDATE store_catalog_drafts SET amount_minor = 1500")
  assert.deepEqual(await (await call('', 'POST', 'buyer-a', draft)).json(), submitted)
  assert.deepEqual(await (await call('?country=NG', 'GET', 'buyer-b')).json(), { items: [], next_cursor: null })

  const suffix = '/' + submitted.submission_id
  assert.equal((await call(suffix, 'DELETE', 'buyer-b')).status, 404)
  const withdrawn = await (await call(suffix, 'DELETE')).json()
  assert.ok(withdrawn.withdrawn_at)
  assert.deepEqual(await (await call(suffix, 'DELETE')).json(), withdrawn)
  const replacement = await (await call('', 'POST', 'buyer-a', draft)).json()
  assert.notEqual(replacement.submission_id, submitted.submission_id)
  assert.equal(replacement.amount_minor, 1500)
  const history = await (await call()).json()
  assert.equal(history.items.length, 2)
  assert.equal(sql.prepare("SELECT COUNT(*) AS count FROM store_catalog WHERE sku = 'draft'").get().count, 0)
})

test('catalog review excludes merchant owners, records one decision and permits resubmission after rejection', async t => {
  const { db, sql } = fixture(t)
  sql.exec(`
    INSERT INTO store_merchant_owners VALUES ('tenant-a', 'merchant-a', 'buyer-a', 1);
    INSERT INTO store_catalog_reviewers VALUES ('tenant-a', 'buyer-a', 1), ('tenant-a', 'reviewer-a', 1);
    INSERT INTO store_catalog_drafts(tenant_id,merchant_id,sku,country_code,title,amount_minor,currency) VALUES ('tenant-a', 'merchant-a', 'draft', 'NG', 'Draft', 1200, 'NGN')
  `)
  const handler = createPurchaseHandler({
    db,
    authenticate: async token => ({ tenantId: token === 'other' ? 'tenant-b' : 'tenant-a', buyerSubject: token }),
  })
  const call = (path, method, buyer, body) => handler(new Request('https://store.example/v1/store/' + path, {
    method, headers: { Authorization: 'Bearer ' + buyer, 'Content-Type': 'application/json' }, body,
  }))
  const submit = () => call('merchants/merchant-a/submissions', 'POST', 'buyer-a',
    JSON.stringify({ sku: 'draft', country_code: 'NG' }))
  const first = await (await submit()).json()
  const route = 'catalog-reviews/' + first.submission_id
  const decide = (who, decision, path = route) => call(path, 'PUT', who,
    JSON.stringify({ merchant_id: 'merchant-a', decision }))
  assert.deepEqual((await (await call('catalog-reviews', 'GET', 'buyer-a')).json()).items, [])
  assert.equal((await (await call('catalog-reviews', 'GET', 'reviewer-a')).json()).items.length, 1)
  assert.equal((await decide('buyer-a', 'approved')).status, 404)
  assert.equal((await decide('other', 'approved')).status, 404)
  const rejection = await (await decide('reviewer-a', 'rejected')).json()
  assert.equal(rejection.decision, 'rejected')
  assert.deepEqual(await (await decide('reviewer-a', 'rejected')).json(), rejection)
  assert.equal((await decide('reviewer-a', 'approved')).status, 404)

  const second = await (await submit()).json()
  assert.notEqual(second.submission_id, first.submission_id)
  const approval = await (await decide('reviewer-a', 'approved', 'catalog-reviews/' + second.submission_id)).json()
  assert.equal(approval.decision, 'approved')
  assert.equal((await call('merchants/merchant-a/submissions/' + second.submission_id, 'DELETE', 'buyer-a')).status, 404)
  assert.equal(sql.prepare("SELECT COUNT(*) AS count FROM store_catalog WHERE sku = 'draft'").get().count, 0)
})

test('sandbox catalog publication requires a fresh match and preserves existing catalog entries', async t => {
  const { db, sql } = fixture(t)
  const id = 'a2a2a2a2-b2b2-42c2-82d2-e2e2e2e2e2e2'
  sql.exec(`
    INSERT INTO store_merchant_owners VALUES ('tenant-a', 'merchant-a', 'buyer-a', 1);
    INSERT INTO store_catalog_reviewers VALUES ('tenant-a', 'reviewer-a', 1), ('tenant-a', 'buyer-a', 1);
    INSERT INTO store_catalog_submissions (
      tenant_id, merchant_id, submission_id, sku, country_code, title, amount_minor, currency, decision
    ) VALUES ('tenant-a', 'merchant-a', '${id}', 'draft', 'NG', 'Draft', 1200, 'NGN', 'approved');
    INSERT INTO store_pay_catalog_observations VALUES
      ('tenant-a', 'merchant-a', 'product-a', 'NG', 1201, 'NGN', 1, CURRENT_TIMESTAMP),
      ('tenant-a', 'merchant-b', 'product-b', 'NG', 1200, 'NGN', 1, CURRENT_TIMESTAMP),
      ('tenant-a', 'merchant-a', 'product-c', 'NG', 1200, 'NGN', 1, '2000-01-01 00:00:00'),
      ('tenant-a', 'merchant-a', 'product-d', 'NG', 1200, 'NGN', 1, CURRENT_TIMESTAMP);
  `)
  const call = (product_id, buyerSubject = 'reviewer-a', sandboxCheckout = true) => {
    const handler = createPurchaseHandler({
      db, sandboxCheckout, authenticate: async () => ({ tenantId: 'tenant-a', buyerSubject }),
    })
    return handler(new Request(`https://store.example/v1/store/catalog-reviews/${id}/pay-match`, {
      method: 'PUT', headers: { Authorization: 'Bearer fixture', 'Content-Type': 'application/json' },
      body: JSON.stringify({ merchant_id: 'merchant-a', product_id, amount_minor: 1200 }),
    }))
  }
  for (const product of ['product-a', 'product-b', 'product-c']) assert.equal((await call(product)).status, 404)
  assert.equal((await call('product-d', 'buyer-a')).status, 404)
  assert.equal((await call('product-d', 'reviewer-a', false)).status, 404)
  const readiness = async () => {
    const handler = createPurchaseHandler({db,sandboxCheckout:true,authenticate:async()=>({tenantId:'tenant-a',buyerSubject:'reviewer-a'})})
    const response=await handler(new Request('https://store.example/v1/store/catalog-reviews?status=approved',{headers:{Authorization:'Bearer fixture'}}))
    return (await response.json()).items[0].publication_readiness
  }
  assert.equal(await readiness(),'match_required')
  assert.equal((await (await call('product-d')).json()).product_id, 'product-d')
  assert.equal(await readiness(),'ready')
  sql.exec("UPDATE store_pay_catalog_observations SET amount_minor=1201 WHERE product_id='product-d'")
  assert.equal(await readiness(),'price_mismatch')
  sql.exec("UPDATE store_pay_catalog_observations SET amount_minor=1200, observed_at='2000-01-01 00:00:00' WHERE product_id='product-d'")
  assert.equal(await readiness(),'refresh_match')
  sql.exec("UPDATE store_pay_catalog_observations SET observed_at=CURRENT_TIMESTAMP WHERE product_id='product-d'")
  assert.equal((await call('product-d')).status,200)
  assert.equal(await readiness(),'ready')

  const publish = (sandboxCheckout = true) => createPurchaseHandler({
    db, sandboxCheckout, authenticate: async () => ({ tenantId: 'tenant-a', buyerSubject: 'reviewer-a' }),
  })(new Request(`https://store.example/v1/store/catalog-reviews/${id}/sandbox-publish`, {
    method: 'PUT', headers: { Authorization: 'Bearer fixture', 'Content-Type': 'application/json' },
    body: JSON.stringify({ merchant_id: 'merchant-a' }),
  }))
  assert.equal((await publish(false)).status, 404)
  sql.exec("UPDATE store_pay_catalog_observations SET enabled = 0 WHERE product_id = 'product-d'")
  assert.equal((await publish()).status, 404)
  assert.equal(await readiness(),'pay_product_unavailable')
  sql.exec("UPDATE store_pay_catalog_observations SET enabled = 1 WHERE product_id = 'product-d'")
  sql.exec(`INSERT INTO store_catalog (
    tenant_id, sku, product_id, country_code, amount_minor, currency, enabled
  ) VALUES ('tenant-a', 'draft', 'existing', 'NG', 1000, 'NGN', 1)`)
  assert.equal((await publish()).status, 404)
  assert.equal(await readiness(),'sku_conflict')
  assert.equal(sql.prepare("SELECT product_id FROM store_catalog WHERE sku = 'draft'").get().product_id, 'existing')
  sql.exec("DELETE FROM store_catalog WHERE sku = 'draft'")
  const published = await (await publish()).json()
  assert.equal(published.submission_id, id)
  assert.deepEqual(await (await publish()).json(), published)
  const sandboxQuote = { ...request, orderId: 'sandbox-quote', sku: 'draft' }
  await assert.rejects(createPayOrder(db, sandboxQuote), /product_unavailable/)
  assert.equal((await createPayOrder(db, { ...sandboxQuote, sandboxCheckout: true })).amount_minor, 1200)
  const pause = (buyerSubject = 'reviewer-a') => createPurchaseHandler({
    db, sandboxCheckout: true, authenticate: async () => ({ tenantId: 'tenant-a', buyerSubject }),
  })(new Request(`https://store.example/v1/store/catalog-reviews/${id}/sandbox-pause`, {
    method: 'PUT', headers: { Authorization: 'Bearer fixture', 'Content-Type': 'application/json' },
    body: JSON.stringify({ merchant_id: 'merchant-a' }),
  }))
  assert.equal((await pause('buyer-a')).status, 404)
  assert.equal((await (await pause()).json()).enabled, 0)
  assert.equal((await (await pause()).json()).enabled, 0)
  await assert.rejects(createPayOrder(db, {
    ...sandboxQuote, orderId: 'new-quote', sandboxCheckout: true,
  }), /product_unavailable/)
  const checkoutContext = { ...sandboxQuote, verifiedEmail: 'buyer@example.test' }
  // An interrupted attempt may already have persisted a checkout session but no intent.
  sql.exec("INSERT INTO store_sandbox_checkout_sessions(tenant_id,order_id,buyer_email) VALUES ('tenant-a','sandbox-quote','buyer@example.test')")
  await assert.rejects(startSandboxCheckout(db, {
    checkout() { assert.fail('must not start Pay on a paused catalog item') },
  }, checkoutContext), /checkout_unavailable/)
  sql.exec("UPDATE store_pay_catalog_observations SET enabled = 0 WHERE product_id = 'product-d'")
  assert.equal((await publish()).status, 404)
  assert.equal(await readiness(),'pay_product_unavailable')
  sql.exec("UPDATE store_pay_catalog_observations SET enabled = 1 WHERE product_id = 'product-d'")
  assert.equal((await publish()).status, 200)
  const status = await startSandboxCheckout(db, {
    async checkout() { return { intent_id: 'intent-resumed' } },
    async paymentStatus() {
      return { payment: { id: 'intent-resumed', amount_minor: 1200, currency: 'NGN', status: 'pending' } }
    },
  }, checkoutContext)
  assert.equal(status.status, 'pending')
  const auditRows = sql.prepare('SELECT action, actor_subject FROM store_sandbox_catalog_audit ORDER BY event_id').all()
  assert.deepEqual(auditRows.map(row => row.action), ['published', 'paused', 'restored'])
  assert.ok(auditRows.every(row => row.actor_subject === 'reviewer-a'))



  assert.equal(sql.prepare("SELECT COUNT(*) AS count FROM store_catalog WHERE sku = 'draft'").get().count, 1)
})

function stockFixture(t) {
  const { db, sql } = fixture(t)
  sql.exec(`
    INSERT INTO store_merchant_owners VALUES
      ('tenant-a','m1','owner-a',1),('tenant-a','m2','owner-b',1),('tenant-b','m1','owner-b',1);
    INSERT INTO store_catalog_drafts(tenant_id,merchant_id,sku,country_code,title,amount_minor,currency) VALUES
      ('tenant-a','m1','guide','NG','Guide NG',1000,'NGN'),
      ('tenant-a','m1','guide','GH','Guide GH',1000,'GHS'),
      ('tenant-a','m2','guide','NG','Other Merchant Guide',1000,'NGN'),
      ('tenant-b','m1','guide','NG','Other Tenant Guide',1000,'NGN');
  `)
  const auth = new Map([
    ['a', { tenantId: 'tenant-a', buyerSubject: 'owner-a' }],
    ['b', { tenantId: 'tenant-b', buyerSubject: 'owner-b' }],
    ['same-tenant-other', { tenantId: 'tenant-a', buyerSubject: 'owner-b' }],
    ['non-owner', { tenantId: 'tenant-a', buyerSubject: 'unassigned' }],
  ])
  const run = createPurchaseHandler({ db, authenticate: async (token) => auth.get(token) ?? null })
  const call = (token, path, body) => run(new Request('https://store.example/v1/store/merchants/' + path, {
    method: body === undefined ? 'GET' : 'PUT',
    headers: { ...(token ? { Authorization: 'Bearer ' + token } : {}), 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  }))
  const count = (token, expected_revision, units, country_code = 'NG', path = 'm1/inventory/guide') =>
    call(token, path, { country_code, expected_revision, units, changed_by: 'ignored', tenant_id: 'ignored' })
  const list = async (token, country = 'NG', merchant = 'm1') =>
    (await call(token, merchant + '/drafts?country=' + country)).json()
  return { db, sql, call, count, list }
}

test('merchant stock distinguishes untracked and zero and retains a server-attributed history', async t => {
  const { sql, count, list } = stockFixture(t)
  assert.deepEqual((await list('a')).items.map(({stock_units, stock_revision}) => [stock_units, stock_revision]), [[null,0]])
  const first = await count('a', 0, 8)
  assert.equal(first.status, 200)
  assert.deepEqual(await first.json(), { sku: 'guide', country_code: 'NG', stock_revision: 1, stock_units: 8 })
  assert.equal((await count('a', 1, 0)).status, 200)
  assert.equal((await list('a')).items[0].stock_units, 0)
  assert.equal((await count('a', 2, null)).status, 200)
  assert.equal((await list('a')).items[0].stock_units, null)
  assert.deepEqual(sql.prepare('SELECT revision,units,changed_by FROM store_inventory_counts ORDER BY revision')
    .all().map(x => [x.revision,x.units,x.changed_by]), [[1,8,'owner-a'],[2,0,'owner-a'],[3,null,'owner-a']])
  assert.equal(sql.prepare('SELECT COUNT(*) AS count FROM central_pay_orders').get().count, 0)
})

test('merchant stock cannot cross country, merchant, tenant or ownership boundaries', async t => {
  const { sql, count, list } = stockFixture(t)
  assert.equal((await count(null, 0, 15)).status, 401)
  assert.equal((await count('same-tenant-other', 0, 15)).status, 404)
  assert.equal((await count('non-owner', 0, 15)).status, 404)
  assert.equal((await count('a', 0, 15, 'NG', 'm2/inventory/guide')).status, 404)
  assert.equal((await count('a', 0, 7)).status, 200)
  assert.equal((await count('b', 0, 17)).status, 200)
  assert.equal((await count('a', 0, 27, 'GH')).status, 200)
  assert.equal((await list('a')).items[0].stock_units, 7)
  assert.equal((await list('b')).items[0].stock_units, 17)
  assert.equal((await list('a','GH')).items[0].stock_units, 27)
  assert.equal((await list('same-tenant-other','NG','m2')).items[0].stock_units, null)
  sql.exec("UPDATE store_merchant_owners SET active=0 WHERE tenant_id='tenant-a' AND merchant_id='m1'")
  assert.equal((await count('a', 1, 10)).status, 404)
  assert.deepEqual((await list('a')).items, [])
})

test('inventory rejects stale, malformed and missing-SKU writes without duplicating history', async t => {
  const { sql, count, list } = stockFixture(t)
  for (const units of [-1, 0.5, 1_000_001, '4', undefined]) assert.equal((await count('a', 0, units)).status, 400)
  assert.equal((await count('a', -1, 4)).status, 400)
  assert.equal((await count('a', 0, 4, 'ng')).status, 400)
  assert.equal((await count('a', 0, 4, 'NG', 'm1/inventory/missing')).status, 404)
  const replies = await Promise.all([count('a', 0, 2), count('a', 0, 3)])
  assert.deepEqual(replies.map(r => r.status).sort(), [200,404])
  assert.equal((await list('a')).items[0].stock_revision, 1)
  assert.equal(sql.prepare('SELECT COUNT(*) AS count FROM store_inventory_counts').get().count, 1)
})

test('receipt route reads a fresh Pay result for the buyer only and never opens storage', async t => {
  const { db, sql, verify } = await downloadFixture(t)
  await verify()
  await grantPurchaseEntitlement(db, request)
  let lookups = 0
  let payment = succeededPayment
  let receipt = {
    receipt_id: 'receipt-1', amount_minor: 2500, currency: 'NGN',
    occurred_at: '2026-12-15T12:00:00Z', external_reference: 'fixture-ref',
    merchant_name: 'DomisLink', internal_provider_payload: 'do-not-disclose',
  }
  const handle = createPurchaseHandler({
    db,
    authenticate: async token => ({
      buyer: request,
      otherBuyer: { ...request, buyerSubject: 'buyer-b' },
      otherTenant: { ...request, tenantId: 'tenant-b' },
    })[token],
    pay: { async paymentStatus(id) {
      assert.equal(id, succeededPayment.id)
      lookups++
      return { payment, receipt }
    } },
    files: { get() { assert.fail('receipt must not read private files') } },
  })
  const get = token => handle(new Request('https://store.example/v1/store/orders/order-1/receipt', {
    headers: token ? { Authorization: 'Bearer ' + token } : {},
  }))
  assert.equal((await get()).status, 401)
  assert.equal((await get('otherBuyer')).status, 404)
  assert.equal((await get('otherTenant')).status, 404)
  assert.equal(lookups, 0)

  const result = await get('buyer')
  assert.equal(result.status, 200)
  assert.equal(result.headers.get('Cache-Control'), 'private, no-store')
  const { internal_provider_payload: _private, ...publicReceipt } = receipt
  assert.deepEqual(await result.json(), { order_id: request.orderId, ...publicReceipt })

  receipt = { ...receipt, amount_minor: 2538 }
  assert.equal((await get('buyer')).status, 404)
  payment = { ...payment, status: 'refunded' }
  assert.equal((await get('buyer')).status, 404)
  assert.ok(sql.prepare('SELECT revoked_at FROM store_purchase_entitlements').get().revoked_at)
  assert.equal((await get('buyer')).status, 404)
  assert.equal(lookups, 3)
})

test('session endpoint confirms active Store membership without exposing identity, Pay or R2', async t => {
  const { db, sql } = fixture(t)
  sql.exec("INSERT INTO store_buyer_memberships VALUES ('tenant-a', 'buyer-a', 1)")
  const worker = createStoreWorker(async (url, options) => {
    assert.equal(url, 'https://sso.domislink.com/oauth/userinfo')
    const token = options.headers.Authorization
    if (token === 'Bearer expired') return new Response(null, {status:401})
    if (token === 'Bearer unavailable') return new Response(null, {status:503})
    return Response.json({sub:'buyer-a',aud:token==='Bearer foreign'?'foreign-client':'store-client',email:'example@example.com',email_verified:true})
  })
  const env = {STORE_DB:db, STORE_TENANT_ID:'tenant-a', STORE_OIDC_CLIENT_ID:'store-client', STORE_CHECKOUT_MODE:'disabled'}
  const call = (token, method='GET', query='') => worker.fetch(new Request('https://store.example/v1/store/session'+query,{
    method, headers: token ? {Authorization:'Bearer '+token} : {},
  }),env)
  const response = await call('valid')
  assert.deepEqual(await response.json(),{authenticated:true,sandbox_checkout:false})
  assert.equal(response.headers.get('Cache-Control'),'private, no-store')
  assert.equal((await call(null)).status,401)
  assert.equal((await call('expired')).status,401)
  assert.equal((await call('foreign')).status,401)
  assert.equal((await call('unavailable')).status,503)
  assert.equal((await call('valid','POST')).status,405)
  assert.equal((await call('valid','GET','?tenant=tenant-b')).status,400)
  sql.exec("UPDATE store_buyer_memberships SET active = 0")
  assert.equal((await call('valid')).status,401)
})

test('merchant application is own-account only and review atomically gives one merchant grant', async t => {
  const {db,sql}=fixture(t)
  sql.exec("INSERT INTO store_buyer_memberships VALUES ('tenant-a','buyer-a',1),('tenant-a','reviewer',1),('tenant-b','reviewer',1),('tenant-a','other',1)")
  sql.exec("INSERT INTO store_catalog_reviewers VALUES ('tenant-a','reviewer',1),('tenant-a','buyer-a',1),('tenant-b','reviewer',1)")
  const identities={buyer:{tenantId:'tenant-a',buyerSubject:'buyer-a'}, reviewer:{tenantId:'tenant-a',buyerSubject:'reviewer'}, foreign:{tenantId:'tenant-b',buyerSubject:'reviewer'}, other:{tenantId:'tenant-a',buyerSubject:'other'}}
  const handle=createPurchaseHandler({db,authenticate:async token=>identities[token]})
  const call=(actor,path,method='GET',body)=>handle(new Request('https://store.example/v1/store/'+path,{method,headers:{Authorization:'Bearer '+actor,'Content-Type':'application/json'},...(body?{body:JSON.stringify(body)}:{})}))
  const input={display_name:'Example shop',country_code:'NG'}
  const created=await call('buyer','merchant-applications','POST',input)
  assert.equal(created.status,200)
  const app=await created.json()
  assert.equal(app.status,'pending')
  assert.equal(app.applicant_subject,undefined)
  assert.equal((await (await call('buyer','merchant-applications','POST',input)).json()).application_id,app.application_id)
  assert.equal((await call('buyer','merchant-applications','POST',{...input,display_name:'Other'})).status,409)
  assert.equal((await call('buyer','merchant-applications','POST',{...input,merchant_id:'chosen'})).status,400)
  assert.deepEqual((await (await call('other','merchant-applications')).json()).items,[])
  assert.deepEqual((await (await call('buyer','merchant-application-reviews')).json()).items,[])
  assert.deepEqual((await (await call('foreign','merchant-application-reviews')).json()).items,[])
  const review='merchant-application-reviews/'+app.application_id
  for(const actor of ['buyer','other','foreign']) assert.equal((await call(actor,review,'PUT',{decision:'approved'})).status,404)
  assert.equal(sql.prepare('SELECT COUNT(*) AS n FROM store_merchant_owners').get().n,0)
  assert.equal((await (await call('reviewer','merchant-application-reviews')).json()).items.length,1)
  assert.equal((await call('reviewer',review,'PUT',{decision:'approved'})).status,200)
  assert.equal((await call('reviewer',review,'PUT',{decision:'approved'})).status,200)
  assert.equal((await call('reviewer',review,'PUT',{decision:'rejected'})).status,404)
  assert.equal(sql.prepare('SELECT COUNT(*) AS n FROM store_merchant_owners').get().n,1)
  assert.deepEqual((await (await call('buyer','merchant-access')).json()).merchants,[app.application_id])
  assert.equal((await call('buyer','merchants/'+app.application_id+'/drafts','PUT',{sku:'guide',country_code:'NG',title:'Guide',amount_minor:10000,currency:'NGN'})).status,200)
  assert.equal((await call('other','merchants/'+app.application_id+'/drafts','PUT',{sku:'guide',country_code:'NG',title:'Guide',amount_minor:1,currency:'NGN'})).status,404)
})

test('rejected merchant application can be resubmitted and inactive membership cannot be approved', async t => {
  const {db,sql}=fixture(t)
  sql.exec("INSERT INTO store_buyer_memberships VALUES ('tenant-a','buyer-a',1),('tenant-a','reviewer',1)")
  sql.exec("INSERT INTO store_catalog_reviewers VALUES ('tenant-a','reviewer',1)")
  const {submitMerchantApplication,decideMerchantApplication}=await import('./merchant-onboarding.mjs')
  const buyer={tenantId:'tenant-a',buyerSubject:'buyer-a'}, reviewer={tenantId:'tenant-a',buyerSubject:'reviewer'}
  const input={display_name:'Shop',country_code:'NG'}
  const first=await submitMerchantApplication(db,buyer,input)
  assert.equal((await decideMerchantApplication(db,reviewer,first.application_id,{decision:'rejected'})).status,'rejected')
  const retry=await submitMerchantApplication(db,buyer,input)
  assert.notEqual(first.application_id,retry.application_id)
  sql.exec("UPDATE store_buyer_memberships SET active=0 WHERE buyer_subject='buyer-a'")
  assert.equal(await decideMerchantApplication(db,reviewer,retry.application_id,{decision:'approved'}),null)
  assert.equal(sql.prepare("SELECT COUNT(*) AS n FROM store_merchant_owners").get().n,0)
})

test('merchant grant collision rolls back application approval completely', async t => {
  const {db,sql}=fixture(t)
  sql.exec("INSERT INTO store_buyer_memberships VALUES ('tenant-a','buyer-a',1),('tenant-a','reviewer',1)")
  sql.exec("INSERT INTO store_catalog_reviewers VALUES ('tenant-a','reviewer',1)")
  const {submitMerchantApplication,decideMerchantApplication}=await import('./merchant-onboarding.mjs')
  const buyer={tenantId:'tenant-a',buyerSubject:'buyer-a'}, reviewer={tenantId:'tenant-a',buyerSubject:'reviewer'}
  const app=await submitMerchantApplication(db,buyer,{display_name:'Shop',country_code:'NG'})
  sql.prepare('INSERT INTO store_merchant_owners VALUES (?,?,?,1)').run('tenant-a',app.application_id,'existing-owner')
  await assert.rejects(decideMerchantApplication(db,reviewer,app.application_id,{decision:'approved'}),/merchant_id_collision/)
  assert.equal(sql.prepare('SELECT status FROM store_merchant_applications').get().status,'pending')
  assert.equal(sql.prepare('SELECT COUNT(*) AS n FROM store_merchant_owners').get().n,1)
})

test('merchant lifecycle is reviewer-only, atomic, audited and does not republish on reactivation', async t => {
  const {db,sql}=fixture(t)
  sql.exec("INSERT INTO store_buyer_memberships VALUES ('tenant-a','buyer-a',1),('tenant-a','reviewer',1); INSERT INTO store_catalog_reviewers VALUES ('tenant-a','reviewer',1),('tenant-a','buyer-a',1),('tenant-b','reviewer',1)")
  const identities={buyer:request, reviewer:{tenantId:'tenant-a',buyerSubject:'reviewer'}, foreign:{tenantId:'tenant-b',buyerSubject:'reviewer'}}
  const handle=createPurchaseHandler({db,sandboxCheckout:true,authenticate:async token=>identities[token]})
  const call=(actor,path,method='GET',body)=>handle(new Request('https://store.example/v1/store/'+path,{method,headers:{Authorization:'Bearer '+actor,'Content-Type':'application/json'},...(body?{body:JSON.stringify(body)}:{})}))
  const app=await (await call('buyer','merchant-applications','POST',{display_name:'Shop',country_code:'NG'})).json()
  const id=app.application_id
  assert.equal((await call('reviewer','merchant-application-reviews/'+id,'PUT',{decision:'approved'})).status,200)
  const sid=crypto.randomUUID()
  sql.prepare("INSERT INTO store_catalog_submissions(tenant_id,merchant_id,submission_id,sku,country_code,title,amount_minor,currency,decision) VALUES('tenant-a',?,?,'guide','NG','Guide',1200,'NGN','approved')").run(id,sid)
  sql.prepare("INSERT INTO store_pay_catalog_observations VALUES ('tenant-a',?,'product-guide','NG',1200,'NGN',1,CURRENT_TIMESTAMP)").run(id)
  assert.equal((await call('reviewer','catalog-reviews/'+sid+'/pay-match','PUT',{merchant_id:id,product_id:'product-guide'})).status,200)
  assert.equal((await call('reviewer','catalog-reviews/'+sid+'/sandbox-publish','PUT',{merchant_id:id})).status,200)
  const path='merchant-management/'+id
  const pause={active:0,expected_revision:0}
  for(const actor of ['buyer','foreign']) assert.equal((await call(actor,path,'PUT',pause)).status,404)
  assert.equal((await call('reviewer',path,'PUT',{...pause,actor_subject:'fake'})).status,400)
  assert.equal((await call('reviewer',path,'PUT',pause)).status,200)
  assert.equal((await call('reviewer',path,'PUT',pause)).status,404)
  assert.deepEqual((await (await call('buyer','merchant-access')).json()).merchants,[])
  assert.equal((await call('reviewer','catalog-reviews/'+sid+'/sandbox-publish','PUT',{merchant_id:id})).status,404)
  assert.equal(sql.prepare("SELECT enabled FROM store_catalog WHERE sku='guide'").get().enabled,0)
  assert.equal((await call('reviewer',path,'PUT',{active:1,expected_revision:0})).status,404)
  assert.equal((await call('reviewer',path,'PUT',{active:1,expected_revision:1})).status,200)
  assert.deepEqual((await (await call('buyer','merchant-access')).json()).merchants,[id])
  assert.equal(sql.prepare("SELECT enabled FROM store_catalog WHERE sku='guide'").get().enabled,0)
  assert.deepEqual(sql.prepare('SELECT active FROM store_merchant_access_history ORDER BY revision').all().map(x=>x.active),[0,1])
  assert.deepEqual(sql.prepare('SELECT action FROM store_sandbox_catalog_audit ORDER BY event_id').all().map(x=>x.action),['published','paused'])
})

test('catalog search is tenant/region scoped, literal and excludes disabled products', async t => {
  const {db,sql}=fixture(t)
  sql.exec("UPDATE store_catalog SET title='Flight guide' WHERE sku='demo' AND tenant_id='tenant-a'")
  const handle=createPurchaseHandler({db,authenticate:async()=>request})
  const call=q=>handle(new Request('https://store.example/v1/store/catalog?country=NG&'+q,{headers:{Authorization:'Bearer fixture'}}))
  const response=await call('q=FLIGHT')
  assert.equal(response.status,200)
  assert.deepEqual((await response.json()).items.map(x=>x.sku),['demo'])
  for(const q of ['q=%25','q=disabled','q=%27%20OR%201%3D1']) assert.deepEqual((await (await call(q)).json()).items,[])
  assert.equal((await call('q=a&q=b')).status,400)
  assert.equal((await call('q='+'a'.repeat(101))).status,400)
})

test('delivery status discloses no storage information and gets revoked on refund', async t => {
  const {db,sql,verify}=await downloadFixture(t)
  const handle=createPurchaseHandler({db,authenticate:async token=>token==='buyer'?request:{...request,buyerSubject:'other'}})
  const call=(token='buyer')=>handle(new Request('https://store.example/v1/store/orders/order-1/delivery',{headers:{Authorization:'Bearer '+token}}))
  assert.equal((await call('other')).status,404)
  assert.equal((await (await call()).json()).delivery_status,'payment_unverified')
  await verify()
  assert.equal((await (await call()).json()).delivery_status,'claim_required')
  sql.exec("DELETE FROM store_download_assets")
  assert.equal((await (await call()).json()).delivery_status,'file_pending')
  sql.exec("INSERT INTO store_download_assets VALUES('tenant-a','pay-product-a','private/v1','etag-v1','guide.pdf')")
  await grantPurchaseEntitlement(db,request)
  assert.deepEqual(await (await call()).json(),{order_id:'order-1',delivery_status:'granted'})
  const response=await servePurchaseDownload(db,{async get(){
    sql.exec("UPDATE store_verified_purchases SET refunded_at=CURRENT_TIMESTAMP")
    return {etag:'etag-v1',body:new Response('guide').body}
  }},request)
  assert.equal(response.status,404)
  assert.equal((await (await call()).json()).delivery_status,'revoked')
  await assert.rejects(grantPurchaseEntitlement(db,request),/download_unavailable/)
})

test('merchant dashboard reports only owned new sandbox orders by currency and region', async t => {
  const {db,sql}=fixture(t)
  sql.exec(`INSERT INTO store_merchant_owners VALUES ('tenant-a','merchant-a','owner-a',1),('tenant-a','merchant-b','owner-b',1),('tenant-b','merchant-a','owner-b',1);
    INSERT INTO store_catalog_drafts(tenant_id,merchant_id,sku,country_code,title,amount_minor,currency) VALUES ('tenant-a','merchant-a','guide','NG','Guide',1200,'NGN');
    INSERT INTO store_catalog(tenant_id,sku,product_id,country_code,amount_minor,currency,enabled,sandbox_submission_id,sandbox_merchant_id,title)
      VALUES ('tenant-a','guide','pay-product-guide','NG',1200,'NGN',1,'sub-a','merchant-a','Guide'),
      ('tenant-a','other-guide','pay-product-other','NG',500,'USD',1,'sub-b','merchant-b','Other guide')`)
  for(const [orderId,sku,buyerSubject] of [['sale-a','guide','buyer-a'],['sale-refund','guide','buyer-b'],['other-sale','other-guide','buyer-a']]){
    const identity={...request,orderId,sku,buyerSubject,sandboxCheckout:true}
    const quote=await createPayOrder(db,identity)
    sql.prepare('UPDATE central_pay_orders SET central_intent_id=? WHERE order_id=?').run('intent-'+orderId,orderId)
    await recordVerifiedPurchase(db,{async paymentStatus(){return {payment:{id:'intent-'+orderId,status:'succeeded',amount_minor:quote.amount_minor,currency:quote.currency}}}},identity)
  }
  sql.exec("UPDATE store_verified_purchases SET refunded_at=CURRENT_TIMESTAMP WHERE order_id='sale-refund'")
  await createPayOrder(db,{...request,orderId:'cancelled-guide',sku:'guide',sandboxCheckout:true})
  const cancel=createPurchaseHandler({db,authenticate:async()=>request})
  assert.equal((await cancel(new Request('https://store.example/v1/store/orders/cancelled-guide/cancel',{method:'POST',headers:{Authorization:'Bearer fixture'}}))).status,200)
  const identities={owner:{tenantId:'tenant-a',buyerSubject:'owner-a'},other:{tenantId:'tenant-a',buyerSubject:'owner-b'},foreign:{tenantId:'tenant-b',buyerSubject:'owner-b'}}
  const handler=createPurchaseHandler({db,authenticate:async token=>identities[token]})
  const call=(token,country='NG')=>handler(new Request('https://store.example/v1/store/merchants/merchant-a/dashboard?country='+country,{headers:{Authorization:'Bearer '+token}}))
  assert.equal((await call('other')).status,404)
  const result=await (await call('owner')).json()
  assert.equal(result.drafts,1)
  assert.equal(result.sandbox_listings,1)
  assert.deepEqual(result.sales,[{currency:'NGN',orders:2,verified:1,refunded:1,verified_minor:'1200',refunded_minor:'1200'}])
  const fulfillment=await handler(new Request('https://store.example/v1/store/merchants/merchant-a/fulfillment?country=NG',{headers:{Authorization:'Bearer owner'}}))
  assert.deepEqual((await fulfillment.json()).items.map(row=>row.order_id),['sale-a','sale-refund'])
  assert.deepEqual((await (await call('foreign')).json()).sales,[])
  assert.deepEqual((await (await call('owner','US')).json()).sales,[])
  sql.exec("UPDATE store_catalog SET sandbox_merchant_id='merchant-b' WHERE sku='guide'")
  assert.deepEqual((await (await call('owner')).json()).sales,result.sales)
  sql.exec("UPDATE store_merchant_owners SET active=0 WHERE buyer_subject='owner-a'")
  assert.equal((await call('owner')).status,404)
})

test('private sandbox upload requires ownership and review, and only the exact merchant order gets that file', async t=>{
  const {db,sql}=fixture(t)
  const sid=crypto.randomUUID()
  sql.exec("INSERT INTO store_merchant_owners VALUES ('tenant-a','merchant-a','owner-a',1),('tenant-a','merchant-b','owner-b',1); INSERT INTO store_catalog_reviewers VALUES ('tenant-a','reviewer',1),('tenant-a','owner-a',1),('tenant-b','reviewer',1)")
  sql.prepare("INSERT INTO store_catalog_submissions(tenant_id,merchant_id,submission_id,sku,country_code,title,amount_minor,currency,decision) VALUES('tenant-a','merchant-a',?,'guide','NG','Guide',1200,'NGN','approved')").run(sid)
  sql.prepare("INSERT INTO store_catalog(tenant_id,sku,product_id,country_code,amount_minor,currency,enabled,sandbox_submission_id,sandbox_merchant_id) VALUES('tenant-a','guide','pay-product-guide','NG',1200,'NGN',1,?,'merchant-a')").run(sid)
  // A legacy product-wide asset cannot satisfy a new attributed merchant order.
  sql.exec("INSERT INTO store_download_assets VALUES('tenant-a','pay-product-guide','legacy/object','legacy-etag','legacy.pdf')")
  const objects=new Map()
  const files={async put(key,bytes){assert.match(key,/^merchant-sandbox\//); objects.set(key,bytes);return {etag:'new-etag'}},
    async get(key){return objects.has(key)?{etag:'new-etag',body:new Response(objects.get(key)).body}:null},
    async head(key){return objects.has(key)?{etag:'new-etag',size:objects.get(key).byteLength}:null},
    async delete(key){objects.delete(key)}}
  const identities={owner:{tenantId:'tenant-a',buyerSubject:'owner-a'},other:{tenantId:'tenant-a',buyerSubject:'owner-b'},reviewer:{tenantId:'tenant-a',buyerSubject:'reviewer'},foreign:{tenantId:'tenant-b',buyerSubject:'reviewer'},buyer:request}
  const handler=createPurchaseHandler({db,files,sandboxCheckout:true,merchantAssets:true,authenticate:async token=>identities[token],pay:{async paymentStatus(id){return {payment:{id,status:'succeeded',amount_minor:1200,currency:'NGN'}}}}})
  const uploadPath='merchants/merchant-a/assets/'+sid
  const reviewPath='merchant-asset-reviews/merchant-a/'+sid
  const call=(token,path,method='GET',body,extra={})=>handler(new Request('https://store.example/v1/store/'+path,{method,headers:{Authorization:'Bearer '+token,...extra},...(body===undefined?{}:{body})}))
  const headers={'Content-Type':'application/octet-stream','X-Store-Filename':'guide.pdf'}
  const statusPath=uploadPath+'?country=NG'
  assert.deepEqual(await (await call('owner',statusPath)).json(),{latest:null})
  for(const actor of ['other','foreign','reviewer','buyer'])assert.equal((await call(actor,statusPath)).status,404)
  assert.equal((await call('owner',uploadPath+'?country=US')).status,404)
  assert.equal((await call('owner',statusPath+'&after=x')).status,400)
  assert.equal((await call('other',uploadPath,'PUT','bad',headers)).status,404)
  assert.equal((await call('owner',uploadPath,'PUT','bad',{...headers,'X-Store-Filename':'../bad'})).status,400)
  assert.equal((await call('owner',uploadPath,'PUT',new Uint8Array(5242881),headers)).status,413)
  assert.equal(objects.size,0)
  const zipBytes=new Uint8Array([80,75,3,4,5,6])
  const digest=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',zipBytes)),x=>x.toString(16).padStart(2,'0')).join('')
  const manifestHeaders={...headers,'X-Store-Filename':'guide.zip','X-Store-Asset-SKU':'guide','X-Store-Asset-SHA256':digest,'X-Store-Asset-Bytes':String(zipBytes.length)}
  assert.equal((await call('owner',uploadPath,'PUT',zipBytes,{...manifestHeaders,'X-Store-Asset-SKU':'wrong'})).status,404)
  assert.equal((await call('owner',uploadPath,'PUT',zipBytes,{...manifestHeaders,'X-Store-Asset-SHA256':'0'.repeat(64)})).status,400)
  assert.equal((await call('owner',uploadPath,'PUT',zipBytes,{...manifestHeaders,'X-Store-Asset-Bytes':'2'})).status,400)
  assert.equal((await call('owner',uploadPath,'PUT',zipBytes,{...headers,'X-Store-Asset-SKU':'guide'})).status,400)
  assert.equal(objects.size,0)
  const attempts=await Promise.all([
    call('owner',uploadPath,'PUT','guide content',headers),
    call('owner',uploadPath,'PUT','guide content',headers),
  ])
  assert.deepEqual(attempts.map(response=>response.status).sort(),[200,404])
  const uploaded=attempts.find(response=>response.status===200)
  assert.deepEqual(Object.keys(await uploaded.json()).sort(),['decision','filename','reviewed_at','revision','size_bytes','submission_id','uploaded_at'])
  assert.equal((await call('owner',uploadPath,'PUT','replacement',headers)).status,404)
  assert.equal(objects.size,1)
  assert.deepEqual(await (await call('owner',statusPath)).json(),{latest:{revision:1,filename:'guide.pdf',size_bytes:13,decision:'pending'}})
  const sale={...request,sku:'guide',sandboxCheckout:true}
  await createPayOrder(db,sale)
  sql.exec("UPDATE central_pay_orders SET central_intent_id='intent-guide'")
  await recordVerifiedPurchase(db,{async paymentStatus(){return {payment:{id:'intent-guide',status:'succeeded',amount_minor:1200,currency:'NGN'}}}},sale)
  await assert.rejects(grantPurchaseEntitlement(db,sale),/download_unavailable/)
  assert.deepEqual(await (await call('buyer','orders/order-1/fulfill','POST')).json(),{order_id:'order-1',delivery_status:'file_pending'})
  assert.equal((await call('other','orders/order-1/fulfill','POST')).status,404)
  for(const actor of ['owner','foreign','other','buyer']){
    assert.equal((await call(actor,reviewPath)).status,404)
    assert.equal((await call(actor,reviewPath,'PUT')).status,404)
  }
  const inspected=await call('reviewer',reviewPath)
  assert.equal(inspected.status,200)
  assert.equal(await inspected.text(),'guide content')
  const key=[...objects.keys()][0], original=objects.get(key)
  objects.delete(key)
  assert.equal((await call('reviewer',reviewPath,'PUT')).status,404)
  objects.set(key,original)
  assert.equal((await call('reviewer',reviewPath,'PUT')).status,200)
  assert.equal((await call('reviewer',reviewPath,'PUT')).status,404)
  await assert.rejects(grantPurchaseEntitlement(db,{...sale,buyerSubject:'owner-a'}),/download_unavailable/)
  assert.equal((await (await call('buyer','orders/order-1/fulfill','POST')).json()).delivery_status,'granted')
  assert.equal(await (await servePurchaseDownload(db,files,sale)).text(),'guide content')
  const before={...sale,orderId:'before-revision'}
  await createPayOrder(db,before)
  assert.equal(sql.prepare("SELECT sandbox_asset_revision FROM central_pay_orders WHERE order_id='before-revision'").get().sandbox_asset_revision,1)
  const revisionHeaders=n=>({...headers,'X-Store-Expected-Revision':String(n)})
  const decisionHeaders={'Content-Type':'application/json'}
  assert.equal((await call('owner',uploadPath,'PUT',zipBytes,{...manifestHeaders,'X-Store-Expected-Revision':'1'})).status,200)
  assert.equal((await call('reviewer',reviewPath+'/2','PUT',JSON.stringify({decision:'rejected'}),decisionHeaders)).status,200)
  assert.equal((await call('owner',uploadPath,'PUT','stale',revisionHeaders(1))).status,404)
  assert.equal((await call('owner',uploadPath,'PUT','new approved content',revisionHeaders(2))).status,200)
  assert.equal((await call('reviewer',reviewPath+'/2','PUT',JSON.stringify({decision:'approved'}),decisionHeaders)).status,404)
  assert.equal((await call('reviewer',reviewPath+'/3','PUT',JSON.stringify({decision:'approved'}),decisionHeaders)).status,200)
  const after={...sale,orderId:'after-revision'}
  await createPayOrder(db,after)
  assert.equal(sql.prepare("SELECT sandbox_asset_revision FROM central_pay_orders WHERE order_id='after-revision'").get().sandbox_asset_revision,3)
  for(const identity of [before,after]){
    sql.prepare('UPDATE central_pay_orders SET central_intent_id=? WHERE order_id=?').run('intent-'+identity.orderId,identity.orderId)
    await recordVerifiedPurchase(db,{async paymentStatus(id){return{payment:{id,status:'succeeded',amount_minor:1200,currency:'NGN'}}}},identity)
    await grantPurchaseEntitlement(db,identity)
  }
  assert.equal(await (await servePurchaseDownload(db,files,before)).text(),'guide content')
  assert.equal(await (await servePurchaseDownload(db,files,after)).text(),'new approved content')
  assert.equal(await (await servePurchaseDownload(db,files,sale)).text(),'guide content')
  const queue=await (await call('owner','merchants/merchant-a/fulfillment?country=NG')).json()
  assert.equal(queue.items.length,3)
  assert.ok(queue.items.every(item=>item.delivery_status==='granted'&&!('buyer_subject' in item)&&!('object_key' in item)))
  assert.deepEqual((await (await call('other','merchants/merchant-a/fulfillment?country=NG')).json()).items,[])
  const disabled=createPurchaseHandler({db,files,sandboxCheckout:true,authenticate:async()=>identities.owner})
  assert.equal((await disabled(new Request('https://store.example/v1/store/'+uploadPath,{method:'PUT',headers:{Authorization:'Bearer fixture',...headers},body:'x'}))).status,404)
})

test('Registry status is reviewer-only and does not expose upstream details',async t=>{
  const {db,sql}=fixture(t)
  sql.exec("INSERT INTO store_catalog_reviewers VALUES('tenant-a','reviewer',1)")
  let checks=0
  const handler=createPurchaseHandler({db,authenticate:async token=>({tenantId:'tenant-a',buyerSubject:token}),registry:async()=>{checks++;return {registry:'record_matched'}}})
  const call=token=>handler(new Request('https://store.example/v1/store/ecosystem',{headers:{Authorization:'Bearer '+token}}))
  assert.equal((await call('buyer')).status,404)
  assert.equal(checks,0)
  const response=await call('reviewer')
  assert.equal(response.status,200)
  assert.equal(response.headers.get('cache-control'),'private, no-store')
  assert.deepEqual(await response.json(),{registry:'record_matched'})
  assert.equal(checks,1)
})

test('revision migration preserves original approved asset metadata and pending files',async t=>{
  const sql=new DatabaseSync(':memory:')
  t.after(()=>sql.close())
  for(const file of ['0001_central_pay_orders.sql','0020_private_merchant_assets.sql'])
    sql.exec(readFileSync(new URL('../migrations/'+file,import.meta.url),'utf8'))
  sql.exec(`INSERT INTO store_merchant_assets(tenant_id,merchant_id,submission_id,object_key,object_etag,filename,size_bytes,uploaded_by,reviewed_by,reviewed_at)
    VALUES ('a','m','s','private/original','etag','old.pdf',2,'owner','reviewer',CURRENT_TIMESTAMP),
    ('a','m','s2','private/pending','etag2','new.pdf',3,'owner',NULL,NULL)`)
  sql.exec(readFileSync(new URL('../migrations/0021_merchant_asset_revisions.sql',import.meta.url),'utf8'))
  const rows=sql.prepare('SELECT revision,decision,object_key FROM store_merchant_asset_revisions ORDER BY submission_id').all().map(row=>({...row}))
  assert.deepEqual(rows,[{revision:1,decision:'approved',object_key:'private/original'},{revision:1,decision:'pending',object_key:'private/pending'}])
  assert.equal(sql.prepare('SELECT COUNT(*) AS n FROM store_merchant_assets').get().n,2)
})

test('shared preference controller persists only active buyer preferences and never changes quote pricing',async t=>{
  const {db,sql}=fixture(t)
  sql.exec("INSERT INTO store_buyer_memberships VALUES ('tenant-a','buyer-a',1),('tenant-a','buyer-b',1),('tenant-b','buyer-a',1)")
  const identities={buyer:request,other:{...request,buyerSubject:'buyer-b'},foreign:{...request,tenantId:'tenant-b'}}
  const handle=createPurchaseHandler({db,authenticate:async token=>identities[token]})
  const call=(actor,path='preferences',method='GET',body)=>handle(new Request('https://store.example/v1/store/'+path,{
    method,headers:{Authorization:'Bearer '+actor,'Content-Type':'application/json'},...(body?{body:JSON.stringify(body)}:{})}))
  const update=await call('buyer','preferences','PUT',{locale:'fr',currency:'USD'})
  assert.equal(update.status,200)
  const {selection,options}=await update.json()
  assert.equal(selection.locale,'en')
  assert.equal(selection.preferredLocale,'fr')
  assert.equal(selection.localeStatus,'saved-preference-fallback')
  assert.equal(selection.currency,'USD')
  assert.ok(options.locales.includes('sw'))
  assert.deepEqual((await (await call('buyer')).json()).selection,selection)
  for(const actor of ['other','foreign']) assert.equal((await (await call(actor)).json()).selection.currency,'NGN')
  assert.equal((await call('buyer','preferences','PUT',{tenant_id:'tenant-b'})).status,400)
  assert.equal((await call('buyer','preferences','PUT',{locale:'fake-unknown'})).status,400)
  assert.equal((await call('buyer','preferences','PUT',{currency:'NOT-A-CURRENCY'})).status,400)
  assert.deepEqual((await (await call('buyer','catalog?country=NG&currency=USD')).json()).items,[])
  assert.equal((await (await call('buyer','catalog?country=NG&currency=NGN')).json()).items[0].amount_minor,2500)
  assert.equal((await call('buyer','catalog?country=NG&currency=USD&currency=NGN')).status,400)
  const quote=await createPayOrder(db,request)
  assert.equal(quote.currency,'NGN')
  assert.equal(quote.amount_minor,2500)
  assert.equal((await (await call('buyer','preferences','PUT',{locale:null,currency:null})).json()).selection.currencySource,'app-default')
  sql.exec("UPDATE store_buyer_memberships SET active=0 WHERE tenant_id='tenant-a' AND buyer_subject='buyer-a'")
  assert.equal((await call('buyer','preferences','PUT',{locale:'en'})).status,404)
})

test('saved products are scoped to buyer, tenant and market and read current availability',async t=>{
 const {db,sql}=fixture(t)
 sql.exec("INSERT INTO store_buyer_memberships VALUES ('tenant-a','buyer-a',1),('tenant-a','buyer-b',1),('tenant-b','buyer-a',1)")
 const identities={buyer:request,other:{...request,buyerSubject:'buyer-b'},foreign:{...request,tenantId:'tenant-b'}}
 const handle=createPurchaseHandler({db,authenticate:async token=>identities[token]})
 const call=(actor,path,method='GET')=>handle(new Request('https://store.example/v1/store/saved-products'+path,{method,headers:{Authorization:'Bearer '+actor}}))
 assert.equal((await call('buyer','/demo?country=NG','PUT')).status,204)
 assert.equal((await call('buyer','/demo?country=NG','PUT')).status,204)
 assert.equal((await call('buyer','/disabled?country=NG','PUT')).status,404)
 assert.equal((await call('buyer','/demo?country=US','PUT')).status,404)
 const page=await (await call('buyer','?country=NG')).json()
 assert.equal(page.items[0].amount_minor,2500)
 assert.equal(page.items[0].available,1)
 for(const actor of ['other','foreign']) assert.deepEqual((await (await call(actor,'?country=NG')).json()).items,[])
 assert.equal((await call('other','/demo?country=NG','DELETE')).status,204)
 assert.equal((await (await call('buyer','?country=NG')).json()).items.length,1)
 sql.exec("UPDATE store_catalog SET amount_minor=3000 WHERE tenant_id='tenant-a' AND sku='demo'")
 assert.equal((await (await call('buyer','?country=NG')).json()).items[0].amount_minor,3000)
 sql.exec("UPDATE store_catalog SET enabled=0 WHERE tenant_id='tenant-a' AND sku='demo'")
 const unavailable=(await (await call('buyer','?country=NG')).json()).items[0]
 assert.equal(unavailable.available,0)
 assert.equal(unavailable.amount_minor,null)
 assert.equal(unavailable.title,null)
 assert.equal((await call('buyer','/demo?country=NG','DELETE')).status,204)
 assert.deepEqual((await (await call('buyer','?country=NG')).json()).items,[])
})
test('communications preflight is reviewer restricted',async t=>{
 const {db,sql}=fixture(t)
 sql.exec("INSERT INTO store_catalog_reviewers VALUES('tenant-a','reviewer',1)")
 let calls=0
 const handler=createPurchaseHandler({db,authenticate:async token=>({tenantId:'tenant-a',buyerSubject:token}),
  communications:async()=>{calls++;return {communications:'preflight_verified',total:4,eligible:1,unsubscribed:2}}})
 const call=token=>handler(new Request('https://store.example/v1/store/communications-preflight',{headers:{Authorization:'Bearer '+token}}))
 assert.equal((await call('buyer')).status,404)
 assert.equal(calls,0)
 assert.equal((await call('reviewer')).status,200)
 assert.equal(calls,1)
})

test('catalog metadata is validated, frozen at submission, independently reviewed and published only in sandbox',async t=>{
 const {db,sql}=fixture(t)
 sql.exec("INSERT INTO store_merchant_owners VALUES('tenant-a','merchant-a','buyer-a',1); INSERT INTO store_catalog_reviewers VALUES('tenant-a','reviewer',1); INSERT INTO store_buyer_memberships VALUES('tenant-a','buyer-a',1)")
 const handler=createPurchaseHandler({db,sandboxCheckout:true,authenticate:async token=>({tenantId: token==='foreign'?'tenant-b':'tenant-a',buyerSubject:token})})
 const call=(actor,path,method='GET',body)=>handler(new Request('https://store.example/v1/store/'+path,{method,headers:{Authorization:'Bearer '+actor,'Content-Type':'application/json'},body:body?JSON.stringify(body):undefined}))
 const draft={sku:'course',country_code:'NG',title:'Aviation course',amount_minor:4200,currency:'NGN',category:'education',description:'Instrument navigation training'}
 const base='merchants/merchant-a/'
 for(const bad of [{category:'fictional'},{description:'x'.repeat(401)},{description:42},{description:'bad\u0000text'}]){
  assert.equal((await call('buyer-a',base+'drafts','PUT',{...draft,...bad})).status,400)
 }
 assert.equal((await call('foreign',base+'drafts','PUT',draft)).status,404)
 assert.deepEqual(await (await call('buyer-a',base+'drafts','PUT',draft)).json(),draft)
 const submitted=await (await call('buyer-a',base+'submissions','POST',{sku:draft.sku,country_code:'NG'})).json()
 assert.equal(submitted.description,draft.description)
 assert.equal(submitted.category,'education')
 await call('buyer-a',base+'drafts','PUT',{...draft,description:'Changed after submission',category:'media'})
 const queue=(await (await call('reviewer','catalog-reviews')).json()).items
 assert.equal(queue[0].description,draft.description)
 assert.equal(queue[0].category,'education')
 assert.equal((await (await call('buyer-a','catalog?country=NG&category=education')).json()).items.length,0)
 const review='catalog-reviews/'+submitted.submission_id
 assert.equal((await call('buyer-a',review,'PUT',{merchant_id:'merchant-a',decision:'approved'})).status,404)
 assert.equal((await call('reviewer',review,'PUT',{merchant_id:'merchant-a',decision:'approved'})).status,200)
 sql.exec("INSERT INTO store_pay_catalog_observations(tenant_id,merchant_id,country_code,product_id,amount_minor,currency,enabled,observed_at) VALUES('tenant-a','merchant-a','NG','course-pay',4200,'NGN',1,CURRENT_TIMESTAMP)")
 assert.equal((await call('reviewer',review+'/pay-match','PUT',{merchant_id:'merchant-a',product_id:'course-pay'})).status,200)
 assert.equal((await call('reviewer',review+'/sandbox-publish','PUT',{merchant_id:'merchant-a'})).status,200)
 const results=(await (await call('buyer-a','catalog?country=NG&category=education&q=navigation')).json()).items
 assert.equal(results.length,1)
 assert.equal(results[0].description,draft.description)
 assert.equal(results[0].category,'education')
 for(const path of ['catalog?country=NG&category=media','catalog?country=US&category=education','catalog?country=NG&q=Changed']) assert.deepEqual((await (await call('buyer-a',path)).json()).items,[])
 assert.deepEqual((await (await call('foreign','catalog?country=NG&category=education')).json()).items,[])
 assert.equal((await call('buyer-a','catalog?country=NG&category=bad')).status,400)
 assert.equal((await call('buyer-a','catalog?country=NG&category=media&category=education')).status,400)
 const production=createPurchaseHandler({db,authenticate:async()=>request})
 assert.deepEqual((await (await production(new Request('https://store.example/v1/store/catalog?country=NG&category=education',{headers:{Authorization:'Bearer fixture'}}))).json()).items,[])
 assert.equal((await call('buyer-a','saved-products/course?country=NG','PUT')).status,204)
 assert.equal((await (await call('buyer-a','saved-products?country=NG')).json()).items[0].description,draft.description)
 assert.equal((await call('reviewer',review+'/sandbox-pause','PUT',{merchant_id:'merchant-a'})).status,200)
 const saved=(await (await call('buyer-a','saved-products?country=NG')).json()).items[0]
 assert.equal(saved.description,null)
 assert.equal(saved.category,null)
 assert.equal(saved.available,0)
})

test('discovery category pagination is stable, region-specific and currency-specific',async t=>{
 const {db,sql}=fixture(t)
 const insert=sql.prepare("INSERT INTO store_catalog(tenant_id,sku,product_id,country_code,amount_minor,currency,enabled,category,description) VALUES(?,?,?,?,?,?,1,?,?)")
 for(let i=0;i<27;i++) insert.run('tenant-a','book-'+String(i).padStart(2,'0'),'pay-'+i,'NG',2000,'NGN','books','Reference book')
 insert.run('tenant-a','foreign-market','pay-us','US',2000,'NGN','books','Reference book')
 insert.run('tenant-a','different-currency','pay-usd','NG',2000,'USD','books','Reference book')
 insert.run('tenant-b','foreign-tenant','pay-foreign','NG',2000,'NGN','books','Reference book')
 const handle=createPurchaseHandler({db,authenticate:async()=>request})
 const read=async after=>(await (await handle(new Request('https://store.example/v1/store/catalog?country=NG&category=books&currency=NGN&after='+after,{headers:{Authorization:'Bearer fixture'}}))).json())
 const first=await read('')
 assert.equal(first.items.length,25)
 assert.equal(first.next_cursor,'book-24')
 const next=await read(first.next_cursor)
 assert.deepEqual(next.items.map(row=>row.sku),['book-25','book-26'])
 assert.equal(next.next_cursor,null)
 const old=sql.prepare("SELECT category,description FROM store_catalog WHERE tenant_id='tenant-a' AND sku='demo'").get()
 assert.equal(old.category,'uncategorized')
 assert.equal(old.description,'')
})

test('global signup enrolls only a verified Central SSO subject with explicit opt-in, never reactivates or grants roles',async t=>{
 const {db,sql}=fixture(t)
 sql.exec("INSERT INTO store_buyer_memberships VALUES('tenant-a','suspended',0),('tenant-b','new',1); INSERT INTO store_catalog_reviewers VALUES('tenant-a','orphan-reviewer',1); INSERT INTO store_merchant_owners VALUES('tenant-a','orphan-merchant','orphan-owner',1)")
 let userInfoCalls=0
 const worker=createStoreWorker(async(url,options)=>{
  assert.equal(url,'https://sso.domislink.com/oauth/userinfo')
  userInfoCalls++
  const sub=options.headers.Authorization.slice(7)
  if(sub==='expired')return new Response(null,{status:401})
  if(sub==='down')return new Response(null,{status:503})
  return Response.json({sub,aud:sub==='wrong-audience'?'other':'store-client',email:sub==='bad-email'?{}:'test@example.test',email_verified:sub!=='unverified'})
 })
 const env={STORE_DB:db,STORE_OIDC_CLIENT_ID:'store-client',STORE_TENANT_ID:'tenant-a',STORE_CHECKOUT_MODE:'disabled'}
 const call=(sub,path='enrollment',method='GET',enabled=true,body)=>worker.fetch(new Request('https://store.example/v1/store/'+path,{method,headers:sub?{Authorization:'Bearer '+sub}:{},body}),{...env,STORE_BUYER_ENROLLMENT_ENABLED:String(enabled)})
 assert.equal((await call('new','enrollment','GET',false)).status,404)
 assert.equal(userInfoCalls,0)
 assert.equal((await call(null)).status,401)
 for(const sub of ['expired','wrong-audience'])assert.equal((await call(sub)).status,401)
 for(const sub of ['unverified','bad-email','suspended','orphan-reviewer','orphan-owner']){
  assert.equal((await call(sub)).status,403)
  assert.equal((await call(sub,'enrollment','POST')).status,403)
 }
 assert.equal((await call('down')).status,503)
 assert.equal((await call('new','enrollment?tenant=tenant-b','POST')).status,400)
 assert.equal((await call('new','enrollment','POST',true,'{"role":"reviewer"}')).status,400)
 assert.equal((await call('new','session')).status,401)
 const eligibility=await call('new')
 assert.deepEqual(await eligibility.json(),{eligible:true,member:false})
 assert.equal(eligibility.headers.get('Cache-Control'),'private, no-store')
 assert.equal(sql.prepare("SELECT COUNT(*) count FROM store_buyer_memberships WHERE tenant_id='tenant-a'").get().count,1)
 const results=await Promise.all([call('new','enrollment','POST'),call('new','enrollment','POST')])
 assert.ok(results.every(r=>r.status===204))
 assert.equal(sql.prepare("SELECT COUNT(*) count FROM store_buyer_memberships WHERE tenant_id='tenant-a' AND buyer_subject='new'").get().count,1)
 assert.equal((await call('new','session')).status,200)
 assert.deepEqual(await (await call('new','merchant-access')).json(),{merchants:[],reviewer:false,next_cursor:null})
 sql.exec("UPDATE store_buyer_memberships SET active=0 WHERE tenant_id='tenant-a' AND buyer_subject='new'")
 assert.equal((await call('new','enrollment','POST')).status,403)
 assert.equal((await call('new','session')).status,401)
 assert.equal(sql.prepare("SELECT active FROM store_buyer_memberships WHERE tenant_id='tenant-b' AND buyer_subject='new'").get().active,1)
})

test('account configuration readiness does not require payments and does not claim live sign-in',async t=>{
 const {db,sql}=fixture(t)
 const worker=createStoreWorker(async()=>{throw new Error('No outbound request')})
 const env={STORE_DB:db,STORE_TENANT_ID:'tenant-a',STORE_OIDC_CLIENT_ID:'store-client',STORE_CHECKOUT_MODE:'disabled'}
 const call=(path,bindings=env,method='GET')=>worker.fetch(new Request('https://store.example'+path,{method}),bindings)
 assert.equal((await call('/ready')).status,503)
 assert.deepEqual(await (await call('/ready/account')).json(),{status:'ready',scope:'account_configuration'})
 assert.equal((await call('/ready/account',{...env,STORE_OIDC_CLIENT_ID:''})).status,503)
 assert.equal((await call('/ready/account',env,'POST')).status,405)
 sql.exec('DROP TABLE store_buyer_preferences')
 assert.equal((await call('/ready/account')).status,503)
})

test('new checkout rejects stale or disabled quotes before any external Pay request',async t=>{
 const {db,sql}=fixture(t)
 await createPayOrder(db,request)
 const context={...request,verifiedEmail:'buyer@example.test'}
 let calls=0
 const pay={checkout(){calls++;assert.fail('stale quote must not start Pay')}}
 for(const changed of ["amount_minor=2600","currency='USD'","enabled=0","product_id='replacement'","sandbox_submission_id='new-submission'"]){
  sql.exec("UPDATE store_catalog SET amount_minor=2500,currency='NGN',enabled=1,product_id='pay-product-a',sandbox_submission_id=NULL WHERE tenant_id='tenant-a' AND sku='demo'")
  sql.exec("UPDATE store_catalog SET "+changed+" WHERE tenant_id='tenant-a' AND sku='demo'")
  await assert.rejects(startSandboxCheckout(db,pay,context),/checkout_unavailable/)
 }
 assert.equal(calls,0)
 assert.equal(sql.prepare('SELECT COUNT(*) count FROM store_sandbox_checkout_sessions').get().count,0)
})

test('owned unstarted quote cancellation is idempotent, leaves history, and cannot initiate Pay',async t=>{
 const {db,sql}=fixture(t)
 await createPayOrder(db,request)
 const invoke=(buyerSubject,method='POST',path='order-1/cancel',tenantId='tenant-a')=>createPurchaseHandler({db,sandboxCheckout:true,authenticate:async()=>({...request,buyerSubject,tenantId}),
  pay:{checkout(){assert.fail('cancelled order must not start Pay')}}})(new Request('https://store.example/v1/store/orders'+(path?'/'+path:''),{method,headers:{Authorization:'Bearer fixture'}}))
 assert.equal((await invoke('other')).status,404)
 assert.equal((await invoke('buyer-a','POST','order-1/cancel','tenant-b')).status,404)
 assert.equal((await invoke('buyer-a','GET')).status,405)
 const first=await invoke('buyer-a')
 assert.equal(first.status,200)
 const result=await first.json()
 assert.equal(result.status,'cancelled')
 assert.deepEqual(await (await invoke('buyer-a')).json(),result)
 assert.equal((await invoke('buyer-a','POST','order-1/checkout')).status,409)
 assert.equal((await (await invoke('buyer-a','GET','')).json()).items[0].status,'cancelled')
 assert.equal(sql.prepare("SELECT COUNT(*) count FROM central_pay_orders").get().count,1)
 await assert.rejects(createPayOrder(db,request),/order_cancelled/)
 assert.equal((await createPayOrder(db,{...request,orderId:'new-quote'})).amount_minor,2500)
})

test('checkout admission prevents cancellation even if the Pay response is still in flight',async t=>{
 const {db,sql}=fixture(t)
 await createPayOrder(db,request)
 const handler=createPurchaseHandler({db,sandboxCheckout:true,authenticate:async()=>request})
 const cancel=()=>handler(new Request('https://store.example/v1/store/orders/order-1/cancel',{method:'POST',headers:{Authorization:'Bearer fixture'}}))
 const pay={
   async checkout(){
    assert.equal((await cancel()).status,409)
    return {intent_id:'fixture-locked',authorization_url:'https://checkout.paystack.com/fixture'}
   },
   async paymentStatus(){return {payment:{id:'fixture-locked',amount_minor:2500,currency:'NGN',status:'pending'}}},
 }
 assert.equal((await startSandboxCheckout(db,pay,{...request,verifiedEmail:'buyer@example.test'})).status,'redirect_ready')
 assert.equal((await cancel()).status,409)
 assert.equal(sql.prepare('SELECT cancelled_at FROM central_pay_orders').get().cancelled_at,null)
 assert.equal(sql.prepare('SELECT central_intent_id FROM central_pay_orders').get().central_intent_id,'fixture-locked')
})

test('public showcase requires owner consent plus independent approval, never exposes private or foreign records or activates payments',async t=>{
 const {db,sql}=fixture(t)
 const sid=crypto.randomUUID(),foreign=crypto.randomUUID()
 sql.exec("INSERT INTO store_merchant_owners VALUES('tenant-a','merchant-a','buyer-a',1),('tenant-b','merchant-b','foreign',1); INSERT INTO store_catalog_reviewers VALUES('tenant-a','reviewer',1),('tenant-a','buyer-a',1)")
 const add=sql.prepare("INSERT INTO store_catalog_submissions(tenant_id,merchant_id,submission_id,sku,country_code,title,amount_minor,currency,category,description) VALUES(?,?,?,'secret-sku','NG',?,4500,'NGN','books','An approved guide')")
 add.run('tenant-a','merchant-a',sid,'Pilot Guide');add.run('tenant-b','merchant-b',foreign,'Foreign Guide')
 sql.prepare("UPDATE store_catalog_submissions SET decision='approved',public_consent=1,public_visible=1,public_id=? WHERE tenant_id='tenant-b'").run(crypto.randomUUID())
 const identities={owner:{tenantId:'tenant-a',buyerSubject:'buyer-a'},reviewer:{tenantId:'tenant-a',buyerSubject:'reviewer'},other:{tenantId:'tenant-a',buyerSubject:'other'},foreign:{tenantId:'tenant-b',buyerSubject:'foreign'}}
 const handle=createPurchaseHandler({db,authenticate:async token=>identities[token],publicCatalog:true})
 const call=(actor,path,method='GET',body)=>handle(new Request('https://store.example/v1/store/'+path,{method,headers:{Authorization:'Bearer '+actor,'Content-Type':'application/json'},body:body?JSON.stringify(body):undefined}))
 let infoCalls=0
 const worker=createStoreWorker(async()=>{infoCalls++;throw new Error('public requests must not contact SSO or Pay')})
 const env={STORE_DB:db,STORE_TENANT_ID:'tenant-a',STORE_PUBLIC_CATALOG_ENABLED:'true'}
 const list=(params='country=NG',bindings=env,method='GET')=>worker.fetch(new Request('https://store.example/v1/store/public-catalog?'+params,{method}),bindings)
 const consent='merchants/merchant-a/public-consent/'+sid,pub='public-reviews/'+sid,review='catalog-reviews/'+sid
 const setConsent=(actor,value,revision)=>call(actor,consent,'PUT',{consent:value,expected_revision:revision})
 const publish=(actor,visible,revision)=>call(actor,pub,'PUT',{merchant_id:'merchant-a',visible,expected_revision:revision})
 const items=async(params)=>(await (await list(params)).json()).items
 assert.equal((await list('country=NG',{...env,STORE_PUBLIC_CATALOG_ENABLED:'false'})).status,404)
 assert.equal((await list('country=NG',env,'POST')).status,405)
 assert.equal((await list('country=NG&tenant=tenant-b')).status,400)
 assert.equal((await list('country=NG&category=bad')).status,400)
 assert.deepEqual(await items(),[])
 assert.equal((await setConsent('other',1,0)).status,404)
 assert.equal((await publish('reviewer',1,0)).status,404)
 assert.equal((await setConsent('owner',1,0)).status,200)
 assert.equal((await publish('reviewer',1,1)).status,404)
 assert.equal((await call('reviewer',review,'PUT',{merchant_id:'merchant-a',decision:'approved'})).status,200)
 assert.equal((await publish('owner',1,1)).status,404)
 assert.equal((await publish('reviewer',1,0)).status,404)
 assert.equal((await publish('reviewer',1,1)).status,200)
 const response=await list('country=NG&category=books&q=guide')
 assert.equal(response.headers.get('Cache-Control'),'no-store')
 const page=await response.json()
 assert.equal(page.checkout_enabled,false)
 assert.equal(page.items.length,1)
 const product=page.items[0]
 assert.deepEqual(Object.keys(product).sort(),['amount_minor','category','currency','description','public_id','title'])
 assert.equal(product.title,'Pilot Guide')
 assert.notEqual(product.public_id,sid)
 assert.deepEqual(await items('country=US'),[])
 assert.deepEqual(await items('country=NG&currency=USD'),[])
 assert.deepEqual(await items('country=NG&q=Foreign'),[])
 assert.equal(sql.prepare("SELECT COUNT(*) count FROM store_catalog WHERE sku='secret-sku'").get().count,0)
 assert.equal((await setConsent('owner',0,2)).status,200)
 assert.deepEqual(await items(),[])
 assert.equal((await setConsent('owner',1,3)).status,200)
 assert.deepEqual(await items(),[])
 assert.equal((await publish('reviewer',1,4)).status,200)
 sql.exec("INSERT INTO store_merchant_access_history(tenant_id,merchant_id,revision,active,actor_subject) VALUES('tenant-a','merchant-a',1,0,'reviewer')")
 assert.deepEqual(await items(),[])
 sql.exec("INSERT INTO store_merchant_access_history(tenant_id,merchant_id,revision,active,actor_subject) VALUES('tenant-a','merchant-a',2,1,'reviewer')")
 assert.deepEqual(await items(),[])
 assert.equal(sql.prepare("SELECT COUNT(*) count FROM store_public_catalog_events WHERE tenant_id='tenant-a'").get().count,6)
 assert.equal(infoCalls,0)
})

test('quotes snapshot only approved same-tenant active agent; reject forged, self and replay changes',async t=>{
 const {db,sql}=fixture(t)
 sql.exec(`INSERT INTO store_buyer_memberships VALUES('tenant-a','agent-a',1),('tenant-b','agent-b',1),('tenant-a','agent-off',0),('tenant-a','buyer-a',1);
 INSERT INTO store_reseller_storefronts(tenant_id,agent_subject,slug,state) VALUES
 ('tenant-a','agent-a','agent-a','approved'),('tenant-b','agent-b','agent-b','approved'),
 ('tenant-a','agent-off','agent-off','approved'),('tenant-a','buyer-a','self-agent','approved');`)
 for(const slug of ['forged-slug','agent-b','agent-off','self-agent']) await assert.rejects(createPayOrder(db,{...request,resellerSlug:slug}),/product_unavailable/)
 const result=await createPayOrder(db,{...request,resellerSlug:'agent-a'})
 assert.equal(result.reseller_slug,'agent-a')
 assert.equal(sql.prepare('SELECT reseller_subject FROM central_pay_orders').get().reseller_subject,'agent-a')
 await assert.rejects(createPayOrder(db,request),/order_conflict/)
 assert.throws(()=>sql.exec("UPDATE central_pay_orders SET reseller_slug='other-agent'"),/immutable/)
 sql.exec("UPDATE store_reseller_storefronts SET state='suspended' WHERE slug='agent-a'")
 assert.deepEqual(await createPayOrder(db,{...request,resellerSlug:'agent-a'}),result)
 await assert.rejects(createPayOrder(db,{...request,orderId:'new',resellerSlug:'agent-a'}),/product_unavailable/)
})


test('agent sales evidence counts only matching verified unrefunded sandbox orders without buyer data',async t=>{
 const {db,sql}=fixture(t)
 sql.exec(`INSERT INTO store_buyer_memberships VALUES('tenant-a','agent-a',1);
 INSERT INTO store_reseller_storefronts(tenant_id,agent_subject,slug,state) VALUES ('tenant-a','agent-a','agent-a','approved');`)
 await createPayOrder(db,{...request,resellerSlug:'agent-a'})
 const {resellerSales}=await import('./reseller-storefronts.mjs')
 const identity={tenantId:'tenant-a',buyerSubject:'agent-a'}
 assert.deepEqual((await resellerSales(db,identity)).items,[])
 sql.exec(`UPDATE central_pay_orders SET central_intent_id='intent-test';
 INSERT INTO store_sandbox_checkout_sessions (tenant_id,order_id,buyer_email) VALUES('tenant-a','order-1','private@example.invalid');
 INSERT INTO store_verified_purchases (tenant_id,order_id,intent_id,sku,amount_minor,currency) VALUES('tenant-a','order-1','intent-test','demo',2500,'NGN');`)
 assert.deepEqual(JSON.parse(JSON.stringify(await resellerSales(db,identity))),{slug:'agent-a',evidence:'sandbox_only',commission_configured:false,items:[{country_code:'NG',currency:'NGN',verified_sales:1}]})
 assert.equal(await resellerSales(db,{tenantId:'tenant-b',buyerSubject:'agent-a'}),null)
 sql.exec("UPDATE store_verified_purchases SET refunded_at=CURRENT_TIMESTAMP")
 assert.deepEqual((await resellerSales(db,identity)).items,[])
})

test('sandbox policy version is owner-configured, immutable, exact at max safe gross and reconciled after refund',async t=>{
 const {db,sql}=fixture(t)
 const {configureResellerPolicy,resellerLedger}=await import('./reseller-finance.mjs')
 const {reconciliationCsv}=await import('../../../shared/store-reconciliation-export.mjs')
 const owner={tenantId:'tenant-a',buyerSubject:'owner-a'}, agent={tenantId:'tenant-a',buyerSubject:'agent-a'}
 sql.exec(`INSERT INTO store_buyer_memberships VALUES('tenant-a','agent-a',1),('tenant-a','owner-a',1);
 INSERT INTO store_reseller_storefronts(tenant_id,agent_subject,slug,state) VALUES('tenant-a','agent-a','agent-a','approved');
 UPDATE store_catalog SET sandbox_merchant_id='merchant-a',amount_minor=9007199254740991 WHERE tenant_id='tenant-a' AND sku='demo';`)
 assert.throws(()=>configureResellerPolicy(db,owner,{expected_version:0,agent_bps:9000,platform_bps:2000}))
 await assert.rejects(createPayOrder(db,{...request,resellerSlug:'agent-a',sandboxCheckout:true,resellerFinance:true}),/product_unavailable/)
 assert.equal((await configureResellerPolicy(db,owner,{expected_version:0,agent_bps:1234,platform_bps:567})).version,1)
 assert.equal(await configureResellerPolicy(db,owner,{expected_version:0,agent_bps:0,platform_bps:0}),null)
 await createPayOrder(db,{...request,resellerSlug:'agent-a',sandboxCheckout:true,resellerFinance:true})
 await configureResellerPolicy(db,owner,{expected_version:1,agent_bps:0,platform_bps:0})
 assert.throws(()=>sql.exec('UPDATE central_pay_orders SET reseller_policy_version=2'),/immutable/)
 assert.throws(()=>sql.exec('UPDATE store_reseller_fee_policies SET agent_bps=1'),/immutable/)
 sql.exec(`UPDATE central_pay_orders SET central_intent_id='intent-test';
 INSERT INTO store_sandbox_checkout_sessions(tenant_id,order_id,buyer_email) VALUES('tenant-a','order-1','private@example.invalid');`)
 const pay={paymentStatus:async()=>({payment:{id:'intent-test',status:'succeeded',amount_minor:9007199254740991,currency:'NGN'}})}
 await recordVerifiedPurchase(db,pay,{tenantId:'tenant-a',orderId:'order-1'})
 await recordVerifiedPurchase(db,pay,{tenantId:'tenant-a',orderId:'order-1'})
 const row=sql.prepare('SELECT * FROM store_reseller_allocations').get()
 assert.equal(row.policy_version,1)
 assert.equal(row.agent_minor,Number(9007199254740991n*1234n/10000n))
 assert.equal(row.platform_minor,Number(9007199254740991n*567n/10000n))
 assert.equal(row.merchant_minor+row.agent_minor+row.platform_minor,row.gross_minor)
 const view=await resellerLedger(db,agent,false,'')
 assert.equal(view.items.length,1);assert.equal(view.items[0].state,'allocated')
 assert.equal(Object.hasOwn(view.items[0],'gross_minor'),false)
 assert.equal(Object.hasOwn(view.items[0],'buyer_subject'),false)
 assert.equal((await resellerLedger(db,{tenantId:'tenant-b',buyerSubject:'agent-a'},false,'')).items.length,0)
 assert.equal((await resellerLedger(db,owner,true,'')).items[0].gross_minor,row.gross_minor)
 const auth=async token=>({tenantId:token==='foreign'?'tenant-b':'tenant-a',buyerSubject:token==='foreign'?'agent-a':token})
 const opts={db,authenticate:auth,resellers:true,resellerFinance:true,resellerPolicyOwner:'owner-a',sandboxCheckout:true}
 const endpoint='https://store.example/v1/store/reseller-reconciliation'
 const call=(token,extra='',overrides={})=>createPurchaseHandler({...opts,...overrides})(new Request(endpoint+extra,{headers:{Authorization:'Bearer '+token}}))
 assert.equal((await call('agent-a','',{sandboxCheckout:false})).status,404)
 assert.equal((await call('agent-a','',{resellerFinance:false})).status,404)
 for(const actor of ['other','foreign'])assert.equal((await call(actor)).status,404)
 assert.equal((await call('owner-a','?after=order-1')).status,400)
 const ownerReport=await (await call('owner-a')).json()
 assert.equal(ownerReport.scope,'tenant_owner')
 const reportRow=ownerReport.items[0]
 assert.equal(reportRow.allocated_gross_minor,'9007199254740991')
 assert.equal(BigInt(reportRow.allocated_agent_minor)+BigInt(reportRow.allocated_platform_minor)+BigInt(reportRow.allocated_merchant_minor),BigInt(reportRow.allocated_gross_minor))
 assert.equal(reportRow.reversed_orders,0)
 const agentReport=await (await call('agent-a')).json()
 assert.deepEqual(agentReport.items,[{currency:'NGN',allocated_orders:1,reversed_orders:0,allocated_agent_minor:String(row.agent_minor),reversed_agent_minor:'0'}])
 const csv=reconciliationCsv(agentReport)
 assert.match(csv,/sandbox_only,approved_agent,NGN,1,0,/)
 assert.doesNotMatch(csv,/gross|platform|merchant|buyer|order-1/)
 assert.match(reconciliationCsv(ownerReport),/allocated_gross_minor/)
 sql.exec("UPDATE store_verified_purchases SET refunded_at=CURRENT_TIMESTAMP")
 const reverse=(await (await call('owner-a')).json()).items[0]
 assert.equal(reverse.allocated_gross_minor,'0');assert.equal(reverse.reversed_gross_minor,'9007199254740991')
 assert.equal(reverse.allocated_orders,0);assert.equal(reverse.reversed_orders,1)
 sql.exec("UPDATE store_reseller_storefronts SET state='suspended' WHERE agent_subject='agent-a'")
 assert.equal((await call('agent-a')).status,404)
 assert.equal((await (await call('owner-a')).json()).items[0].reversed_orders,1)
 sql.exec("UPDATE store_reseller_storefronts SET state='approved' WHERE agent_subject='agent-a'")
 assert.equal((await resellerLedger(db,agent,false,'')).items[0].state,'reversed')
 assert.equal(sql.prepare('SELECT COUNT(*) AS n FROM store_reseller_allocations').get().n,1)
})


test('financial policy HTTP is opt-in sandbox only and restricted to configured owner',async t=>{
 const {db,sql}=fixture(t)
 sql.exec("INSERT INTO store_buyer_memberships VALUES('tenant-a','owner-a',1)")
 const auth=async token=>({tenantId:'tenant-a',buyerSubject:token})
 const attrs={db,authenticate:auth,resellers:true,resellerFinance:true,resellerPolicyOwner:'owner-a'}
 const requestPolicy=token=>new Request('https://store.example/v1/store/reseller-policy',{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify({expected_version:0,agent_bps:0,platform_bps:0})})
 assert.equal((await createPurchaseHandler({...attrs,sandboxCheckout:false})(requestPolicy('owner-a'))).status,404)
 assert.equal((await createPurchaseHandler({...attrs,sandboxCheckout:true,resellerFinance:false})(requestPolicy('owner-a'))).status,404)
 const live=createPurchaseHandler({...attrs,sandboxCheckout:true})
 assert.equal((await live(requestPolicy('other'))).status,404)
 assert.equal((await live(requestPolicy('owner-a'))).status,200)
 assert.equal((await live(requestPolicy('owner-a'))).status,409)
})


test('atomic bulk merchant draft import previews, protects existing catalog and never publishes',async t=>{
 const {db,sql}=fixture(t)
 sql.exec("INSERT INTO store_merchant_owners VALUES('tenant-a','merchant-a','owner',1),('tenant-b','merchant-a','other-owner',1)")
 const handle=createPurchaseHandler({db,authenticate:async token=>({tenantId:token==='other-owner'?'tenant-b':'tenant-a',buyerSubject:token})})
 const row={sku:'new-a',country_code:'NG',title:'First product',amount_minor:125,currency:'NGN',category:'uncategorized',description:'Description'}
 const second={...row,sku:'new-b'}
 const call=(path,rows,token='owner')=>handle(new Request('https://store.example/v1/store/merchants/merchant-a/draft-import/'+path,{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify({rows})}))
 assert.equal((await call('preview',[row,second],'intruder')).status,404)
 let result=await call('preview',[row,second])
 assert.equal(result.status,200);assert.equal((await result.json()).created,0)
 assert.equal(sql.prepare('SELECT COUNT(*) n FROM store_catalog_drafts').get().n,0)
 assert.equal((await call('commit',[row,{...second,sku:'demo'}])).status,409)
 assert.equal(sql.prepare('SELECT COUNT(*) n FROM store_catalog_drafts').get().n,0)
 assert.equal((await call('commit',[row,{...second,sku:'NEW-A'}])).status,400)
 assert.equal((await call('commit',[row,{...second,currency:'ZZZ'}])).status,400)
 assert.equal((await call('commit',[row,{...second,amount_minor:12.2}])).status,400)
 result=await call('commit',[row,second]);assert.equal(result.status,200);assert.equal((await result.json()).created,2)
 assert.equal((await call('commit',[{...row,title:'Overwrite attempt'},{...second,sku:'new-c'}])).status,409)
 assert.equal(sql.prepare('SELECT COUNT(*) n FROM store_catalog_drafts').get().n,2)
 assert.equal(sql.prepare('SELECT title FROM store_catalog_drafts WHERE sku=?').get('new-a').title,'First product')
 assert.equal(sql.prepare('SELECT COUNT(*) n FROM store_catalog_submissions').get().n,0)
 assert.equal(sql.prepare('SELECT COUNT(*) n FROM store_catalog').get().n,3)
 assert.equal((await call('commit',[row],'other-owner')).status,200)
 assert.equal(sql.prepare('SELECT COUNT(*) n FROM store_catalog_drafts WHERE tenant_id=?').get('tenant-b').n,1)
})


test('agent review HTTP filters allowed states and protects independent tenant reviewer access',async t=>{
 const {db,sql}=fixture(t)
 sql.exec("INSERT INTO store_catalog_reviewers VALUES('tenant-a','reviewer',1),('tenant-a','agent',1),('tenant-b','foreign',1); INSERT INTO store_buyer_memberships VALUES ('tenant-a','agent',1),('tenant-a','reviewer',1),('tenant-b','foreign',1)")
 const handle=createPurchaseHandler({db,resellers:true,authenticate:async token=>({tenantId:token==='foreign'?'tenant-b':'tenant-a',buyerSubject:token})})
 const call=(token,path,method='GET',data)=>handle(new Request('https://store.example/v1/store/'+path,{method,headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},...(data?{body:JSON.stringify(data)}:{})}))
 const queue='reseller-reviews'
 assert.equal((await call('agent','reseller-enrollment','POST',{slug:'lagos-agent'})).status,200)
 assert.equal((await (await call('reviewer',queue)).json()).items.length,1)
 for(const actor of ['agent','foreign','buyer'])assert.equal((await (await call(actor,queue+'?state=pending')).json()).items.length,0)
 assert.equal((await call('reviewer',queue+'?state=approved&state=pending')).status,400)
 assert.equal((await call('reviewer',queue+'?state=all')).status,400)
 assert.equal((await call('agent',queue+'/lagos-agent','PUT',{state:'approved'})).status,404)
 assert.equal((await call('reviewer',queue+'/lagos-agent','PUT',{state:'approved'})).status,200)
 assert.equal((await (await call('reviewer',queue+'?state=approved')).json()).items.length,1)
 assert.equal((await call('reviewer',queue+'/lagos-agent','PUT',{state:'suspended'})).status,200)
 assert.equal((await (await call('reviewer',queue+'?state=suspended')).json()).items.length,1)
 assert.equal((await (await call('reviewer',queue+'?state=approved')).json()).items.length,0)
})

test('named service purchases stay sandbox provisioning-pending and cannot obtain R2 file grants',async t=>{
 const {db,sql}=fixture(t)
 const sku='DL-BIZ-OS-041',order='service-order'
 sql.prepare("INSERT INTO store_catalog(tenant_id,sku,product_id,country_code,amount_minor,currency,enabled) VALUES('tenant-a',?,'fixture-service','NG',2500,'NGN',1)").run(sku)
 sql.exec("INSERT INTO store_catalog_reviewers VALUES('tenant-a','reviewer',1),('tenant-b','foreign',1); INSERT INTO store_download_assets VALUES('tenant-a','fixture-service','object/key','etag','file.zip'); INSERT INTO store_merchant_owners VALUES('tenant-a','merchant-service','owner-service',1);")
 const submission=crypto.randomUUID()
 sql.prepare("INSERT INTO store_catalog_submissions(tenant_id,merchant_id,submission_id,sku,country_code,title,amount_minor,currency,decision) VALUES('tenant-a','merchant-service',?,?,'NG','Fixture app service',2500,'NGN','approved')").run(submission,sku)
 sql.prepare("UPDATE store_catalog SET sandbox_merchant_id='merchant-service',sandbox_submission_id=? WHERE sku=?").run(submission,sku)
 const ctx={...request,sku,orderId:order}
 await assert.rejects(createPayOrder(db,ctx),/service_checkout_unavailable/)
 await assert.rejects(createPayOrder(db,{...ctx,sandboxCheckout:true}),/service_checkout_unavailable/)
 await assert.rejects(createPayOrder(db,{...ctx,sku:sku.toLowerCase(),sandboxCheckout:true}),/service_checkout_unavailable/)
 assert.equal(sql.prepare('SELECT COUNT(*) n FROM central_pay_orders').get().n,0)
 // Historical local evidence created before this release gate, not a newly admitted service checkout.
 sql.prepare("INSERT INTO central_pay_orders(tenant_id,order_id,sku,product_id,country_code,idempotency_key,amount_minor,currency,buyer_subject,sandbox_merchant_id,sandbox_submission_id) VALUES('tenant-a',?,?,'fixture-service','NG','fixture-key',2500,'NGN','buyer-a','merchant-service',?)").run(order,sku,submission)
 let payStatus='succeeded'
 let payAmount=2500
 const pay={checkout:()=>assert.fail('generic service checkout must never call Pay'),paymentStatus:async()=>({payment:{id:'service-intent',status:payStatus,amount_minor:payAmount,currency:'NGN'}})}
 const auth=async sub=>({tenantId:sub==='foreign'?'tenant-b':'tenant-a',buyerSubject:sub})
 const opts={db,pay,files:{get(){assert.fail('service order must never read R2')}},authenticate:auth,sandboxCheckout:true}
 const call=(actor,path,method='GET',override={})=>createPurchaseHandler({...opts,...override})(new Request('https://store.example/v1/store/'+path,{method,headers:{Authorization:'Bearer '+actor}}))
 const path='orders/'+order
 assert.equal((await call('buyer-a',path+'/checkout','POST')).status,409)
 assert.equal(sql.prepare('SELECT COUNT(*) n FROM store_sandbox_checkout_sessions').get().n,0)
 const {recordPayCatalogMatch,publishSandboxCatalogItem,listApprovedSandboxSubmissions}=await import('./catalog-review.mjs')
 const reviewer={tenantId:'tenant-a',buyerSubject:'reviewer'}
 sql.exec("INSERT INTO store_pay_catalog_observations VALUES('tenant-a','merchant-service','fixture-service','NG',2500,'NGN',1,CURRENT_TIMESTAMP)")
 assert.equal(await recordPayCatalogMatch(db,reviewer,submission,{merchant_id:'merchant-service',product_id:'fixture-service'}),null)
 assert.equal(await publishSandboxCatalogItem(db,reviewer,submission,{merchant_id:'merchant-service'}),null)
 const {uploadMerchantAsset}=await import('./merchant-assets.mjs')
 const denied=await uploadMerchantAsset(db,{put(){assert.fail('Service candidate must not upload a generic file')}},{tenantId:'tenant-a',buyerSubject:'owner-service'},'merchant-service',submission,new Request('https://store.example/asset',{method:'PUT',headers:{'Content-Type':'application/octet-stream','X-Store-Filename':'file.zip'},body:'fixture'}))
 assert.equal(denied,null)
 assert.equal((await listApprovedSandboxSubmissions(db,reviewer,'')).items[0].publication_readiness,'service_contract_required')
 const {setPublicConsent,setPublicVisibility,publicCatalogResponse}=await import('./public-catalog.mjs')
 await setPublicConsent(db,{tenantId:'tenant-a',buyerSubject:'owner-service'},'merchant-service',submission,{consent:1,expected_revision:0})
 assert.equal(await setPublicVisibility(db,reviewer,submission,{merchant_id:'merchant-service',visible:1,expected_revision:1}),null)
 const published=await publicCatalogResponse(new Request('https://store.example/v1/store/public-catalog?country=NG'),{STORE_PUBLIC_CATALOG_ENABLED:'true',STORE_TENANT_ID:'tenant-a',STORE_DB:db})
 assert.equal((await published.json()).items.length,0)
 // Even a legacy erroneous visibility bit must not leak service listings.
 sql.prepare("UPDATE store_catalog_submissions SET public_visible=1,public_id=? WHERE submission_id=?").run(crypto.randomUUID(),submission)
 const legacy=await publicCatalogResponse(new Request('https://store.example/v1/store/public-catalog?country=NG'),{STORE_PUBLIC_CATALOG_ENABLED:'true',STORE_TENANT_ID:'tenant-a',STORE_DB:db})
 assert.equal((await legacy.json()).items.length,0)
 assert.equal((await (await call('buyer-a',path+'/delivery')).json()).delivery_status,'service_unavailable')
 assert.equal((await (await call('buyer-a',path+'/fulfill','POST')).json()).delivery_status,'service_unavailable')
 sql.exec("UPDATE central_pay_orders SET central_intent_id='service-intent' WHERE order_id='service-order'; INSERT INTO store_sandbox_checkout_sessions(tenant_id,order_id,buyer_email) VALUES('tenant-a','service-order','private@example.invalid')")
 assert.equal((await call('buyer-a',path+'/checkout','POST')).status,409)
 assert.equal((await (await call('buyer-a',path+'/delivery')).json()).delivery_status,'payment_unverified')
 assert.equal((await call('other',path+'/fulfill','POST')).status,404)
 assert.equal((await call('foreign',path+'/delivery')).status,404)
 payAmount=2501
 assert.equal((await call('buyer-a',path+'/fulfill','POST')).status,409)
 assert.equal(sql.prepare('SELECT COUNT(*) n FROM store_verified_purchases').get().n,0)
 payAmount=2500
 assert.deepEqual(await (await call('buyer-a',path+'/fulfill','POST')).json(),{order_id:order,delivery_status:'service_provisioning_pending',access_granted:false,evidence:'sandbox_only'})
 assert.equal((await (await call('buyer-a',path+'/fulfill','POST')).json()).delivery_status,'service_provisioning_pending')
 assert.equal((await call('buyer-a',path+'/claim','POST')).status,404)
 assert.equal((await call('buyer-a',path+'/download')).status,404)
 await assert.rejects(grantPurchaseEntitlement(db,ctx),/download_unavailable/)
 assert.equal(sql.prepare('SELECT COUNT(*) n FROM store_purchase_entitlements').get().n,0)
 const queue='merchants/merchant-service/fulfillment?country=NG'
 assert.equal((await (await call('owner-service',queue)).json()).items[0].delivery_status,'service_provisioning_pending')
 assert.equal((await (await call('other',queue)).json()).items.length,0)
 assert.equal((await call('buyer-a','service-reviews')).status,404)
 assert.equal((await call('reviewer','service-reviews','GET',{sandboxCheckout:false})).status,404)
 assert.equal((await call('reviewer','service-reviews?app=untrusted')).status,400)
 const result=await (await call('reviewer','service-reviews')).json()
 assert.deepEqual(result,{evidence:'sandbox_only',items:[{order_id:order,sku,service:'AI Business OS',state:'service_provisioning_pending',access_granted:false}],next_cursor:null})
 assert.equal((await (await call('foreign','service-reviews')).json()).items.length,0)
 payStatus='refunded'
 assert.equal((await (await call('buyer-a',path+'/fulfill','POST')).json()).delivery_status,'revoked')
 assert.equal((await (await call('reviewer','service-reviews')).json()).items[0].state,'revoked')
 assert.equal((await call('buyer-a',path+'/download')).status,404)
 assert.equal((await (await call('owner-service',queue)).json()).items[0].delivery_status,'revoked')
 assert.equal(sql.prepare('SELECT COUNT(*) n FROM store_verified_purchases').get().n,1)
})

test('authenticated Worker curation exposes stale selected IDs without hidden titles and supports safe revision repair',async t=>{
 const {db,sql}=fixture(t)
 sql.exec("INSERT INTO store_buyer_memberships VALUES('tenant-a','agent-a',1),('tenant-a','other',1),('tenant-b','agent-a',1); INSERT INTO store_reseller_storefronts(tenant_id,agent_subject,slug,state) VALUES('tenant-a','agent-a','fixture-agent','approved'); INSERT INTO store_merchant_owners VALUES('tenant-a','merchant-a','owner',1)")
 const chosen=crypto.randomUUID(),next=crypto.randomUUID()
 const insert=sql.prepare("INSERT INTO store_catalog_submissions(tenant_id,merchant_id,submission_id,sku,country_code,title,amount_minor,currency,decision,public_id,public_consent,public_visible) VALUES('tenant-a','merchant-a',?,?,'NG',?,2500,'NGN','approved',?,1,1)")
 insert.run(crypto.randomUUID(),'public-a','First public product',chosen)
 insert.run(crypto.randomUUID(),'public-b','Second public product',next)
 const worker=createStoreWorker(async(url,options)=>{
  assert.equal(new URL(url).pathname,'/oauth/userinfo')
  return Response.json({sub:options.headers.Authorization.slice(7),aud:'fixture'})
 })
 const env={STORE_DB:db,STORE_TENANT_ID:'tenant-a',STORE_OIDC_CLIENT_ID:'fixture',STORE_PUBLIC_CATALOG_ENABLED:'true',STORE_RESELLERS_ENABLED:'true'}
 const call=(token='agent-a',method='GET',data,overrides={})=>worker.fetch(new Request('https://store.example/v1/store/reseller-curation',{method,headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},...(data?{body:JSON.stringify(data)}:{})}),{...env,...overrides})
 assert.equal((await call('other')).status,404)
 assert.equal((await call('agent-a','GET',undefined,{STORE_TENANT_ID:'tenant-b'})).status,404)
 const saved=await call('agent-a','PUT',{public_ids:[chosen,next],expected_revision:0})
 assert.equal(saved.status,200)
 assert.equal((await saved.json()).selected_items.length,2)
 sql.prepare('UPDATE store_catalog_submissions SET public_consent=0,public_visible=0 WHERE public_id=?').run(chosen)
 const result=await (await call()).json()
 assert.deepEqual(result.selected_items,[{public_id:chosen,available:false},{public_id:next,available:true,title:'Second public product'}])
 assert.equal((await call('agent-a','PUT',{public_ids:[chosen,next],expected_revision:1})).status,409)
 assert.equal((await call('agent-a','PUT',{public_ids:[next],expected_revision:0})).status,409)
 const repaired=await (await call('agent-a','PUT',{public_ids:[next],expected_revision:1})).json()
 assert.equal(repaired.revision,2);assert.deepEqual(repaired.public_ids,[next])
 sql.exec("UPDATE store_reseller_storefronts SET state='suspended' WHERE agent_subject='agent-a'")
 assert.equal((await call()).status,404)
})

test('public product handoff uses exact reviewed file listing and atomically rechecks curation at quote',async t=>{
 const {db,sql}=fixture(t)
 const id=crypto.randomUUID(),sid=crypto.randomUUID(),sku='public-guide'
 sql.exec("INSERT INTO store_buyer_memberships VALUES('tenant-a','buyer-a',1),('tenant-a','agent-a',1),('tenant-b','buyer-a',1); INSERT INTO store_merchant_owners VALUES('tenant-a','merchant-a','owner',1); INSERT INTO store_reseller_storefronts(tenant_id,agent_subject,slug,state) VALUES('tenant-a','agent-a','fixture-agent','approved')")
 sql.prepare("INSERT INTO store_catalog_submissions(tenant_id,merchant_id,submission_id,sku,country_code,title,amount_minor,currency,decision,public_id,public_consent,public_visible) VALUES('tenant-a','merchant-a',?,?,'NG','Public guide',2500,'NGN','approved',?,1,1)").run(sid,sku,id)
 sql.prepare("INSERT INTO store_catalog(tenant_id,sku,product_id,country_code,amount_minor,currency,enabled,sandbox_submission_id,sandbox_merchant_id,title) VALUES('tenant-a',?,'fixture-product','NG',2500,'NGN',1,?,'merchant-a','Public guide')").run(sku,sid)
 const worker=createStoreWorker(async(url,options)=>{assert.equal(new URL(url).pathname,'/oauth/userinfo');return Response.json({sub:options.headers.Authorization.slice(7),aud:'fixture'})})
 const env={STORE_DB:db,STORE_TENANT_ID:'tenant-a',STORE_OIDC_CLIENT_ID:'fixture',STORE_PUBLIC_CATALOG_ENABLED:'true',STORE_RESELLERS_ENABLED:'true',STORE_CHECKOUT_MODE:'sandbox',PAY_SANDBOX:{fetch(){assert.fail('handoff/quote must not contact Pay')}}}
 const call=(path,token='buyer-a',method='GET',data,overrides={})=>worker.fetch(new Request('https://store.example/v1/store/'+path,{method,headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},...(data?{body:JSON.stringify(data)}:{})}),{...env,...overrides})
 const link='product-handoff?public_id='+id+'&country=NG&agent=fixture-agent'
 assert.equal((await call(link)).status,404)
 sql.prepare("INSERT INTO store_merchant_asset_revisions(tenant_id,merchant_id,submission_id,revision,object_key,object_etag,filename,size_bytes,uploaded_by,decision,reviewed_by,reviewed_at) VALUES('tenant-a','merchant-a',?,1,'fixture','etag','guide.zip',5,'owner','approved','reviewer',CURRENT_TIMESTAMP)").run(sid)
 const selection=await(await call(link)).json()
 assert.deepEqual({id:selection.public_id,agent:selection.agent_slug,status:selection.status,sku:selection.item.sku},{id,agent:'fixture-agent',status:'sandbox_quote_available',sku})
 assert.equal((await call(link,'agent-a')).status,404)
 assert.equal((await call(link,'buyer-a','GET',undefined,{STORE_TENANT_ID:'tenant-b'})).status,404)
 assert.equal((await call(link,'buyer-a','GET',undefined,{STORE_CHECKOUT_MODE:'disabled'})).status,404)
 assert.equal((await call(link+'&public_id='+id)).status,400)
 const quote={sku,country_code:'NG',reseller_slug:'fixture-agent',public_id:id}
 const order='orders/'+crypto.randomUUID()
 assert.equal((await call(order,'buyer-a','PUT',{...quote,sku:'demo'})).status,404)
 sql.prepare("UPDATE store_reseller_storefronts SET curated_public_ids=? WHERE agent_subject='agent-a'").run(JSON.stringify([crypto.randomUUID()]))
 assert.equal((await call(link)).status,404)
 assert.equal((await call(order,'buyer-a','PUT',quote)).status,404)
 sql.exec("UPDATE store_reseller_storefronts SET curated_public_ids=NULL WHERE agent_subject='agent-a'")
 const actual=await call(order,'buyer-a','PUT',quote)
 assert.equal(actual.status,200);const q=await actual.json()
 assert.equal(q.reseller_slug,'fixture-agent');assert.equal(q.public_id,id)
 assert.equal((await call(order,'buyer-a','PUT',{sku,country_code:'NG',reseller_slug:'fixture-agent'})).status,409)
 assert.throws(()=>sql.exec("UPDATE central_pay_orders SET public_handoff_id=NULL"),/immutable public handoff/)
 const context={tenantId:'tenant-a',orderId:q.order_id,buyerSubject:'buyer-a',verifiedEmail:'fixture@example.invalid'}
 let starts=0,statusReads=0
 const withdraw=()=>sql.prepare("UPDATE store_catalog_submissions SET public_consent=0,public_visible=0 WHERE public_id=?").run(id)
 const makeVisible=()=>sql.prepare("UPDATE store_catalog_submissions SET public_consent=1,public_visible=1 WHERE public_id=?").run(id)
 const pay={
  async checkout(){starts++;withdraw();return {intent_id:'fixture-handoff-intent',authorization_url:'https://checkout.paystack.com/fixture'}},
  async paymentStatus(){statusReads++;return {payment:{id:'fixture-handoff-intent',status:'pending',amount_minor:2500,currency:'NGN'}}}
 }
 withdraw()
 await assert.rejects(startSandboxCheckout(db,pay,context),/checkout_unavailable/)
 assert.equal(starts,0);assert.equal(statusReads,0)
 makeVisible()
 // Merchant consent changes during provider response; never return the URL.
 await assert.rejects(startSandboxCheckout(db,pay,context),/checkout_unavailable/)
 assert.equal(starts,1);assert.equal(statusReads,1)
 await assert.rejects(startSandboxCheckout(db,pay,context),/checkout_unavailable/)
 assert.equal(starts,1);assert.equal(statusReads,1)
 makeVisible()
 assert.equal((await startSandboxCheckout(db,pay,context)).status,'redirect_ready')
 assert.equal(starts,1)
 sql.exec("UPDATE store_reseller_storefronts SET state='suspended' WHERE agent_subject='agent-a'")
 await assert.rejects(startSandboxCheckout(db,pay,context),/checkout_unavailable/)
 sql.exec("UPDATE store_reseller_storefronts SET state='approved' WHERE agent_subject='agent-a'")
 assert.equal(sql.prepare('SELECT COUNT(*) n FROM central_pay_orders').get().n,1)
 sql.prepare("UPDATE store_catalog_submissions SET public_consent=0,public_visible=0 WHERE public_id=?").run(id)
 assert.equal((await call(link)).status,404)
 assert.equal((await call(order,'buyer-a','PUT',quote)).status,404)
 assert.equal((await call('orders/'+crypto.randomUUID(),'buyer-a','PUT',quote)).status,404)
 assert.equal(sql.prepare('SELECT COUNT(*) n FROM central_pay_orders').get().n,1)
})


test('approved agent sees only own admitted sandbox status, not buyer data or live earnings',async t=>{
 const {db,sql}=fixture(t)
 const {configureResellerPolicy,resellerProgress}=await import('./reseller-finance.mjs')
 const identity={tenantId:'tenant-a',buyerSubject:'agent-a'}
 sql.exec(`INSERT INTO store_buyer_memberships VALUES('tenant-a','agent-a',1),('tenant-a','agent-b',1),('tenant-a','owner-a',1),('tenant-a','pending-agent',1),('tenant-a','empty-agent',1),('tenant-b','agent-a',1);
 INSERT INTO store_reseller_storefronts(tenant_id,agent_subject,slug,state) VALUES('tenant-a','agent-a','agent-a','approved'),('tenant-a','agent-b','agent-b','approved'),('tenant-a','pending-agent','pending-agent','pending'),('tenant-a','empty-agent','empty-agent','approved'),('tenant-b','agent-a','agent-a','approved');
 UPDATE store_catalog SET sandbox_merchant_id='merchant-a' WHERE tenant_id='tenant-a' AND sku='demo';
 INSERT INTO store_catalog(tenant_id,sku,product_id,country_code,amount_minor,currency,enabled,sandbox_merchant_id) VALUES('tenant-a','demo','pay-product-us','US',300,'USD',1,'merchant-a');`)
 await configureResellerPolicy(db,{tenantId:'tenant-a',buyerSubject:'owner-a'},{expected_version:0,agent_bps:1500,platform_bps:500})
 async function sale(id,state,tenantId='tenant-a',agent='agent-a',finance=true,countryCode='NG'){
  const quote=await createPayOrder(db,{...request,tenantId,orderId:id,countryCode,resellerSlug:agent,sandboxCheckout:true,resellerFinance:finance})
  if(state==='quote')return
  sql.prepare('INSERT INTO store_sandbox_checkout_sessions(tenant_id,order_id,buyer_email) VALUES(?,?,?)').run(tenantId,id,'synthetic-buyer@example.invalid')
  if(state==='pending')return
  const intent='fixture-'+id
  sql.prepare('UPDATE central_pay_orders SET central_intent_id=? WHERE tenant_id=? AND order_id=?').run(intent,tenantId,id)
  if(state==='malformed'){
   sql.prepare('INSERT INTO store_verified_purchases(tenant_id,order_id,intent_id,sku,amount_minor,currency) VALUES(?,?,?,?,?,?)').run(tenantId,id,intent,quote.sku,1,quote.currency);return
  }
  await recordVerifiedPurchase(db,{paymentStatus:async()=>({payment:{id:intent,status:'succeeded',amount_minor:quote.amount_minor,currency:quote.currency}})},{tenantId,orderId:id})
  if(state==='refunded')sql.prepare('UPDATE store_verified_purchases SET refunded_at=CURRENT_TIMESTAMP WHERE tenant_id=? AND order_id=?').run(tenantId,id)
 }
 await sale('pending-1','pending')
 await sale('alloc-1','verified')
 await sale('reverse-1','refunded')
 await sale('unallocated-1','verified','tenant-a','agent-a',false)
 await sale('refund-unallocated','refunded','tenant-a','agent-a',false)
 await sale('malformed-1','malformed')
 await sale('pending-us','pending','tenant-a','agent-a',true,'US')
 await sale('not-admitted','quote')
 await sale('different-agent','pending','tenant-a','agent-b')
 await sale('different-tenant','pending','tenant-b','agent-a',false)
 let ssoReads=0
 const worker=createStoreWorker(async(url,opts)=>{assert.equal(url,'https://sso.domislink.com/oauth/userinfo');ssoReads++;return Response.json({sub:opts.headers.Authorization.slice(7),aud:'fixture-store'})})
 const env={STORE_DB:db,STORE_TENANT_ID:'tenant-a',STORE_OIDC_CLIENT_ID:'fixture-store',STORE_CHECKOUT_MODE:'sandbox',PAY_SANDBOX:{fetch(){assert.fail('progress must never call Pay')}},STORE_RESELLERS_ENABLED:'true',STORE_RESELLER_FINANCE_ENABLED:'true',STORE_RESELLER_POLICY_OWNER_SUBJECT:'owner-a'}
 const endpoint='https://store.example/v1/store/reseller-progress'
 const call=(token='agent-a',query='',overrides={},method='GET')=>worker.fetch(new Request(endpoint+query,{method,headers:token?{Authorization:'Bearer '+token}:{}}),{...env,...overrides})
 for(const subject of ['pending-agent','owner-a'])assert.equal((await call(subject)).status,404)
 assert.equal((await call(null)).status,401)
 assert.equal((await call('agent-a','?agent=agent-b')).status,400)
 assert.equal((await call('agent-a','?after=x')).status,400)
 assert.equal((await call('agent-a','',{},'POST')).status,405)
 assert.equal((await call('agent-a','',{STORE_RESELLERS_ENABLED:'false'})).status,404)
 assert.equal((await call('agent-a','',{STORE_RESELLER_FINANCE_ENABLED:'false'})).status,404)
 assert.equal((await call('agent-a','',{STORE_CHECKOUT_MODE:'disabled'})).status,404)
 const response=await call()
 assert.equal(response.status,200)
 assert.match(response.headers.get('cache-control'),/private, no-store/)
 const report=await response.json()
 assert.deepEqual(report,{evidence:'sandbox_only',scope:'approved_agent',payouts_enabled:false,items:[{currency:'NGN',admitted_checkouts:6,awaiting_verification:1,verified_unallocated:1,allocated:1,reversed:1,refunded_unallocated:1,needs_review:1},{currency:'USD',admitted_checkouts:1,awaiting_verification:1,verified_unallocated:0,allocated:0,reversed:0,refunded_unallocated:0,needs_review:0}]})
 assert.doesNotMatch(JSON.stringify(report),/order_id|buyer|intent|minor|merchant|tenant-a|alloc-1/)
 assert.deepEqual((await (await call('empty-agent')).json()).items,[])
 assert.equal((await (await call('agent-b')).json()).items[0].admitted_checkouts,1)
 assert.equal((await (await call('agent-a','',{STORE_TENANT_ID:'tenant-b'})).json()).items[0].admitted_checkouts,1)
 // Revoke just after authentication: the report query itself denies stale permission.
 sql.exec("UPDATE store_buyer_memberships SET active=0 WHERE tenant_id='tenant-a' AND buyer_subject='agent-a'")
 assert.equal(await resellerProgress(db,identity),null)
 assert.equal((await call()).status,401)
 sql.exec("UPDATE store_buyer_memberships SET active=1 WHERE tenant_id='tenant-a' AND buyer_subject='agent-a'; UPDATE store_reseller_storefronts SET state='suspended' WHERE tenant_id='tenant-a' AND agent_subject='agent-a'")
 assert.equal(await resellerProgress(db,identity),null)
 assert.equal((await call()).status,404)
 assert.ok(ssoReads>0)
})


test('purchase library hides an otherwise active grant if the order or payment snapshot no longer matches', async t => {
  const { db, sql, verify } = await downloadFixture(t)
  await verify()
  await grantPurchaseEntitlement(db, request)
  const handle = createPurchaseHandler({
    db,
    authenticate: async () => request,
    pay: { paymentStatus() { assert.fail('library must never contact Pay') } },
    files: { get() { assert.fail('library must never read R2') } },
  })
  const list = async () => {
    const response = await handle(new Request('https://store.example/v1/store/purchases', {
      headers: { Authorization: 'Bearer fixture' },
    }))
    assert.equal(response.status, 200)
    return (await response.json()).items
  }
  assert.equal((await list()).length, 1)
  for (const [column, altered, original] of [
    ['buyer_subject','buyer-b','buyer-a'],
    ['central_intent_id','other-intent','pay-intent'],
    ['sku','other-sku','demo'],
    ['amount_minor',3000,2500],
    ['currency','USD','NGN'],
  ]) {
    sql.prepare('UPDATE central_pay_orders SET '+column+'=?').run(altered)
    assert.deepEqual(await list(), [], column+' mismatch')
    sql.prepare('UPDATE central_pay_orders SET '+column+'=?').run(original)
    assert.equal((await list()).length, 1)
  }
  assert.equal(sql.prepare('SELECT COUNT(*) AS count FROM store_purchase_entitlements').get().count, 1)
})

test('receipt is never released if purchase identity changes during Pay verification', async t => {
  const { db, sql, verify } = await downloadFixture(t)
  await verify()
  await grantPurchaseEntitlement(db, request)
  const receipt={receipt_id:'fixture-receipt',amount_minor:2500,currency:'NGN',
    occurred_at:'2027-01-02T00:00:00Z',external_reference:'fixture-ref',merchant_name:'Fixture'}
  const handle=createPurchaseHandler({
    db,authenticate:async()=>request,
    pay:{async paymentStatus(){
      sql.exec("UPDATE store_verified_purchases SET sku='other-sku'")
      return {payment:succeededPayment,receipt}
    }},
    files:{get(){assert.fail('receipt may not read R2')}},
  })
  const response=await handle(new Request('https://store.example/v1/store/orders/order-1/receipt',{
    headers:{Authorization:'Bearer fixture'},
  }))
  assert.equal(response.status,409)
  assert.equal(await response.text(),'')
  assert.equal(sql.prepare('SELECT revoked_at FROM store_purchase_entitlements').get().revoked_at,null)
})

test('a refund cannot revoke a mismatched purchase during verification',async t=>{
  const {db,sql,verify}=await downloadFixture(t)
  await verify()
  await grantPurchaseEntitlement(db,request)
  const handle=createPurchaseHandler({
    db,authenticate:async()=>request,
    pay:{async paymentStatus(){
      sql.exec("UPDATE store_verified_purchases SET sku='other-sku'")
      return {payment:{...succeededPayment,status:'refunded'}}
    }},
  })
  assert.equal((await handle(new Request('https://store.example/v1/store/orders/order-1/receipt',{
    headers:{Authorization:'Bearer fixture'},
  }))).status,404)
  assert.equal(sql.prepare('SELECT refunded_at FROM store_verified_purchases').get().refunded_at,null)
  assert.equal(sql.prepare('SELECT revoked_at FROM store_purchase_entitlements').get().revoked_at,null)
})
