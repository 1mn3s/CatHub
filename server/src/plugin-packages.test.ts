import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve, sep } from 'node:path'

const directory = mkdtempSync(join(tmpdir(), 'cathub-plugin-packages-'))
process.env.DATA_DIR = directory
process.env.CATSTUDY_MODE = 'AUTHENTICATED'
process.env.CATSTUDY_LOCAL_OWNER_ID = ''
const installer = await import('./modules/plugins/installer.js')
const service = await import('./modules/plugins/service.js')
const { SUITE_PLUGINS } = await import('./modules/plugins/registry.js')
const { db } = await import('./persistence/connection.js')
const { APP_VERSION } = await import('./version.js')
db.prepare('INSERT INTO users(id,username,password_hash,created_at) VALUES(?,?,?,?)').run('plugin-owner', 'plugin-owner', '!test!', new Date().toISOString())

function envelope(id = 'package-test', version = '0.1.0', text = 'original', minCoreVersion = APP_VERSION) {
  const manifest = { ...SUITE_PLUGINS[0], id, version, route: `#/plugins/${id}`, defaultEnabled: true, distribution: { ...SUITE_PLUGINS[0].distribution, minCoreVersion, sha256: null }, entry: 'index.html' }
  const files = { 'index.html': `<html><head></head><body>${text}</body></html>` }
  const sha256 = createHash('sha256').update(JSON.stringify({ manifest, files })).digest('hex')
  return { format: 'cathub-plugin-package', schemaVersion: 1, manifest, files, sha256 }
}
const install = (data: ReturnType<typeof envelope>) => installer.installPluginFromPackageText('plugin-owner', JSON.stringify(data), { sourceKind: 'import' })

test('packages reject malformed payloads, schema gaps, traversal and incompatible Core versions', () => {
  for (const source of ['null', '[]', '{}', '{']) assert.throws(() => installer.parseAndValidatePluginPackage(source))
  assert.throws(() => install(envelope('package-test', '0.1.0', 'invalid', '99.0.0')), /requer CatHub/)
  const malformed = envelope()
  delete (malformed.manifest as Partial<typeof malformed.manifest>).settingsSchema
  assert.throws(() => install(malformed), /settingsSchema/)
  const traversal = envelope()
  Object.assign(traversal.files, { '../escape.js': 'bad' })
  assert.throws(() => install(traversal), /inseguro/)
})

test('updating packages preserves disabled state and settings; a failed commit restores previous files', () => {
  install(envelope())
  service.updatePluginState('plugin-owner', 'package-test', { enabled: false, config: { customValue: 'preserved' } })
  install(envelope('package-test', '0.2.0', 'updated'))
  assert.equal(service.getPlugin('plugin-owner', 'package-test').version, '0.2.0')
  assert.equal(service.getPlugin('plugin-owner', 'package-test').enabled, false)
  assert.equal(service.getPlugin('plugin-owner', 'package-test').config.customValue, 'preserved')
  db.exec("CREATE TEMP TRIGGER reject_plugin_update BEFORE UPDATE ON installed_plugins BEGIN SELECT RAISE(ABORT, 'test storage failure'); END")
  try { assert.throws(() => install(envelope('package-test', '0.3.0', 'must roll back')), /test storage failure/) }
  finally { db.exec('DROP TRIGGER reject_plugin_update') }
  assert.match(installer.readInstalledPluginAsset('plugin-owner', 'package-test', 'index.html').content.toString(), /updated/)
  assert.equal(service.getPlugin('plugin-owner', 'package-test').version, '0.2.0')
})

test('suite state and namespaced settings are inherited by all installed submodules', () => {
  const suite = SUITE_PLUGINS.find(plugin => plugin.id === 'catstem')!
  const data = envelope(suite.id)
  data.manifest = { ...data.manifest, ...suite, distribution: { ...suite.distribution, sha256: null }, entry: 'index.html' }
  data.sha256 = createHash('sha256').update(JSON.stringify({ manifest: data.manifest, files: data.files })).digest('hex')
  install(data)
  service.updatePluginState('plugin-owner', suite.id, { enabled: false, config: { 'catcalculator.precision': 4 } })
  assert.ok(service.listAllSubmodules('plugin-owner').filter(module => module.suiteId === suite.id).every(module => module.installed && !module.enabled))
  assert.equal(service.getPlugin('plugin-owner', 'catcalculator').config.precision, 4)
})

