import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const tempDir = mkdtempSync(join(tmpdir(), 'cathub-ecosystem-'))
process.env.DATA_DIR = tempDir
process.env.CATSTUDY_MODE = 'AUTHENTICATED'
process.env.PUBLIC_ORIGIN = 'http://localhost:5173'
process.env.CATSTUDY_LOCAL_OWNER_ID = ''

const { createApp } = await import('./app.js')
const resourceService = await import('./modules/resources/service.js')
const resourceSecurity = await import('./modules/resources/security.js')
const runtimeService = await import('./modules/plugin-runtime/service.js')
const { db } = await import('./persistence/connection.js')

const app = createApp()
let sessionCookie = ''

async function ensureAuthCookie() {
  if (sessionCookie) return sessionCookie
  const res = await app.request('/api/auth/setup', {
    method: 'POST',
    headers: { origin: 'http://localhost:5173', 'content-type': 'application/json' },
    body: JSON.stringify({ username: 'ecoowner', password: 'strong-password-456' })
  })
  sessionCookie = (res.headers.get('set-cookie') || '').split(';')[0]
  return sessionCookie
}

async function apiJson<T = Record<string, unknown>>(path: string, init?: RequestInit) {
  const cookie = await ensureAuthCookie()
  const res = await app.request(path, {
    ...init,
    headers: {
      origin: 'http://localhost:5173',
      cookie,
      'content-type': 'application/json',
      ...(init?.headers ?? {})
    }
  })
  const body = (await res.json()) as T
  return { status: res.status, body }
}

test('Plugin Registry exposes 11 suites wrapping 41 modules with sciences unified in CatSTEM', async () => {
  const res = await apiJson<{
    plugins: Array<{ id: string; lifecycle: string; tier?: string; enabled: boolean; modules?: unknown[] }>
    modules: Array<{ id: string; suiteId?: string; enabled: boolean }>
  }>('/api/plugins')
  assert.equal(res.status, 200)
  assert.ok(res.body.plugins.length >= 15)
  assert.equal(res.body.modules.length, 41)

  const coreCount = res.body.plugins.filter((p) => p.lifecycle === 'core').length
  const featuredCount = res.body.plugins.filter((p) => p.tier === 'featured').length
  const specializedCount = res.body.plugins.filter((p) => p.tier === 'specialized' && p.modules?.length).length
  assert.equal(coreCount, 3)
  assert.equal(featuredCount, 9)
  assert.equal(specializedCount, 3)
  const science = res.body.plugins.find(p => p.id === 'catstem')!
  assert.equal(science.modules?.length, 15)
  assert.ok(res.body.modules.filter(m => ['catchemistry', 'catphysics', 'catastronomy', 'catweather', 'catdatabase'].includes(m.id)).every(m => m.suiteId === 'catstem'))
  assert.equal(res.body.modules.find(m => m.id === 'catresearch')?.suiteId, 'catknowledge')
  assert.equal(res.body.modules.find(m => m.id === 'cateconomy')?.suiteId, 'catmarkets')

  // Optional suites start disabled by default so startup remains lightweight.
  assert.ok(res.body.plugins.filter((p) => p.lifecycle === 'experimental').every((p) => p.enabled === false))

  // Suite-scoped resource listing aggregates member module resources (e.g., CatLingua)
  const linguaResources = await apiJson<{ resources: Array<{ pluginId: string }> }>('/api/resources?pluginId=catlingua')
  assert.equal(linguaResources.status, 200)
  assert.ok(linguaResources.body.resources.some((r) => r.pluginId === 'catdictionary'))
  assert.ok(linguaResources.body.resources.some((r) => r.pluginId === 'catgrammar'))

  // Toggle and save settings on both suites and underlying modules
  const updated = await apiJson<{ plugin: { id: string; enabled: boolean; config: { defaultLanguage?: string } } }>(
    '/api/plugins/catpedia',
    { method: 'PATCH', body: JSON.stringify({ enabled: true, config: { defaultLanguage: 'en' } }) }
  )
  assert.equal(updated.status, 200)
  assert.equal(updated.body.plugin.enabled, true)
  assert.equal(updated.body.plugin.config.defaultLanguage, 'en')

  const updatedSuite = await apiJson<{ plugin: { id: string; enabled: boolean } }>(
    '/api/plugins/catstem',
    { method: 'PATCH', body: JSON.stringify({ enabled: true }) }
  )
  assert.equal(updatedSuite.status, 200)
  assert.equal(updatedSuite.body.plugin.enabled, true)

  // Distribution catalog metadata ready for future standalone site
  const catalog = await apiJson<{ schemaVersion: number; suites: unknown[]; packages: unknown[] }>('/api/plugins/catalog')
  assert.equal(catalog.status, 200)
  assert.equal(catalog.body.schemaVersion, 2)
  assert.equal(catalog.body.suites.length, 11)
  assert.equal(catalog.body.packages.length, 56)
})

