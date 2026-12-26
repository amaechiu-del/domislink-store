import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { verifyCloudflareOnly } from './verify-cloudflare-only.mjs'

async function fixture(t) {
  const root = await mkdtemp(join(tmpdir(), 'store-cloudflare-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  await mkdir(join(root, 'apps', 'web'), { recursive: true })
  for (const name of ['package.json', 'package-lock.json']) await writeFile(join(root, name), '{}')
  await writeFile(join(root, 'apps', 'web', 'index.js'), 'export const binding = "D1"')
  return root
}

test('accepts Cloudflare-backed application and ignores generated output', async t => {
  const root = await fixture(t)
  await mkdir(join(root, 'apps', 'web', 'dist'))
  await writeFile(join(root, 'apps', 'web', 'dist', 'old.js'), 'supabase')
  assert.deepEqual(await verifyCloudflareOnly(root, {}), { cloudflareOnly: true })
})
test('rejects legacy imported clients, dependencies and configuration', async t => {
  const root = await fixture(t)
  for (const [path, value] of [['apps/web/index.js', 'import "pocketbase"'], ['package-lock.json', '{"node_modules/@supabase/supabase-js":{}}']]) {
    await writeFile(join(root, path), value)
    await assert.rejects(verifyCloudflareOnly(root, {}), error => error.message.includes(path))
  }
})
test('rejects configured legacy environment names without leaking values', async t => {
  const root = await fixture(t)
  await assert.rejects(verifyCloudflareOnly(root, { VITE_SUPABASE_URL: 'private-test-value' }), error =>
    error.message.includes('VITE_SUPABASE_URL') && !error.message.includes('private-test-value'))
})
