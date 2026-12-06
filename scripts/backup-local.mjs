import Database from 'better-sqlite3'
import { config as dotenv } from 'dotenv'
import { createHash } from 'node:crypto'
import {
  createReadStream,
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
const hash = (path) =>
  new Promise((resolveHash, rejectHash) => {
    const h = createHash('sha256')
    const stream = createReadStream(path)
    stream.on('data', (chunk) => h.update(chunk))
    stream.on('error', rejectHash)
    stream.on('end', () => resolveHash(h.digest('hex')))
  })
function files(dir, prefix = '') {
  if (!existsSync(dir)) return []
  return readdirSync(dir, { withFileTypes: true })
    .flatMap((entry) => {
      if (entry.name === 'assets') return []
      if (entry.isSymbolicLink()) throw Error('Backup refuses symbolic links')
      const relative = join(prefix, entry.name)
      return entry.isDirectory() ? files(join(dir, entry.name), relative) : [relative]
    })
    .sort()
}
// Encrypted installations can be backed up while locked, without passwords.
const encryptedDatabase = join(source, 'study-hub.sqlite.vault')
if (existsSync(encryptedDatabase)) {
  if (existsSync(join(source, 'study-hub.sqlite'))) throw Error('Desbloqueie o cofre para concluir a migração antes do backup.')
  mkdirSync(target, { recursive: true })
  const beforeHash = await hash(encryptedDatabase)
  copyFileSync(encryptedDatabase, join(target, 'study-hub.sqlite.vault'))
  if ((await hash(join(target, 'study-hub.sqlite.vault'))) !== beforeHash) throw Error('Cofre mudou durante o backup. Repita.')
  const workspace = join(source, '.cathub')
  const entries = []
  for (const path of files(workspace)) {
    const destination = join(target, '.cathub', path)
    mkdirSync(dirname(destination), { recursive: true })
    const sha256 = await hash(join(workspace, path))
    if (readFileSync(join(workspace, path)).subarray(0, 8).toString() !== 'CATHUBV1') throw Error('Workspace ainda possui arquivo sem criptografia. Desbloqueie para concluir a migração.')
    copyFileSync(join(workspace, path), destination)
    if ((await hash(destination)) !== sha256) throw Error('Workspace mudou durante o backup. Repita.')
    entries.push({ path, sha256 })
  }
  writeFileSync(join(target, 'manifest.json'), JSON.stringify({ createdAt: new Date().toISOString(), encrypted: true, database: { path: 'study-hub.sqlite.vault', sha256: beforeHash }, localWorkspace: entries, uploads: [], integrity: 'sha256-verified', requires: 'Senha mestra ou chave de recuperação offline; restaure com o aplicativo fechado.' }, null, 2))
  console.info(`Verified encrypted backup: ${target} (gallery excluded).`)
  process.exit(0)
}
// Stop writes in the application before running: SQLite backup is consistent,
// but SQLite and filesystem uploads do not share a transaction.
if (!existsSync(join(source, 'study-hub.sqlite'))) throw Error('Database does not exist')
mkdirSync(target, { recursive: true })
const db = new Database(join(source, 'study-hub.sqlite'), { readonly: true, fileMustExist: true })
try {
  const before = []
  const workspace = join(source, '.cathub')
  const workspaceBefore = await Promise.all(
    files(workspace).map(async (path) => ({ path, sha256: await hash(join(workspace, path)) }))
  )
  await db.backup(join(target, 'study-hub.sqlite'))
  for (const entry of workspaceBefore) {
    const destination = join(target, '.cathub', entry.path)
    mkdirSync(dirname(destination), { recursive: true })
    copyFileSync(join(workspace, entry.path), destination)
    if ((await hash(destination)) !== entry.sha256) throw Error('Workspace changed while backing up')
  }
  const workspaceAfter = await Promise.all(
    files(workspace).map(async (path) => ({ path, sha256: await hash(join(workspace, path)) }))
  )
  if (JSON.stringify(workspaceBefore) !== JSON.stringify(workspaceAfter))
    throw Error('Workspace changed; repeat backup')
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
        database: {
          path: 'study-hub.sqlite',
          sha256: await hash(join(target, 'study-hub.sqlite'))
        },
        uploads: before,
        localWorkspace: workspaceBefore,
        inventory: {
          included: ['study-hub.sqlite', '.cathub/* (exceto assets)'],
          excluded: [
            'uploads/*, .cathub/**/assets/*, Galeria/* (arquivos da galeria)',
            'ai-cloud-keys.json (chaves de API de IA protegidas pelo cofre do sistema)',
            '.cathub-master.dpapi / .cathub-master.key (chave mestra vinculada ao dispositivo)',
            'logs/* (logs de diagnóstico)'
          ],
          requiresReentryAfterRestore: [
            'Chaves de API de IA em nuvem (Configurações → IA)',
            'Senha de cliente de sincronização (Configurações → Sincronização)',
            'Sessões de desbloqueio de pastas protegidas'
          ]
        },
        integrity: 'ok'
      },
      null,
      2
    )
  )
  console.info(
    `Verified backup: ${target} (${before.length} uploads). Credenciais locais (chaves de IA e chave mestra do dispositivo) são excluídas intencionalmente e devem ser recadastradas ao restaurar em outro dispositivo.`
  )
} finally {
  db.close()
}
