import { spawn } from 'node:child_process'
import { createWriteStream, existsSync, mkdirSync, openSync, readFileSync, readSync, closeSync, unlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { DATA_DIR } from '../../config.js'
import { logError, logInfo } from '../../diagnostics/logger.js'
import { AppError } from '../../http/errors.js'
import { APP_VERSION } from '../../version.js'
import { isNewerVersion } from './semver.js'

export type UpdatePlatform = 'windows' | 'linux' | 'android' | 'macos' | 'web'

export type ReleaseAssetKind =
  | 'windows-setup'
  | 'windows-portable'
  | 'linux-appimage'
  | 'linux-deb'
  | 'linux-arch'
  | 'linux-installer'
  | 'android-apk'
  | 'android-aab'
  | 'checksums'
  | 'other'

export type ReleaseAsset = {
  name: string
  kind: ReleaseAssetKind
  platform: UpdatePlatform | 'all'
  label: string
  size: number
  downloadUrl: string
}

export type UpdateConfig = {
  repo: string
  portalUrl: string
  autoCheckOnStart: boolean
}

export type UpdateCheckResult = {
  ok: boolean
  error?: string
  checkedAt: string
  source: 'portal' | 'github' | 'none'
  currentVersion: string
  latestVersion: string | null
  updateAvailable: boolean
  prerelease: boolean
  tag: string | null
  releaseName: string | null
  publishedAt: string | null
  releaseNotes: string
  releaseUrl: string
  portalUrl: string
  repo: string
  platform: UpdatePlatform
  desktopRuntime: boolean
  assets: ReleaseAsset[]
  recommendedAsset: ReleaseAsset | null
}

const DEFAULT_REPO = process.env.CATHUB_UPDATE_REPO?.trim() || '1mn3s/CatHub'
const DEFAULT_PORTAL_URL = process.env.CATHUB_UPDATE_PORTAL_URL?.trim().replace(/\/$/, '') || ''
const REPO_PATTERN = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/

function configFilePath(dataDir = DATA_DIR) {
  return join(dataDir, 'updates-config.json')
}

export function normalizeRepo(raw: string | undefined): string {
  const value = String(raw || '').trim()
  if (!value) return DEFAULT_REPO
  if (!REPO_PATTERN.test(value)) {
    throw new AppError('Repositório GitHub inválido. Use o formato usuario/repositorio.', 400)
  }
  return value
}

export function normalizePortalUrl(raw: string | undefined): string {
  const value = String(raw || '').trim().replace(/\/$/, '')
  if (!value) return ''
  let parsed: URL
  try {
    parsed = new URL(value)
  } catch {
    throw new AppError('URL do portal de atualizações inválida.', 400)
  }
  if (!['http:', 'https:'].includes(parsed.protocol)) {
    throw new AppError('URL do portal deve começar com http:// ou https://.', 400)
  }
  return parsed.toString().replace(/\/$/, '')
}

export function readUpdateConfig(dataDir = DATA_DIR): UpdateConfig {
  const path = configFilePath(dataDir)
  if (existsSync(path)) {
    try {
      const parsed = JSON.parse(readFileSync(path, 'utf8'))
      return {
        repo: REPO_PATTERN.test(parsed?.repo || '') ? parsed.repo : DEFAULT_REPO,
        portalUrl: typeof parsed?.portalUrl === 'string' ? parsed.portalUrl.replace(/\/$/, '') : DEFAULT_PORTAL_URL,
        autoCheckOnStart: Boolean(parsed?.autoCheckOnStart)
      }
    } catch {
      // Fall back to defaults on corrupted JSON
    }
  }
  return {
    repo: DEFAULT_REPO,
    portalUrl: DEFAULT_PORTAL_URL,
    autoCheckOnStart: false
  }
}

export function saveUpdateConfig(
  patch: Partial<UpdateConfig>,
  dataDir = DATA_DIR
): UpdateConfig {
  const current = readUpdateConfig(dataDir)
  const next: UpdateConfig = {
    repo: patch.repo !== undefined ? normalizeRepo(patch.repo) : current.repo,
    portalUrl: patch.portalUrl !== undefined ? normalizePortalUrl(patch.portalUrl) : current.portalUrl,
    autoCheckOnStart:
      patch.autoCheckOnStart !== undefined
        ? Boolean(patch.autoCheckOnStart)
        : current.autoCheckOnStart
  }
  mkdirSync(dataDir, { recursive: true })
  writeFileSync(configFilePath(dataDir), JSON.stringify(next, null, 2) + '\n', 'utf8')
  return next
}

export function detectRuntimePlatform(hint?: string): UpdatePlatform {
  const cleanHint = String(hint || '').trim().toLowerCase()
  if (
    cleanHint === 'windows' ||
    cleanHint === 'linux' ||
    cleanHint === 'android' ||
    cleanHint === 'macos' ||
    cleanHint === 'web'
  ) {
    return cleanHint
  }
  const envPlatform = process.env.CATHUB_PLATFORM?.trim().toLowerCase()
  if (envPlatform === 'windows' || envPlatform === 'linux' || envPlatform === 'macos') {
    return envPlatform
  }
  if (process.platform === 'win32') return 'windows'
  if (process.platform === 'linux') return 'linux'
  if (process.platform === 'darwin') return 'macos'
  return 'web'
}

export function isDesktopRuntime(): boolean {
  return process.env.CATHUB_DESKTOP_RUNTIME === '1'
}

type RawAsset = {
  name?: string
  size?: number
  browser_download_url?: string
  downloadUrl?: string
}

export function classifyReleaseAssets(rawAssets: RawAsset[]): ReleaseAsset[] {
  const result: ReleaseAsset[] = []
  for (const item of rawAssets || []) {
    const name = String(item.name || '').trim()
    const downloadUrl = String(item.downloadUrl || item.browser_download_url || '').trim()
    if (!name || !downloadUrl) continue
    const lower = name.toLowerCase()
    const size = Number(item.size || 0)

    if (lower.endsWith('.apk')) {
      result.push({
        name,
        kind: 'android-apk',
        platform: 'android',
        label: 'Android (.apk)',
        size,
        downloadUrl
      })
    } else if (lower.endsWith('.aab')) {
      result.push({
        name,
        kind: 'android-aab',
        platform: 'android',
        label: 'Android Google Play (.aab)',
        size,
        downloadUrl
      })
    } else if (lower.endsWith('.exe')) {
      const isPortable = lower.includes('portable')
      result.push({
        name,
        kind: isPortable ? 'windows-portable' : 'windows-setup',
        platform: 'windows',
        label: isPortable ? 'Windows Portátil (.exe)' : 'Windows Instalador (.exe)',
        size,
        downloadUrl
      })
    } else if (lower.endsWith('.appimage')) {
      result.push({
        name,
        kind: 'linux-appimage',
        platform: 'linux',
        label: 'Linux AppImage (.AppImage)',
        size,
        downloadUrl
      })
    } else if (lower.endsWith('.deb')) {
      result.push({
        name,
        kind: 'linux-deb',
        platform: 'linux',
        label: 'Linux Debian/Ubuntu (.deb)',
        size,
        downloadUrl
      })
    } else if (lower.endsWith('.pkg.tar.zst')) {
      result.push({ name, kind: 'linux-arch', platform: 'linux', label: 'Arch Linux (.pkg.tar.zst)', size, downloadUrl })
    } else if (lower === 'install-linux.sh') {
      result.push({ name, kind: 'linux-installer', platform: 'linux', label: 'Instalador Linux (terminal)', size, downloadUrl })
    } else if (lower.includes('sha256') || lower.endsWith('.sha256')) {
      result.push({
        name,
        kind: 'checksums',
        platform: 'all',
        label: 'Verificação SHA-256',
        size,
        downloadUrl
      })
    } else if (!lower.endsWith('.json') && !lower.endsWith('.sig')) {
      result.push({
        name,
        kind: 'other',
        platform: 'all',
        label: name,
        size,
        downloadUrl
      })
    }
  }
  return result
}

export function pickRecommendedAsset(
  assets: ReleaseAsset[],
  platform: UpdatePlatform
): ReleaseAsset | null {
  const byKind = (kind: ReleaseAssetKind) => assets.find((a) => a.kind === kind) || null
  if (platform === 'windows') {
    return byKind('windows-setup') || byKind('windows-portable')
  }
  if (platform === 'linux') {
    return byKind('linux-appimage') || byKind('linux-deb')
  }
  if (platform === 'android') {
    return byKind('android-apk')
  }
  return byKind('windows-setup') || byKind('linux-appimage') || byKind('android-apk')
}

type FetchLike = typeof fetch

async function fetchJsonWithTimeout(url: string, fetcher: FetchLike, timeoutMs = 8000) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    const res = await fetcher(url, {
      headers: {
        Accept: 'application/vnd.github+json, application/json',
        'User-Agent': `CatHub/${APP_VERSION}`
      },
      signal: controller.signal
    })
    return res
  } finally {
    clearTimeout(timer)
  }
}

