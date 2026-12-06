// Benchmark: Offline Vault performance & RAM usage for large libraries (100, 500, 2000 notes).
// Usage: node --import tsx scripts/bench-offline-vault.mjs
import { mkdtempSync, rmSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { performance } from 'node:perf_hooks'
import Database from 'better-sqlite3'
import { OfflineVault } from '../server/src/persistence/vault-crypto.ts'
import { migrate } from '../server/src/persistence/migrations/index.ts'

const SIZES = [100, 500, 2000]
const PARAGRAPH_TEXT =
  'Anotação de estudo sobre sistemas distribuídos, criptografia AES-256-GCM, persistência local e índices FTS5 para busca instantânea. '.repeat(
    18
  )

function percentile(sorted, p) {
  if (!sorted.length) return 0
  return sorted[Math.min(sorted.length - 1, Math.floor((sorted.length - 1) * p))]
}

const results = []

for (const count of SIZES) {
  const dir = mkdtempSync(join(tmpdir(), `cathub-vault-bench-${count}-`))
  try {
    const db = new Database(':memory:')
    db.pragma('foreign_keys = ON')
    migrate(db)
    const now = new Date().toISOString()
    db.prepare('INSERT INTO users (id, username, password_hash, created_at) VALUES (?,?,?,?)').run(
      'bench-user',
      'bench',
      'hash',
      now
    )
    const docJson = JSON.stringify({
      type: 'doc',
      content: [
        { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'Resumo técnico' }] },
        { type: 'paragraph', content: [{ type: 'text', text: PARAGRAPH_TEXT }] },
        { type: 'paragraph', content: [{ type: 'text', text: PARAGRAPH_TEXT }] }
      ]
    })
    const insert = db.prepare(
      'INSERT INTO pages (id, user_id, parent_id, title, content_json, plain_text, tags_json, pinned, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?)'
    )
    db.transaction(() => {
      for (let i = 0; i < count; i++) {
        insert.run(
          `note-${String(i).padStart(5, '0')}`,
          'bench-user',
          null,
          `Nota de Benchmark #${i + 1}`,
          docJson,
          PARAGRAPH_TEXT,
          '["benchmark","estudo"]',
          0,
          now,
          now
        )
      }
    })()

    const vault = new OfflineVault(dir)
    const enableStart = performance.now()
    vault.initialize('BenchmarkMasterPassword!2026')
    vault.finishMigration()
    vault.saveDatabase(db.serialize())
    const enableMs = performance.now() - enableStart

    // Measure 10 single-note edits + full serialize + AES-256-GCM atomic write
    const updateStmt = db.prepare('UPDATE pages SET title=?, updated_at=? WHERE id=?')
    const writeTimes = []
    for (let i = 0; i < 10; i++) {
      const t0 = performance.now()
      updateStmt.run(`Nota editada #${i}`, new Date().toISOString(), 'note-00000')
      vault.saveDatabase(db.serialize())
      writeTimes.push(performance.now() - t0)
    }
    writeTimes.sort((a, b) => a - b)

    // Measure full decrypt + open from disk
    const openStart = performance.now()
    const rawBytes = vault.readDatabase()
    const reopened = new Database(rawBytes)
    const reopenMs = performance.now() - openStart
    reopened.close()
    db.close()

    const vaultFileBytes = statSync(vault.path).size
    const mem = process.memoryUsage()

    results.push({
      notes: count,
      vaultMB: Number((vaultFileBytes / 1024 / 1024).toFixed(2)),
      enableMs: Number(enableMs.toFixed(1)),
      writeP50Ms: Number(percentile(writeTimes, 0.5).toFixed(1)),
      writeP95Ms: Number(percentile(writeTimes, 0.95).toFixed(1)),
      reopenMs: Number(reopenMs.toFixed(1)),
      rssMB: Number((mem.rss / 1024 / 1024).toFixed(1)),
      heapUsedMB: Number((mem.heapUsed / 1024 / 1024).toFixed(1))
    })
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

console.table(results)
