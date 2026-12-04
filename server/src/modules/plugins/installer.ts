import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, extname, join } from 'node:path'
import { DATA_DIR, PROJECT_DIR } from '../../config.js'
import { AppError } from '../../http/errors.js'
import { db } from '../../persistence/connection.js'
import { isPrivateOrMetadataHost, safeResolveInside, sanitizeFileName } from '../resources/security.js'
import { CORE_PLUGINS, validatePluginManifest } from './registry.js'
import type { PluginManifest } from './types.js'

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
  return { catalogUrl: row?.catalog_url ?? null }
}

export function updatePluginCatalogSettings(userId: string, rawBody: unknown): { catalogUrl: string | null } {
  const body = rawBody && typeof rawBody === 'object' ? (rawBody as Record<string, unknown>) : {}
  let nextUrl: string | null = null
  if (typeof body.catalogUrl === 'string' && body.catalogUrl.trim()) {
    let parsed: URL
    try {
      parsed = new URL(body.catalogUrl.trim())
    } catch {
      throw new AppError('URL de catálogo inválida', 400)
    }
    if (!['https:', 'http:'].includes(parsed.protocol)) {
      throw new AppError('URL de catálogo deve usar HTTPS ou HTTP', 400)
    }
    if (isPrivateOrMetadataHost(parsed.hostname)) {
      throw new AppError('Host bloqueado por segurança', 403)
    }
    nextUrl = parsed.toString()
  }
  const now = new Date().toISOString()
  db.prepare(
    `INSERT INTO plugin_catalog_settings (user_id, catalog_url, updated_at)
     VALUES (?, ?, ?)
     ON CONFLICT(user_id) DO UPDATE SET catalog_url = excluded.catalog_url, updated_at = excluded.updated_at`
  ).run(userId, nextUrl, now)
  return { catalogUrl: nextUrl }
}

function validateRelativeAssetPath(rel: string): string {
  const cleaned = rel.replace(/\\/g, '/').replace(/^\/+/, '')
  if (!cleaned || cleaned.includes('..') || cleaned.includes('\0') || /^[a-zA-Z]:/.test(cleaned)) {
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

  if (parsed.format !== 'cathub-plugin-package' || parsed.schemaVersion !== 1) {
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

  if (existsSync(destDir)) {
    rmSync(destDir, { recursive: true, force: true })
  }
  mkdirSync(destDir, { recursive: true })

  for (const [relPath, content] of Object.entries(pkg.files)) {
    const absFile = safeResolveInside(destDir, relPath)
    mkdirSync(dirname(absFile), { recursive: true })
    writeFileSync(absFile, content, 'utf8')
  }
  writeFileSync(safeResolveInside(destDir, 'manifest.json'), JSON.stringify(pkg.manifest, null, 2), 'utf8')

  const now = new Date().toISOString()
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
     ON CONFLICT(user_id, plugin_id) DO UPDATE SET enabled = 1, updated_at = excluded.updated_at`
  ).run(userId, pkg.manifest.id, now)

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
  if (CORE_IDS.has(safeId)) {
    throw new AppError('Plugins núcleo já vêm instalados no CatHub Core', 400)
  }

  // 1. Check direct overrideUrl or configured remote catalogUrl
  const fetchImpl = opts?.fetchFn ?? fetch
  const directUrl = opts?.overrideUrl?.trim()
  if (directUrl) {
    const parsed = new URL(directUrl)
    if (!['https:', 'http:'].includes(parsed.protocol) || isPrivateOrMetadataHost(parsed.hostname)) {
      throw new AppError('URL de download inválida ou bloqueada', 403)
    }
    const res = await fetchImpl(directUrl, { redirect: 'follow' })
    if (!res.ok) throw new AppError(`Falha ao baixar pacote (HTTP ${res.status})`, 502)
    const text = await res.text()
    return installPluginFromPackageText(userId, text, { sourceKind: 'download', sourceUrl: directUrl })
  }

  // 2. Check local plugins-workspace/dist-packages/<id>.cathub-plugin.json (dev / self-hosted mirror)
  const localPkgPath = safeResolveInside(getLocalWorkspaceDistDir(), `${safeId}.cathub-plugin.json`)
  if (existsSync(localPkgPath)) {
    const text = readFileSync(localPkgPath, 'utf8')
    return installPluginFromPackageText(userId, text, {
      sourceKind: 'workspace',
      sourceUrl: `workspace://dist-packages/${safeId}.cathub-plugin.json`
    })
  }

  // 3. Check user-configured remote catalog URL
  const { catalogUrl } = getPluginCatalogSettings(userId)
  if (catalogUrl) {
    const catRes = await fetchImpl(catalogUrl, { redirect: 'follow' })
    if (!catRes.ok) {
      throw new AppError(`Catálogo remoto indisponível (HTTP ${catRes.status})`, 502)
    }
    const catData = (await catRes.json()) as {
      packages?: Array<{ id: string; downloadUrl?: string; fileName?: string }>
    }
    const entry = catData.packages?.find((p) => p.id === safeId)
    if (!entry) {
      throw new AppError(`Plugin "${safeId}" não encontrado no catálogo remoto`, 404)
    }
    const pkgUrl = entry.downloadUrl || new URL(entry.fileName || `${safeId}.cathub-plugin.json`, catalogUrl).toString()
    const pkgRes = await fetchImpl(pkgUrl, { redirect: 'follow' })
    if (!pkgRes.ok) throw new AppError(`Falha ao baixar "${safeId}" (HTTP ${pkgRes.status})`, 502)
    return installPluginFromPackageText(userId, await pkgRes.text(), {
      sourceKind: 'download',
      sourceUrl: pkgUrl
    })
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

  return html
}
