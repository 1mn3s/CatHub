import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { basename, dirname, extname, join } from 'node:path'
import { DATA_DIR, PROJECT_DIR } from '../../config.js'
import { AppError } from '../../http/errors.js'
import { db } from '../../persistence/connection.js'
import { isPrivateOrMetadataHost, safeResolveInside, sanitizeFileName } from '../resources/security.js'
import { CORE_PLUGINS, STUDIES_PLUGIN, validatePluginManifest } from './registry.js'
import type { PluginManifest } from './types.js'
import { APP_VERSION } from '../../version.js'
import { compareSemver } from '../updates/semver.js'
import { SCIENCE_LEGACY_SUITES } from './suites.js'

export const DEFAULT_PLUGIN_CATALOG_URL = 'https://github.com/1mn3s/CatHub/releases/latest/download/plugin-catalog.json'
const remoteCatalogs = new Map<string, LocalDistCatalogEntry[]>()
export function readRemoteDistCatalog(userId: string) { return remoteCatalogs.get(userId) || [] }

function pluginDownloadUrl(raw: string): URL {
  let url: URL
  try { url = new URL(raw) } catch { throw new AppError('URL de plugin inválida', 400) }
  const host = url.hostname.toLowerCase().replace(/^\[|\]$/g, '')
  if (url.protocol !== 'https:' || url.username || url.password || isPrivateOrMetadataHost(host) || /^(?:localhost|127\.|10\.|192\.168\.|172\.(?:1[6-9]|2\d|3[01])\.|::1$|f[cd][\da-f]{2}:|fe80:)/i.test(host) || host.endsWith('.local')) throw new AppError('URL de plugin deve usar HTTPS e um endereço público', 403)
  return url
}

async function fetchPluginText(raw: string, maxBytes: number, fetchFn: typeof fetch): Promise<string> {
  let url = pluginDownloadUrl(raw)
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 60000)
  try {
    for (let redirects = 0; redirects <= 4; redirects++) {
      const response = await fetchFn(url.toString(), { redirect: 'manual', signal: controller.signal })
      if ([301, 302, 303, 307, 308].includes(response.status)) {
        const location = response.headers.get('location')
        await response.body?.cancel()
        if (!location) throw new AppError('Redirecionamento de plugin sem destino', 502)
        url = pluginDownloadUrl(new URL(location, url).toString())
        continue
      }
      if (!response.ok) throw new AppError(`Download de plugin indisponível (HTTP ${response.status})`, 502)
      if (Number(response.headers.get('content-length')) > maxBytes) { await response.body?.cancel(); throw new AppError('Download acima do limite permitido', 400) }
      const reader = response.body?.getReader()
      if (!reader) throw new AppError('Download vazio', 502)
      const chunks: Uint8Array[] = []
      let size = 0
      try {
        while (true) {
          const { value, done } = await reader.read()
          if (done) break
          size += value.length
          if (size > maxBytes) { await reader.cancel(); throw new AppError('Download acima do limite permitido', 400) }
          chunks.push(value)
        }
      } finally { reader.releaseLock() }
      return Buffer.concat(chunks).toString('utf8')
    }
    throw new AppError('Excesso de redirecionamentos no download', 502)
  } finally { clearTimeout(timer) }
}

export async function refreshRemotePluginCatalog(userId: string, fetchFn: typeof fetch = fetch) {
  const { catalogUrl } = getPluginCatalogSettings(userId)
  const text = await fetchPluginText(catalogUrl || DEFAULT_PLUGIN_CATALOG_URL, 2 * 1024 * 1024, fetchFn)
  let parsed: { packages?: LocalDistCatalogEntry[] }
  try { parsed = JSON.parse(text) } catch { throw new AppError('Catálogo de plugins não contém JSON válido', 400) }
  if (!Array.isArray(parsed?.packages) || parsed.packages.length > 500) throw new AppError('Catálogo de plugins inválido', 400)
  const ids = new Set<string>()
  for (const entry of parsed.packages) {
    if (!entry || !validatePluginManifest(entry.manifest).valid || entry.id !== entry.manifest.id || entry.version !== entry.manifest.version || ids.has(entry.id) || !/^[\da-f]{64}$/i.test(entry.sha256)) throw new AppError('Pacote inválido ou duplicado no catálogo', 400)
    ids.add(entry.id)
  }
  remoteCatalogs.set(userId, parsed.packages)
  return parsed.packages
}