test('Manifest validator rejects unsafe routes, invalid IDs, and unknown permissions', async () => {
  const bad = await apiJson<{ valid: boolean; errors: string[] }>('/api/plugins/validate-manifest', {
    method: 'POST',
    body: JSON.stringify({
      id: '../evil',
      name: 'Evil',
      description: 'Bad manifest',
      version: 'not-semver',
      category: 'tech',
      route: '#/plugins/../../etc/passwd',
      connectivity: 'offline',
      license: { spdx: 'MIT', name: 'MIT', redistributionNotes: '' },
      platforms: { windows: 'full', linux: 'full', web: 'full', android: 'full' },
      permissions: ['root:shell']
    })
  })
  assert.equal(bad.status, 400)
  assert.equal(bad.body.valid, false)
  assert.ok(bad.body.errors.length >= 3)
})

test('Resource Manager downloads with SHA-256 verification, rejects tampered hashes, imports manually, and deletes', async () => {
  await ensureAuthCookie()
  const owner = db.prepare('SELECT id FROM users LIMIT 1').get() as { id: string }

  const payload = Buffer.from('CatHub offline dictionary sample content v1')
  const goodSha = createHash('sha256').update(payload).digest('hex')

  // Tampered hash must be rejected and not installed
  const failedState = await resourceService.startResourceDownload(owner.id, 'hunspell-en-us', {
    overrideUrl: 'https://example.test/en_US.dic',
    expectedSha256: '0000000000000000000000000000000000000000000000000000000000000000',
    awaitCompletion: true,
    fetchFn: async () =>
      new Response(payload, {
        status: 200,
        headers: { 'content-length': String(payload.byteLength) }
      })
  })
  assert.equal(failedState.status, 'error')
  assert.match(failedState.error || '', /SHA-256/)

  // Valid hash installs cleanly
  const okState = await resourceService.startResourceDownload(owner.id, 'hunspell-en-us', {
    overrideUrl: 'https://example.test/en_US.dic',
    expectedSha256: goodSha,
    awaitCompletion: true,
    fetchFn: async () =>
      new Response(payload, {
        status: 200,
        headers: { 'content-length': String(payload.byteLength) }
      })
  })
  assert.equal(okState.status, 'installed')
  assert.equal(okState.percent, 100)

  // Manual import works and reports SHA-256
  const manual = await resourceService.importManualResource(owner.id, {
    pluginId: 'catdictionary',
    name: 'Meu Dicionário Offline',
    fileName: 'custom-dict.json',
    buffer: Buffer.from('{"gato":{"definition":"Mamífero felino doméstico"}}')
  })
  assert.equal(manual.verified, true)
  assert.equal(manual.sha256.length, 64)

  const listed = await apiJson<{
    resources: Array<{ id: string; installed: boolean; verified: boolean }>
    storage: { usedBytes: number; installedCount: number }
  }>('/api/resources')
  assert.equal(listed.status, 200)
  assert.ok(listed.body.storage.installedCount >= 2)
  assert.ok(listed.body.storage.usedBytes > 0)
  assert.equal(listed.body.resources.find((r) => r.id === 'hunspell-en-us')?.installed, true)

  // Delete resource cleans file and DB
  const deleted = await apiJson<{ deleted: boolean }>('/api/resources/hunspell-en-us', {
    method: 'DELETE'
  })
  assert.equal(deleted.status, 200)
  assert.equal(deleted.body.deleted, true)
})

