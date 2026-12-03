import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import {
  closeSync,
  createWriteStream,
  existsSync,
  mkdirSync,
  openSync,
  readFileSync,
  readSync,
  unlinkSync,
  writeFileSync
} from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, dirname, join, resolve } from 'node:path'
import { DATA_DIR, UPLOAD_DIR } from '../../config.js'
import { logError, logInfo } from '../../diagnostics/logger.js'
import { AppError } from '../../http/errors.js'
import { APP_VERSION } from '../../version.js'
import { isNewerVersion } from './semver.js'

export type UpdatePlatform = 'windows' | 'linux' | 'android' | 'macos' | 'web'
export type UpdateChannel = 'stable' | 'prerelease'

export type ReleaseAssetKind =
  | 'windows-setup'
  | 'windows-portable'
  | 'linux-appimage'
  | 'linux-deb'
  | 'linux-rpm'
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
  autoInstallOnStart: boolean
  channel: UpdateChannel
  githubToken?: string
}

export type PublicUpdateConfig = Omit<UpdateConfig, 'githubToken'> & {
  hasGithubToken: boolean
}

export type RecentReleaseSummary = {
  tag: string
  version: string
  name: string
  prerelease: boolean
  publishedAt: string | null
  releaseUrl: string
  recommendedAsset: ReleaseAsset | null
  checksumAsset: ReleaseAsset | null
}

export type UpdateCheckResult = {
  ok: boolean
  error?: string
  checkedAt: string
  source: 'portal' | 'github' | 'none'
  channel: UpdateChannel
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
  checksumAsset: ReleaseAsset | null
}

