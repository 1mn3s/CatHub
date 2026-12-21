import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { spawnSync } from 'node:child_process'

test('local drafts survive abrupt exit, vault restart and a different WebView port', () => {
  const root = mkdtempSync(join(tmpdir(), 'cathub-drafts-'))
  const appUrl = new URL('./app.ts', import.meta.url).href
  const connectionUrl = new URL('./persistence/connection.ts', import.meta.url).href
  const script = `
    import assert from 'node:assert/strict'
    import { createApp } from '${appUrl}'
    import { enableOfflineVault, unlockOfflineVault, db } from '${connectionUrl}'
    const app = createApp()
    const origin = process.env.PUBLIC_ORIGIN
    const request = (path, body, headers = {}) => app.request(origin + '/api/pages' + path, {
      method: body ? 'POST' : 'GET',
      headers: { host: new URL(origin).host, origin, 'content-type': 'application/json', ...headers },
      body: JSON.stringify(body)
    }, { incoming: { socket: { remoteAddress: '127.0.0.1' } } })
    const password = 'local-draft-test-password'
    const draft = { writer: 'w1', revision: 2, baseVersion: 1, patch: { title: 'secret-draft-test' } }
    if (process.env.PORT === '8911') {
      const {page} = await (await request('', {title: 'Nota'})).json()
      enableOfflineVault(password)
      assert.equal((await request('/' + page.id + '/drafts', draft)).status, 200)
      process.exit(0) // No closeDb, pagehide or subsequent flush.
    }
    unlockOfflineVault(password)
    const path = '/' + db.prepare('SELECT id FROM pages WHERE title=?').get('Nota').id + '/drafts'
    assert.equal((await request(path, undefined, {'X-CatHub-Profile':'other'})).status, 409)
    assert.equal((await request(path, {...draft, revision:1})).status, 409)
    assert.equal((await request(path, {...draft, revision:1, remove:true})).status, 200)
    assert.equal((await request(path, {...draft, writer:'w2', remove:true})).status, 200)
    const restored = (await (await request(path)).json()).draft
    assert.deepEqual(restored.patch, draft.patch)
    assert.equal(restored.baseVersion, 1)
    assert.equal(restored.revision, 2)
    assert.equal((await request(path, {...draft, remove:true})).status, 200)
    assert.equal((await (await request(path)).json()).draft, null)
    process.exit(0)
  `
  try {
    for (const port of ['8911', '8912']) {
      const result = spawnSync(process.execPath, ['--import', 'tsx', '--input-type=module', '-e', script], {
        encoding: 'utf8', timeout: 30000,
        env: { ...process.env, HOME: root, USERPROFILE: root, DATA_DIR: root, UPLOAD_DIR: join(root, 'uploads'),
          CATSTUDY_MODE: 'PERSONAL_LOCAL', CATSTUDY_LOCAL_OWNER_ID: ' ', PORT: port,
          HOST: '127.0.0.1', PUBLIC_ORIGIN: 'http://localhost:' + port }
      })
      assert.equal(result.status, 0, result.stderr + result.stdout)
      assert.equal(readFileSync(join(root, 'study-hub.sqlite.vault')).includes('secret-draft-test'), false)
    }
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})