const CORE_IDS = new Set(CORE_PLUGINS.map((p) => p.id))
const MAX_PACKAGE_BYTES = 15 * 1024 * 1024
const MAX_FILES_IN_PACKAGE = 60

export type InstalledPluginRow = {
  user_id: string
  plugin_id: string
  version: string
  manifest_json: string
  sha256: string
  source_kind: string
  source_url: string | null
  install_dir: string
  entry_file: string
  size_bytes: number
  installed_at: string
  updated_at: string
}

export type PluginPackageEnvelope = {
  format: 'cathub-plugin-package'
  schemaVersion: 1
  builtAt?: string
  sha256: string
  manifest: PluginManifest & { entry?: string }
  files: Record<string, string>
}

export type LocalDistCatalogEntry = {
  id: string
  name: string
  version: string
  fileName: string
  sizeBytes: number
  sha256: string
  manifest: PluginManifest
}

function installedPluginsRoot(userId: string): string {
  const dir = safeResolveInside(join(DATA_DIR, 'installed-plugins'), sanitizeFileName(userId))
  mkdirSync(dir, { recursive: true })
  return dir
}

export function getLocalWorkspaceDistDir(): string {
  return join(PROJECT_DIR, 'plugins-workspace', 'dist-packages')
}

export function readLocalDistCatalog(): LocalDistCatalogEntry[] {
  const catalogPath = join(getLocalWorkspaceDistDir(), 'catalog.json')
  if (!existsSync(catalogPath)) return []
  try {
    const parsed = JSON.parse(readFileSync(catalogPath, 'utf8')) as {
      packages?: LocalDistCatalogEntry[]
    }
    return Array.isArray(parsed.packages) ? parsed.packages : []
  } catch {
    return []
  }
}

export function getPluginCatalogSettings(userId: string): { catalogUrl: string | null } {
  const row = db
    .prepare('SELECT catalog_url FROM plugin_catalog_settings WHERE user_id = ?')
    .get(userId) as { catalog_url: string | null } | undefined
  return { catalogUrl: row?.catalog_url ?? DEFAULT_PLUGIN_CATALOG_URL }
}

export function updatePluginCatalogSettings(userId: string, rawBody: unknown): { catalogUrl: string | null } {
  const body = rawBody && typeof rawBody === 'object' ? (rawBody as Record<string, unknown>) : {}
  let nextUrl: string | null = null
  if (typeof body.catalogUrl === 'string' && body.catalogUrl.trim()) {
    const parsed = pluginDownloadUrl(body.catalogUrl.trim())
    nextUrl = parsed.toString()
  }
  const now = new Date().toISOString()
  db.prepare(
    `INSERT INTO plugin_catalog_settings (user_id, catalog_url, updated_at)
     VALUES (?, ?, ?)
     ON CONFLICT(user_id) DO UPDATE SET catalog_url = excluded.catalog_url, updated_at = excluded.updated_at`
  ).run(userId, nextUrl, now)
  remoteCatalogs.delete(userId)
  return { catalogUrl: nextUrl || DEFAULT_PLUGIN_CATALOG_URL }
}

function validateRelativeAssetPath(rel: string): string {
  const cleaned = rel.replace(/\\/g, '/')
  if (!cleaned || cleaned.startsWith('/') || cleaned.includes('..') || cleaned.includes('\0') || /^[a-zA-Z]:/.test(cleaned)) {
    throw new AppError(`Caminho de arquivo inseguro no pacote: ${rel}`, 400)
  }
  return cleaned
}

