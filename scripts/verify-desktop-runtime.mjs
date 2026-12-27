import assert from 'node:assert/strict'
import { chmodSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve, sep } from 'node:path'
import { gunzipSync } from 'node:zlib'
import { spawnSync } from 'node:child_process'

const root = resolve(import.meta.dirname, '..')
const temporary = mkdtempSync(join(tmpdir(), 'cathub-runtime-'))
try {
  const archive = gunzipSync(readFileSync(join(root, 'src-tauri/bundle/runtime.bin.gz')))
  assert.equal(archive.subarray(0, 8).toString(), 'CATHUB1\0')
  let offset = 8
  while (true) {
    const length = archive.readUInt32LE(offset)
    offset += 4
    if (!length) break
    const name = archive.subarray(offset, offset + length).toString()
    offset += length
    const size = Number(archive.readBigUInt64LE(offset))
    offset += 8
    assert.ok(/^(?:node(?:\.exe)?|server\/(?:package\.json|dist\/.+)|web\/dist\/.+|node_modules\/.+)$/.test(name), name)
    assert.ok(!/(^|\/)(?:\.env[^/]*|ai-cloud-keys\.json)(\/|$)|\.(?:sqlite(?:-wal|-shm)?|db)$|\.test\.js$/i.test(name), name)
    assert.ok(!/^server\/dist\/modules\/sync\/(?:personal-cloud|supabase-transport|cloud-project|cloud-device-secret|cloud-crypto|cloud-merge)(?:[-.]|$)/.test(name), 'Retired hosted-sync module must not ship: ' + name)
    assert.ok(!/^server\/dist\/modules\/github-sync\/public-config\./.test(name), 'Shared GitHub App module must not ship: ' + name)
    if (name.endsWith('.js')) {
      const code = archive.subarray(offset, offset + size).toString('utf8')
      assert.ok(!/sb_publishable_[A-Za-z0-9_-]+|https:\/\/[a-z0-9-]+\.supabase\.co/.test(code), 'Hosted personal-cloud credentials must not ship: ' + name)
      if (name.startsWith('server/dist/modules/github-sync/')) assert.ok(!/publicGitHubApp|github-app\.public\.json|CATHUB_GITHUB_CLIENT_ID|CATHUB_GITHUB_APP_SLUG/.test(code), 'Personal/shared GitHub App identifiers must not ship: ' + name)
    }
    const target = resolve(temporary, name)
    assert.ok(target.startsWith(temporary + sep), name)
    mkdirSync(dirname(target), { recursive: true })
    writeFileSync(target, archive.subarray(offset, offset + size))
    offset += size
  }
  assert.equal(offset, archive.length)
  if (process.platform !== 'win32') chmodSync(join(temporary, 'node'), 0o755)
  const check = `
    import assert from 'node:assert/strict';
    const expectedVersion = ${JSON.stringify(JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).version)};
    const { APP_VERSION } = await import('./server/dist/version.js');
    assert.equal(APP_VERSION, expectedVersion, 'Packaged backend version must match the release');
    const { createApp } = await import('./server/dist/app.js');
    const { db, closeDb } = await import('./server/dist/persistence/connection.js');
    createApp();
    for (const table of ['pages', 'page_trash', 'curriculum_items', 'exercise_attempts', 'assessment_runs', 'ai_history', 'chat_conversations', 'chat_messages']) {
      assert.equal(db.prepare('SELECT count(*) AS count FROM ' + table).get().count, 0, table);
    }
    assert.equal(db.prepare('SELECT count(*) AS count FROM users').get().count, 1);
    assert.equal(db.prepare('SELECT count(*) AS count FROM github_sync_app_config').get().count, 0);
    const { appSetup } = await import('./server/dist/modules/github-sync/app-config.js');
    const ownerId = db.prepare('SELECT id FROM users').get().id;
    assert.equal(appSetup(ownerId).configured, false, 'Legacy environment must not configure a distributed App');
    createApp();
    assert.equal(db.prepare('SELECT count(*) AS count FROM pages').get().count, 0);
    closeDb();
    console.log('Packaged application starts with zero notes, grades and history.');
  `
  const result = spawnSync(join(temporary, process.platform === 'win32' ? 'node.exe' : 'node'), ['--input-type=module', '-e', check], {
    cwd: temporary,
    env: { ...process.env, DATA_DIR: join(temporary, 'fresh-profile'), UPLOAD_DIR: join(temporary, 'fresh-profile/uploads'), CATSTUDY_MODE: 'PERSONAL_LOCAL', CATSTUDY_LOCAL_OWNER_ID: '', HOST: '127.0.0.1', CATHUB_GITHUB_CLIENT_ID:'Iv1.legacyignored', CATHUB_GITHUB_APP_SLUG:'legacy-ignored' },
    encoding: 'utf8', windowsHide: true, timeout: 30000
  })
  assert.equal(result.status, 0, result.stderr || result.error?.message)
  console.log(result.stdout.trim())
} finally {
  // Windows may briefly retain a lock on node.exe after the child exits.
  rmSync(temporary, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 })
}
