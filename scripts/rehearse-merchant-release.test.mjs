import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createStagingConfig } from './store-staging-config.mjs'
import { expectedMigrations, expectedTables, rehearsalCommands, rehearsalConfig, verifyLocalInventory } from './rehearse-merchant-release.mjs'

test('the rehearsal config has no live identifiers, remote binding or enabled route', () => {
  const cfg = rehearsalConfig('/checkout')
  for (const key of ['account_id', 'route', 'routes', 'env']) assert.equal(cfg[key], undefined)
  assert.equal(cfg.workers_dev, false)
  assert.equal(cfg.preview_urls, false)
  assert.equal(cfg.vars.STORE_REFUND_SWEEP_ENABLED, 'false')
  assert.equal(cfg.vars.STORE_CHECKOUT_MODE, 'disabled')
  assert.equal(cfg.vars.STORE_OIDC_CLIENT_ID, undefined)
  assert.equal(cfg.vars.STORE_TENANT_ID, undefined)
  assert.equal(cfg.d1_databases[0].database_id, '00000000-0000-4000-8000-000000000001')
  assert.equal(cfg.d1_databases[0].remote, undefined)
})

test('commands can only build dry-run or use explicitly local D1 state', () => {
  const commands = rehearsalCommands('/tmp/config', '/tmp/state', '/tmp/bundle')
  assert.deepEqual(commands.build, ['deploy', '--config', '/tmp/config', '--dry-run', '--outdir', '/tmp/bundle'])
  for (const command of [commands.migrate, commands.inspect('SELECT 1')]) {
    assert.equal(command[0], 'd1')
    assert.ok(command.includes('STORE_DB'))
    assert.ok(command.includes('--local'))
    assert.ok(command.includes('/tmp/state'))
    assert.ok(!command.includes('--remote'))
  }
})

test('the verifier rejects missing, added or duplicated migrations and tables', () => {
  assert.doesNotThrow(() => verifyLocalInventory(expectedMigrations, expectedTables))
  for (const ledger of [[], ['0002_merchant_sessions.sql'], [...expectedMigrations, expectedMigrations[1]]]) {
    assert.throws(() => verifyLocalInventory(ledger, expectedTables), /ledger/)
  }
  assert.throws(() => verifyLocalInventory(expectedMigrations, expectedTables.slice(1)), /schema/)
  assert.throws(() => verifyLocalInventory(expectedMigrations, [...expectedTables, 'store_unexpected']), /schema/)
})


test('staging inventory does not bind Pay unless sandbox checkout is explicitly requested', () => {
  const base = {
    accountId: 'a'.repeat(32), workerName: 'store-staging', databaseName: 'db-staging',
    databaseId: '00000000-0000-4000-8000-000000000001', bucketName: 'files-staging',
    tenantId: 'store-tenant', oidcClientId: 'store-client',
  }
  const guarded = createStagingConfig(base, '/checkout/apps/api')
  assert.equal(guarded.vars.STORE_CHECKOUT_MODE, 'disabled')
  assert.equal(guarded.vars.PAY_CLIENT_ID, undefined)
  assert.deepEqual(guarded.services, [])
  assert.throws(() => createStagingConfig({ ...base, enableSandboxCheckout: true }, '/checkout/apps/api'))
  const sandbox = createStagingConfig({ ...base, enableSandboxCheckout: true, payService: 'pay-staging',
    payClientId: 'pay-client' }, '/checkout/apps/api')
  assert.equal(sandbox.vars.STORE_CHECKOUT_MODE, 'sandbox')
  assert.deepEqual(sandbox.services, [{ binding: 'PAY_SANDBOX', service: 'pay-staging' }])
})

test('buyer enrollment is disabled by default and enabled only by explicit staging configuration',()=>{
 const base={accountId:'a'.repeat(32),workerName:'store-staging',databaseName:'db-staging',
  databaseId:'00000000-0000-4000-8000-000000000001',bucketName:'files-staging',tenantId:'store-tenant',oidcClientId:'store-client',includeBuyerAssets:true}
 assert.equal(createStagingConfig(base,'/checkout/apps/api').vars.STORE_BUYER_ENROLLMENT_ENABLED,'false')
 const cfg=createStagingConfig({...base,enableBuyerEnrollment:true},'/checkout/apps/api')
 assert.equal(cfg.vars.STORE_BUYER_ENROLLMENT_ENABLED,'true')
 assert.equal(cfg.vars.STORE_CHECKOUT_MODE,'disabled')
 assert.ok(cfg.assets.run_worker_first.includes('/ready/account'))
})
