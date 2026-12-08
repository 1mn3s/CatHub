import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { mkdtempSync, mkdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { performance } from 'node:perf_hooks'

const root = mkdtempSync(join(tmpdir(), 'cathub-bench-folder-sync-'))
const dataDir = join(root, 'data')
const syncParent = join(root, 'drive')
mkdirSync(dataDir, { recursive: true })
mkdirSync(syncParent, { recursive: true })

process.env.DATA_DIR = dataDir
process.env.UPLOAD_DIR = join(dataDir, 'uploads')
process.env.CATSTUDY_MODE = 'PERSONAL_LOCAL'

const {
  appendFolderOperation,
  archiveCompactedOperations,
  clearFolderScanCache,
  connectFolderPath,
  listFolderStats,
  scanFolderState,
  writeFolderSnapshot
} = await import('../server/src/modules/sync/folder-files.ts')
const { recordHash, resolveOperations } = await import('../server/src/modules/sync/folder-model.ts')

const NOTE_COUNT = Number(process.env.BENCH_NOTES || 400)
const EDITS_PER_NOTE = Number(process.env.BENCH_EDITS || 5)
const TOTAL_OPS = NOTE_COUNT * EDITS_PER_NOTE

try {
  const { root: syncRoot, workspace } = connectFolderPath(syncParent)
  const deviceId = randomUUID()
  const genStart = performance.now()

  for (let n = 0; n < NOTE_COUNT; n++) {
    const noteId = `note_${String(n).padStart(5, '0')}`
    let parentId = null
    for (let e = 0; e < EDITS_PER_NOTE; e++) {
      const at = new Date(Date.UTC(2026, 0, 1, 0, n, e)).toISOString()
      const record = {
        kind: 'page',
        page: {
          id: noteId,
          parentId: null,
          title: `Nota ${n} v${e}`,
          content: {
            type: 'doc',
            content: [
              {
                type: 'paragraph',
                content: [{ type: 'text', text: `Conteúdo da nota ${n} revisão ${e}. `.repeat(8) }]
              }
            ]
          },
          tags: ['bench', `grupo-${n % 10}`],
          pinned: false,
          createdAt: at,
          updatedAt: at
        },
        meta: null
      }
      const op = {
        format: 'cathub-folder-operation',
        version: 1,
        workspaceId: workspace.id,
        id: randomUUID(),
        deviceId,
        noteId,
        parents: parentId ? [parentId] : [],
        at,
        record,
        hash: recordHash(record)
      }
      appendFolderOperation(syncRoot, op)
      parentId = op.id
    }
  }
  const genMs = performance.now() - genStart

  clearFolderScanCache()
  const coldBeforeStart = performance.now()
  const coldBeforeState = await scanFolderState(syncRoot, workspace.id)
  const coldBeforeResolved = resolveOperations(coldBeforeState.operations, coldBeforeState.snapshots)
  const coldBeforeMs = performance.now() - coldBeforeStart

  const warmBeforeStart = performance.now()
  const warmBeforeState = await scanFolderState(syncRoot, workspace.id)
  resolveOperations(warmBeforeState.operations, warmBeforeState.snapshots)
  const warmBeforeMs = performance.now() - warmBeforeStart

  assert.equal(coldBeforeState.operations.length, TOTAL_OPS)
  assert.equal(coldBeforeResolved.heads.size, NOTE_COUNT)
  assert.equal(coldBeforeResolved.deferred, 0)

  // Compact superseded ancestors into an immutable snapshot and archive old files
  const compactStart = performance.now()
  const headIds = new Set()
  const headOps = []
  for (const list of coldBeforeResolved.heads.values()) {
    for (const op of list) {
      headIds.add(op.id)
      headOps.push(op)
    }
  }
  const coveredIds = []
  const filesToArchive = []
  for (const op of coldBeforeState.operations) {
    if (headIds.has(op.id)) continue
    coveredIds.push(op.id)
    const filePath = coldBeforeState.operationFileMap.get(op.id)
    if (filePath) filesToArchive.push(filePath)
  }
  const snapshot = {
    format: 'cathub-folder-snapshot',
    version: 1,
    workspaceId: workspace.id,
    id: randomUUID(),
    deviceId,
    createdAt: new Date().toISOString(),
    coveredIds,
    operations: headOps
  }
  writeFolderSnapshot(syncRoot, snapshot)
  const archived = archiveCompactedOperations(syncRoot, snapshot.id, filesToArchive)
  const compactMs = performance.now() - compactStart

  clearFolderScanCache()
  const coldAfterStart = performance.now()
  const coldAfterState = await scanFolderState(syncRoot, workspace.id)
  const coldAfterResolved = resolveOperations(coldAfterState.operations, coldAfterState.snapshots)
  const coldAfterMs = performance.now() - coldAfterStart

  const warmAfterStart = performance.now()
  const warmAfterState = await scanFolderState(syncRoot, workspace.id)
  resolveOperations(warmAfterState.operations, warmAfterState.snapshots)
  const warmAfterMs = performance.now() - warmAfterStart

  const stats = listFolderStats(syncRoot)
  assert.equal(coldAfterResolved.heads.size, NOTE_COUNT)
  assert.equal(coldAfterResolved.deferred, 0)
  assert.equal(stats.archivedFiles, archived)
  assert.equal(stats.snapshotCount, 1)
  assert.equal(stats.operationFiles, NOTE_COUNT)

  const report = {
    notes: NOTE_COUNT,
    editsPerNote: EDITS_PER_NOTE,
    totalOperations: TOTAL_OPS,
    generateMs: Math.round(genMs),
    beforeCompaction: {
      operationFiles: TOTAL_OPS,
      coldScanAndResolveMs: Number(coldBeforeMs.toFixed(1)),
      warmScanAndResolveMs: Number(warmBeforeMs.toFixed(1))
    },
    compaction: {
      compactMs: Number(compactMs.toFixed(1)),
      archivedOperations: archived,
      remainingActiveOperations: stats.operationFiles,
      snapshots: stats.snapshotCount
    },
    afterCompaction: {
      coldScanAndResolveMs: Number(coldAfterMs.toFixed(1)),
      warmScanAndResolveMs: Number(warmAfterMs.toFixed(1)),
      coldSpeedupX: Number((coldBeforeMs / Math.max(0.1, coldAfterMs)).toFixed(2)),
      warmSpeedupX: Number((warmBeforeMs / Math.max(0.1, warmAfterMs)).toFixed(2))
    }
  }
  console.log(JSON.stringify(report, null, 2))
} finally {
  rmSync(root, { recursive: true, force: true })
}