export type UpdateInstallState = {
  status: 'idle' | 'downloading' | 'verifying' | 'launching' | 'done' | 'error' | 'cancelled'
  assetName: string
  targetVersion: string
  downloadedBytes: number
  totalBytes: number
  percent: number | null
  verifiedSha256: boolean | null
  message: string
  error: string
  startedAt: string | null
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

export function normalizeChannel(raw: unknown): UpdateChannel {
  return raw === 'prerelease' ? 'prerelease' : 'stable'
}

export function normalizeGithubToken(raw: unknown): string {
  const value = String(raw || '').trim()
  if (!value) return ''
  if (value.length > 300 || /\s/.test(value)) {
    throw new AppError('Token GitHub inválido.', 400)
  }
  return value
}

function resolveGithubToken(cfg: UpdateConfig): string {
  return (cfg.githubToken || process.env.CATHUB_GITHUB_TOKEN || process.env.GITHUB_TOKEN || '').trim()
}

export function toPublicUpdateConfig(cfg: UpdateConfig): PublicUpdateConfig {
  return {
    repo: cfg.repo,
    portalUrl: cfg.portalUrl,
    autoCheckOnStart: cfg.autoCheckOnStart,
    autoInstallOnStart: cfg.autoInstallOnStart,
    channel: cfg.channel,
    hasGithubToken: Boolean(resolveGithubToken(cfg))
  }
}

export function readUpdateConfig(dataDir = DATA_DIR): UpdateConfig {
  const path = configFilePath(dataDir)
  if (existsSync(path)) {
    try {
      const parsed = JSON.parse(readFileSync(path, 'utf8'))
      const token =
        typeof parsed?.githubToken === 'string' && parsed.githubToken.trim()
          ? parsed.githubToken.trim()
          : ''
      const autoInstallOnStart = Boolean(parsed?.autoInstallOnStart)
      return {
        repo: REPO_PATTERN.test(parsed?.repo || '') ? parsed.repo : DEFAULT_REPO,
        portalUrl:
          typeof parsed?.portalUrl === 'string'
            ? parsed.portalUrl.replace(/\/$/, '')
            : DEFAULT_PORTAL_URL,
        autoCheckOnStart:
          parsed?.autoCheckOnStart !== undefined ? Boolean(parsed.autoCheckOnStart) : true,
        autoInstallOnStart,
        channel: normalizeChannel(parsed?.channel),
        ...(token ? { githubToken: token } : {})
      }
    } catch {
      // Fall back to defaults on corrupted JSON
    }
  }
  return {
    repo: DEFAULT_REPO,
    portalUrl: DEFAULT_PORTAL_URL,
    autoCheckOnStart: true,
    autoInstallOnStart: false,
    channel: 'stable'
  }
}

export function saveUpdateConfig(
  patch: Partial<UpdateConfig>,
  dataDir = DATA_DIR
): UpdateConfig {
  const current = readUpdateConfig(dataDir)
  const nextToken =
    patch.githubToken !== undefined ? normalizeGithubToken(patch.githubToken) : current.githubToken || ''
  const nextAutoInstall =
    patch.autoInstallOnStart !== undefined
      ? Boolean(patch.autoInstallOnStart)
      : current.autoInstallOnStart
  const nextAutoCheck = nextAutoInstall
    ? true
    : patch.autoCheckOnStart !== undefined
      ? Boolean(patch.autoCheckOnStart)
      : current.autoCheckOnStart
  const next: UpdateConfig = {
    repo: patch.repo !== undefined ? normalizeRepo(patch.repo) : current.repo,
    portalUrl: patch.portalUrl !== undefined ? normalizePortalUrl(patch.portalUrl) : current.portalUrl,
    autoCheckOnStart: nextAutoCheck,
    autoInstallOnStart: nextAutoInstall,
    channel: patch.channel !== undefined ? normalizeChannel(patch.channel) : current.channel,
    ...(nextToken ? { githubToken: nextToken } : {})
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
  url?: string
  browser_download_url?: string
  downloadUrl?: string
}

export function classifyReleaseAssets(
  rawAssets: RawAsset[],
  options?: { preferApiUrl?: boolean }
): ReleaseAsset[] {
  const result: ReleaseAsset[] = []
  for (const item of rawAssets || []) {
    const name = String(item.name || '').trim()
    const apiAssetUrl =
      options?.preferApiUrl &&
      typeof item.url === 'string' &&
      item.url.startsWith('https://api.github.com/repos/')
        ? item.url.trim()
        : ''
    const downloadUrl = String(apiAssetUrl || item.downloadUrl || item.browser_download_url || '').trim()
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
    } else if (lower.endsWith('.rpm')) {
      result.push({
        name,
        kind: 'linux-rpm',
        platform: 'linux',
        label: 'Linux Fedora/openSUSE (.rpm)',
        size,
        downloadUrl
      })
    } else if (lower.endsWith('.pkg.tar.zst')) {
      result.push({
        name,
        kind: 'linux-arch',
        platform: 'linux',
        label: 'Arch Linux / EndeavourOS (.pkg.tar.zst)',
        size,
        downloadUrl
      })
    } else if (lower === 'install-linux.sh') {
      result.push({
        name,
        kind: 'linux-installer',
        platform: 'linux',
        label: 'Instalador Linux (terminal)',
        size,
        downloadUrl
      })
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
    return (
      byKind('linux-appimage') ||
      byKind('linux-arch') ||
      byKind('linux-deb') ||
      byKind('linux-rpm')
    )
  }
  if (platform === 'android') {
    return byKind('android-apk')
  }
  return byKind('windows-setup') || byKind('linux-appimage') || byKind('android-apk')
}

export function pickChecksumAsset(assets: ReleaseAsset[]): ReleaseAsset | null {
  return assets.find((a) => a.kind === 'checksums') || null
}

/** Parses standard `sha256sum` output (`<hex>  <filename>`) into a lowercase filename -> hex hash map. */
export function parseSha256Sums(raw: string): Map<string, string> {
  const map = new Map<string, string>()
  for (const line of String(raw || '').split(/\r?\n/)) {
    const match = line.trim().match(/^([a-fA-F0-9]{64})\s+\*?(.+)$/)
    if (!match) continue
    const hash = match[1].toLowerCase()
    const file = basename(match[2].trim()).toLowerCase()
    if (file) map.set(file, hash)
  }
  return map
}

type FetchLike = typeof fetch

async function fetchJsonWithTimeout(
  url: string,
  fetcher: FetchLike,
  timeoutMs = 8000,
  githubToken = ''
) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  const headers: Record<string, string> = {
    Accept: 'application/vnd.github+json, application/json',
    'User-Agent': `CatHub/${APP_VERSION}`
  }
  if (githubToken && url.startsWith('https://api.github.com/')) {
    headers.Authorization = `Bearer ${githubToken}`
  }
  try {
    const res = await fetcher(url, {
      headers,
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
  draft?: boolean
  published_at?: string
  body?: string
  html_url?: string
  assets?: RawAsset[]
}

type PortalReleasePayload = {
  version?: string
  tag?: string
  name?: string
  prerelease?: boolean
  publishedAt?: string
  notes?: string
  releaseUrl?: string
  assets?: RawAsset[]
}

export async function listRecentReleases(options?: {
  platformHint?: string
  limit?: number
  dataDir?: string
  fetcher?: FetchLike
}): Promise<RecentReleaseSummary[]> {
  const cfg = readUpdateConfig(options?.dataDir)
  const token = resolveGithubToken(cfg)
  const platform = detectRuntimePlatform(options?.platformHint)
  const limit = Math.max(1, Math.min(10, Number(options?.limit || 6)))
  const fetcher = options?.fetcher || fetch

  if (cfg.portalUrl) {
    try {
      const portalEndpoint = cfg.portalUrl.endsWith('/api/latest')
        ? cfg.portalUrl
        : `${cfg.portalUrl}/api/latest`
      const portalRes = await fetchJsonWithTimeout(portalEndpoint, fetcher)
      if (portalRes.ok) {
        const data = (await portalRes.json()) as {
          latest?: PortalReleasePayload
          releases?: PortalReleasePayload[]
        }
        const list =
          Array.isArray(data?.releases) && data.releases.length > 0
            ? data.releases
            : data?.latest
              ? [data.latest]
              : []
        if (list.length > 0) {
          return list
            .filter((rel) => rel && (rel.tag || rel.version))
            .slice(0, limit)
            .map((rel) => {
              const version = String(rel.version || rel.tag || '').replace(/^v/i, '')
              const tag = String(rel.tag || `v${version}`)
              const assets = classifyReleaseAssets(rel.assets || [])
              return {
                tag,
                version,
                name: rel.name || tag,
                prerelease: Boolean(rel.prerelease),
                publishedAt: rel.publishedAt || null,
                releaseUrl: rel.releaseUrl || `https://github.com/${cfg.repo}/releases/tag/${tag}`,
                recommendedAsset: pickRecommendedAsset(assets, platform),
                checksumAsset: pickChecksumAsset(assets)
              }
            })
        }
      }
    } catch {
      // Fall back to GitHub Releases directly
    }
  }

  try {
    const res = await fetchJsonWithTimeout(
      `https://api.github.com/repos/${cfg.repo}/releases?per_page=${limit}`,
      fetcher,
      8000,
      token
    )
    if (!res.ok) return []
    const list = (await res.json()) as GitHubRelease[]
    if (!Array.isArray(list)) return []
    return list
      .filter((rel) => rel && !rel.draft && rel.tag_name)
      .slice(0, limit)
      .map((rel) => {
        const tag = String(rel.tag_name)
        const version = tag.replace(/^v/i, '')
        const assets = classifyReleaseAssets(rel.assets || [], { preferApiUrl: Boolean(token) })
        return {
          tag,
          version,
          name: rel.name || tag,
          prerelease: Boolean(rel.prerelease),
          publishedAt: rel.published_at || null,
          releaseUrl: rel.html_url || `https://github.com/${cfg.repo}/releases/tag/${tag}`,
          recommendedAsset: pickRecommendedAsset(assets, platform),
          checksumAsset: pickChecksumAsset(assets)
        }
      })
  } catch {
    return []
  }
}

export async function checkForUpdates(options?: {
  platformHint?: string
  currentVersion?: string
  channel?: UpdateChannel
  dataDir?: string
  fetcher?: FetchLike
}): Promise<UpdateCheckResult> {
  const cfg = readUpdateConfig(options?.dataDir)
  const token = resolveGithubToken(cfg)
  const channel = options?.channel ? normalizeChannel(options.channel) : cfg.channel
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
    channel,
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
    recommendedAsset: null,
    checksumAsset: null
  })

  // 1. Try custom Vercel Portal API first if configured (for both stable and prerelease channels)
  let portalError = ''
  if (cfg.portalUrl) {
    try {
      const baseEndpoint = cfg.portalUrl.endsWith('/api/latest')
        ? cfg.portalUrl
        : `${cfg.portalUrl}/api/latest`
      const portalEndpoint =
        channel === 'prerelease'
          ? `${baseEndpoint}${baseEndpoint.includes('?') ? '&' : '?'}channel=prerelease`
          : baseEndpoint
      const res = await fetchJsonWithTimeout(portalEndpoint, fetcher)
      if (res.ok) {
        const data = (await res.json()) as {
          latest?: PortalReleasePayload
          releases?: PortalReleasePayload[]
        }
        const rel =
          channel === 'prerelease' && Array.isArray(data?.releases) && data.releases.length > 0
            ? data.releases[0]
            : data?.latest
        if (rel?.version || rel?.tag) {
          const latestVersion = String(rel.version || rel.tag || '').replace(/^v/i, '')
          const assets = classifyReleaseAssets(rel.assets || [])
          return {
            ok: true,
            checkedAt,
            source: 'portal',
            channel,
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
            recommendedAsset: pickRecommendedAsset(assets, platform),
            checksumAsset: pickChecksumAsset(assets)
          }
        }
      } else {
        const errBody = (await res.json().catch(() => null)) as { error?: string } | null
        if (errBody?.error) portalError = String(errBody.error)
      }
    } catch {
      // Fall back to GitHub Releases directly
    }
  }

  // 2. Query GitHub Releases API directly (with optional token or latest.json manifest fallback)
  try {
    let releaseObj: GitHubRelease | null = null
    let githubStatus = 200

    if (channel === 'prerelease') {
      const res = await fetchJsonWithTimeout(
        `https://api.github.com/repos/${cfg.repo}/releases?per_page=10`,
        fetcher,
        8000,
        token
      )
      githubStatus = res.status
      if (res.ok) {
        const list = (await res.json()) as GitHubRelease[]
        releaseObj = Array.isArray(list) ? list.find((r) => r && !r.draft && r.tag_name) || null : null
      } else if (res.status === 404 || res.status === 401 || res.status === 403) {
        const hint = !token
          ? `Se o repositório ${cfg.repo} for privado, configure GITHUB_TOKEN no Portal Vercel ou informe um Token GitHub nas configurações abaixo.`
          : `Verifique se o Token GitHub informado tem permissão de leitura (Contents: Read) em ${cfg.repo}.`
        return buildError(
          portalError
            ? `Portal indisponível (${portalError}). ${hint}`
            : `GitHub retornou HTTP ${res.status}. ${hint}`
        )
      } else {
        return buildError(`GitHub retornou HTTP ${res.status} ao verificar atualizações.`)
      }
    } else {
      const latestUrl = `https://api.github.com/repos/${cfg.repo}/releases/latest`
      let res = await fetchJsonWithTimeout(latestUrl, fetcher, 8000, token)
      githubStatus = res.status

      if (res.ok) {
        releaseObj = (await res.json()) as GitHubRelease
      } else if (res.status === 404) {
        res = await fetchJsonWithTimeout(
          `https://api.github.com/repos/${cfg.repo}/releases?per_page=1`,
          fetcher,
          8000,
          token
        )
        githubStatus = res.status
        if (res.ok) {
          const list = (await res.json()) as GitHubRelease[]
          releaseObj = Array.isArray(list) && list.length > 0 ? list[0] : null
        } else if (res.status === 404 || res.status === 401 || res.status === 403) {
          const hint = !token
            ? `Se o repositório ${cfg.repo} for privado, configure GITHUB_TOKEN no Portal Vercel ou informe um Token GitHub nas configurações abaixo.`
            : `Verifique se o Token GitHub informado tem permissão de leitura (Contents: Read) em ${cfg.repo}.`
          return buildError(
            portalError
              ? `Portal indisponível (${portalError}). ${hint}`
              : `GitHub retornou HTTP ${res.status}. ${hint}`
          )
        }
      } else {
        // Rate limit (403/429) or transient GitHub API error: try direct latest.json artifact fallback
        try {
          const manifestRes = await fetchJsonWithTimeout(
            `https://github.com/${cfg.repo}/releases/latest/download/latest.json`,
            fetcher
          )
          if (manifestRes.ok) {
            const manifest = (await manifestRes.json()) as PortalReleasePayload
            if (manifest?.version || manifest?.tag) {
              const latestVersion = String(manifest.version || manifest.tag || '').replace(/^v/i, '')
              const assets = classifyReleaseAssets(manifest.assets || [])
              return {
                ok: true,
                checkedAt,
                source: 'github',
                channel,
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
                recommendedAsset: pickRecommendedAsset(assets, platform),
                checksumAsset: pickChecksumAsset(assets)
              }
            }
          }
        } catch {
          // Fall back to reporting the original GitHub API status error
        }
        return buildError(
          portalError
            ? `Portal indisponível (${portalError}) e GitHub retornou HTTP ${githubStatus}.`
            : `GitHub retornou HTTP ${githubStatus} ao verificar atualizações.`
        )
      }
    }

    if (!releaseObj || !releaseObj.tag_name) {
      const privateHint = !cfg.portalUrl && !token
        ? `Nenhuma release pública encontrada em ${cfg.repo}. Se o repositório for privado, configure o Portal na Vercel (com GITHUB_TOKEN) ou informe um Token GitHub abaixo.`
        : 'Nenhuma release publicada ainda no repositório GitHub.'
      return {
        ok: true,
        checkedAt,
        source: 'github',
        channel,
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
        recommendedAsset: null,
        checksumAsset: null
      }
    }

    const latestVersion = String(releaseObj.tag_name).replace(/^v/i, '')
    const assets = classifyReleaseAssets(releaseObj.assets || [], { preferApiUrl: Boolean(token) })
    return {
      ok: true,
      checkedAt,
      source: 'github',
      channel,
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
      recommendedAsset: pickRecommendedAsset(assets, platform),
      checksumAsset: pickChecksumAsset(assets)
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
  if (
    host === 'github.com' &&
    parsed.pathname.toLowerCase().startsWith(`/${cfg.repo.toLowerCase()}/releases/download/`)
  ) {
    return true
  }
  if (
    host === 'api.github.com' &&
    parsed.pathname.toLowerCase().startsWith(`/repos/${cfg.repo.toLowerCase()}/releases/assets/`)
  ) {
    return true
  }
  if (host === 'objects.githubusercontent.com' || host === 'release-assets.githubusercontent.com') {
    return true
  }
  return false
}

async function fetchUpdateAsset(
  url: string,
  cfg: UpdateConfig,
  fetcher: FetchLike,
  signal: AbortSignal
): Promise<Response> {
  const token = resolveGithubToken(cfg)
  if (token && url.startsWith('https://api.github.com/')) {
    const initial = await fetcher(url, {
      redirect: 'manual',
      signal,
      headers: {
        Accept: 'application/octet-stream',
        Authorization: `Bearer ${token}`,
        'User-Agent': `CatHub/${APP_VERSION}`
      }
    })
    const location = initial.headers.get('location')
    if (initial.status >= 300 && initial.status < 400 && location) {
      return fetcher(location, {
        redirect: 'follow',
        signal,
        headers: { 'User-Agent': `CatHub/${APP_VERSION}` }
      })
    }
    return initial
  }
  return fetcher(url, {
    redirect: 'follow',
    signal,
    headers: { 'User-Agent': `CatHub/${APP_VERSION}` }
  })
}

// Live in-memory desktop update job state (supports progress bar + cancel)
let installState: UpdateInstallState = {
  status: 'idle',
  assetName: '',
  targetVersion: '',
  downloadedBytes: 0,
  totalBytes: 0,
  percent: null,
  verifiedSha256: null,
  message: '',
  error: '',
  startedAt: null
}
let activeInstallController: AbortController | null = null

export function readUpdateInstallResult(dataDir = DATA_DIR, currentVersion = APP_VERSION,
  currentExe = process.env.CATHUB_DESKTOP_EXE): UpdateInstallState | null {
  try {
    const result = JSON.parse(readFileSync(join(dataDir, 'updates-install-result.json'), 'utf8'))
    if (typeof result.version !== 'string' || !['installed', 'error', 'launching'].includes(result.status)) return null
    if (isNewerVersion(result.version.replace(/^v/i, ''), currentVersion)) return null
    const sameExecutable = !currentExe || !result.exePath ||
      resolve(currentExe).toLowerCase() === resolve(result.exePath).toLowerCase()
    const confirmed = result.status === 'installed' && result.version.replace(/^v/i, '') === currentVersion && sameExecutable
    return {
      status: confirmed ? 'done' : 'error', assetName: '', targetVersion: result.version,
      downloadedBytes: 0, totalBytes: 0, percent: confirmed ? 100 : null,
      verifiedSha256: null, startedAt: null,
      message: confirmed ? `Atualização concluída. CatHub ${currentVersion} em execução.` : '',
      error: confirmed ? '' : String(result.error || (!sameExecutable
        ? `A atualização foi instalada em ${result.exePath}, mas outra cópia está em execução. Abra o executável atualizado.`
        : `A instalação de ${result.version} não foi confirmada. Versão em execução: ${currentVersion}.`))
    }
  } catch { return null }
}

export function getUpdateInstallState(): UpdateInstallState {
  if (installState.status === 'idle' || installState.status === 'launching') {
    const result = readUpdateInstallResult()
    // A live launcher is still working until it records installed/error.
    if (result && (installState.status === 'idle' || result.targetVersion.replace(/^v/i, '') === installState.targetVersion.replace(/^v/i, ''))) {
      try {
        const recorded = JSON.parse(readFileSync(join(DATA_DIR, 'updates-install-result.json'), 'utf8'))
        if (installState.status === 'idle' || recorded.status !== 'launching') return result
      } catch { /* launcher has not written a result yet */ }
    }
  }
  return { ...installState }
}

export function desktopInstallerArguments(options: {
  mode: 'silent' | 'interactive'; desktopExe: string; dataDir: string; uploadDir: string; runtimeBase: string
  tailscaleIp?: string; portalUrl?: string
}): string[] {
  if (options.mode === 'interactive') return []
  return [
    '--silent', '--relaunch', '--update',
    `--target-exe=${options.desktopExe}`,
    `--install-dir=${dirname(options.desktopExe)}`, `--data-dir=${options.dataDir}`,
    `--upload-dir=${options.uploadDir}`, `--runtime-dir=${options.runtimeBase}`,
    ...(options.tailscaleIp ? [`--tailscale-ip=${options.tailscaleIp}`] : []),
    ...(options.portalUrl ? [`--portal-url=${options.portalUrl}`] : [])
  ]
}

export function validateInstallerVersion(actual: string, expected: string): void {
  const core = (value: string) => value.trim().replace(/^v/i, '').split(/[+-]/)[0].split('.').slice(0, 3).join('.')
  if (!/^\d+\.\d+\.\d+$/.test(core(actual)) || core(actual) !== core(expected)) {
    throw new AppError(`O instalador baixado é da versão ${actual || 'desconhecida'}, mas a atualização solicitada é ${expected}. Baixe novamente pelo portal oficial.`, 502)
  }
}

export function cancelUpdateInstall(): UpdateInstallState {
  if (activeInstallController) {
    activeInstallController.abort()
    activeInstallController = null
    installState = {
      ...installState,
      status: 'cancelled',
      message: 'Download cancelado.',
      error: ''
    }
  }
  return getUpdateInstallState()
}

async function resolveExpectedSha256(
  checksumUrl: string,
  assetName: string,
  cfg: UpdateConfig,
  fetcher: FetchLike,
  signal: AbortSignal
): Promise<string | null> {
  if (!checksumUrl || !assetName || !isAllowedUpdateDownloadUrl(checksumUrl, cfg)) return null
  try {
    const res = await fetchUpdateAsset(checksumUrl, cfg, fetcher, signal)
    if (!res.ok) return null
    const text = await res.text()
    const map = parseSha256Sums(text)
    return map.get(basename(assetName).toLowerCase()) || null
  } catch {
    return null
  }
}

export async function installDesktopUpdate(options: {
  downloadUrl?: string
  assetName?: string
  checksumUrl?: string
  version?: string
  mode?: 'silent' | 'interactive'
  dataDir?: string
  fetcher?: FetchLike
  skipSpawn?: boolean
}) {
  if (process.platform !== 'win32' && !options.skipSpawn) {
    throw new AppError(
      'Atualização automática em 1 clique está disponível apenas no Windows Desktop.',
      400
    )
  }
  if (activeInstallController) {
    throw new AppError('Já existe uma atualização em andamento.', 409)
  }

  const cfg = readUpdateConfig(options.dataDir)
  let targetUrl = String(options.downloadUrl || '').trim()
  let checksumUrl = String(options.checksumUrl || '').trim()
  let assetName = String(options.assetName || '').trim()
  let targetVersion = String(options.version || '').trim()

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
    assetName = assetName || check.recommendedAsset.name
    checksumUrl = checksumUrl || check.checksumAsset?.downloadUrl || ''
    targetVersion = targetVersion || check.tag || check.latestVersion || ''
  }

  if (!isAllowedUpdateDownloadUrl(targetUrl, cfg)) {
    throw new AppError(
      'URL de download não pertence ao repositório GitHub nem ao Portal Vercel configurado.',
      400
    )
  }

  if (!assetName) {
    try {
      assetName = decodeURIComponent(basename(new URL(targetUrl).pathname))
    } catch {
      assetName = 'CatHub-Update.exe'
    }
  }

  const fetcher = options.fetcher || fetch
  const mode = options.mode === 'interactive' ? 'interactive' : 'silent'
  if (assetName.toLowerCase().includes('portable')) {
    throw new AppError('Para atualizar diretamente, escolha o instalador Windows. O portátil deve ser substituído manualmente.', 400)
  }
  const controller = new AbortController()
  activeInstallController = controller

  installState = {
    status: 'downloading',
    assetName,
    targetVersion,
    downloadedBytes: 0,
    totalBytes: 0,
    percent: 0,
    verifiedSha256: null,
    message: 'Baixando atualização…',
    error: '',
    startedAt: new Date().toISOString()
  }

  logInfo('updates.install', `Baixando atualização Windows (${mode})`, { targetUrl, assetName })

  const destPath = join(tmpdir(), `CatHub-Update-${Date.now()}.exe`)
  try {
    const expectedHash = await resolveExpectedSha256(
      checksumUrl,
      assetName,
      cfg,
      fetcher,
      controller.signal
    )

    const res = await fetchUpdateAsset(targetUrl, cfg, fetcher, controller.signal)
    if (!res.ok || !res.body) {
      logError('updates.install', `Falha HTTP ${res.status} ao baixar instalador`, undefined, {
        targetUrl
      })
      throw new AppError(`Falha ao baixar o instalador (HTTP ${res.status}).`, 502)
    }

    const totalBytes = Number(res.headers.get('content-length') || 0)
    installState = {
      ...installState,
      totalBytes: Number.isFinite(totalBytes) && totalBytes > 0 ? totalBytes : 0
    }

    const hash = createHash('sha256')
    const out = createWriteStream(destPath)
    const reader = res.body.getReader()
    let downloaded = 0

    try {
      while (true) {
        const { done, value } = await reader.read()
        if (done) break
        if (controller.signal.aborted) {
          throw new Error('ABORTED')
        }
        if (value && value.byteLength > 0) {
          hash.update(value)
          downloaded += value.byteLength
          if (!out.write(value)) {
            await new Promise<void>((resolve) => out.once('drain', resolve))
          }
          const pct =
            installState.totalBytes > 0
              ? Math.min(99, Math.round((downloaded / installState.totalBytes) * 100))
              : null
          installState = {
            ...installState,
            downloadedBytes: downloaded,
            percent: pct
          }
        }
      }
      await new Promise<void>((resolve, reject) => {
        out.end(() => resolve())
        out.on('error', reject)
      })
    } catch (streamErr) {
      out.destroy()
      throw streamErr
    }

    installState = {
      ...installState,
      status: 'verifying',
      percent: 100,
      message: 'Verificando integridade do arquivo…'
    }

    // Validate Windows PE signature ("MZ")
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

    // Verify SHA-256 against official SHA256SUMS.txt when available
    const actualHash = hash.digest('hex').toLowerCase()
    let verifiedSha256: boolean | null = null
    if (expectedHash) {
      if (actualHash !== expectedHash) {
        throw new AppError(
          'Falha na verificação SHA-256: o arquivo baixado não corresponde ao hash oficial.',
          502
        )
      }
      verifiedSha256 = true
    }

    if (!options.skipSpawn && targetVersion) {
      const fileVersion = await new Promise<string>((resolve, reject) => {
        execFile('powershell.exe', [
          '-NoProfile', '-NonInteractive', '-Command',
          '[System.Diagnostics.FileVersionInfo]::GetVersionInfo($env:CATHUB_VERIFY_UPDATE).FileVersion'
        ], {
          windowsHide: true, timeout: 15000,
          env: { ...process.env, CATHUB_VERIFY_UPDATE: destPath }
        }, (error, stdout) => error ? reject(error) : resolve(stdout.trim()))
      })
      validateInstallerVersion(fileVersion, targetVersion)
    }
    controller.signal.throwIfAborted()

    installState = {
      ...installState,
      status: 'launching',
      verifiedSha256,
      message:
        mode === 'silent'
          ? 'Aplicando atualização… o CatHub será reiniciado automaticamente.'
          : 'Abrindo instalador…'
    }

    if (!options.skipSpawn) {
      const desktopExe = process.env.CATHUB_DESKTOP_EXE
      if (!desktopExe) throw new AppError('Reinstale o CatHub com o novo instalador para habilitar a atualização direta.', 400)
      const args = desktopInstallerArguments({
        mode, desktopExe, dataDir: options.dataDir || DATA_DIR, uploadDir: UPLOAD_DIR,
        runtimeBase: process.env.CATHUB_RUNTIME_BASE || join(dirname(desktopExe), 'runtime'),
        tailscaleIp: process.env.TAILSCALE_IP, portalUrl: process.env.CATHUB_UPDATE_PORTAL_URL
      })
      writeFileSync(join(options.dataDir || DATA_DIR, 'updates-install-result.json'), JSON.stringify({ status: 'launching', version: targetVersion, error: '' }))
      await new Promise<void>((resolve, reject) => {
        execFile(desktopExe, ['--launch-update', destPath, ...args], { windowsHide: true }, (error) => error ? reject(error) : resolve())
      })
    }

    installState = {
      ...installState,
      status: options.skipSpawn ? 'done' : 'launching',
      verifiedSha256,
      message:
        mode === 'silent'
          ? 'Instalação em andamento. A versão será confirmada após reiniciar o CatHub.'
          : 'Instalador aberto. Conclua a instalação para atualizar o aplicativo.'
    }

    logInfo('updates.install', 'Instalador de atualização iniciado', {
      destPath,
      mode,
      verifiedSha256
    })
    return { ok: true, filePath: destPath, mode, verifiedSha256, launching: true }
  } catch (err) {
    try {
      if (existsSync(destPath)) unlinkSync(destPath)
    } catch {
      // ignore cleanup error
    }
    const aborted =
      controller.signal.aborted ||
      (err instanceof Error && (err.name === 'AbortError' || err.message === 'ABORTED'))
    if (aborted) {
      installState = {
        ...installState,
        status: 'cancelled',
        message: 'Download cancelado.',
        error: ''
      }
      throw new AppError('Download cancelado.', 409)
    }
    const message =
      err instanceof AppError
        ? err.message
        : 'Não foi possível baixar o instalador de atualização.'
    installState = {
      ...installState,
      status: 'error',
      message: '',
      error: message
    }
    logError('updates.install', 'Erro ao baixar/validar instalador', err)
    if (err instanceof AppError) throw err
    throw new AppError(message, 502)
  } finally {
    if (activeInstallController === controller) {
      activeInstallController = null
    }
  }
}

export function startDesktopUpdateInstall(options: {
  downloadUrl?: string
  assetName?: string
  checksumUrl?: string
  version?: string
  mode?: 'silent' | 'interactive'
  dataDir?: string
  fetcher?: FetchLike
}) {
  if (process.platform !== 'win32') {
    throw new AppError(
      'Atualização automática em 1 clique está disponível apenas no Windows Desktop.',
      400
    )
  }
  if (activeInstallController) {
    throw new AppError('Já existe uma atualização em andamento.', 409)
  }
  const cfg = readUpdateConfig(options.dataDir)
  if (options.downloadUrl && !isAllowedUpdateDownloadUrl(options.downloadUrl, cfg)) {
    throw new AppError(
      'URL de download não pertence ao repositório GitHub nem ao Portal Vercel configurado.',
      400
    )
  }
  void installDesktopUpdate(options).catch(() => {
    /* Error state is tracked in installState and logged inside installDesktopUpdate. */
  })
  return getUpdateInstallState()
}