export function parseAndValidatePluginPackage(rawText: string): {
  manifest: PluginManifest
  entryFile: string
  files: Record<string, string>
  sha256: string
  sizeBytes: number
} {
  const sizeBytes = Buffer.byteLength(rawText, 'utf8')
  if (sizeBytes === 0 || sizeBytes > MAX_PACKAGE_BYTES) {
    throw new AppError('Pacote de plugin vazio ou acima do limite de 15 MB', 400)
  }
  let parsed: PluginPackageEnvelope
  try {
    parsed = JSON.parse(rawText) as PluginPackageEnvelope
  } catch {
    throw new AppError('Arquivo de pacote inválido (JSON malformado)', 400)
  }

  if (!parsed || typeof parsed !== 'object' || parsed.format !== 'cathub-plugin-package' || parsed.schemaVersion !== 1) {
    throw new AppError('Formato de pacote não reconhecido (esperado cathub-plugin-package v1)', 400)
  }
  if (!parsed.manifest || typeof parsed.manifest !== 'object') {
    throw new AppError('Manifesto ausente no pacote', 400)
  }
  if (!parsed.files || typeof parsed.files !== 'object' || Array.isArray(parsed.files)) {
    throw new AppError('Arquivos ausentes no pacote', 400)
  }

  const check = validatePluginManifest(parsed.manifest)
  if (!check.valid) {
    throw new AppError(`Manifesto inválido: ${check.errors.join('; ')}`, 400)
  }
  if (CORE_IDS.has(parsed.manifest.id)) {
    throw new AppError(`Não é permitido sobrescrever o plugin núcleo "${parsed.manifest.id}"`, 400)
  }
  if (compareSemver(APP_VERSION, parsed.manifest.distribution.minCoreVersion) < 0) throw new AppError(`Este plugin requer CatHub ${parsed.manifest.distribution.minCoreVersion} ou superior`, 400)

  const fileKeys = Object.keys(parsed.files)
  if (fileKeys.length === 0 || fileKeys.length > MAX_FILES_IN_PACKAGE) {
    throw new AppError(`Pacote deve conter entre 1 e ${MAX_FILES_IN_PACKAGE} arquivos`, 400)
  }

  const canonicalFiles: Record<string, string> = {}
  for (const key of fileKeys.sort()) {
    const safeRel = validateRelativeAssetPath(key)
    const content = parsed.files[key]
    if (typeof content !== 'string') {
      throw new AppError(`Conteúdo inválido no arquivo ${key}`, 400)
    }
    canonicalFiles[safeRel] = content
  }

  // Recompute SHA-256 over the original manifest (without injected sha256) + canonical files
  const manifestForHash = {
    ...parsed.manifest,
    distribution: {
      ...parsed.manifest.distribution,
      sha256: null
    }
  }
  const computedSha = createHash('sha256')
    .update(JSON.stringify({ manifest: manifestForHash, files: canonicalFiles }), 'utf8')
    .digest('hex')

  // Also check against raw manifest in case builder hashed before/after setting distribution.sha256
  const altComputedSha = createHash('sha256')
    .update(JSON.stringify({ manifest: parsed.manifest, files: canonicalFiles }), 'utf8')
    .digest('hex')

  if (
    typeof parsed.sha256 !== 'string' ||
    (parsed.sha256.toLowerCase() !== computedSha && parsed.sha256.toLowerCase() !== altComputedSha)
  ) {
    throw new AppError('Verificação de integridade SHA-256 falhou: pacote adulterado ou corrompido', 400)
  }

  const entryFile = validateRelativeAssetPath(parsed.manifest.entry || 'index.html')
  if (!canonicalFiles[entryFile]) {
    throw new AppError(`Arquivo de entrada "${entryFile}" não encontrado no pacote`, 400)
  }

  const cleanManifest: PluginManifest = {
    ...parsed.manifest,
    route: `#/plugins/${parsed.manifest.id}`,
    distribution: {
      ...parsed.manifest.distribution,
      sha256: parsed.sha256.toLowerCase()
    }
  }

  return {
    manifest: cleanManifest,
    entryFile,
    files: canonicalFiles,
    sha256: parsed.sha256.toLowerCase(),
    sizeBytes
  }
}

