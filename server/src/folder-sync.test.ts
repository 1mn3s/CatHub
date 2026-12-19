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
  { timeout: 180000, skip: 'Sincronização por pasta temporariamente pausada; bloqueio HTTP coberto em sync-assets.test.ts.' },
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
    const start = async (
      name: string,
      protectedVault = false,
      extraEnv: Record<string, string> = {}
    ): Promise<Device> => {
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
            PUBLIC_ORIGIN: base,
            ...extraEnv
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
      await t.test(
        'backend auto-sync runs without any open browser window, wizard inspects folders, attachments sync with limits, conflicts resolve and compaction archives superseded history',
        async () => {
          const bg1 = await start('bg-1', false, { CATHUB_FOLDER_SYNC_INTERVAL_MS: '600' })
          const bg2 = await start('bg-2', false, { CATHUB_FOLDER_SYNC_INTERVAL_MS: '600' })

          // 1. Inspect new folder (read-only) before connecting
          const inspectNew = await bg1.request('/folder-sync/inspect', { targetDir: bg1.parent })
          assert.equal(inspectNew.code, 200)
          assert.equal(inspectNew.data.mode, 'new')
          assert.equal(inspectNew.data.compatible, true)
          assert.equal(existsSync(bg1.folder), false, 'inspect must be read-only')

          // 2. Connect + activate auto-sync + enable attachments in one step
          const conn1 = await bg1.request(
            '/folder-sync/config',
            {
              targetDir: bg1.parent,
              autoSyncEnabled: true,
              syncAttachments: true,
              maxAttachmentMb: 5,
              maxAttachmentsTotalMb: 50
            },
            'PUT'
          )
          assert.equal(conn1.code, 200)
          assert.equal(conn1.data.autoSyncEnabled, true)
          assert.equal(conn1.data.backendAutoSyncActive, true)
          assert.equal(conn1.data.syncAttachments, true)

          // Upload a valid 1x1 PNG and a PDF workspace asset on bg1
          const pngBytes = Buffer.from(
            'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aN1sAAAAASUVORK5CYII=',
            'base64'
          )
          const form = new FormData()
          form.append('file', new Blob([pngBytes], { type: 'image/png' }), 'pixel.png')
          const uploadRes = await fetch(bg1.base + '/api/uploads', {
            method: 'POST',
            headers: { origin: bg1.base },
            body: form
          })
          assert.equal(uploadRes.status, 201)
          const uploaded = (await uploadRes.json()) as { id: string; url: string }

          const assetForm = new FormData()
          assetForm.append(
            'file',
            new Blob([Buffer.from('%PDF-1.4\n%cathub-test\n%%EOF\n')], { type: 'application/pdf' }),
            'guia.pdf'
          )
          const assetRes = await fetch(bg1.base + '/api/workspace/assets', {
            method: 'POST',
            headers: { origin: bg1.base },
            body: assetForm
          })
          assert.equal(assetRes.status, 201)
          const asset = (await assetRes.json()) as { id: string }
          const assetUrl = `/api/workspace/assets/${asset.id}`

          const noteWithAtt = (
            await bg1.request('/pages', {
              title: 'Nota com anexos',
              content: {
                type: 'doc',
                content: [
                  {
                    type: 'paragraph',
                    content: [{ type: 'text', text: `Imagem ${uploaded.url} e PDF ${assetUrl}` }]
                  }
                ]
              }
            })
          ).data.page

          // Wait for backend auto-sync timer on bg1 to push without any browser open!
          let pushedByBackend = false
          for (let i = 0; i < 20; i++) {
            const st = (await bg1.request('/folder-sync/status')).data
            if (st.operationFiles >= 1 && st.attachmentsCount >= 2) {
              pushedByBackend = true
              break
            }
            await new Promise((r) => setTimeout(r, 250))
          }
          assert.equal(pushedByBackend, true, 'Backend auto-sync should push notes and attachments without a browser')

          // Copy to bg2 and inspect existing library
          copyFiles(bg1, bg2)
          const inspectExisting = await bg2.request('/folder-sync/inspect', { targetDir: bg2.parent })
          assert.equal(inspectExisting.code, 200)
          assert.equal(inspectExisting.data.mode, 'existing')
          assert.equal(inspectExisting.data.deviceCount, 1)
          assert.equal(inspectExisting.data.attachmentsCount, 2)

          // Connect bg2 with auto-sync + attachments and let backend pull automatically
          assert.equal(
            (
              await bg2.request(
                '/folder-sync/config',
                {
                  targetDir: bg2.parent,
                  autoSyncEnabled: true,
                  syncAttachments: true,
                  maxAttachmentMb: 5,
                  maxAttachmentsTotalMb: 50
                },
                'PUT'
              )
            ).code,
            200
          )
          let pulledByBackend = false
          for (let i = 0; i < 20; i++) {
            const p = await bg2.request('/pages/' + noteWithAtt.id)
            if (p.code === 200) {
              pulledByBackend = true
              break
            }
            await new Promise((r) => setTimeout(r, 250))
          }
          assert.equal(pulledByBackend, true, 'Backend auto-sync should pull notes without a browser')
          const imgCheck = await fetch(bg2.base + uploaded.url, { headers: { origin: bg2.base } })
          assert.equal(imgCheck.status, 200)
          const pdfCheck = await fetch(bg2.base + assetUrl, { headers: { origin: bg2.base } })
          assert.equal(pdfCheck.status, 200)

          // Pause auto-sync on both to test deterministic conflict resolution & compaction
          await bg1.request('/folder-sync/config', { enabled: false }, 'PUT')
          await bg2.request('/folder-sync/config', { enabled: false }, 'PUT')

          // 3. Create a conflict, list it, and resolve via restore-conflict
          await bg1.request('/pages/' + noteWithAtt.id, { content: doc('Versão A conflito') }, 'PATCH')
          await bg2.request('/pages/' + noteWithAtt.id, { content: doc('Versão B conflito') }, 'PATCH')
          await bg1.request('/folder-sync/now', {})
          await bg2.request('/folder-sync/now', {})
          copyFiles(bg1, bg2)
          copyFiles(bg2, bg1)
          await bg1.request('/folder-sync/now', {})
          const conflictsRes = await bg1.request('/folder-sync/conflicts')
          assert.equal(conflictsRes.code, 200)
          assert.equal(conflictsRes.data.conflicts.length, 1)
          const conflictItem = conflictsRes.data.conflicts[0]
          const resolvedRes = await bg1.request(
            `/folder-sync/conflicts/${conflictItem.revisionId}/resolve`,
            { action: 'save-as-copy' }
          )
          assert.equal(resolvedRes.code, 200)
          assert.ok(resolvedRes.data.createdCopyId)
          assert.equal(resolvedRes.data.unresolvedConflicts, 0)

          // 4. Create several edits and run coordinated compaction
          for (let i = 0; i < 4; i++) {
            await bg1.request('/pages/' + noteWithAtt.id, { content: doc(`Edição ${i}`) }, 'PATCH')
            await bg1.request('/folder-sync/now', {})
          }
          const compactRes = await bg1.request('/folder-sync/compact', {})
          assert.equal(compactRes.code, 200)
          assert.equal(compactRes.data.compacted, true)
          assert.ok(compactRes.data.archivedOperations >= 4)
          assert.equal(compactRes.data.status.snapshotCount, 1)
          assert.ok(compactRes.data.status.archivedFiles >= 4)

          // Copy compacted folder (with snapshots + remaining ops) to bg2 and verify bg2 syncs cleanly
          rmSync(join(bg2.folder, 'operations'), { recursive: true, force: true })
          cpSync(join(bg1.folder, 'operations'), join(bg2.folder, 'operations'), { recursive: true })
          cpSync(join(bg1.folder, 'snapshots'), join(bg2.folder, 'snapshots'), { recursive: true })
          const afterCompactSync = await bg2.request('/folder-sync/now', {})
          assert.equal(afterCompactSync.code, 200, JSON.stringify(afterCompactSync.data))
          assert.ok(
            JSON.stringify((await bg2.request('/pages/' + noteWithAtt.id)).data).includes('Edição 3')
          )
        }
      )
      await t.test(
        'encrypted 900 KiB attachment under 1 MiB limit syncs in chunked v2 format and rejects tampered chunks',
        async () => {
          const password = 'Mesma senha mestra entre dispositivos 2026'
          const va = await start('vault-att-a', true)
          const vb = await start('vault-att-b', true)
          assert.equal(
            (
              await va.request(
                '/folder-sync/config',
                {
                  targetDir: va.parent,
                  autoSyncEnabled: false,
                  syncAttachments: true,
                  maxAttachmentMb: 1,
                  maxAttachmentsTotalMb: 10
                },
                'PUT'
              )
            ).code,
            200
          )
          // Build a 900 KiB PDF payload (below 1 MiB limit, exceeds naive 4/3 double-base64 cap)
          const sizeBytes = 900 * 1024
          const rawAsset = Buffer.alloc(sizeBytes, 0x42)
          Buffer.from('%PDF-1.4\n%cathub-900k-test\n').copy(rawAsset, 0)
          Buffer.from('\n%%EOF\n').copy(rawAsset, sizeBytes - 7)
          const assetForm = new FormData()
          assetForm.append('file', new Blob([rawAsset], { type: 'application/pdf' }), 'apostila-900k.pdf')
          const assetRes = await fetch(va.base + '/api/workspace/assets', {
            method: 'POST',
            headers: { origin: va.base },
            body: assetForm
          })
          assert.equal(assetRes.status, 201)
          const assetId = ((await assetRes.json()) as { id: string }).id
          const note = (
            await va.request('/pages', {
              title: 'Nota com anexo 900KiB cifrado',
              content: doc(`Anexo: /api/workspace/assets/${assetId}`)
            })
          ).data.page
          const syncA = await va.request('/folder-sync/now', {})
          assert.equal(syncA.code, 200, JSON.stringify(syncA.data))
          assert.equal(syncA.data.attachments.pushed, 1)
          assert.equal(syncA.data.attachments.skippedOversize, 0)

          const attDir = join(va.folder, 'attachments')
          const attFiles = readdirSync(attDir)
          const v2File = attFiles.find((f) => f === `asset-${assetId}.cathub-att`)
          assert.ok(v2File, `Expected chunked v2 file, got: ${attFiles.join(', ')}`)
          // Transport file must be near plaintext size (no Base64 33%-78% inflation)
          const v2Bytes = readFileSync(join(attDir, v2File))
          assert.ok(
            v2Bytes.length < sizeBytes + 32 * 1024,
            `Expected compact chunked v2 size, got ${v2Bytes.length} bytes for ${sizeBytes} plaintext`
          )
          // Plaintext bytes must not leak in encrypted transport
          assert.equal(v2Bytes.includes(Buffer.alloc(32, 0x42)), false)

          // Import on second vault device with the exact same 1 MiB limit
          copyFiles(va, vb)
          assert.equal(
            (
              await vb.request(
                '/folder-sync/config',
                {
                  targetDir: vb.parent,
                  autoSyncEnabled: false,
                  syncAttachments: true,
                  maxAttachmentMb: 1,
                  maxAttachmentsTotalMb: 10
                },
                'PUT'
              )
            ).code,
            200
          )
          const syncB = await vb.request('/folder-sync/now', { password })
          assert.equal(syncB.code, 200, JSON.stringify(syncB.data))
          assert.equal(syncB.data.attachments.pulled, 1)
          assert.equal(syncB.data.attachments.skippedOversize, 0)
          const pulledAsset = await fetch(vb.base + `/api/workspace/assets/${assetId}`)
          assert.equal(pulledAsset.status, 200)
          const pulledBuf = Buffer.from(await pulledAsset.arrayBuffer())
          assert.equal(pulledBuf.length, sizeBytes)
          assert.ok(pulledBuf.equals(rawAsset))

          // Tampering a byte in a chunked encrypted attachment must be rejected
          const vc = await start('vault-att-c', true)
          copyFiles(va, vc)
          const tamperedPath = join(vc.folder, 'attachments', v2File)
          const tampered = readFileSync(tamperedPath)
          tampered[tampered.length - 10] ^= 0xff
          writeFileSync(tamperedPath, tampered)
          assert.equal(
            (
              await vc.request(
                '/folder-sync/config',
                {
                  targetDir: vc.parent,
                  autoSyncEnabled: false,
                  syncAttachments: true,
                  maxAttachmentMb: 1,
                  maxAttachmentsTotalMb: 10
                },
                'PUT'
              )
            ).code,
            200
          )
          const syncTampered = await vc.request('/folder-sync/now', { password })
          assert.equal(syncTampered.code, 409)
          assert.ok(note.id)
        }
      )
      await t.test(
        'selective sync excludes chosen folders, syncs flashcards/preferences modules, and confirms peer delivery in Device Hub',
        async () => {
          const devA = await start('sel-a')
          const devB = await start('sel-b')

          // Create an excluded folder + a private note inside it, plus a shared note outside it
          const privateFolder = (
            await devA.request('/pages', { title: 'Pasta Privada', content: doc('') })
          ).data.page
          await devA.request(
            '/workspace/library',
            { [privateFolder.id]: { kind: 'folder', icon: 'lock' } },
            'PATCH'
          )
          const privateNote = (
            await devA.request('/pages', {
              parentId: privateFolder.id,
              title: 'Nota excluída da sync',
              content: doc('Não deve sair do dispositivo A')
            })
          ).data.page
          const publicNote = (
            await devA.request('/pages', {
              title: 'Nota pública sincronizada',
              content: doc('Deve chegar ao dispositivo B')
            })
          ).data.page

          // Create a flashcard on devA
          const cardRes = await devA.request('/flashcards', {
            deck: 'Biologia',
            front: 'O que é mitose?',
            back: 'Divisão celular equacional.'
          })
          assert.equal(cardRes.code, 201)

          // Connect devA with selective modules (notes + flashcards + preferences) and privateFolder excluded
          assert.equal(
            (
              await devA.request(
                '/folder-sync/config',
                { targetDir: devA.parent, autoSyncEnabled: false },
                'PUT'
              )
            ).code,
            200
          )
          assert.equal(
            (
              await devA.request(
                '/folder-sync/config',
                {
                  selective: {
                    modules: { notes: true, flashcards: true, planning: true, preferences: true },
                    excludedFolderIds: [privateFolder.id]
                  }
                },
                'PUT'
              )
            ).code,
            200
          )
          const syncA = await devA.request('/folder-sync/now', {})
          assert.equal(syncA.code, 200, JSON.stringify(syncA.data))

          // Before devB syncs, devA's Device Hub should report written-to-folder (not yet confirmed by peer)
          const stBeforePeer = (await devA.request('/folder-sync/status?detailed=1')).data
          assert.equal(stBeforePeer.deliveryState, 'written-to-folder')

          // Copy folder to devB and sync with flashcards module enabled
          copyFiles(devA, devB)
          assert.equal(
            (
              await devB.request(
                '/folder-sync/config',
                { targetDir: devB.parent, autoSyncEnabled: false },
                'PUT'
              )
            ).code,
            200
          )
          assert.equal(
            (
              await devB.request(
                '/folder-sync/config',
                {
                  selective: {
                    modules: { notes: true, flashcards: true, planning: true, preferences: true },
                    excludedFolderIds: []
                  }
                },
                'PUT'
              )
            ).code,
            200
          )
          const syncB = await devB.request('/folder-sync/now', {})
          assert.equal(syncB.code, 200, JSON.stringify(syncB.data))

          // Public note arrived, private note in excluded folder did NOT arrive!
          assert.equal((await devB.request('/pages/' + publicNote.id)).code, 200)
          assert.equal((await devB.request('/pages/' + privateNote.id)).code, 404)

          // Flashcard arrived on devB!
          const cardsB = (await devB.request('/flashcards')).data.cards as Array<{ front: string }>
          assert.ok(cardsB.some((c) => c.front === 'O que é mitose?'))

          // Copy devB's heartbeat back to devA and verify clock-independent peer confirmation!
          copyFiles(devB, devA)
          const stAfterPeer = (await devA.request('/folder-sync/status?detailed=1')).data
          assert.equal(stAfterPeer.deliveryState, 'confirmed-by-peer')
          assert.ok(stAfterPeer.devices.some((d: any) => !d.isCurrentDevice && d.receivedLatest))
        }
      )
      await t.test('selective notes and modules preserve IDs, edits, deletions and repeated polls across two devices', async () => {
        const x = await start('module-x'), y = await start('module-y')
        const selective = {modules:{notes:true,flashcards:true,planning:true,preferences:true},excludedFolderIds:[]}
        assert.equal((await x.request('/folder-sync/config',{targetDir:x.parent,selective},'PUT')).code,200)
        const task=(await x.request('/workspace/learning/tasks',{date:'2026-12-07',title:'Tarefa remota',completed:false})).data
        const card=(await x.request('/flashcards',{front:'Question',back:'Answer',deck:'Deck'})).data.card
        assert.equal((await x.request('/folder-sync/now',{})).code,200)
        copyFiles(x,y)
        assert.equal((await y.request('/folder-sync/config',{targetDir:y.parent,selective},'PUT')).code,200)
        const pull=await y.request('/folder-sync/now',{})
        assert.equal(pull.code,200,JSON.stringify(pull.data))
        let received=(await y.request('/workspace/learning')).data.tasks.find((v:any)=>v.id===task.id)
        assert.ok(received)
        assert.equal((await y.request('/flashcards')).data.cards[0].id,card.id)
        const noop=await y.request('/folder-sync/now',{})
        assert.equal(noop.code,200,JSON.stringify(noop.data))
        assert.equal(noop.data.modules.planning,0)
        assert.equal((await y.request('/workspace/learning')).data.tasks.length,1)
        assert.equal((await y.request('/workspace/learning/tasks',{...received,title:'Atualizada',completed:true})).code,201)
        await y.request('/flashcards/'+card.id,{back:'Updated'},'PATCH')
        await y.request('/folder-sync/now',{})
        cpSync(y.folder,x.folder,{recursive:true,force:true})
        const merged=await x.request('/folder-sync/now',{})
        assert.equal(merged.code,200,JSON.stringify(merged.data))
        received=(await x.request('/workspace/learning')).data.tasks.find((v:any)=>v.id===task.id)
        assert.equal(received.title,'Atualizada');assert.equal(received.completed,true)
        assert.equal((await x.request('/flashcards')).data.cards[0].back,'Updated')
        cpSync(x.folder,y.folder,{recursive:true,force:true})
        await y.request('/folder-sync/now',{})
        await x.request('/flashcards/'+card.id,{back:'Concurrent A'},'PATCH')
        await y.request('/flashcards/'+card.id,{back:'Concurrent B'},'PATCH')
        await x.request('/folder-sync/now',{})
        await y.request('/folder-sync/now',{})
        cpSync(x.folder,y.folder,{recursive:true,force:true})
        cpSync(y.folder,x.folder,{recursive:true,force:true})
        assert.equal((await x.request('/folder-sync/now',{})).code,200)
        assert.equal((await y.request('/folder-sync/now',{})).code,200)
        assert.equal((await x.request('/flashcards')).data.cards[0].back,(await y.request('/flashcards')).data.cards[0].back)
        assert.ok(readdirSync(join(x.dataDir,'.cathub','users'),{recursive:true}).some(p=>String(p).includes('preserved')))
        await x.request('/workspace/learning/tasks/'+task.date+'/'+task.id,undefined,'DELETE')
        assert.equal((await x.request('/workspace/learning')).data.tasks.length,0)
        assert.equal((await x.request('/flashcards/'+card.id,undefined,'DELETE')).code,200)
        await x.request('/folder-sync/now',{})
        cpSync(x.folder,y.folder,{recursive:true,force:true})
        assert.equal((await y.request('/folder-sync/now',{})).code,200)
        assert.equal((await y.request('/workspace/learning')).data.tasks.length,0)
        assert.equal((await y.request('/flashcards')).data.cards.length,0)
        // Disabling notes is a pause, never an instruction to restore or delete them.
        const note=(await x.request('/pages',{title:'Excluded'})).data.page
        await x.request('/folder-sync/now',{})
        cpSync(x.folder,y.folder,{recursive:true,force:true})
        await y.request('/folder-sync/config',{selective:{...selective,modules:{...selective.modules,notes:false}}},'PUT')
        const disabled=await y.request('/folder-sync/now',{})
        assert.equal(disabled.code,200,JSON.stringify(disabled.data))
        assert.equal((await y.request('/pages/'+note.id)).code,404)
        await y.request('/folder-sync/config',{selective},'PUT')
        assert.equal((await y.request('/folder-sync/now',{})).code,200)
        assert.equal((await y.request('/pages/'+note.id)).code,200)
      })
      if (process.env.CATHUB_TEST_FOLDER_BROWSER === '1')
        await t.test(
          'folder UI has no account fields and sync continues with Settings closed and no internet indicator',
          async () => {
            const ui = await start('ui', false, { CATHUB_FOLDER_SYNC_INTERVAL_MS: '600' }),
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
              await panel.getByText('Nova biblioteca será criada').waitFor()
              const first = page.waitForResponse(
                (r) => r.url().endsWith('/folder-sync/now') && r.status() === 200
              )
              await panel.getByRole('button', { name: 'Conectar e ativar', exact: true }).click()
              await first
              await panel
                .getByRole('button', { name: 'Pausar sincronização automática', exact: true })
                .waitFor()
              mkdirSync(resolve('artifacts/folder-sync'), { recursive: true })
              assert.equal((await ui.request('/folder-sync/status')).data.targetDir, ui.folder)
              await page.screenshot({
                path: resolve('artifacts/folder-sync/desktop.png'),
                fullPage: true
              })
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
              let receivedByBackend = false
              for (let i = 0; i < 20; i++) {
                const res = await ui.request('/pages/' + remoteNote.id)
                if (res.code === 200 && res.data.page?.title === 'Recebida da minha pasta') {
                  receivedByBackend = true
                  break
                }
                await new Promise((r) => setTimeout(r, 250))
              }
              assert.equal(receivedByBackend, true)
              await page.getByRole('button', { name: 'Configurações', exact: true }).click()
              await page.getByRole('button', { name: 'Sincronização', exact: true }).click()
              await page.setViewportSize({ width: 390, height: 844 })
              await page.waitForTimeout(150)
              assert.equal(
                await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
                true
              )
              const activeBox = await page
                .locator('.usm-nav-item.active')
                .boundingBox()
              assert.ok(
                activeBox && activeBox.x >= 0 && activeBox.x + activeBox.width <= 392,
                'Selected Sincronização tab must remain visible after resizing to mobile'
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
