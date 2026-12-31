import { createHash } from 'node:crypto'
import { spawnSync } from 'node:child_process'
import { mkdir, mkdtemp, readFile, readdir, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, isAbsolute, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const root = fileURLToPath(new URL('../', import.meta.url))
export const approvedWranglerVersion = '4.170.0'
export const expectedMigrations = [
  "0001_central_pay_orders.sql",
  "0002_verified_pay_purchases.sql",
  "0003_purchase_entitlements.sql",
  "0004_store_memberships.sql",
  "0005_purchase_library_index.sql",
  "0006_sandbox_checkout_sessions.sql",
  "0007_refund_reconciliation.sql",
  "0008_buyer_order_history.sql",
  "0009_merchant_catalog_drafts.sql",
  "0010_catalog_submissions.sql",
  "0011_catalog_review_decisions.sql",
  "0012_pay_catalog_matches.sql",
  "0013_sandbox_catalog_publication.sql",
  "0014_sandbox_checkout_admission.sql",
  "0015_sandbox_catalog_audit.sql",
  "0016_merchant_inventory_counts.sql",
  "0017_merchant_onboarding.sql",
  "0018_merchant_access_history.sql",
  "0019_merchant_sales_attribution.sql",
  "0020_private_merchant_assets.sql",
  "0021_merchant_asset_revisions.sql",
  "0022_store_preferences.sql",
  "0023_buyer_saved_products.sql",
  "0024_catalog_discovery_metadata.sql",
  "0025_order_quote_cancellation.sql",
  "0026_public_catalog_visibility.sql",
  "0027_reseller_storefronts.sql",
  "0028_reseller_quote_attribution.sql",
  "0029_reseller_financial_policy.sql",
  "0030_reseller_curated_products.sql",
  "0031_public_handoff_quote_snapshot.sql"
]
export const expectedTables = [
  "central_pay_orders",
  "store_buyer_memberships",
  "store_buyer_preferences",
  "store_catalog",
  "store_catalog_drafts",
  "store_catalog_pay_matches",
  "store_catalog_reviewers",
  "store_catalog_submissions",
  "store_download_assets",
  "store_inventory_counts",
  "store_merchant_access_history",
  "store_merchant_applications",
  "store_merchant_asset_revisions",
  "store_merchant_assets",
  "store_merchant_owners",
  "store_pay_catalog_observations",
  "store_public_catalog_events",
  "store_purchase_entitlements",
  "store_refund_sweep_state",
  "store_reseller_allocations",
  "store_reseller_fee_policies",
  "store_reseller_storefronts",
  "store_sandbox_catalog_audit",
  "store_sandbox_checkout_sessions",
  "store_saved_products",
  "store_verified_purchases"
]
const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex')

export function rehearsalConfig(repoRoot) {
  return {
    name: 'domislink-store-merchant-rehearsal-local',
    main: join(repoRoot, 'apps/api/worker.mjs'),
    compatibility_date: '2026-11-01',
    workers_dev: false,
    preview_urls: false,
    vars: { STORE_CHECKOUT_MODE: 'disabled', STORE_REFUND_SWEEP_ENABLED: 'false' },
    d1_databases: [{
      binding: 'STORE_DB', database_name: 'domislink-store-merchant-rehearsal-local',
      database_id: '00000000-0000-4000-8000-000000000001',
      migrations_dir: join(repoRoot, 'apps/api/migrations'),
    }],
  }
}

export function rehearsalCommands(config, state, bundle) {
  const flags = ['--config', config]
  return {
    build: ['deploy', ...flags, '--dry-run', '--outdir', bundle],
    migrate: ['d1', 'migrations', 'apply', 'STORE_DB', ...flags, '--local', '--persist-to', state],
    inspect: (sql) => ['d1', 'execute', 'STORE_DB', ...flags, '--local', '--persist-to', state, '--json', '--command', sql],
  }
}

function offlineEnv(directory) {
  // Avoid inheriting login tokens, account IDs, proxy configuration or CLI overrides.
  const keys = ['PATH', 'Path', 'SystemRoot', 'SYSTEMROOT', 'WINDIR', 'ComSpec', 'PATHEXT',
    'LD_LIBRARY_PATH', 'DYLD_LIBRARY_PATH', 'LANG', 'LC_ALL']
  const clean = Object.fromEntries(keys.filter((key) => process.env[key]).map((key) => [key, process.env[key]]))
  return {
    ...clean, HOME: directory, USERPROFILE: directory,
    XDG_CONFIG_HOME: directory, XDG_CACHE_HOME: directory,
    TMPDIR: directory, TMP: directory, TEMP: directory,
    CI: 'true', NO_COLOR: '1', WRANGLER_SEND_METRICS: 'false',
  }
}

export function verifyLocalInventory(ledger, tables) {
  const same = (left, right) => Array.isArray(left) && left.length === right.length &&
    left.every((name, index) => name === right[index])
  if (!same(ledger, expectedMigrations)) throw new Error('Unexpected local migration ledger')
  if (!same(tables, expectedTables)) throw new Error('Unexpected local Store schema')
}

function lastRows(stdout) {
  const parsed = JSON.parse(stdout)
  if (!Array.isArray(parsed) || parsed.length !== 1 || parsed[0].success !== true || !Array.isArray(parsed[0].results)) {
    throw new Error('Wrangler did not return a verified local query result')
  }
  return parsed[0].results.map((row) => row.name)
}

async function main(binArgument) {
  if (!binArgument || !isAbsolute(binArgument)) {
    throw new Error(`Supply the absolute path to an installed Wrangler ${approvedWranglerVersion} JS entry`)
  }
  const app = await realpath(binArgument)
  if (!/\.(?:c?js|mjs)$/.test(app)) throw new Error('Expected a Wrangler JavaScript entry')
  const work = await mkdtemp(join(tmpdir(), 'store-merchant-rehearsal-'))
  try {
    const home = join(work, 'home'), configPath = join(work, 'wrangler.json')
    const state = join(work, 'local-d1'), bundle = join(work, 'bundle')
    await mkdir(home)
    await writeFile(configPath, JSON.stringify(rehearsalConfig(root), null, 2))
    const opts = { cwd: work, env: offlineEnv(home), encoding: 'utf8', shell: false,
      timeout: 60000, maxBuffer: 4 * 1024 * 1024 }
    const run = (args) => {
      const result = spawnSync(process.execPath, [app, ...args], opts)
      if (result.status !== 0) {
        throw new Error(`Wrangler ${args.slice(0, 2).join(' ')} failed: ${result.error?.message || result.stderr || result.stdout}`)
      }
      return result.stdout
    }
    if (run(['--version']).trim() !== approvedWranglerVersion) throw new Error('Wrangler version mismatch')
    const commands = rehearsalCommands(configPath, state, bundle)
    run(commands.build)
    run(commands.migrate)
    const readLedger = () => lastRows(run(commands.inspect('SELECT name FROM d1_migrations ORDER BY id')))
    const readTables = () => lastRows(run(commands.inspect("SELECT name FROM sqlite_schema WHERE type='table' AND (name GLOB 'store_*' OR name='central_pay_orders') ORDER BY name")))
    const migrations = readLedger(), tables = readTables()
    verifyLocalInventory(migrations, tables)
    run(commands.migrate)
    verifyLocalInventory(readLedger(), readTables())

    const modules = (await readdir(bundle)).filter((name) => /\.(?:js|mjs)$/.test(name))
    if (modules.length !== 1) throw new Error('Expected one bundled Worker module')
    const artifact = join(bundle, modules[0])
    if (dirname(artifact) !== bundle) throw new Error('Unexpected module location')
    const inputs = await Promise.all(expectedMigrations.map(async (name) => [name, sha256(await readFile(join(root, 'apps/api/migrations', name)))]))
    console.log(JSON.stringify({
      mode: 'local-only',
      wrangler: approvedWranglerVersion,
      checkoutEnabled: false,
      uploaded: false,
      bundle: { name: modules[0], sha256: sha256(await readFile(artifact)) },
      migrations,
      migrationSha256: Object.fromEntries(inputs),
      tables,
      migrationRerun: 'no duplicate ledger entries',
    }, null, 2))
  } finally {
    await rm(work, { recursive: true, force: true })
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (process.argv.length !== 3) {
    console.error('Usage: node scripts/rehearse-merchant-release.mjs /absolute/path/to/wrangler/bin/wrangler.js')
    process.exitCode = 1
  } else {
    await main(process.argv[2]).catch((error) => {
      console.error(error.message)
      process.exitCode = 1
    })
  }
}
