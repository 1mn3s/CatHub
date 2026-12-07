import { test } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  unlinkSync,
  writeFileSync
} from 'node:fs'
import { join, resolve } from 'node:path'
import { tmpdir } from 'node:os'
import { spawn } from 'node:child_process'
import { createServer } from 'node:net'
import { once } from 'node:events'
import { pathToFileURL } from 'node:url'
import {
  recordHash,
  resolveOperations,
  validateOperation,
  type FolderOperation,
  type FolderRecord
} from './modules/sync/folder-model.js'

const doc = (text: string) => ({
  type: 'doc',
  content: [{ type: 'paragraph', content: [{ type: 'text', text }] }]
})
function operation(
  noteId: string,
  text: string,
  parents: string[] = [],
  date = '2026-01-01T00:00:00Z',
  kind: 'page' | 'deleted' = 'page'
): FolderOperation {
  const record: FolderRecord =
    kind === 'deleted'
      ? { kind: 'deleted', id: noteId, deletedAt: date }
      : {
          kind: 'page',
          page: {
            id: noteId,
            parentId: null,
            title: text,
            content: doc(text),
            tags: [],
            pinned: false,
            createdAt: date,
            updatedAt: date
          },
          meta: null
        }
  return {
    format: 'cathub-folder-operation',
    version: 1,
    workspaceId: '11111111-1111-4111-8111-111111111111',
    id: randomUUID(),
    deviceId: randomUUID(),
    noteId,
    parents,
    at: date,
    record,
    hash: recordHash(record)
  }
}
test('folder journal respects causality, defers incomplete downloads and deduplicates provider copies', () => {
  const first = operation('note-1234', 'Original'),
    next = operation('note-1234', 'Editado', [first.id], '2020-01-01T00:00:00Z')
  assert.equal(resolveOperations([next, first, first]).heads.get(first.noteId)?.[0].id, next.id)
  const partial = resolveOperations([next])
  assert.equal(partial.deferred, 1)
  assert.equal(partial.heads.size, 0)
  const edit = operation(first.noteId, 'Edição offline', [first.id]),
    deletion = operation(first.noteId, '', [first.id], '2030-01-01T00:00:00Z', 'deleted')
  const concurrent = resolveOperations([first, edit, deletion])
  assert.equal(concurrent.heads.get(first.noteId)?.[0].record.kind, 'page')
  assert.equal(concurrent.heads.get(first.noteId)?.length, 2)
  assert.deepEqual(
    resolveOperations([deletion, edit, first])
      .heads.get(first.noteId)
      ?.map((x) => x.id),
    concurrent.heads.get(first.noteId)?.map((x) => x.id)
  )
  assert.throws(
    () => resolveOperations([first, { ...first, at: '2025-01-01T00:00:00Z' }]),
    /identificador/
  )
  const a = operation('note-5678', 'A'),
    b = operation('note-5678', 'B', [a.id])
  a.parents = [b.id]
  assert.throws(() => resolveOperations([a, b]), /ciclo/)
  assert.throws(
    () => validateOperation({ ...first, hash: 'corrompido' }, first.workspaceId),
    /inválido/
  )
})

