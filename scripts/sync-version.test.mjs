import test from 'node:test'
import assert from 'node:assert/strict'
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { spawnSync } from 'node:child_process'

test('release versions stay consistent across npm, Cargo, Tauri, server and Android', () => {
  const root = resolve(import.meta.dirname, '..')
  const dir = mkdtempSync(join(tmpdir(), 'cathub-release-'))
  const paths = [
    'scripts/sync-version.mjs', 'package.json', 'package-lock.json',
    'server/package.json', 'server/src/version.ts', 'web/package.json',
    'src-tauri/tauri.conf.json', 'src-tauri/Cargo.toml', 'src-tauri/Cargo.lock',
    'android/app/build.gradle.kts'
  ]
  try {
    for (const path of paths) {
      mkdirSync(dirname(join(dir, path)), { recursive: true })
      copyFileSync(join(root, path), join(dir, path))
    }
    const read = (path) => readFileSync(join(dir, path), 'utf8')
    for (const version of ['1.0.0', '1.1.0-beta.2']) {
      const result = spawnSync(process.execPath, [join(dir, 'scripts/sync-version.mjs'), version], { encoding: 'utf8' })
      assert.equal(result.status, 0, result.stderr)
      for (const path of ['package.json', 'server/package.json', 'web/package.json', 'src-tauri/tauri.conf.json']) {
        assert.equal(JSON.parse(read(path)).version, version, path)
      }
      const lock = JSON.parse(read('package-lock.json'))
      assert.equal(lock.version, version)
      for (const path of ['', 'server', 'web']) assert.equal(lock.packages[path].version, version)
      assert.ok(read('src-tauri/Cargo.toml').includes(`version = "${version}"`))
      assert.ok(read('src-tauri/Cargo.lock').replace(/\r\n/g, '\n').includes(`name = "cathub-desktop"\nversion = "${version}"`))
      assert.ok(read('server/src/version.ts').includes(`'${version}'`))
      assert.ok(read('android/app/build.gradle.kts').includes(`versionName = "${version}"`))
    }
    const before = read('package.json')
    const invalid = spawnSync(process.execPath, [join(dir, 'scripts/sync-version.mjs'), 'invalid'])
    assert.notEqual(invalid.status, 0)
    assert.equal(read('package.json'), before)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
