import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'
import { gzipSync } from 'node:zlib'

const root = resolve(import.meta.dirname, '..')
const outDir = resolve(root, 'src-tauri/bundle')
mkdirSync(outDir, { recursive: true })

const files = []

function addFile(archivePath, diskPath) {
  const normalized = archivePath.replace(/\\/g, '/')
  if (normalized.startsWith('/') || normalized.includes('..')) {
    throw new Error(`Invalid archive path: ${normalized}`)
  }
  if (
    /^(?:server\/)?(?:data(?:-backup-[^/]*)?|uploads|backups)(\/|$)|(^|\/)(?:\.env(?:\.[^/]*)?|ai-cloud-keys\.json)(\/|$)|\.(?:sqlite(?:-wal|-shm)?|db)$/i.test(
      normalized
    )
  ) {
    throw new Error(`Personal data must never be bundled: ${normalized}`)
  }
  files.push({ path: normalized, data: readFileSync(diskPath) })
}

function addBuffer(archivePath, buffer) {
  files.push({ path: archivePath.replace(/\\/g, '/'), data: buffer })
}

function addDir(archivePrefix, diskDir, filter = () => true) {
  const walk = (dir) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = join(dir, entry.name)
      const rel = relative(diskDir, full).replace(/\\/g, '/')
      if (!filter(rel, entry.isDirectory())) continue
      if (entry.isDirectory()) walk(full)
      else if (entry.isFile()) addFile(`${archivePrefix}/${rel}`, full)
    }
  }
  walk(diskDir)
}

// 1. Embedded Node.js runtime matching the compiled better_sqlite3.node ABI
if (!existsSync(process.execPath)) throw new Error('Node binary not found')
const nodeBinName = process.platform === 'win32' ? 'node.exe' : 'node'
addFile(nodeBinName, process.execPath)

// 2. Server ESM marker + compiled backend
const serverDist = resolve(root, 'server/dist')
if (!existsSync(join(serverDist, 'index.js'))) {
  throw new Error('server/dist/index.js missing. Run npm run build first.')
}
addBuffer(
  'server/package.json',
  Buffer.from(
    JSON.stringify({ name: '@lm-study-hub/server', type: 'module', private: true }) + '\n'
  )
)
addDir(
  'server/dist',
  serverDist,
  (rel) =>
    !rel.endsWith('.map') &&
    !rel.endsWith('.test.js') &&
    (!rel.endsWith('.js') || existsSync(join(root, 'server/src', rel.replace(/\.js$/, '.ts'))))
)

// 3. Compiled React frontend
const webDist = resolve(root, 'web/dist')
if (!existsSync(join(webDist, 'index.html'))) {
  throw new Error('web/dist/index.html missing. Run npm run build first.')
}
addDir('web/dist', webDist, (rel) => !rel.endsWith('.map'))

// 4. Minimal production runtime dependencies for the server
const runtimePackages = [
  'hono',
  '@hono/node-server',
  'dotenv',
  'fflate',
  'proper-lockfile',
  'retry',
  'graceful-fs',
  'signal-exit',
  'bindings',
  'file-uri-to-path'
]

// Keep new backend dependencies from shipping successfully in development but
// disappearing from the standalone application.
const serverDependencies =
  JSON.parse(readFileSync(join(root, 'server/package.json'), 'utf8')).dependencies || {}
for (const pkg of Object.keys(serverDependencies)) {
  if (pkg !== 'better-sqlite3' && !runtimePackages.includes(pkg)) {
    throw new Error(`Server dependency missing from the desktop runtime package list: ${pkg}`)
  }
}

for (const pkg of runtimePackages) {
  const pkgDir = resolve(root, 'node_modules', pkg)
  if (!existsSync(pkgDir)) throw new Error(`Missing runtime dependency: ${pkg}`)
  addDir(`node_modules/${pkg}`, pkgDir, (rel, isDir) => {
    const lower = rel.toLowerCase()
    if (
      isDir &&
      ['test', 'tests', '__tests__', 'example', 'examples', 'docs'].includes(lower.split('/').pop())
    )
      return false
    if (!isDir && (lower.endsWith('.map') || lower.endsWith('.d.ts') || lower.endsWith('.md')))
      return false
    return true
  })
}

// 5. better-sqlite3 runtime only (JS wrapper + native compiled addon, excluding C++ sources)
const sqliteDir = resolve(root, 'node_modules/better-sqlite3')
const sqliteAddon = join(sqliteDir, 'build/Release/better_sqlite3.node')
if (!existsSync(sqliteAddon)) {
  throw new Error('Missing compiled better_sqlite3.node native addon')
}
addFile('node_modules/better-sqlite3/package.json', join(sqliteDir, 'package.json'))
addDir('node_modules/better-sqlite3/lib', join(sqliteDir, 'lib'))
addFile('node_modules/better-sqlite3/build/Release/better_sqlite3.node', sqliteAddon)

// Pack into simple deterministic binary format:
// Magic: "CATHUB1\0" (8 bytes)
// Repeated entries: [u32 pathLen][utf8 path][u64 dataLen][raw bytes]
// EOF marker: u32(0)
const chunks = [Buffer.from('CATHUB1\0', 'ascii')]
let rawBytes = 0
for (const file of files) {
  const pathBuf = Buffer.from(file.path, 'utf8')
  const header = Buffer.alloc(4)
  header.writeUInt32LE(pathBuf.length, 0)
  const sizeBuf = Buffer.alloc(8)
  sizeBuf.writeBigUInt64LE(BigInt(file.data.length), 0)
  chunks.push(header, pathBuf, sizeBuf, file.data)
  rawBytes += file.data.length
}
chunks.push(Buffer.alloc(4)) // EOF marker (pathLen = 0)

const rawArchive = Buffer.concat(chunks)
const compressed = gzipSync(rawArchive, { level: 6 })
const hash = createHash('sha256').update(compressed).digest('hex').slice(0, 16)

writeFileSync(join(outDir, 'runtime.bin.gz'), compressed)
writeFileSync(join(outDir, 'runtime.sha256'), hash)

const gzMb = (statSync(join(outDir, 'runtime.bin.gz')).size / 1024 / 1024).toFixed(2)
const rawMb = (rawBytes / 1024 / 1024).toFixed(2)
console.log(
  `Bundled ${files.length} files (${rawMb} MB raw -> ${gzMb} MB gzipped, hash ${hash}) into src-tauri/bundle/runtime.bin.gz`
)
