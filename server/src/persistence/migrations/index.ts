import { githubByoa } from './039-github-byoa.js'
import { cataudio } from './040-cataudio.js'
import { gemini } from './022-gemini.js'
import { cloudAi } from './023-cloud-ai.js'
import { pluginEcosystemResources } from './024-plugin-ecosystem-resources.js'
import { installedPluginPackages } from './025-installed-plugin-packages.js'
import { pageRevision } from './026-page-revision.js'
import { syncAssets } from './027-sync-assets.js'
import { personalCloud } from './028-personal-cloud.js'
import { cloudAutoSync } from './029-cloud-auto-sync.js'
import { folderSync } from './030-folder-sync.js'
import { folderSyncAttachments } from './031-folder-sync-attachments.js'
import { folderSyncSelective } from './032-folder-sync-selective.js'
import { offlineNoteImport } from './033-offline-note-import.js'
import { analysisNotebooks } from './034-analysis-notebooks.js'
import { cloudStorageBackup } from './035-cloud-storage-backup.js'
import { performanceAndSyncSeq } from './036-performance-and-sync-seq.js'
import { githubSync } from './037-github-sync.js'
import { githubPublicAccounts } from './038-github-public-accounts.js'
import { curriculumImport } from './006-curriculum-import.js'
import { ai } from './007-ai.js'
// These migrations already shipped on the chat/knowledge development branches.
// Keep their original identities so existing workspaces never need a downgrade.
import { chat } from './008-chat.js'
import { chatModelProfiles } from './009-chat-model-profiles.js'
import { knowledgeCore } from './010-knowledge-core.js'
import { knowledgeIngest } from './011-knowledge-ingest.js'
import { knowledgeAccess } from './012-knowledge-access.js'
import { knowledgeSearch } from './013-knowledge-search.js'
import { knowledgeMcp } from './014-knowledge-mcp.js'
import { chatSources } from './015-chat-sources.js'
import { performanceIndexesFts } from './016-performance-indexes-fts.js'
import { trashAndRevisions } from './017-trash-and-revisions.js'
import { flashcards } from './018-flashcards.js'
import { notesSync } from './019-notes-sync.js'
import { pluginsHub } from './020-plugins-hub.js'
import { driveVaultAndLock } from './021-drive-vault-and-lock.js'
import { dashboard } from './005-dashboard.js'
import { assessment } from './004-assessment.js'
import type Database from 'better-sqlite3'
import { exercises } from './003-exercises.js'
import { baseline } from './001-v1.js'
import { curriculum } from './002-curriculum.js'
import type { Migration } from './types.js'

export const migrations: readonly Migration[] = [
  baseline,
  curriculum,
  exercises,
  assessment,
  dashboard,
  curriculumImport,
  ai,
  chat,
  chatModelProfiles,
  knowledgeCore,
  knowledgeIngest,
  knowledgeAccess,
  knowledgeSearch,
  knowledgeMcp,
  chatSources,
  performanceIndexesFts,
  trashAndRevisions,
  flashcards,
  notesSync,
  pluginsHub,
  driveVaultAndLock,
  gemini,
  cloudAi,
  pluginEcosystemResources,
  installedPluginPackages,
  pageRevision,
  syncAssets,
  personalCloud,
  cloudAutoSync,
  folderSync,
  folderSyncAttachments,
  folderSyncSelective,
  offlineNoteImport,
  analysisNotebooks,
  cloudStorageBackup,
  performanceAndSyncSeq,
  githubSync,
  githubPublicAccounts,
  githubByoa,
  cataudio
]

export function migrate(db: Database.Database, steps: readonly Migration[] = migrations) {
  db.transaction(() => {
    db.exec(`CREATE TABLE IF NOT EXISTS schema_migrations (
   version INTEGER PRIMARY KEY, name TEXT NOT NULL, applied_at TEXT NOT NULL
  )`)
    const applied = db
      .prepare('SELECT version, name FROM schema_migrations ORDER BY version')
      .all() as Array<{ version: number; name: string }>
    if (steps.some((step, i) => step.version !== i + 1))
      throw Error('Sequência de migrações inválida')
    for (const [i, row] of applied.entries()) {
      const step = steps[i]
      if (!step || step.version !== row.version || step.name !== row.name) {
        throw Error('Histórico de migrações incompatível com esta versão do aplicativo')
      }
    }
    for (const step of steps.slice(applied.length)) {
      step.up(db)
      db.prepare('INSERT INTO schema_migrations(version,name,applied_at) VALUES(?,?,?)').run(
        step.version,
        step.name,
        new Date().toISOString()
      )
    }
  }).immediate()
}
