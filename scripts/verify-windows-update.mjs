import assert from 'node:assert/strict'
import { execFileSync, spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { once } from 'node:events'
import { existsSync, mkdtempSync, mkdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve, sep } from 'node:path'

assert.equal(process.platform, 'win32')
const root = resolve(import.meta.dirname, '..')
const directory = mkdtempSync(join(tmpdir(), 'cathub-windows-update-'))
const version = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).version
const installer = join(root, 'installer/dist/CatHub-Instalador.exe')
const app = join(root, 'src-tauri/target/release/CatHub.exe')
let runningOldApp, unrelatedApp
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
  // Windows runners can expose TEMP through an 8.3 alias (RUNNER~1), while
  // the installer records its expanded path. Compare the actual files.
  assert.equal(realpathSync.native(result.exePath), realpathSync.native(join(installDir, 'CatHub.exe')))
  assert.equal(result.payloadSha256, createHash('sha256').update(readFileSync(app)).digest('hex'))
  assert.equal(createHash('sha256').update(readFileSync(join(installDir, 'CatHub.exe'))).digest('hex'), result.payloadSha256)
  const installedVersion = execFileSync('powershell.exe', [
    '-NoProfile', '-NonInteractive', '-Command',
    `(Get-Item -LiteralPath '${join(installDir, 'CatHub.exe').replaceAll("'", "''")}').VersionInfo.ProductVersion`
  ], { encoding: 'utf8', windowsHide: true }).trim()
  assert.equal(installedVersion, version)
  assert.ok(existsSync(join(installDir, 'cathub-paths.ini')))
  // Use the real desktop launcher against a live renamed portable, while another
  // executable with the same name stays running in a different directory.
  const portableDir = join(directory, 'portable with spaces')
  const unrelatedDir = join(directory, 'unrelated copy')
  mkdirSync(portableDir)
  mkdirSync(unrelatedDir)
  const portableName = 'CatHub-1.2.6-windows-x64-portable.exe'
  const portable = join(portableDir, portableName)
  const unrelated = join(unrelatedDir, portableName)
  const stubSource = join(directory, 'old-app.cs')
  writeFileSync(stubSource, 'using System.Threading; class OldApp { static void Main() { Thread.Sleep(120000); } }')
  for (const target of [portable, unrelated]) execFileSync(process.env.CSC_PATH || 'C:\\Windows\\Microsoft.NET\\Framework64\\v4.0.30319\\csc.exe', [
    '/nologo', '/target:winexe', `/out:${target}`, stubSource
  ], { windowsHide: true })
  runningOldApp = spawn(portable, [], { windowsHide: true, stdio: 'ignore' })
  unrelatedApp = spawn(unrelated, [], { windowsHide: true, stdio: 'ignore' })
  await Promise.all([once(runningOldApp, 'spawn'), once(unrelatedApp, 'spawn')])
  const portableData = join(directory, 'portable-data')
  execFileSync(app, ['--launch-update', installer, '--silent', '--update', '--no-shortcuts', '--no-registry',
    `--target-exe=${portable}`, `--data-dir=${portableData}`, `--upload-dir=${join(portableData, 'uploads')}`,
    `--runtime-dir=${join(directory, 'portable-runtime')}`], { windowsHide: true, timeout: 20000 })
  let portableResult
  for (let attempt = 0; attempt < 300; attempt++) {
    try { portableResult = JSON.parse(readFileSync(join(portableData, 'updates-install-result.json'), 'utf8')) } catch {}
    if (portableResult && portableResult.status !== 'launching') break
    await new Promise(resolve => setTimeout(resolve, 100))
  }
  assert.equal(portableResult?.status, 'installed', JSON.stringify(portableResult))
  assert.equal(realpathSync.native(portableResult.exePath), realpathSync.native(portable))
  assert.equal(createHash('sha256').update(readFileSync(portable)).digest('hex'), result.payloadSha256)
  assert.equal(existsSync(join(portableDir, 'CatHub.exe')), false, 'Do not silently install a sibling executable')
  assert.equal(unrelatedApp.exitCode, null, 'Other installations must remain running')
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
  for (const child of [runningOldApp, unrelatedApp]) {
    if (child && child.exitCode === null) { const exited = once(child, 'exit'); child.kill(); await exited }
  }
  assert.ok(resolve(directory).startsWith(resolve(tmpdir()) + sep + 'cathub-windows-update-'))
  rmSync(directory, { recursive: true, force: true })
}