export function installPluginFromPackageText(
  userId: string,
  rawPackageText: string,
  opts: { sourceKind: 'download' | 'import' | 'workspace'; sourceUrl?: string | null }
) {
  const pkg = parseAndValidatePluginPackage(rawPackageText)
  const root = installedPluginsRoot(userId)
  const destDir = safeResolveInside(root, sanitizeFileName(pkg.manifest.id))
  const stageDir = mkdtempSync(join(root, '.install-'))
  const backupDir = safeResolveInside(root, `${basename(stageDir)}.previous`)
  let swapped = false
  try {
  for (const [relPath, content] of Object.entries(pkg.files)) {
    const absFile = safeResolveInside(stageDir, relPath)
    mkdirSync(dirname(absFile), { recursive: true })
    writeFileSync(absFile, content, 'utf8')
  }
  writeFileSync(safeResolveInside(stageDir, 'manifest.json'), JSON.stringify(pkg.manifest, null, 2), 'utf8')
  if (existsSync(destDir)) renameSync(destDir, backupDir)
  renameSync(stageDir, destDir)
  swapped = true

  const now = new Date().toISOString()
  db.transaction(() => {
  db.prepare(
    `INSERT INTO installed_plugins (
      user_id, plugin_id, version, manifest_json, sha256, source_kind, source_url,
      install_dir, entry_file, size_bytes, installed_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(user_id, plugin_id) DO UPDATE SET
      version = excluded.version,
      manifest_json = excluded.manifest_json,
      sha256 = excluded.sha256,
      source_kind = excluded.source_kind,
      source_url = excluded.source_url,
      install_dir = excluded.install_dir,
      entry_file = excluded.entry_file,
      size_bytes = excluded.size_bytes,
      updated_at = excluded.updated_at`
  ).run(
    userId,
    pkg.manifest.id,
    pkg.manifest.version,
    JSON.stringify(pkg.manifest),
    pkg.sha256,
    opts.sourceKind,
    opts.sourceUrl ?? null,
    destDir,
    pkg.entryFile,
    pkg.sizeBytes,
    now,
    now
  )

  db.prepare(
    `INSERT INTO plugin_states (user_id, plugin_id, enabled, config_json, updated_at)
     VALUES (?, ?, 1, '{}', ?)
     ON CONFLICT(user_id, plugin_id) DO UPDATE SET updated_at = excluded.updated_at`
  ).run(userId, pkg.manifest.id, now)
  if (pkg.manifest.id === 'catstem' && pkg.manifest.modules?.some(module => module.id === 'catphysics')) {
    const current = db.prepare('SELECT config_json FROM plugin_states WHERE user_id = ? AND plugin_id = ?').get(userId, 'catstem') as { config_json: string }
    const inherited: Record<string, unknown> = {}
    for (const [legacyId, moduleIds] of Object.entries(SCIENCE_LEGACY_SUITES)) {
      const legacy = db.prepare('SELECT config_json FROM plugin_states WHERE user_id = ? AND plugin_id = ?').get(userId, legacyId) as { config_json: string } | undefined
      if (!legacy) continue
      try {
        for (const [key, value] of Object.entries(JSON.parse(legacy.config_json))) {
          if (moduleIds.some(id => key.startsWith(`${id}.`))) inherited[key] = value
        }
      } catch { /* Ignore malformed legacy settings, keeping their original row. */ }
    }
    const config = { ...inherited, ...JSON.parse(current.config_json) }
    db.prepare('UPDATE plugin_states SET config_json = ? WHERE user_id = ? AND plugin_id = ?').run(JSON.stringify(config), userId, 'catstem')
  }
  })()
  } catch (error) {
    if (swapped && existsSync(destDir)) rmSync(destDir, { recursive: true, force: true })
    if (existsSync(backupDir)) renameSync(backupDir, destDir)
    throw error
  } finally {
    if (existsSync(stageDir)) rmSync(stageDir, { recursive: true, force: true })
  }
  if (existsSync(backupDir)) rmSync(backupDir, { recursive: true, force: true })

  return {
    id: pkg.manifest.id,
    version: pkg.manifest.version,
    sha256: pkg.sha256,
    sizeBytes: pkg.sizeBytes,
    entryUrl: `/api/plugins/installed/${encodeURIComponent(pkg.manifest.id)}/files/${pkg.entryFile}`,
    manifest: pkg.manifest
  }
}

