/**
 * Large-library performance benchmark (2,500 documents).
 * Measures real SQLite list, paginated list, FTS search, tag filter, page open,
 * and frontend tree indexing / descendant counting latency.
 *
 * Run: node --import tsx scripts/bench-large-library.mjs
 */
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { performance } from 'node:perf_hooks'
import { randomUUID } from 'node:crypto'

const COUNT = Number(process.env.BENCH_DOCS || 2500)
const FOLDERS = 50
const dataDir = mkdtempSync(join(tmpdir(), 'cathub-bench-'))
process.env.DATA_DIR = dataDir
process.env.CATSTUDY_MODE = 'AUTHENTICATED'
process.env.CATSTUDY_LOCAL_OWNER_ID = ''
process.env.NODE_ENV = 'test'

const { db, closeDb } = await import('../server/src/persistence/connection.js')
const { searchPages, requireUnlockedPage } = await import('../server/src/modules/library/service.js')
const { countDescendants, folderPath } = await import(
  '../web/src/features/library/organization.ts'
)

function timeMs(label, fn) {
  const t0 = performance.now()
  const result = fn()
  const ms = performance.now() - t0
  return { label, ms: Number(ms.toFixed(2)), result }
}

try {
  const userId = randomUUID()
  const now = new Date().toISOString()
  db.prepare(
    'INSERT INTO users (id, username, password_hash, created_at) VALUES (?, ?, ?, ?)'
  ).run(userId, 'benchuser', 'scrypt$00$00', now)

  const insertPage = db.prepare(
    `INSERT INTO pages (id, user_id, parent_id, title, content_json, plain_text, tags_json, pinned, version, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`
  )

  const folderIds = []
  const noteIds = []
  const topics = ['Algoritmos', 'Calculo', 'Redes', 'Historia', 'Biologia', 'Sistemas', 'Fisica']
  const seedStart = performance.now()
  db.transaction(() => {
    for (let f = 0; f < FOLDERS; f++) {
      const id = randomUUID()
      folderIds.push(id)
      const parentId = f > 10 ? folderIds[f % 10] : null
      const doc = JSON.stringify({ type: 'doc', content: [{ type: 'paragraph' }] })
      insertPage.run(id, userId, parentId, `Pasta ${f + 1}`, doc, '', '[]', 0, now, now)
    }
    for (let i = 0; i < COUNT; i++) {
      const id = randomUUID()
      noteIds.push(id)
      const topic = topics[i % topics.length]
      const parentId = folderIds[i % folderIds.length]
      const text = `Resumo detalhado sobre ${topic} modulo ${(i % 40) + 1}. Conceitos principais, exercicios resolvidos e revisao espacada item ${i}.`
      const doc = JSON.stringify({
        type: 'doc',
        content: [{ type: 'paragraph', content: [{ type: 'text', text }] }]
      })
      const tags = JSON.stringify([topic.toLowerCase(), i % 5 === 0 ? 'revisao' : 'estudo'])
      insertPage.run(
        id,
        userId,
        parentId,
        `${topic} - Nota ${i + 1}`,
        doc,
        text,
        tags,
        i % 100 === 0 ? 1 : 0,
        now,
        now
      )
    }
  })()
  const seedMs = Number((performance.now() - seedStart).toFixed(2))

  const fullList = timeMs(`listPages (${COUNT + FOLDERS} items)`, () => searchPages(userId))
  const paginated = timeMs('listPages paginated (limit=100)', () =>
    searchPages(userId).slice(0, 100)
  )
  const ftsSearch = timeMs('searchPages FTS ("Algoritmos")', () =>
    searchPages(userId, 'Algoritmos')
  )
  const tagFilter = timeMs('searchPages tag ("revisao")', () =>
    searchPages(userId, '', 'revisao')
  )
  const openSingle = timeMs('openPage (single note)', () =>
    requireUnlockedPage(noteIds[Math.floor(COUNT / 2)], userId)
  )
  const pageMap = timeMs(`frontend Map index (${fullList.result.length} items)`, () =>
    new Map(fullList.result.map((p) => [p.id, p]))
  )
  const descendants = timeMs('frontend countDescendants (root folder)', () =>
    countDescendants([folderIds[0]], fullList.result)
  )
  const breadcrumb = timeMs('frontend folderPath (deep note)', () =>
    folderPath(noteIds[noteIds.length - 1], pageMap.result)
  )

  console.log(`\n=== CatHub Large-Library Benchmark (${COUNT} notas + ${FOLDERS} pastas) ===`)
  console.log(`Seed SQLite + FTS: ${seedMs} ms`)
  console.table([
    { Operation: fullList.label, 'Time (ms)': fullList.ms, Items: fullList.result.length },
    { Operation: paginated.label, 'Time (ms)': paginated.ms, Items: paginated.result.length },
    { Operation: ftsSearch.label, 'Time (ms)': ftsSearch.ms, Items: ftsSearch.result.length },
    { Operation: tagFilter.label, 'Time (ms)': tagFilter.ms, Items: tagFilter.result.length },
    { Operation: openSingle.label, 'Time (ms)': openSingle.ms, Items: 1 },
    { Operation: pageMap.label, 'Time (ms)': pageMap.ms, Items: pageMap.result.size },
    { Operation: descendants.label, 'Time (ms)': descendants.ms, Items: descendants.result },
    { Operation: breadcrumb.label, 'Time (ms)': breadcrumb.ms, Items: breadcrumb.result.split(' / ').length }
  ])
} finally {
  closeDb()
  rmSync(dataDir, { recursive: true, force: true })
}
