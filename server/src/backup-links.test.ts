import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdtempSync, mkdirSync, rmSync } from 'node:fs'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

async function startIsolatedInstance(root: string, name: string) {
  const dir = join(root, name)
  mkdirSync(dir, { recursive: true })
  const socket = createServer().listen(0, '127.0.0.1')
  await once(socket, 'listening')
  const port = (socket.address() as { port: number }).port
  await new Promise<void>((res) => socket.close(() => res()))
  const base = `http://127.0.0.1:${port}`
  const child = spawn(process.execPath, ['--import', 'tsx', 'src/index.ts'], {
    cwd: resolve(import.meta.dirname, '..'),
    windowsHide: true,
    env: {
      ...process.env,
      DATA_DIR: dir,
      UPLOAD_DIR: join(dir, 'uploads'),
      CATSTUDY_MODE: 'AUTHENTICATED',
      HOST: '127.0.0.1',
      PORT: String(port),
      PUBLIC_ORIGIN: base,
      NODE_ENV: 'test'
    },
    stdio: ['ignore', 'pipe', 'pipe']
  })
  let logs = ''
  let cookie = ''
  child.stdout?.on('data', (d) => (logs += String(d)))
  child.stderr?.on('data', (d) => (logs += String(d)))
  for (let i = 0; i < 100; i++) {
    if (child.exitCode !== null) throw new Error(`Instance ${name} exited early: ${logs}`)
    try {
      if ((await fetch(`${base}/api/health`)).ok) break
    } catch {}
    await new Promise((r) => setTimeout(r, 80))
  }
  const req = async (path: string, method = 'GET', body?: unknown) => {
    const res = await fetch(`${base}/api${path}`, {
      method,
      headers: {
        origin: base,
        ...(cookie ? { cookie } : {}),
        ...(body !== undefined ? { 'content-type': 'application/json' } : {})
      },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {})
    })
    const setCookie = res.headers.get('set-cookie')
    if (setCookie) cookie = setCookie.split(';')[0]
    return res
  }
  const setup = await req('/auth/setup', 'POST', {
    username: `user-${name}`,
    password: 'BackupTestPassword!2026'
  })
  assert.equal(setup.status, 201)
  return { child, req }
}

