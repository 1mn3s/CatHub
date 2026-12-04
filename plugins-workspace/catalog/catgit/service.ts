import git from 'isomorphic-git'

type Entry = { type: 'file'; content: Uint8Array; mtimeMs: number } | { type: 'dir'; mtimeMs: number }

function normalizePath(p: string): string {
  const parts = p.replace(/\\/g, '/').split('/').filter((s) => s && s !== '.')
  const stack: string[] = []
  for (const part of parts) {
    if (part === '..') stack.pop()
    else stack.push(part)
  }
  return '/' + stack.join('/')
}

function parentDir(p: string): string {
  const norm = normalizePath(p)
  const idx = norm.lastIndexOf('/')
  return idx <= 0 ? '/' : norm.slice(0, idx)
}

function makeErr(code: string, path: string): Error & { code: string } {
  const err = new Error(`${code}: ${path}`) as Error & { code: string }
  err.code = code
  return err
}

export function createMemoryFs() {
  const store = new Map<string, Entry>([['/', { type: 'dir', mtimeMs: Date.now() }]])

  const ensureParent = (p: string) => {
    const dir = parentDir(p)
    if (!store.has(dir)) {
      ensureParent(dir)
      store.set(dir, { type: 'dir', mtimeMs: Date.now() })
    }
  }

  const statLike = (entry: Entry) => ({
    isFile: () => entry.type === 'file',
    isDirectory: () => entry.type === 'dir',
    isSymbolicLink: () => false,
    size: entry.type === 'file' ? entry.content.byteLength : 0,
    mtimeMs: entry.mtimeMs,
    ctimeMs: entry.mtimeMs,
    mode: entry.type === 'dir' ? 0o40755 : 0o100644,
    uid: 1000,
    gid: 1000,
    ino: 1,
    dev: 1
  })

  const promises = {
    async readFile(path: string, opts?: { encoding?: string } | string) {
      const norm = normalizePath(path)
      const entry = store.get(norm)
      if (!entry || entry.type !== 'file') throw makeErr('ENOENT', norm)
      const enc = typeof opts === 'string' ? opts : opts?.encoding
      if (enc === 'utf8') return new TextDecoder().decode(entry.content)
      return new Uint8Array(entry.content)
    },
    async writeFile(path: string, data: string | Uint8Array) {
      const norm = normalizePath(path)
      ensureParent(norm)
      const bytes = typeof data === 'string' ? new TextEncoder().encode(data) : new Uint8Array(data)
      store.set(norm, { type: 'file', content: bytes, mtimeMs: Date.now() })
    },
    async unlink(path: string) {
      const norm = normalizePath(path)
      if (!store.has(norm)) throw makeErr('ENOENT', norm)
      store.delete(norm)
    },
    async readdir(path: string) {
      const norm = normalizePath(path)
      const entry = store.get(norm)
      if (!entry || entry.type !== 'dir') throw makeErr('ENOENT', norm)
      const prefix = norm === '/' ? '/' : norm + '/'
      const children = new Set<string>()
      for (const key of store.keys()) {
        if (key === norm || !key.startsWith(prefix)) continue
        const rest = key.slice(prefix.length)
        const first = rest.split('/')[0]
        if (first) children.add(first)
      }
      return Array.from(children).sort()
    },
    async mkdir(path: string) {
      const norm = normalizePath(path)
      if (store.has(norm)) throw makeErr('EEXIST', norm)
      ensureParent(norm)
      store.set(norm, { type: 'dir', mtimeMs: Date.now() })
    },
    async rmdir(path: string) {
      const norm = normalizePath(path)
      store.delete(norm)
    },
    async stat(path: string) {
      const norm = normalizePath(path)
      const entry = store.get(norm)
      if (!entry) throw makeErr('ENOENT', norm)
      return statLike(entry)
    },
    async lstat(path: string) {
      return promises.stat(path)
    },
    async readlink(path: string) {
      throw makeErr('ENOENT', path)
    },
    async symlink() {
      throw makeErr('ENOSYS', 'symlink')
    }
  }

  return { promises, store }
}

export async function initSandboxRepo(authorName: string, authorEmail: string) {
  const fs = createMemoryFs()
  const dir = '/repo'
  await git.init({ fs, dir, defaultBranch: 'main' })
  await fs.promises.writeFile(`${dir}/README.md`, '# Repositório CatGit\n\nInicializado 100% offline via isomorphic-git.\n')
  await git.add({ fs, dir, filepath: 'README.md' })
  await git.commit({
    fs,
    dir,
    message: 'chore: initial commit',
    author: { name: authorName, email: authorEmail }
  })
  return { fs, dir }
}