test('science consolidation preserves legacy settings, disabled state and other users across updates', () => {
  const suite = SUITE_PLUGINS.find(plugin => plugin.id === 'catstem')!
  const userId = 'science-owner'
  db.prepare('INSERT INTO users(id,username,password_hash,created_at) VALUES(?,?,?,?)').run(userId, userId, '!test!', new Date().toISOString())
  const sciencePackage = (id: string, ids: string[], version = '0.3.0') => {
    const pkg = envelope(id, version)
    pkg.manifest = { ...pkg.manifest, ...suite, id, version, route: `#/plugins/${id}`, modules: suite.modules!.filter(module => ids.includes(module.id)), distribution: { ...suite.distribution, sha256: null }, entry: 'index.html' }
    pkg.sha256 = createHash('sha256').update(JSON.stringify({ manifest: pkg.manifest, files: pkg.files })).digest('hex')
    return pkg
  }
  installer.installPluginFromPackageText(userId, JSON.stringify(sciencePackage('catstem', ['catcalculator', 'catmath', 'catstatistics', 'catconverter'])), { sourceKind: 'import' })
  assert.equal(service.getPlugin(userId, 'catphysics').installed, false, 'Old CatSTEM does not contain the new tools')
  installer.installPluginFromPackageText(userId, JSON.stringify(sciencePackage('catsciencelab', ['catchemistry', 'catphysics'])), { sourceKind: 'import' })
  service.updatePluginState(userId, 'catsciencelab', { enabled: false, config: { 'catphysics.experiment': { gravity: 4.2 }, unrelated: 'keep original' } })
  service.updatePluginState(userId, 'catstem', { enabled: false, config: { 'catcalculator.precision': 7 } })
  assert.equal(service.getPlugin(userId, 'catphysics').enabled, false)
  assert.deepEqual(service.getPlugin(userId, 'catphysics').config.experiment, { gravity: 4.2 })
  assert.ok(service.listPlugins(userId).some(plugin => plugin.id === 'catsciencelab'), 'Existing installation stays accessible before upgrade')

  const unified = sciencePackage('catstem', suite.modules!.map(module => module.id), suite.version)
  installer.installPluginFromPackageText(userId, JSON.stringify(unified), { sourceKind: 'import' })
  assert.equal(service.getPlugin(userId, 'catstem').enabled, false)
  assert.equal(service.getPlugin(userId, 'catcalculator').config.precision, 7)
  assert.deepEqual(service.getPlugin(userId, 'catphysics').config.experiment, { gravity: 4.2 })
  assert.equal(service.getPlugin(userId, 'catstem').config.unrelated, undefined)
  assert.equal(service.getPlugin('plugin-owner', 'catphysics').config.experiment, undefined, 'Settings stay within their user')
  assert.ok(!service.listPlugins(userId).some(plugin => plugin.id === 'catsciencelab'), 'Only the unified suite is shown after upgrade')
  assert.equal(service.getPlugin(userId, 'catsciencelab').config.unrelated, 'keep original', 'Legacy data is retained')
  assert.ok(service.listAllSubmodules(userId).filter(module => module.suiteId === 'catstem').every(module => module.installed && !module.enabled))
  service.updatePluginState(userId, 'catstem', { enabled: true, config: { 'catphysics.experiment': { gravity: 9.8 } } })
  installer.installPluginFromPackageText(userId, JSON.stringify(unified), { sourceKind: 'import' })
  assert.deepEqual(service.getPlugin(userId, 'catphysics').config.experiment, { gravity: 9.8 }, 'Reinstall does not overwrite newer settings')
})

test('remote installation checks the requested ID, catalogue hash, size and redirects', async () => {
  const pkg = envelope('remote-plugin')
  const mock = (response: () => Response) => (async () => response()) as typeof fetch
  await assert.rejects(() => installer.downloadAndInstallPlugin('plugin-owner', 'wrong-plugin', { overrideUrl: 'https://plugins.example/package.json', fetchFn: mock(() => Response.json(pkg)) }), /não corresponde/)
  await assert.rejects(() => installer.downloadAndInstallPlugin('plugin-owner', 'remote-plugin', { overrideUrl: 'https://plugins.example/package.json', fetchFn: mock(() => new Response(null, { status: 302, headers: { location: 'https://127.0.0.1/internal' } })) }), /público/)
  await assert.rejects(() => installer.downloadAndInstallPlugin('plugin-owner', 'remote-plugin', { overrideUrl: 'https://plugins.example/package.json', fetchFn: mock(() => new Response('{}', { headers: { 'content-length': String(16 * 1024 * 1024) } })) }), /limite/)
  installer.updatePluginCatalogSettings('plugin-owner', { catalogUrl: 'https://plugins.example/catalog.json' })
  const entry = { id: pkg.manifest.id, name: pkg.manifest.name, version: pkg.manifest.version, fileName: 'remote-plugin.json', manifest: pkg.manifest, sha256: 'a'.repeat(64), sizeBytes: 100 }
  await assert.rejects(() => installer.downloadAndInstallPlugin('plugin-owner', 'remote-plugin', { fetchFn: (async url => String(url).endsWith('catalog.json') ? Response.json({ packages: [entry] }) : Response.json(pkg)) as typeof fetch }), /difere do catálogo/)
  assert.ok(service.listPlugins('plugin-owner').some(plugin => plugin.id === pkg.manifest.id && !plugin.installed))
})

test('community settings survive backup restoration before the package is reinstalled', async () => {
  const { exportPlugins, importPlugins } = await import('./modules/plugins/backup.js')
  const pkg = envelope('portable-plugin')
  install(pkg)
  service.updatePluginState('plugin-owner', 'portable-plugin', { enabled: false, config: { savedWork: 'keep me' } })
  const backup = exportPlugins('plugin-owner')
  installer.uninstallPluginPackage('plugin-owner', 'portable-plugin')
  importPlugins('plugin-owner', backup)
  install(pkg)
  assert.equal(service.getPlugin('plugin-owner', 'portable-plugin').config.savedWork, 'keep me')
  assert.equal(service.getPlugin('plugin-owner', 'portable-plugin').enabled, false)
})

after(() => { db.close(); assert.ok(resolve(directory).startsWith(resolve(tmpdir()) + sep + 'cathub-plugin-packages-')); rmSync(directory, { recursive: true, force: true }) })