type GitHubRelease = {
  tag_name?: string
  name?: string
  prerelease?: boolean
  published_at?: string
  body?: string
  html_url?: string
  assets?: RawAsset[]
}

export async function checkForUpdates(options?: {
  platformHint?: string
  currentVersion?: string
  dataDir?: string
  fetcher?: FetchLike
}): Promise<UpdateCheckResult> {
  const cfg = readUpdateConfig(options?.dataDir)
  const platform = detectRuntimePlatform(options?.platformHint)
  const currentVersion = String(options?.currentVersion || APP_VERSION).trim().replace(/^v/i, '')
  const fetcher = options?.fetcher || fetch
  const checkedAt = new Date().toISOString()
  const desktopRuntime = isDesktopRuntime()
  const fallbackReleaseUrl = `https://github.com/${cfg.repo}/releases`

  const buildError = (message: string): UpdateCheckResult => ({
    ok: false,
    error: message,
    checkedAt,
    source: 'none',
    currentVersion,
    latestVersion: null,
    updateAvailable: false,
    prerelease: false,
    tag: null,
    releaseName: null,
    publishedAt: null,
    releaseNotes: '',
    releaseUrl: fallbackReleaseUrl,
    portalUrl: cfg.portalUrl,
    repo: cfg.repo,
    platform,
    desktopRuntime,
    assets: [],
    recommendedAsset: null
  })

  // 1. Try custom Vercel Portal API first if configured
  if (cfg.portalUrl) {
    try {
      const portalEndpoint = cfg.portalUrl.endsWith('/api/latest')
        ? cfg.portalUrl
        : `${cfg.portalUrl}/api/latest`
      const res = await fetchJsonWithTimeout(portalEndpoint, fetcher)
      if (res.ok) {
        const data = (await res.json()) as {
          latest?: {
            version?: string
            tag?: string
            name?: string
            prerelease?: boolean
            publishedAt?: string
            notes?: string
            releaseUrl?: string
            assets?: RawAsset[]
          }
        }
        const rel = data?.latest
        if (rel?.version || rel?.tag) {
          const latestVersion = String(rel.version || rel.tag || '').replace(/^v/i, '')
          const assets = classifyReleaseAssets(rel.assets || [])
          return {
            ok: true,
            checkedAt,
            source: 'portal',
            currentVersion,
            latestVersion,
            updateAvailable: isNewerVersion(currentVersion, latestVersion),
            prerelease: Boolean(rel.prerelease),
            tag: rel.tag || `v${latestVersion}`,
            releaseName: rel.name || rel.tag || `v${latestVersion}`,
            publishedAt: rel.publishedAt || null,
            releaseNotes: String(rel.notes || ''),
            releaseUrl: rel.releaseUrl || fallbackReleaseUrl,
            portalUrl: cfg.portalUrl,
            repo: cfg.repo,
            platform,
            desktopRuntime,
            assets,
            recommendedAsset: pickRecommendedAsset(assets, platform)
          }
        }
      }
    } catch {
      // Fall back to GitHub Releases directly
    }
  }

  // 2. Query GitHub Releases API directly (with fallback to latest.json manifest on rate limits)
  try {
    const latestUrl = `https://api.github.com/repos/${cfg.repo}/releases/latest`
    let res = await fetchJsonWithTimeout(latestUrl, fetcher)
    let releaseObj: GitHubRelease | null = null

    if (res.ok) {
      releaseObj = (await res.json()) as GitHubRelease
    } else if (res.status === 404) {
      // Repo may only have pre-releases or no releases yet
      res = await fetchJsonWithTimeout(
        `https://api.github.com/repos/${cfg.repo}/releases?per_page=1`,
        fetcher
      )
      if (res.ok) {
        const list = (await res.json()) as GitHubRelease[]
        releaseObj = Array.isArray(list) && list.length > 0 ? list[0] : null
      }
    } else {
      // Rate limit (403/429) or transient GitHub API error: try direct latest.json artifact fallback
      try {
        const manifestRes = await fetchJsonWithTimeout(
          `https://github.com/${cfg.repo}/releases/latest/download/latest.json`,
          fetcher
        )
        if (manifestRes.ok) {
          const manifest = (await manifestRes.json()) as {
            version?: string
            tag?: string
            name?: string
            prerelease?: boolean
            publishedAt?: string
            notes?: string
            releaseUrl?: string
            assets?: RawAsset[]
          }
          if (manifest?.version || manifest?.tag) {
            const latestVersion = String(manifest.version || manifest.tag || '').replace(/^v/i, '')
            const assets = classifyReleaseAssets(manifest.assets || [])
            return {
              ok: true,
              checkedAt,
              source: 'github',
              currentVersion,
              latestVersion,
              updateAvailable: isNewerVersion(currentVersion, latestVersion),
              prerelease: Boolean(manifest.prerelease),
              tag: manifest.tag || `v${latestVersion}`,
              releaseName: manifest.name || manifest.tag || `v${latestVersion}`,
              publishedAt: manifest.publishedAt || null,
              releaseNotes: String(manifest.notes || ''),
              releaseUrl: manifest.releaseUrl || fallbackReleaseUrl,
              portalUrl: cfg.portalUrl,
              repo: cfg.repo,
              platform,
              desktopRuntime,
              assets,
              recommendedAsset: pickRecommendedAsset(assets, platform)
            }
          }
        }
      } catch {
        // Fall back to reporting the original GitHub API status error
      }
      return buildError(`GitHub retornou HTTP ${res.status} ao verificar atualizações.`)
    }

    if (!releaseObj || !releaseObj.tag_name) {
      const privateHint = !cfg.portalUrl
        ? `Nenhuma release pública encontrada em ${cfg.repo}. Se o repositório for privado, configure a URL do seu Portal na Vercel abaixo para atualizar direto do app.`
        : 'Nenhuma release publicada ainda no repositório GitHub.'
      return {
        ok: true,
        checkedAt,
        source: 'github',
        currentVersion,
        latestVersion: null,
        updateAvailable: false,
        prerelease: false,
        tag: null,
        releaseName: null,
        publishedAt: null,
        releaseNotes: privateHint,
        releaseUrl: fallbackReleaseUrl,
        portalUrl: cfg.portalUrl,
        repo: cfg.repo,
        platform,
        desktopRuntime,
        assets: [],
        recommendedAsset: null
      }
    }

    const latestVersion = String(releaseObj.tag_name).replace(/^v/i, '')
    const assets = classifyReleaseAssets(releaseObj.assets || [])
    return {
      ok: true,
      checkedAt,
      source: 'github',
      currentVersion,
      latestVersion,
      updateAvailable: isNewerVersion(currentVersion, latestVersion),
      prerelease: Boolean(releaseObj.prerelease),
      tag: releaseObj.tag_name,
      releaseName: releaseObj.name || releaseObj.tag_name,
      publishedAt: releaseObj.published_at || null,
      releaseNotes: String(releaseObj.body || ''),
      releaseUrl: releaseObj.html_url || fallbackReleaseUrl,
      portalUrl: cfg.portalUrl,
      repo: cfg.repo,
      platform,
      desktopRuntime,
      assets,
      recommendedAsset: pickRecommendedAsset(assets, platform)
    }
  } catch (err) {
    const msg =
      err instanceof Error && err.name === 'AbortError'
        ? 'Tempo esgotado ao contatar o servidor de atualizações.'
        : 'Não foi possível verificar atualizações (verifique sua conexão com a internet).'
    return buildError(msg)
  }
}