export async function downloadAndInstallPlugin(
  userId: string,
  pluginId: string,
  opts?: { overrideUrl?: string; fetchFn?: typeof fetch }
) {
  const safeId = sanitizeFileName(pluginId.trim().toLowerCase())
  if (safeId !== pluginId || !/^[a-z][a-z0-9-]{1,48}$/.test(safeId)) throw new AppError('ID de plugin inválido', 400)
  if (CORE_IDS.has(safeId)) {
    throw new AppError('Plugins núcleo já vêm instalados no CatHub Core', 400)
  }

  // Official optional native module: install its package inventory locally, offline.
  if (safeId === 'studies' && !opts?.overrideUrl) {
    const manifest = { ...STUDIES_PLUGIN, entry: 'index.html' }
    const files = { 'index.html': '<!doctype html><html lang="pt-BR"><meta charset="utf-8"><title>Estudos</title><p>Abra Estudos pelo menu do CatHub.</p></html>' }
    const sha256 = createHash('sha256').update(JSON.stringify({ manifest, files }), 'utf8').digest('hex')
    return installPluginFromPackageText(userId, JSON.stringify({ format: 'cathub-plugin-package', schemaVersion: 1, manifest, files, sha256 }), { sourceKind: 'workspace', sourceUrl: 'builtin://studies' })
  }

  // 1. Check direct overrideUrl or configured remote catalogUrl
  const fetchImpl = opts?.fetchFn ?? fetch
  const install = (text: string, sourceKind: 'download' | 'workspace', sourceUrl: string, expectedSha?: string) => {
    const pkg = parseAndValidatePluginPackage(text)
    if (pkg.manifest.id !== safeId) throw new AppError('O pacote recebido não corresponde ao plugin solicitado', 400)
    if (expectedSha && pkg.sha256 !== expectedSha.toLowerCase()) throw new AppError('SHA-256 do pacote difere do catálogo', 400)
    return installPluginFromPackageText(userId, text, { sourceKind, sourceUrl })
  }
  const directUrl = opts?.overrideUrl?.trim()
  if (directUrl) {
    return install(await fetchPluginText(directUrl, MAX_PACKAGE_BYTES, fetchImpl), 'download', directUrl)
  }

  // 2. Check local plugins-workspace/dist-packages/<id>.cathub-plugin.json (dev / self-hosted mirror)
  const localPkgPath = safeResolveInside(getLocalWorkspaceDistDir(), `${safeId}.cathub-plugin.json`)
  if (existsSync(localPkgPath)) {
    const text = readFileSync(localPkgPath, 'utf8')
    return install(text, 'workspace', `workspace://dist-packages/${safeId}.cathub-plugin.json`)
  }

  // 3. Check user-configured remote catalog URL
  const { catalogUrl } = getPluginCatalogSettings(userId)
  if (catalogUrl) {
    const entries = await refreshRemotePluginCatalog(userId, fetchImpl)
    const entry = entries.find(p => p.id === safeId) as (LocalDistCatalogEntry & { downloadUrl?: string }) | undefined
    if (!entry) {
      throw new AppError(`Plugin "${safeId}" não encontrado no catálogo remoto`, 404)
    }
    const pkgUrl = entry.downloadUrl || new URL(entry.fileName || `${safeId}.cathub-plugin.json`, catalogUrl).toString()
    return install(await fetchPluginText(pkgUrl, MAX_PACKAGE_BYTES, fetchImpl), 'download', pkgUrl, entry.sha256)
  }

  throw new AppError(
    `Pacote "${safeId}" ainda não está publicado em um catálogo remoto configurado. Gere-o em plugins-workspace (npm run build:all) ou importe um arquivo .cathub-plugin.json manualmente.`,
    404
  )
}

export function uninstallPluginPackage(userId: string, pluginId: string): { uninstalled: boolean } {
  if (CORE_IDS.has(pluginId)) {
    throw new AppError('Plugins núcleo do CatHub não podem ser desinstalados (apenas desativados)', 400)
  }
  const row = db
    .prepare('SELECT install_dir FROM installed_plugins WHERE user_id = ? AND plugin_id = ?')
    .get(userId, pluginId) as { install_dir: string } | undefined
  if (!row) {
    throw new AppError('Plugin não está instalado', 404)
  }
  const root = installedPluginsRoot(userId)
  try {
    const safeDir = safeResolveInside(root, sanitizeFileName(pluginId))
    if (existsSync(safeDir)) rmSync(safeDir, { recursive: true, force: true })
  } catch {}
  db.prepare('DELETE FROM installed_plugins WHERE user_id = ? AND plugin_id = ?').run(userId, pluginId)
  db.prepare('DELETE FROM plugin_states WHERE user_id = ? AND plugin_id = ?').run(userId, pluginId)
  return { uninstalled: true }
}

