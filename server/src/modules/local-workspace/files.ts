import { createHash, randomUUID } from 'node:crypto'
import {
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
import { AppError } from '../../http/errors.js'

export interface WorkspaceStore {
  transaction<T>(action: () => T | Promise<T>): Promise<T>
  read<T>(path: string, fallback: T): T
  text(path: string): string
  write(path: string, data: unknown): void
  writeText(path: string, text: string): void
  binary(path: string, bytes: Uint8Array): void
  bytes(path: string): Buffer
  list(path: string): string[]
}
export class FileWorkspace implements WorkspaceStore {
  readonly root: string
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
      if (lstatSync(directory).isSymbolicLink() || !lstatSync(directory).isDirectory())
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
      if (!existsSync(cursor) && create && i < segments.length - 1) mkdirSync(cursor)
      if (existsSync(cursor) && lstatSync(cursor).isSymbolicLink())
        throw new AppError('Links simbólicos não são permitidos', 409)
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
    const target = this.path(path)
    return existsSync(target) ? readFileSync(target, 'utf8') : ''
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
    this.binary(path, Buffer.from(text, 'utf8'))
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
  bytes(path: string) {
    return readFileSync(this.path(path))
  }
  list(path: string) {
    const target = this.path(path)
    return existsSync(target) ? readdirSync(target).sort() : []
  }
}