export function isAllowedUpdateDownloadUrl(rawUrl: string, cfg: UpdateConfig): boolean {
  let parsed: URL
  try {
    parsed = new URL(rawUrl)
  } catch {
    return false
  }
  if (parsed.protocol !== 'https:') return false
  if (cfg.portalUrl) {
    try {
      const portal = new URL(cfg.portalUrl)
      if (parsed.origin === portal.origin && parsed.pathname.startsWith('/download/')) {
        return true
      }
    } catch {
      // ignore invalid portal url
    }
  }
  const host = parsed.hostname.toLowerCase()
  if (host === 'github.com' && parsed.pathname.toLowerCase().startsWith(`/${cfg.repo.toLowerCase()}/releases/download/`)) {
    return true
  }
  if (host === 'objects.githubusercontent.com' || host === 'release-assets.githubusercontent.com') {
    return true
  }
  return false
}

export async function installDesktopUpdate(options: {
  downloadUrl?: string
  mode?: 'silent' | 'interactive'
  dataDir?: string
  fetcher?: FetchLike
}) {
  if (process.platform !== 'win32') {
    throw new AppError('Atualização automática em 1 clique está disponível apenas no Windows Desktop.', 400)
  }
  const cfg = readUpdateConfig(options.dataDir)
  let targetUrl = String(options.downloadUrl || '').trim()
  if (!targetUrl) {
    const check = await checkForUpdates({
      platformHint: 'windows',
      dataDir: options.dataDir,
      fetcher: options.fetcher
    })
    if (!check.ok || !check.recommendedAsset?.downloadUrl) {
      throw new AppError(check.error || 'Nenhum instalador Windows disponível para baixar.', 404)
    }
    targetUrl = check.recommendedAsset.downloadUrl
  }

  if (!isAllowedUpdateDownloadUrl(targetUrl, cfg)) {
    throw new AppError('URL de download não pertence ao repositório GitHub nem ao Portal Vercel configurado.', 400)
  }

  const fetcher = options.fetcher || fetch
  const mode = options.mode === 'interactive' ? 'interactive' : 'silent'
  logInfo('updates.install', `Baixando atualização Windows (${mode})`, { targetUrl })

  const res = await fetcher(targetUrl, {
    redirect: 'follow',
    headers: { 'User-Agent': `CatHub/${APP_VERSION}` }
  })
  if (!res.ok || !res.body) {
    logError('updates.install', `Falha HTTP ${res.status} ao baixar instalador`, undefined, { targetUrl })
    throw new AppError(`Falha ao baixar o instalador (HTTP ${res.status}).`, 502)
  }

  const destPath = join(tmpdir(), `CatHub-Update-${Date.now()}.exe`)
  try {
    await pipeline(
      Readable.fromWeb(res.body as unknown as import('node:stream/web').ReadableStream),
      createWriteStream(destPath)
    )
    const header = Buffer.alloc(2)
    const fd = openSync(destPath, 'r')
    try {
      readSync(fd, header, 0, 2, 0)
    } finally {
      closeSync(fd)
    }
    if (header[0] !== 0x4d || header[1] !== 0x5a) {
      throw new AppError('O arquivo baixado não é um executável Windows válido (.exe).', 502)
    }
  } catch (err) {
    try {
      if (existsSync(destPath)) unlinkSync(destPath)
    } catch {
      // ignore cleanup error
    }
    logError('updates.install', 'Erro ao baixar/validar instalador', err)
    if (err instanceof AppError) throw err
    throw new AppError('Não foi possível baixar o instalador de atualização.', 502)
  }

  const args = mode === 'silent' ? ['--silent', '--relaunch'] : []
  const child = spawn(destPath, args, {
    detached: true,
    stdio: 'ignore',
    windowsHide: mode === 'silent'
  })
  child.unref()

  logInfo('updates.install', 'Instalador de atualização iniciado', { destPath, mode })
  return { ok: true, filePath: destPath, mode, launching: true }
}