test(
  'two local apps exchange folder notes safely without accounts, email or hosted services',
  { timeout: 180000 },
  async (t) => {
    const root = mkdtempSync(join(tmpdir(), 'cathub-folder-sync-')),
      children: ReturnType<typeof spawn>[] = []
    type Device = {
      base: string
      dataDir: string
      parent: string
      folder: string
      request: (
        path: string,
        body?: unknown,
        method?: string
      ) => Promise<{ code: number; data: any }>
    }
    const start = async (name: string, protectedVault = false): Promise<Device> => {
      const dataDir = join(root, name, 'data'),
        parent = join(root, name, 'drive')
      mkdirSync(dataDir, { recursive: true })
      mkdirSync(parent, { recursive: true })
      const socket = createServer().listen(0, '127.0.0.1')
      await once(socket, 'listening')
      const port = (socket.address() as { port: number }).port
      await new Promise<void>((r) => socket.close(() => r()))
      const base = `http://127.0.0.1:${port}`,
        entry = pathToFileURL(resolve(import.meta.dirname, 'index.ts')).href
      // Every external fetch from the backend fails the test: this feature must be local-only.
      const code = `globalThis.fetch=()=>{throw Error('Unexpected external network request')};await import(${JSON.stringify(entry)});`
      const child = spawn(
        process.execPath,
        ['--import', 'tsx', '--input-type=module', '-e', code],
        {
          cwd: resolve(import.meta.dirname, '..'),
          windowsHide: true,
          env: {
            ...process.env,
            DATA_DIR: dataDir,
            UPLOAD_DIR: join(dataDir, 'uploads'),
            CATSTUDY_MODE: 'PERSONAL_LOCAL',
            CATSTUDY_LOCAL_OWNER_ID: ' ',
            HOST: '127.0.0.1',
            PORT: String(port),
            PUBLIC_ORIGIN: base
          },
          stdio: ['ignore', 'pipe', 'pipe']
        }
      )
      children.push(child)
      let logs = ''
      child.stdout?.on('data', (d) => {
        logs += d
      })
      child.stderr?.on('data', (d) => {
        logs += d
      })
      for (let i = 0; i < 150; i++) {
        if (child.exitCode !== null) throw Error(logs)
        try {
          if ((await fetch(base + '/api/health')).ok) break
        } catch {}
        await new Promise((r) => setTimeout(r, 80))
      }
      const request = async (
        path: string,
        body?: unknown,
        method = body === undefined ? 'GET' : 'POST'
      ) => {
        const response = await fetch(base + '/api' + path, {
          method,
          headers: { origin: base, 'content-type': 'application/json' },
          ...(body === undefined ? {} : { body: JSON.stringify(body) })
        })
        return { code: response.status, data: (await response.json()) as any }
      }
      if (protectedVault)
        assert.equal(
          (
            await request('/local-vault/enable', {
              password: 'Mesma senha mestra entre dispositivos 2026'
            })
          ).code,
          200
        )
      return { base, dataDir, parent, folder: join(parent, 'CatHub Notas'), request }
    }
    function copyFiles(from: Device, to: Device) {
      cpSync(from.folder, to.folder, { recursive: true, force: false })
    }
    function files(device: Device) {
      const ops = join(device.folder, 'operations')
      return readdirSync(ops).flatMap((dir) =>
        readdirSync(join(ops, dir))
          .filter((f) => f.endsWith('.json'))
          .map((f) => join(ops, dir, f))
      )
    }
    try {
      const a = await start('a'),
        b = await start('b')
      assert.equal((await a.request('/personal-cloud/status')).code, 404)
      assert.equal(
        (await a.request('/folder-sync/config', { targetDir: a.dataDir }, 'PUT')).code,
        400
      )
      assert.equal((await a.request('/folder-sync/config', null, 'PUT')).code, 400)
      const connected = await a.request('/folder-sync/config', { targetDir: a.parent }, 'PUT')
      assert.equal(connected.code, 200, JSON.stringify(connected.data))
      assert.equal(connected.data.autoSyncEnabled, false)
      copyFiles(a, b)
      assert.equal(
        (await b.request('/folder-sync/config', { targetDir: b.parent }, 'PUT')).code,
        200
      )
      const parent = (
        await a.request('/pages', {
          title: 'Pasta sincronizada',
          content: { type: 'doc', content: [] }
        })
      ).data.page
      assert.equal(
        (
          await a.request(
            '/workspace/library',
            { id: parent.id, kind: 'folder', icon: 'book' },
            'PATCH'
          )
        ).code,
        200
      )
      const note = (
        await a.request('/pages', {
          title: 'Nota original',
          parentId: parent.id,
          content: doc('Texto original')
        })
      ).data.page
      assert.equal((await a.request('/folder-sync/now', {})).code, 200)
      copyFiles(a, b)
      assert.equal((await b.request('/folder-sync/now', {})).code, 200)
      assert.equal((await b.request('/pages/' + note.id)).data.page.parentId, parent.id)
      assert.equal((await b.request('/workspace/library')).data[parent.id]?.kind, 'folder')
      await t.test('concurrent offline edits preserve both versions and converge', async () => {
        await a.request('/pages/' + note.id, { content: doc('Edição concorrente A') }, 'PATCH')
        await b.request('/pages/' + note.id, { content: doc('Edição concorrente B') }, 'PATCH')
        assert.equal((await a.request('/folder-sync/now', {})).code, 200)
        assert.equal((await b.request('/folder-sync/now', {})).code, 200)
        copyFiles(a, b)
        copyFiles(b, a)
        const resultA = await a.request('/folder-sync/now', {}),
          resultB = await b.request('/folder-sync/now', {})
        assert.equal(resultA.code, 200, JSON.stringify(resultA.data))
        assert.equal(resultB.code, 200, JSON.stringify(resultB.data))
        assert.equal(resultA.data.conflicts, 1)
        assert.equal(resultB.data.conflicts, 1)
        assert.deepEqual(
          (await a.request('/pages/' + note.id)).data.page.content,
          (await b.request('/pages/' + note.id)).data.page.content
        )
        assert.equal((await a.request('/folder-sync/now', {})).data.conflicts, 0)
        // Journal files themselves retain both immutable editions, independently of SQLite history rotation.
        const journal = files(a)
          .map((f) => readFileSync(f, 'utf8'))
          .join('\n')
        assert.ok(journal.includes('Edição concorrente A'))
        assert.ok(journal.includes('Edição concorrente B'))
      })
      await t.test(
        'delayed versions wait for ancestors; corrupt or missing files never delete notes',
        async () => {
          const known = new Set(files(a))
          await a.request('/pages/' + note.id, { content: doc('Versão intermediária') }, 'PATCH')
          await a.request('/folder-sync/now', {})
          const intermediate = files(a).find((f) => !known.has(f))!
          known.add(intermediate)
          await a.request(
            '/pages/' + note.id,
            { content: doc('Versão final com relógio independente') },
            'PATCH'
          )
          await a.request('/folder-sync/now', {})
          const newest = files(a).find((f) => !known.has(f))!,
            destination = join(
              b.folder,
              'operations',
              newest.slice(join(a.folder, 'operations').length + 1)
            )
          mkdirSync(resolve(destination, '..'), { recursive: true })
          cpSync(newest, destination)
          const before = (await b.request('/pages/' + note.id)).data.page.content
          const deferred = await b.request('/folder-sync/now', {})
          assert.equal(deferred.code, 200)
          assert.equal(deferred.data.deferred, 1)
          assert.equal(deferred.data.status.lastStatus, 'waiting')
          assert.deepEqual((await b.request('/pages/' + note.id)).data.page.content, before)
          copyFiles(a, b)
          assert.equal((await b.request('/folder-sync/now', {})).code, 200)
          assert.ok(
            JSON.stringify((await b.request('/pages/' + note.id)).data).includes('Versão final')
          )
          const broken = join(resolve(destination, '..'), 'incomplete.json')
          writeFileSync(broken, '{')
          assert.equal((await b.request('/folder-sync/now', {})).code, 409)
          unlinkSync(broken)
          renameSync(destination, destination + '.held')
          assert.equal((await b.request('/folder-sync/now', {})).code, 409)
          assert.equal((await b.request('/pages/' + note.id)).code, 200)
          renameSync(destination + '.held', destination)
          assert.equal((await b.request('/folder-sync/now', {})).code, 200)
        }
      )
      await t.test(
        'explicit deletions replicate, disconnect preserves notes and folder, unavailable drive is safe',
        async () => {
          await a.request('/pages/' + note.id, undefined, 'DELETE')
          assert.equal((await a.request('/folder-sync/now', {})).code, 200)
          copyFiles(a, b)
          assert.equal((await b.request('/folder-sync/now', {})).code, 200)
          assert.equal((await b.request('/pages/' + note.id)).code, 404)
          const marker = join(a.folder, 'cathub-sync.json')
          renameSync(marker, marker + '.held')
          assert.equal((await a.request('/folder-sync/now', {})).code, 409)
          assert.equal((await a.request('/pages/' + parent.id)).code, 200)
          renameSync(marker + '.held', marker)
          assert.equal(
            (await a.request('/folder-sync/config', { enabled: true }, 'PUT')).data.autoSyncEnabled,
            true
          )
          assert.equal((await a.request('/folder-sync/disconnect', {})).data.connected, false)
          assert.equal(existsSync(marker), true)
          assert.equal((await a.request('/pages/' + parent.id)).code, 200)
        }
      )
      await t.test(
        'optional vault keeps folder files encrypted and never exports plaintext after a protection mismatch',
        async () => {
          const c = await start('protected-c', true),
            d = await start('protected-d', true)
          assert.equal(
            (await c.request('/folder-sync/config', { targetDir: c.parent }, 'PUT')).code,
            200
          )
          copyFiles(c, d)
          assert.equal(
            (await d.request('/folder-sync/config', { targetDir: d.parent }, 'PUT')).code,
            200
          )
          const secret = (
            await c.request('/pages', {
              title: 'Título protegido',
              content: doc('Conteúdo secreto da pasta')
            })
          ).data.page
          assert.equal((await c.request('/folder-sync/now', {})).code, 200)
          assert.equal(
            files(c).some((f) => readFileSync(f, 'utf8').includes('Conteúdo secreto')),
            false
          )
          copyFiles(c, d)
          const required = await d.request('/folder-sync/now', {})
          assert.equal(required.code, 409)
          assert.equal(required.data.folderPasswordRequired, true)
          assert.equal(
            (
              await d.request('/folder-sync/now', {
                password: 'Mesma senha mestra entre dispositivos 2026'
              })
            ).code,
            200
          )
          assert.ok(
            JSON.stringify((await d.request('/pages/' + secret.id)).data).includes(
              'Conteúdo secreto'
            )
          )
          assert.equal((await d.request('/folder-sync/now', {})).code, 200)
          const e = await start('mismatch')
          await e.request('/folder-sync/config', { targetDir: e.parent }, 'PUT')
          await e.request('/local-vault/enable', {
            password: 'Mesma senha mestra entre dispositivos 2026'
          })
          assert.equal((await e.request('/folder-sync/now', {})).code, 409)
          assert.equal(files(e).length, 0)
        }
      )
      await t.test(
        'Syncthing metadata (.stfolder, .stignore, .stversions, .syncthing.*.tmp) and conflict copies are handled safely',
        async () => {
          const s1 = await start('syncthing-1'),
            s2 = await start('syncthing-2')
          // Pre-populate CatHub Notas with Syncthing folder markers before connecting
          mkdirSync(join(s1.folder, '.stfolder'), { recursive: true })
          writeFileSync(join(s1.folder, '.stignore'), '*.tmp\n')
          assert.equal(
            (await s1.request('/folder-sync/config', { targetDir: s1.parent }, 'PUT')).code,
            200
          )
          const stNote = (
            await s1.request('/pages', {
              title: 'Nota via Syncthing',
              content: doc('Sincronizada sem conta na nuvem')
            })
          ).data.page
          assert.equal((await s1.request('/folder-sync/now', {})).code, 200)
          // Simulate Syncthing .stversions, temporary transfer file and duplicate conflict copy
          const opFiles = files(s1)
          assert.equal(opFiles.length, 1)
          const opDir = resolve(opFiles[0], '..')
          mkdirSync(join(s1.folder, 'operations', '.stversions'), { recursive: true })
          writeFileSync(join(s1.folder, 'operations', '.stversions', 'old.json'), '{broken')
          writeFileSync(join(opDir, '.syncthing.partial.json.tmp'), '{partial')
          writeFileSync(join(opDir, '.syncthing.partial.json'), '{partial')
          cpSync(opFiles[0], opFiles[0].replace(/\.json$/, '.sync-conflict-20261207-120000-ABCDEFG.json'))
          copyFiles(s1, s2)
          assert.equal(
            (await s2.request('/folder-sync/config', { targetDir: s2.parent }, 'PUT')).code,
            200
          )
          const synced = await s2.request('/folder-sync/now', {})
          assert.equal(synced.code, 200, JSON.stringify(synced.data))
          assert.equal((await s2.request('/pages/' + stNote.id)).data.page.title, 'Nota via Syncthing')
        }
      )
      if (process.env.CATHUB_TEST_FOLDER_BROWSER === '1')
        await t.test(
          'folder UI has no account fields and sync continues with Settings closed and no internet indicator',
          async () => {
            const ui = await start('ui'),
              peer = await start('ui-peer')
            const { chromium } = await import('playwright'),
              browser = await chromium.launch()
            try {
              const context = await browser.newContext({ viewport: { width: 1280, height: 900 } })
              await context.addInitScript(
                "Object.defineProperty(navigator, 'onLine', {get:function(){return false}})"
              )
              await context.route('**/*', (route) => {
                const url = new URL(route.request().url())
                if (url.origin !== ui.base) return route.abort()
                if (url.pathname === '/api/folder-sync/pick')
                  return route.fulfill({
                    contentType: 'application/json',
                    body: JSON.stringify({ path: ui.parent })
                  })
                return route.continue()
              })
              const page = await context.newPage(),
                errors: string[] = []
              page.on('pageerror', (e) => errors.push(e.message))
              page.setDefaultTimeout(15000)
              await page.clock.install()
              await page.goto(ui.base + '/#/library')
              await page.getByRole('button', { name: 'Configurações', exact: true }).click()
              await page.getByRole('button', { name: 'Sincronização', exact: true }).click()
              const panel = page.locator('.folder-sync-card')
              assert.equal(
                await panel
                  .locator('input[type=email],input[type=password],input[type=url]')
                  .count(),
                0
              )
              assert.equal(await panel.getByText(/Supabase|SMTP|código recebido/).count(), 0)
              await panel.getByRole('button', { name: 'Escolher pasta', exact: true }).click()
              await panel.getByRole('button', { name: 'Conectar esta pasta', exact: true }).click()
              await panel
                .getByRole('button', { name: 'Ativar sincronização automática', exact: true })
                .waitFor()
              mkdirSync(resolve('artifacts/folder-sync'), { recursive: true })
              assert.equal((await ui.request('/folder-sync/status')).data.targetDir, ui.folder)
              await page.screenshot({
                path: resolve('artifacts/folder-sync/desktop.png'),
                fullPage: true
              })
              const first = page.waitForResponse(
                (r) => r.url().endsWith('/folder-sync/now') && r.status() === 200
              )
              await panel
                .getByRole('button', { name: 'Ativar sincronização automática', exact: true })
                .click()
              await first
              await page.getByRole('button', { name: 'Fechar configurações', exact: true }).click()
              copyFiles(ui, peer)
              assert.equal(
                (await peer.request('/folder-sync/config', { targetDir: peer.parent }, 'PUT')).code,
                200
              )
              const remoteNote = (
                await peer.request('/pages', {
                  title: 'Recebida da minha pasta',
                  content: doc('Sincronização sem servidor central')
                })
              ).data.page
              assert.equal((await peer.request('/folder-sync/now', {})).code, 200)
              copyFiles(peer, ui)
              const background = page.waitForResponse(
                (r) => r.url().endsWith('/folder-sync/now') && r.status() === 200
              )
              await page.clock.runFor(31000)
              await background
              assert.equal(
                (await ui.request('/pages/' + remoteNote.id)).data.page.title,
                'Recebida da minha pasta'
              )
              await page.getByRole('button', { name: 'Configurações', exact: true }).click()
              await page.getByRole('button', { name: 'Sincronização', exact: true }).click()
              await page.setViewportSize({ width: 390, height: 844 })
              assert.equal(
                await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
                true
              )
              await page.screenshot({
                path: resolve('artifacts/folder-sync/mobile.png'),
                fullPage: true
              })
              assert.deepEqual(errors, [])
            } finally {
              await browser.close()
            }
          }
        )
    } finally {
      for (const child of children)
        if (child.exitCode === null) {
          const exited = once(child, 'exit')
          child.kill()
          await exited
        }
      assert.ok(
        resolve(root).startsWith(resolve(tmpdir()) + '\\') ||
          resolve(root).startsWith(resolve(tmpdir()) + '/')
      )
      rmSync(root, { recursive: true, force: true })
    }
  }
)