export function listInstalledPluginRows(userId: string): InstalledPluginRow[] {
  return db
    .prepare('SELECT * FROM installed_plugins WHERE user_id = ? ORDER BY installed_at DESC')
    .all(userId) as InstalledPluginRow[]
}

export function getInstalledPluginRow(userId: string, pluginId: string): InstalledPluginRow | undefined {
  return db
    .prepare('SELECT * FROM installed_plugins WHERE user_id = ? AND plugin_id = ?')
    .get(userId, pluginId) as InstalledPluginRow | undefined
}

const MIME_BY_EXT: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8'
}

export function readInstalledPluginAsset(
  userId: string,
  pluginId: string,
  relPath: string
): { content: Buffer; contentType: string } {
  const row = getInstalledPluginRow(userId, pluginId)
  if (!row) throw new AppError('Plugin instalado não encontrado', 404)
  const cleanRel = validateRelativeAssetPath(relPath || row.entry_file)
  const root = installedPluginsRoot(userId)
  const pluginDir = safeResolveInside(root, sanitizeFileName(pluginId))
  const absFile = safeResolveInside(pluginDir, cleanRel)
  if (!existsSync(absFile)) throw new AppError('Arquivo do plugin não encontrado', 404)
  const ext = extname(absFile).toLowerCase()
  return {
    content: readFileSync(absFile),
    contentType: MIME_BY_EXT[ext] || 'application/octet-stream'
  }
}

export function buildInstalledPluginSrcDoc(userId: string, pluginId: string): string {
  const row = getInstalledPluginRow(userId, pluginId)
  if (!row) throw new AppError('Plugin instalado não encontrado', 404)
  const root = installedPluginsRoot(userId)
  const pluginDir = safeResolveInside(root, sanitizeFileName(pluginId))
  const entryAbs = safeResolveInside(pluginDir, validateRelativeAssetPath(row.entry_file))
  if (!existsSync(entryAbs)) throw new AppError('Arquivo de entrada do plugin não encontrado', 404)

  let html = readFileSync(entryAbs, 'utf8')

  // Inline local relative <script src="./..."></script> inside the sandboxed srcDoc
  html = html.replace(
    /<script\b[^>]*\bsrc=["']([^"']+)["'][^>]*>\s*<\/script>/gi,
    (full, src: string) => {
      if (/^(?:https?:)?\/\//i.test(src)) return full
      try {
        const rel = validateRelativeAssetPath(src.replace(/^\.\//, ''))
        const target = safeResolveInside(pluginDir, rel)
        if (!existsSync(target)) return full
        const js = readFileSync(target, 'utf8').replace(/<\/script>/gi, '<\\/script>')
        return `<script>\n${js}\n</script>`
      } catch {
        return full
      }
    }
  )

  // Inline local relative <link rel="stylesheet" href="./..."> inside the sandboxed srcDoc
  html = html.replace(
    /<link\b[^>]*\brel=["']stylesheet["'][^>]*\bhref=["']([^"']+)["'][^>]*\/?>/gi,
    (full, href: string) => {
      if (/^(?:https?:)?\/\//i.test(href)) return full
      try {
        const rel = validateRelativeAssetPath(href.replace(/^\.\//, ''))
        const target = safeResolveInside(pluginDir, rel)
        if (!existsSync(target)) return full
        const css = readFileSync(target, 'utf8').replace(/<\/style>/gi, '<\\/style>')
        return `<style>\n${css}\n</style>`
      } catch {
        return full
      }
    }
  )

  const manifest = JSON.parse(row.manifest_json) as PluginManifest
  const online = manifest.permissions.includes('network') ? 'https: http:' : ''
  const policy = `default-src 'none'; script-src 'unsafe-inline' 'unsafe-eval' blob: data: ${online}; style-src 'unsafe-inline'; img-src data: blob: ${online}; font-src data:; connect-src data: blob: ${online}; worker-src blob: data: ${online}; frame-src blob: data:; media-src blob: data: ${online}; form-action 'none'; base-uri 'none'`
  const meta = `<meta http-equiv="Content-Security-Policy" content="${policy}">`
  return /<head\b[^>]*>/i.test(html) ? html.replace(/<head\b[^>]*>/i, head => head + meta) : meta + html
}
