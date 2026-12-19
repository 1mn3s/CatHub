import { createHash, randomUUID } from 'node:crypto'
import { homedir } from 'node:os'
import { dirname, isAbsolute, join, relative, resolve } from 'node:path'
import { existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, realpathSync, unlinkSync } from 'node:fs'
import { PROJECT_DIR } from '../../config.js'
import { atomicPrivateWrite, isEncryptedBytes, offlineVault } from '../../persistence/vault-crypto.js'
import { fail } from './types.js'

export const digest = (bytes: string | Buffer) => createHash('sha256').update(bytes).digest('hex')
export function stableId(value: string) {
  const hash = digest(value)
  return `${hash.slice(0,8)}-${hash.slice(8,12)}-4${hash.slice(13,16)}-a${hash.slice(17,20)}-${hash.slice(20,32)}`
}
export function stableJson(value: unknown): string {
  return JSON.stringify(value, (_, v) => v && typeof v === 'object' && !Array.isArray(v)
    ? Object.fromEntries(Object.entries(v).sort(([a],[b]) => a.localeCompare(b))) : v)
}
const inside = (base: string, path: string) => { const rel = relative(base, path); return !rel || (!rel.startsWith('..') && !isAbsolute(rel)) }
export function privateRoot(userId: string, workspace = 'account') {
  const root = resolve(process.env.CATHUB_GITHUB_SYNC_DIR || join(homedir(), '.cathub', 'github-sync'))
  if (inside(PROJECT_DIR, root) || /(?:^|[\\/])(?:public|wwwroot)(?:[\\/]|$)/i.test(root)) fail('UNSAFE_DIRECTORY', 'O diretório GitHub Sync deve ficar fora do código e de pastas públicas.')
  const path = join(root, digest(userId), digest(workspace))
  // Verify every ancestor, including pre-existing parents, before writing.
  const visit = (dir: string) => {
    const parent = dirname(dir)
    if (parent !== dir) { if (!existsSync(parent)) visit(parent); else checkAncestors(parent) }
    if (!existsSync(dir)) mkdirSync(dir, { mode: 0o700 })
    if (lstatSync(dir).isSymbolicLink() || !lstatSync(dir).isDirectory()) fail('UNSAFE_DIRECTORY', 'Diretório privado redirecionado.')
  }
  visit(path)
  return realpathSync(path)
}
function checkAncestors(path: string) {
  if (lstatSync(path).isSymbolicLink()) fail('UNSAFE_DIRECTORY', 'Links simbólicos não são permitidos no diretório de sincronização.')
  const parent = dirname(path)
  if (parent !== path) checkAncestors(parent)
}
export function privateWrite(path: string, bytes: Buffer) {
  checkAncestors(dirname(path))
  if (existsSync(path) && lstatSync(path).isSymbolicLink()) fail('UNSAFE_DIRECTORY', 'Arquivo privado redirecionado.')
  atomicPrivateWrite(path, bytes)
}
export function migratePrivateFiles(userId: string) {
  const root = dirname(privateRoot(userId))
  for (const directory of readdirSync(root, { withFileTypes: true })) {
    if (directory.isSymbolicLink()) fail('UNSAFE_DIRECTORY', 'Diretório privado redirecionado durante a migração do cofre.')
    if (!directory.isDirectory() || !/^[a-f0-9]{64}$/.test(directory.name)) continue
    for (const file of readdirSync(join(root, directory.name), { withFileTypes: true })) {
      if (file.isSymbolicLink()) fail('UNSAFE_DIRECTORY', 'Arquivo privado redirecionado durante a migração do cofre.')
      if (!file.isFile() || !/^[a-f0-9]{64}(?:\.[a-f0-9]{24}\.tmp)?$/.test(file.name)) continue
      const path = join(root, directory.name, file.name)
      if (lstatSync(path).size > 26 * 1024 * 1024) fail('LIMIT_EXCEEDED', 'Arquivo intermediário excede o limite de migração.')
      const bytes = readFileSync(path)
      try { if (!isEncryptedBytes(bytes)) privateWrite(path, offlineVault.protect(bytes, 'github-sync-staging')) }
      finally { bytes.fill(0) }
    }
  }
}
export class Staging {
  readonly root: string
  constructor(userId: string, workspace: string) { this.root = privateRoot(userId, workspace) }
  write(key: string, bytes: Buffer) {
    const name = digest(key)
    privateWrite(join(this.root, name), offlineVault.protect(bytes, 'github-sync-staging'))
    return name
  }
  read(name: string) {
    if (!/^[a-f0-9]{64}$/.test(name)) return fail('INVALID_PATH', 'Arquivo intermediário inválido.')
    const path = join(this.root, name)
    const stat = lstatSync(path)
    if (stat.isSymbolicLink() || !stat.isFile()) return fail('INVALID_PATH', 'Arquivo intermediário redirecionado.')
    if (stat.size > 26 * 1024 * 1024) return fail('LIMIT_EXCEEDED', 'Arquivo intermediário excede o limite seguro.', 413)
    return offlineVault.reveal(readFileSync(path), 'github-sync-staging')
  }
  remove(name: string) { const path = join(this.root, name); if (/^[a-f0-9]{64}$/.test(name) && existsSync(path)) unlinkSync(path) }
}
