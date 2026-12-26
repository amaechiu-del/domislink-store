import { readdir, readFile } from 'node:fs/promises'
import { join, relative, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

const legacy = /supabase|pocketbase/i
const ignored = new Set(['node_modules', 'dist', 'build', '.git', '.wrangler'])
const source = /\.(?:[cm]?[jt]sx?|jsonc?|sql|html|css|toml|ya?ml)$/i

export async function verifyCloudflareOnly(root, env = process.env) {
  const violations = []
  async function scan(path) {
    for (const entry of await readdir(path, { withFileTypes: true })) {
      if (ignored.has(entry.name)) continue
      const file = join(path, entry.name)
      if (entry.isDirectory()) await scan(file)
      else if (entry.isFile() && (source.test(entry.name) || /^\.env(?:\.|$)/.test(entry.name))) {
        if (legacy.test(await readFile(file, 'utf8'))) violations.push(relative(root, file))
      }
    }
  }
  for (const file of ['package.json', 'package-lock.json']) {
    if (legacy.test(await readFile(join(root, file), 'utf8'))) violations.push(file)
  }
  await scan(join(root, 'apps'))
  for (const name of Object.keys(env)) {
    if (legacy.test(name) && env[name]) violations.push('environment variable: ' + name)
  }
  if (violations.length) throw new Error('Legacy backend configuration detected: ' + violations.join(', '))
  return { cloudflareOnly: true }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try { console.log(JSON.stringify(await verifyCloudflareOnly(process.cwd()))) }
  catch (error) { console.error(error.message); process.exitCode = 1 }
}
