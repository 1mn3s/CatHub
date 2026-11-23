import Database from 'better-sqlite3'
import { config as dotenv } from 'dotenv'
import { createHash } from 'node:crypto'
import {
  mkdirSync,
  readdirSync,
  readFileSync,
  writeFileSync,
  copyFileSync,
  existsSync
} from 'node:fs'
import { resolve, join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
dotenv({ path: join(root, '.env'), quiet: true })
const source = resolve(root, process.env.DATA_DIR || './data')
const target = join(root, `data-backup-${new Date().toISOString().replace(/[:.]/g, '-')}`)
const hash = (path) => createHash('sha256').update(readFileSync(path)).digest('hex')
function files(dir, prefix = '') {
  if (!existsSync(dir)) return []
  return readdirSync(dir, { withFileTypes: true })
    .flatMap((entry) => {
      if (entry.isSymbolicLink()) throw Error('Backup refuses symbolic links')
      const relative = join(prefix, entry.name)
      return entry.isDirectory() ? files(join(dir, entry.name), relative) : [relative]
    })
    .sort()
}
// Stop writes in the application before running: SQLite backup is consistent,
// but SQLite and filesystem uploads do not share a transaction.
if (!existsSync(join(source, 'study-hub.sqlite'))) throw Error('Database does not exist')
mkdirSync(join(target, 'uploads'), { recursive: true })
const db = new Database(join(source, 'study-hub.sqlite'), { readonly: true, fileMustExist: true })
try {
  const uploads = join(source, 'uploads')
  const before = files(uploads).map((path) => ({ path, sha256: hash(join(uploads, path)) }))
  const knowledgeDir = join(source, 'knowledge-files')
  const knowledgeFiles = files(knowledgeDir).map((path) => ({ path, sha256: hash(join(knowledgeDir,path)) }))
  const languageDir = join(source,'ocr-languages')
  const ocrLanguages = files(languageDir).map(path=>({path,sha256:hash(join(languageDir,path))}))
  await db.backup(join(target, 'study-hub.sqlite'))
  for (const entry of before) {
    const destination = join(target, 'uploads', entry.path)
    mkdirSync(dirname(destination), { recursive: true })
    copyFileSync(join(uploads, entry.path), destination)
    if (hash(destination) !== entry.sha256) throw Error('Upload changed while backing up')
  }
  const after = files(uploads).map((path) => ({ path, sha256: hash(join(uploads, path)) }))
  if (JSON.stringify(before) !== JSON.stringify(after))
    throw Error('Uploads changed; repeat backup')
  for (const entry of knowledgeFiles) {
    const destination = join(target,'knowledge-files',entry.path)
    mkdirSync(dirname(destination),{recursive:true})
    copyFileSync(join(knowledgeDir,entry.path),destination)
    if(hash(destination)!==entry.sha256)throw Error('Knowledge file changed during backup')
  }
  if(JSON.stringify(knowledgeFiles)!==JSON.stringify(files(knowledgeDir).map(path=>({path,sha256:hash(join(knowledgeDir,path))}))))throw Error('Knowledge files changed; repeat backup')
  for(const entry of ocrLanguages){const destination=join(target,'ocr-languages',entry.path);mkdirSync(dirname(destination),{recursive:true});copyFileSync(join(languageDir,entry.path),destination);if(hash(destination)!==entry.sha256)throw Error('OCR language changed during backup')}
  if(JSON.stringify(ocrLanguages)!==JSON.stringify(files(languageDir).map(path=>({path,sha256:hash(join(languageDir,path))}))))throw Error('OCR language files changed; repeat backup')
  const copy = new Database(join(target, 'study-hub.sqlite'), { readonly: true })
  try {
    if (copy.pragma('integrity_check', { simple: true }) !== 'ok')
      throw Error('Invalid SQLite backup')
    if (copy.pragma('foreign_key_check').length) throw Error('Foreign key violations in backup')
  } finally {
    copy.close()
  }
  writeFileSync(
    join(target, 'manifest.json'),
    JSON.stringify(
      {
        createdAt: new Date().toISOString(),
        database: { path: 'study-hub.sqlite', sha256: hash(join(target, 'study-hub.sqlite')) },
        uploads: before,
        knowledgeFiles,
        ocrLanguages,
        integrity: 'ok'
      },
      null,
      2
    )
  )
  console.info(`Verified backup: ${target} (${before.length} uploads)`)
} finally {
  db.close()
}