test('restoring a backup onto a clean installation remaps note links, backlinks, curriculum links and knowledge graph', async () => {
  const root = mkdtempSync(join(tmpdir(), 'cathub-backup-links-'))
  const children: Array<ReturnType<typeof spawn>> = []
  try {
    // 1. Original device: create interlinked notes + curriculum lesson
    const source = await startIsolatedInstance(root, 'source')
    children.push(source.child)

    const pB = (await (await source.req('/pages', 'POST', { title: 'Nota Destino' })).json()).page
    const pA = (
      await (
        await source.req('/pages', 'POST', {
          title: 'Nota Origem',
          content: {
            type: 'doc',
            content: [
              {
                type: 'paragraph',
                content: [
                  {
                    type: 'text',
                    text: 'Ver Destino',
                    marks: [{ type: 'link', attrs: { href: `#document=${pB.id}` } }]
                  }
                ]
              }
            ]
          }
        })
      ).json()
    ).page
    const pC = (
      await (
        await source.req('/pages', 'POST', {
          title: 'Subnota',
          parentId: pA.id
        })
      ).json()
    ).page

    // Link pB back to pA and pC
    const patchB = await source.req(`/pages/${pB.id}`, 'PATCH', {
      title: 'Nota Destino',
      content: {
        type: 'doc',
        content: [
          {
            type: 'paragraph',
            content: [
              {
                type: 'text',
                text: 'Voltar para Origem',
                marks: [{ type: 'link', attrs: { href: `#document=${pA.id}` } }]
              },
              { type: 'text', text: ' e ' },
              {
                type: 'text',
                text: 'Abrir Subnota',
                marks: [{ type: 'link', attrs: { href: `#document=${pC.id}` } }]
              }
            ]
          }
        ]
      }
    })
    assert.equal(patchB.status, 200)

    // Create curriculum area -> subject -> course -> module -> lesson linking to pA in content and pB in noteIds
    const area = (
      await (await source.req('/curriculum/items', 'POST', { kind: 'area', parentId: null, title: 'Computação' })).json()
    ).item
    const subject = (
      await (
        await source.req('/curriculum/items', 'POST', {
          kind: 'subject',
          parentId: area.id,
          title: 'Engenharia'
        })
      ).json()
    ).item
    const course = (
      await (
        await source.req('/curriculum/items', 'POST', {
          kind: 'course',
          parentId: subject.id,
          title: 'Sistemas'
        })
      ).json()
    ).item
    const mod = (
      await (
        await source.req('/curriculum/items', 'POST', {
          kind: 'module',
          parentId: course.id,
          title: 'Persistência'
        })
      ).json()
    ).item
    const lesson = (
      await (
        await source.req('/curriculum/items', 'POST', {
          kind: 'lesson',
          parentId: mod.id,
          title: 'Aula de Backup'
        })
      ).json()
    ).item
    const patchLesson = await source.req(`/curriculum/items/${lesson.id}`, 'PATCH', {
      title: 'Aula de Backup',
      content: {
        type: 'doc',
        content: [
          {
            type: 'paragraph',
            content: [
              {
                type: 'text',
                text: 'Referência à Origem',
                marks: [{ type: 'link', attrs: { href: `#document=${pA.id}` } }]
              }
            ]
          }
        ]
      }
    })
    assert.equal(patchLesson.status, 200)
    const linkNote = await source.req(`/curriculum/items/${lesson.id}/notes`, 'POST', { pageId: pB.id })
    assert.equal(linkNote.status, 200)

    // Export backup
    const exportRes = await source.req('/backup')
    assert.equal(exportRes.status, 200)
    const backupPayload = await exportRes.json()

    // 2. Clean installation (post-format): import backup into brand-new empty DB
    const clean = await startIsolatedInstance(root, 'clean')
    children.push(clean.child)

    const importRes = await clean.req('/backup/import', 'POST', backupPayload)
    assert.equal(importRes.status, 200)
    const imported = await importRes.json()
    assert.equal(imported.importedPages, 3)

    // Verify new IDs were generated and all links point to the NEW IDs
    const listRes = await clean.req('/pages')
    assert.equal(listRes.status, 200)
    const { pages } = (await listRes.json()) as { pages: Array<{ id: string; title: string; parentId: string | null }> }
    const newA = pages.find((p) => p.title === 'Nota Origem')!
    const newB = pages.find((p) => p.title === 'Nota Destino')!
    const newC = pages.find((p) => p.title === 'Subnota')!
    assert.ok(newA && newB && newC)
    assert.notEqual(newA.id, pA.id)
    assert.notEqual(newB.id, pB.id)
    assert.notEqual(newC.id, pC.id)
    assert.equal(newC.parentId, newA.id)

    const fullA = (await (await clean.req(`/pages/${newA.id}`)).json()).page
    const fullB = (await (await clean.req(`/pages/${newB.id}`)).json()).page
    const rawA = JSON.stringify(fullA.content)
    const rawB = JSON.stringify(fullB.content)
    assert.ok(rawA.includes(`#document=${newB.id}`), 'Restored Nota Origem should link to new Destino ID')
    assert.ok(!rawA.includes(pB.id), 'Restored Nota Origem must not keep old Destino ID')
    assert.ok(rawB.includes(`#document=${newA.id}`), 'Restored Nota Destino should link to new Origem ID')
    assert.ok(rawB.includes(`#document=${newC.id}`), 'Restored Nota Destino should link to new Subnota ID')
    assert.ok(!rawB.includes(pA.id) && !rawB.includes(pC.id), 'Restored Nota Destino must not keep old IDs')

    // 3. Validate backlinks on clean installation
    const backlinksA = await (await clean.req(`/pages/${newA.id}/backlinks`)).json()
    assert.ok(
      backlinksA.notes.some((n: { id: string }) => n.id === newB.id),
      'Backlinks of Origem should include Destino'
    )
    assert.ok(
      backlinksA.lessons.some((l: { title: string }) => l.title === 'Aula de Backup'),
      'Backlinks of Origem should include curriculum lesson with remapped #document= link'
    )

    const backlinksB = await (await clean.req(`/pages/${newB.id}/backlinks`)).json()
    assert.ok(
      backlinksB.notes.some((n: { id: string }) => n.id === newA.id),
      'Backlinks of Destino should include Origem'
    )
    assert.ok(
      backlinksB.lessons.some((l: { title: string }) => l.title === 'Aula de Backup'),
      'Backlinks of Destino should include linked curriculum lesson'
    )

    const backlinksC = await (await clean.req(`/pages/${newC.id}/backlinks`)).json()
    assert.ok(
      backlinksC.notes.some((n: { id: string }) => n.id === newB.id),
      'Backlinks of Subnota should include Destino'
    )

    // 4. Validate Knowledge Graph edges on clean installation
    const graphRes = await clean.req('/graph')
    assert.equal(graphRes.status, 200)
    const graph = (await graphRes.json()) as {
      nodes: Array<{ id: string; degree: number; orphan: boolean }>
      edges: Array<{ source: string; target: string; kind: string }>
    }
    assert.ok(
      graph.edges.some((e) => e.source === newA.id && e.target === newB.id && e.kind === 'wikilink'),
      'Graph should have wikilink edge Origem -> Destino'
    )
    assert.ok(
      graph.edges.some((e) => e.source === newB.id && e.target === newA.id && e.kind === 'wikilink'),
      'Graph should have wikilink edge Destino -> Origem'
    )
    assert.ok(
      graph.edges.some((e) => e.source === newB.id && e.target === newC.id && e.kind === 'wikilink'),
      'Graph should have wikilink edge Destino -> Subnota'
    )
    assert.ok(
      graph.edges.some((e) => e.source === newA.id && e.target === newC.id && e.kind === 'hierarchy'),
      'Graph should have hierarchy edge Origem -> Subnota'
    )
    assert.equal(
      graph.nodes.filter((n) => [newA.id, newB.id, newC.id].includes(n.id) && n.orphan).length,
      0,
      'None of the linked notes should be orphans after clean restore'
    )
  } finally {
    for (const child of children) {
      if (child.exitCode === null) child.kill()
    }
    await new Promise((r) => setTimeout(r, 250))
    rmSync(root, { recursive: true, force: true })
  }
})
