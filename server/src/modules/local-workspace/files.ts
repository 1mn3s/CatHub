import { createHash, randomUUID } from 'node:crypto'
import { createReadStream, createWriteStream } from 'node:fs'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import {
  appendFileSync,
  closeSync,
  copyFileSync,
  existsSync,
  fsyncSync,
  lstatSync,
  mkdirSync,
  openSync,
  readFileSync,
  readdirSync,
  realpathSync,
  renameSync,
  unlinkSync,
  writeFileSync
} from 'node:fs'
import { dirname, join, relative, resolve, sep } from 'node:path'
import lockfile from 'proper-lockfile'
import { offlineVault } from '../../persistence/vault-crypto.js'
import { AppError } from '../../http/errors.js'

export interface WorkspaceStore {
  transaction<T>(action: () => T | Promise<T>): Promise<T>
  read<T>(path: string, fallback: T): T
  text(path: string): string
  write(path: string, data: unknown): void
  writeText(path: string, text: string): void
  appendLine?(path: string, line: string): void
  binary(path: string, bytes: Uint8Array): void
  binaryStream(path: string, source: ReadableStream<Uint8Array>): Promise<number>
  adoptFile?(path: string, sourcePath: string): Promise<number>
  byteStream(path: string, range?: { start: number; end: number }): ReadableStream<Uint8Array>
  byteLength(path: string): number
  bytes(path: string): Buffer
  list(path: string): string[]
  remove?(path: string): boolean
}
export class FileWorkspace implements WorkspaceStore {
  readonly root: string
  private cacheEpoch = -1
  private textCacheBytes = 0
  private readonly textCache = new Map<string, { mtimeMs: number; size: number; text: string }>()
  private static readonly MAX_TEXT_CACHE_ENTRIES = 64
  private static readonly MAX_TEXT_CACHE_BYTES = 16 * 1024 * 1024

  private setTextCache(key: string, entry: { mtimeMs: number; size: number; text: string }) {
    const prev = this.textCache.get(key)
    if (prev) {
      this.textCacheBytes -= prev.text.length * 2
      this.textCache.delete(key)
    }
    const weight = entry.text.length * 2
    if (weight > FileWorkspace.MAX_TEXT_CACHE_BYTES) return
    this.textCache.set(key, entry)
    this.textCacheBytes += weight
    while (
      this.textCache.size > FileWorkspace.MAX_TEXT_CACHE_ENTRIES ||
      this.textCacheBytes > FileWorkspace.MAX_TEXT_CACHE_BYTES
    ) {
      const oldest = this.textCache.keys().next().value
      if (!oldest) break
      const dropped = this.textCache.get(oldest)
      if (dropped) this.textCacheBytes -= dropped.text.length * 2
      this.textCache.delete(oldest)
    }
  }