test('Security controls prevent path traversal, unsafe origins, SSRF metadata, and non-opted-in terminal exec', async () => {
  assert.throws(() => resourceSecurity.safeResolveInside(tempDir, '..', 'escape.txt'), /path traversal/i)
  assert.throws(() => resourceSecurity.validateResourceDownloadUrl('http://evil.com/file.bin'), /HTTPS/)
  assert.throws(() => resourceSecurity.validateResourceDownloadUrl('https://untrusted.example.com/x.bin'), /Origem não autorizada/)
  assert.throws(() => resourceSecurity.validateCustomStorageDir('C:\\Windows\\System32'), /sistema/i)

  await assert.rejects(
    () => runtimeService.executeSafeProxy({ url: 'http://169.254.169.254/latest/meta-data' }),
    /anti-SSRF/i
  )

  // Terminal exec blocked by default (opt-in required)
  const blockedTerm = await apiJson<{ error: string }>('/api/plugin-runtime/terminal/exec', {
    method: 'POST',
    body: JSON.stringify({ command: 'node -v' })
  })
  assert.equal(blockedTerm.status, 403)

  // Opt-in allows allowlisted command, still blocks arbitrary commands
  await apiJson('/api/plugins/catterminal', {
    method: 'PATCH',
    body: JSON.stringify({ config: { enableLocalHostCommands: true } })
  })
  const okTerm = await apiJson<{ exitCode: number; stdout: string }>('/api/plugin-runtime/terminal/exec', {
    method: 'POST',
    body: JSON.stringify({ command: 'node -v' })
  })
  assert.equal(okTerm.status, 200)
  assert.equal(okTerm.body.exitCode, 0)
  assert.ok(okTerm.body.stdout.startsWith('v'))

  const arbitraryTerm = await apiJson<{ error: string }>('/api/plugin-runtime/terminal/exec', {
    method: 'POST',
    body: JSON.stringify({ command: 'rm -rf /' })
  })
  assert.equal(arbitraryTerm.status, 403)

  // Network interfaces & capabilities work safely
  const ifaces = await apiJson<{ interfaces: unknown[] }>('/api/plugin-runtime/network/interfaces')
  assert.equal(ifaces.status, 200)
  assert.ok(Array.isArray(ifaces.body.interfaces))

  process.on('exit', () => {
    try {
      rmSync(tempDir, { recursive: true, force: true })
    } catch {}
  })
})

test('External plugin package installer verifies SHA-256, rejects tampered packages, serves assets, and uninstalls cleanly', async () => {
  const manifest = {
    id: 'cat-community-demo',
    name: 'CatCommunity Demo',
    shortName: 'Demo',
    tagline: 'Plugin comunitário de teste',
    description: 'Plugin externo isolado para validar instalação, assets e desinstalação.',
    category: 'productivity',
    version: '1.0.0',
    lifecycle: 'experimental',
    tier: 'specialized',
    icon: 'sparkles',
    route: '#/plugins/cat-community-demo',
    defaultEnabled: true,
    connectivity: 'offline',
    platforms: { windows: 'full', linux: 'full', web: 'full', android: 'full' },
    license: { spdx: 'MIT', name: 'MIT', redistributionNotes: 'Open source' },
    dependencies: [],
    permissions: ['storage', 'notes:write'],
    capabilities: ['Criação de notas'],
    integrations: ['notes'],
    settingsSchema: [],
    resourceIds: [],
    entry: 'index.html',
    distribution: { packageName: '@community/demo', extractable: true, minCoreVersion: '1.3.0', sha256: null, catalogUrl: null },
    statusNotes: { implemented: ['Demo'], pending: [] }
  }
  const files = { 'index.html': '<!doctype html><html><body>Hello CatHub Sandbox</body></html>' }
  const goodSha = createHash('sha256').update(JSON.stringify({ manifest, files }), 'utf8').digest('hex')

  // Tampered SHA-256 must fail
  const tampered = await apiJson<{ error: string }>('/api/plugins/import', {
    method: 'POST',
    body: JSON.stringify({
      format: 'cathub-plugin-package',
      schemaVersion: 1,
      sha256: 'deadbeef',
      manifest,
      files
    })
  })
  assert.equal(tampered.status, 400)
  assert.match(tampered.body.error, /SHA-256/)

  // Valid package installs cleanly
  const installed = await apiJson<{ plugin: { id: string; installed: boolean; entryUrl: string } }>('/api/plugins/import', {
    method: 'POST',
    body: JSON.stringify({
      format: 'cathub-plugin-package',
      schemaVersion: 1,
      sha256: goodSha,
      manifest,
      files
    })
  })
  assert.equal(installed.status, 201)
  assert.equal(installed.body.plugin.installed, true)
  assert.equal(installed.body.plugin.entryUrl, '/api/plugins/installed/cat-community-demo/files/index.html')

  // Serves sandboxed HTML asset safely
  const cookie = await ensureAuthCookie()
  const assetRes = await app.request(installed.body.plugin.entryUrl, {
    headers: { origin: 'http://localhost:5173', cookie }
  })
  assert.equal(assetRes.status, 200)
  assert.match(await assetRes.text(), /Hello CatHub Sandbox/)

  // Uninstalls cleanly
  const removed = await apiJson<{ uninstalled: boolean }>('/api/plugins/cat-community-demo/uninstall', {
    method: 'DELETE'
  })
  assert.equal(removed.status, 200)
  assert.equal(removed.body.uninstalled, true)
})
