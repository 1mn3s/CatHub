import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve, sep } from 'node:path'

assert.equal(process.platform, 'win32')
const root = resolve(import.meta.dirname, '..')
const directory = mkdtempSync(join(tmpdir(), 'cathub-windows-update-'))
const version = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).version
const installer = join(root, 'installer/dist/CatHub-Instalador.exe')
const app = join(root, 'src-tauri/target/release/CatHub.exe')
try {
  const harness = join(directory, 'UpdateHarness.exe')
  execFileSync(process.env.CSC_PATH || 'C:\\Windows\\Microsoft.NET\\Framework64\\v4.0.30319\\csc.exe', [
    '/nologo', '/target:exe', '/platform:x64', `/out:${harness}`, join(root, 'scripts/windows-update-harness.cs')
  ], { windowsHide: true })
  const marker = join(directory, 'survival.txt')
  execFileSync(harness, [app, marker], { windowsHide: true, timeout: 20000 })
  assert.equal(readFileSync(marker, 'utf8'), 'survived', 'Updater must survive shutting down the desktop job')
  const installDir = join(directory, 'app with spaces')
  const dataDir = join(directory, 'existing data')
  mkdirSync(installDir)
  mkdirSync(dataDir)
  writeFileSync(join(dataDir, 'preserve.txt'), 'Personal data must remain intact')
  writeFileSync(join(installDir, 'CatHub.exe'), 'Old executable placeholder')
  execFileSync(installer, [
    '--silent', '--update', '--no-shortcuts', '--no-registry',
    `--install-dir=${installDir}`, `--data-dir=${dataDir}`,
    `--upload-dir=${join(dataDir, 'uploads')}`, `--runtime-dir=${join(directory, 'runtime')}`
  ], { windowsHide: true, timeout: 120000 })
  assert.equal(readFileSync(join(dataDir, 'preserve.txt'), 'utf8'), 'Personal data must remain intact')
  const result = JSON.parse(readFileSync(join(dataDir, 'updates-install-result.json'), 'utf8'))
  assert.equal(result.status, 'installed')
  assert.equal(result.version, version)
  const installedVersion = execFileSync('powershell.exe', [
    '-NoProfile', '-NonInteractive', '-Command',
    `(Get-Item -LiteralPath '${join(installDir, 'CatHub.exe').replaceAll("'", "''")}').VersionInfo.ProductVersion`
  ], { encoding: 'utf8', windowsHide: true }).trim()
  assert.equal(installedVersion, version)
  assert.ok(existsSync(join(installDir, 'cathub-paths.ini')))
  process.env.DATA_DIR = dataDir
  const { readUpdateInstallResult, installDesktopUpdate, saveUpdateConfig } = await import('../server/dist/modules/updates/service.js')
  assert.equal(readUpdateInstallResult(dataDir, version)?.status, 'done')
  assert.equal(readUpdateInstallResult(dataDir, '0.0.1')?.status, 'error')
  saveUpdateConfig({ repo: '1mn3s/CatHub' }, dataDir)
  await assert.rejects(() => installDesktopUpdate({
    dataDir, version: '99.0.0', assetName: 'CatHub-99.0.0-windows-x64-setup.exe',
    downloadUrl: 'https://github.com/1mn3s/CatHub/releases/download/v99.0.0/CatHub-99.0.0-windows-x64-setup.exe',
    fetcher: async () => new Response(readFileSync(installer))
  }), /99\.0\.0/, 'Real executable metadata must reject an older payload before launching it')
  console.log(`Windows update OK: updater survives desktop shutdown; installer replaces executable with ${version}, preserves data and records verified result.`)
} finally {
  assert.ok(resolve(directory).startsWith(resolve(tmpdir()) + sep + 'cathub-windows-update-'))
  rmSync(directory, { recursive: true, force: true })
}