  private deleteTextCache(key: string) {
    const prev = this.textCache.get(key)
    if (prev) {
      this.textCacheBytes -= prev.text.length * 2
      this.textCache.delete(key)
    }
  }
  constructor(
    base: string,
    userId: string,
    private beforeRename?: () => void
  ) {
    mkdirSync(base, { recursive: true })
    const baseRoot = realpathSync(base)
    let directory = baseRoot
    for (const segment of ['.cathub', 'users', createHash('sha256').update(userId).digest('hex')]) {
      directory = join(directory, segment)
      if (!existsSync(directory)) {
        try {
          mkdirSync(directory)
        } catch (error) {
          if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error
        }
      }
      const st = lstatSync(directory)
      if (st.isSymbolicLink() || !st.isDirectory())
        throw new AppError('Diretório de workspace inseguro', 409)
    }
    this.root = directory
  }
  private path(path: string, create = false) {
    const segments = path.split('/')
    if (
      !segments.length ||
      segments.some((part) => !/^[a-zA-Z0-9._-]+$/.test(part) || part === '.' || part === '..')
    )
      throw new AppError('Caminho inválido', 400)
    const target = resolve(this.root, ...segments)
    if (relative(this.root, target).startsWith('..') || !target.startsWith(this.root + sep))
      throw new AppError('Caminho fora do workspace', 400)
    let cursor = this.root
    if (lstatSync(cursor).isSymbolicLink() || realpathSync(cursor) !== cursor)
      throw new AppError('Workspace redirecionado', 409)
    for (let i = 0; i < segments.length; i++) {
      cursor = join(cursor, segments[i])
      if (!existsSync(cursor)) {
        if (create && i < segments.length - 1) mkdirSync(cursor)
      } else if (lstatSync(cursor).isSymbolicLink()) {
        throw new AppError('Links simbólicos não são permitidos', 409)
      }
    }
    return target
  }
  async transaction<T>(action: () => T | Promise<T>): Promise<T> {
    this.path('transaction')
    this.path('transaction.lock')
    let compromised: Error | null = null
    let release: () => Promise<void>
    try {
      release = await lockfile.lock(join(this.root, 'transaction'), {
        realpath: false,
        stale: 10000,
        update: 2000,
        retries: { retries: 25, minTimeout: 10, maxTimeout: 80 },
        onCompromised: (error) => {
          compromised = error
        }
      })
    } catch {
      throw new AppError('Workspace ocupado. Tente novamente.', 409)
    }
    try {
      const result = await action()
      if (compromised) throw new AppError('Bloqueio de escrita comprometido', 409)
      return result
    } finally {
      await release()
    }
  }
  text(path: string) {
    offlineVault.assertUnlocked()
    if (this.cacheEpoch !== offlineVault.epoch) { this.textCache.clear(); this.textCacheBytes = 0; this.cacheEpoch = offlineVault.epoch }
    const target = this.path(path)
    if (!existsSync(target)) {
      this.deleteTextCache(target)
      return ''
    }
    const st = lstatSync(target)
    const cached = this.textCache.get(target)
    if (cached && cached.mtimeMs === st.mtimeMs && cached.size === st.size) {
      this.textCache.delete(target)
      this.textCache.set(target, cached)
      return cached.text
    }
    const value = offlineVault.reveal(readFileSync(target), 'workspace', path.startsWith('assets/')).toString('utf8')
    this.setTextCache(target, { mtimeMs: st.mtimeMs, size: st.size, text: value })
    return value
  }
  read<T>(path: string, fallback: T): T {
    const text = this.text(path)
    if (!text) return fallback
    try {
      return JSON.parse(text) as T
    } catch {
      throw new AppError(
        `Arquivo local inválido: ${path}. Preserve o arquivo e restaure o backup .bak.`,
        409
      )
    }
  }
  write(path: string, data: unknown) {
    this.writeText(path, JSON.stringify(data, null, 2) + '\n')
  }
  writeText(path: string, text: string) {
    this.binary(path, offlineVault.protect(Buffer.from(text, 'utf8'), 'workspace'))
  }
  appendLine(path: string, line: string) {
    const target = this.path(path, true)
    if (!existsSync(target)) {
      this.writeText(path, line + '\n')
      return
    }
    const existing = this.text(path)
    if (existing && !existing.endsWith('\n'))
      throw new AppError(
        'Histórico incompleto. Restaure o backup antes de registrar mais sessões.',
        409
      )
    const chunk = line + '\n'
    if (offlineVault.enabled) { this.writeText(path, existing + chunk); return }
    appendFileSync(target, chunk, 'utf8')
    const st = lstatSync(target)
    this.setTextCache(target, { mtimeMs: st.mtimeMs, size: st.size, text: existing + chunk })
  }
  binary(path: string, bytes: Uint8Array) {
    const target = this.path(path, true),
      temporary = `${target}.${randomUUID()}.tmp`
    const handle = openSync(temporary, 'wx', 0o600)
    try {
      writeFileSync(handle, bytes)
      fsyncSync(handle)
    } finally {
      closeSync(handle)
    }
    try {
      if (existsSync(target)) {
        this.path(path + '.bak')
        copyFileSync(target, target + '.bak')
      }
      this.beforeRename?.()
      renameSync(temporary, target)
      this.deleteTextCache(target)
      // Directory fsync is available on Unix; Windows rejects directory handles.
      if (process.platform !== 'win32') {
        const directory = openSync(dirname(target), 'r')
        try {
          fsyncSync(directory)
        } finally {
          closeSync(directory)
        }
      }
    } catch (error) {
      if (existsSync(temporary)) unlinkSync(temporary)
      throw error
    }
  }
  async binaryStream(path: string, source: ReadableStream<Uint8Array>) {
    const target = this.path(path, true)
    const temporary = `${target}.${randomUUID()}.tmp`
    const input = Readable.fromWeb(source as import('node:stream/web').ReadableStream<Uint8Array>)
    const output = createWriteStream(temporary, { flags: 'wx', mode: 0o600 })
    const closed = new Promise<void>(resolve => output.once('close', resolve))
    let size = 0
    try {
      await pipeline(
        input,
        async function* (chunks) {
          for await (const chunk of chunks) {
            size += chunk.length
            yield chunk
          }
        },
        output
      )
      await closed
      const handle = openSync(temporary, 'r+')
      try { fsyncSync(handle) } finally { closeSync(handle) }
      this.path(path)
      this.beforeRename?.()
      renameSync(temporary, target)
      this.deleteTextCache(target)
      if (process.platform !== 'win32') {
        const directory = openSync(dirname(target), 'r')
        try { fsyncSync(directory) } finally { closeSync(directory) }
      }
      return size
    } finally {
      // pipeline can reject before fs.open completes. Wait for the writer's
      // close event so it cannot create an orphan after our cleanup check.
      output.destroy()
      await closed
      if (existsSync(temporary)) unlinkSync(temporary)
    }
  }
  async adoptFile(path: string, sourcePath: string): Promise<number> {
    const target = this.path(path, true)
    const size = lstatSync(sourcePath).size
    try {
      const handle = openSync(sourcePath, 'r+')
      try { fsyncSync(handle) } finally { closeSync(handle) }
    } catch { /* ignore fsync failure on read-only source */ }
    try {
      this.beforeRename?.()
      renameSync(sourcePath, target)
      this.textCache.delete(target)
      if (process.platform !== 'win32') {
        const directory = openSync(dirname(target), 'r')
        try { fsyncSync(directory) } finally { closeSync(directory) }
      }
      return size
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== 'EXDEV') throw err
      const webStream = Readable.toWeb(createReadStream(sourcePath)) as ReadableStream<Uint8Array>
      return this.binaryStream(path, webStream)
    }
  }
  byteStream(path: string, range?: { start: number; end: number }) {
    return Readable.toWeb(createReadStream(this.path(path), range)) as ReadableStream<Uint8Array>
  }
  byteLength(path: string) {
    return lstatSync(this.path(path)).size
  }
  bytes(path: string) {
    return readFileSync(this.path(path))
  }
  list(path: string) {
    const target = this.path(path)
    return existsSync(target) ? readdirSync(target).sort() : []
  }
  remove(path: string) {
    const target = this.path(path)
    let removed = false
    if (existsSync(target)) {
      unlinkSync(target)
      this.deleteTextCache(target)
      removed = true
    }
    const backup = this.path(path + '.bak')
    if (existsSync(backup)) unlinkSync(backup)
    return removed
  }
}
