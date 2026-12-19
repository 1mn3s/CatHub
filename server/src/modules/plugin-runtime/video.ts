import { execFile, spawn } from 'node:child_process'
import type { ChildProcess } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, statSync } from 'node:fs'
import { homedir, platform } from 'node:os'
import { extname, join } from 'node:path'
import { promisify } from 'node:util'
import { DATA_DIR } from '../../config.js'
import { AppError } from '../../http/errors.js'
import { assertOutboundUrlAllowed, safeOutboundFetch } from '../../http/outbound-policy.js'
import { workspaceServiceFor, workspaceStoreFor } from '../local-workspace/routes.js'
import { getPlugin } from '../plugins/service.js'
import { initialVideoProgress, parseVideoProgress } from './video-progress.js'
import type { VideoDownloadProgress } from './video-progress.js'

type DownloadOptions = {
  allowLocalhost?: boolean
  resolveDns?: boolean
  fetchFn?: typeof fetch
  onProgress?: (progress: VideoDownloadProgress) => void
  signal?: AbortSignal
}

const execFileAsync = promisify(execFile)
const MAX_CONCURRENT_RESOLVES = 2
let activeResolves = 0
const CAP_CACHE_TTL_MS = 5 * 60_000
let cachedYtDlp: { value: BinaryInvocation; at: number } | null = null
let cachedFfmpeg: { value: { available: boolean; version: string | null }; at: number } | null = null

function videoTempRoot(): string {
  const dir = join(DATA_DIR, '.cathub', 'tmp-video')
  mkdirSync(dir, { recursive: true })
  return dir
}

export function cleanupOrphanVideoTempDirs(): void {
  const root = join(DATA_DIR, '.cathub', 'tmp-video')
  if (!existsSync(root)) return
  try {
    for (const name of readdirSync(root)) {
      if (!name.startsWith('cathub-video-')) continue
      try {
        rmSync(join(root, name), { recursive: true, force: true })
      } catch {
        /* ignore locked/busy entries */
      }
    }
  } catch {
    /* ignore */
  }
}

function killProcessTree(child: ChildProcess): void {
  const pid = child.pid
  if (!pid) return
  try {
    if (process.platform === 'win32') {
      const killer = spawn('taskkill', ['/PID', String(pid), '/T', '/F'], {
        windowsHide: true,
        stdio: 'ignore'
      })
      killer.unref()
    } else {
      try {
        process.kill(-pid, 'SIGTERM')
      } catch {
        try { child.kill('SIGTERM') } catch { /* ignore */ }
      }
      setTimeout(() => {
        try { process.kill(-pid, 'SIGKILL') } catch { /* ignore */ }
      }, 1000).unref()
    }
  } catch {
    try { child.kill('SIGKILL') } catch { /* ignore */ }
  }
}

function safeRemoveTempDir(dir: string): void {
  try {
    rmSync(dir, { recursive: true, force: true })
  } catch {
    setTimeout(() => {
      try { rmSync(dir, { recursive: true, force: true }) } catch { /* ignore */ }
    }, 1500).unref()
  }
}

const VIDEO_EXT_TO_MIME: Record<string, string> = {
  mp4: 'video/mp4',
  webm: 'video/webm',
  m4v: 'video/mp4',
  mov: 'video/quicktime',
  ogv: 'video/ogg',
  mkv: 'video/x-matroska',
  avi: 'video/x-msvideo',
  ts: 'video/mp2t',
  '3gp': 'video/3gpp',
  flv: 'video/x-flv'
}

const MIME_TO_EXT: Record<string, string> = {
  'video/mp4': 'mp4',
  'video/webm': 'webm',
  'video/quicktime': 'mov',
  'video/x-m4v': 'm4v',
  'video/ogg': 'ogv',
  'video/x-matroska': 'mkv',
  'video/x-msvideo': 'avi',
  'video/mp2t': 'ts',
  'video/3gpp': '3gp',
  'video/x-flv': 'flv'
}

const ALLOWED_COOKIE_BROWSERS = new Set([
  'chrome',
  'edge',
  'firefox',
  'brave',
  'opera',
  'vivaldi',
  'safari',
  'chromium'
])

const BROWSER_USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'

const MAX_VIDEO_BYTES = 4096 * 1024 * 1024 // 4 GB safety cap
const MAX_HTML_SNIFF_BYTES = 512 * 1024

export type VideoQuality = '480' | '720' | '1080' | 'best'
export type CookieBrowser =
  | ''
  | 'chrome'
  | 'edge'
  | 'firefox'
  | 'brave'
  | 'opera'
  | 'vivaldi'
  | 'safari'
  | 'chromium'

export type VideoRecord = {
  id: string
  title: string
  fileName: string
  mimeType: string
  size: number
  src: string
  sourceUrl: string | null
  duration: number | null
  uploader: string | null
  createdAt: string
}

type StoredVideoMeta = {
  title: string
  fileName: string
  mimeType: string
  sourceUrl: string | null
  duration: number | null
  uploader: string | null
  createdAt: string
}

export function requireCatVideoEnabled(userId: string): void {
  const plugin = getPlugin(userId, 'catvideo')
  if (!plugin.installed || !plugin.enabled) {
    throw new AppError(
      'Instale e ative o plugin CatVideo na Central de Plugins para baixar e gerenciar vídeos.',
      403
    )
  }
}

async function probeBinary(
  cmd: string,
  args: string[]
): Promise<{ available: boolean; version: string | null }> {
  try {
    const { stdout, stderr } = await execFileAsync(cmd, args, {
      timeout: 3000,
      windowsHide: true,
      maxBuffer: 128 * 1024
    })
    const firstLine =
      (stdout || stderr || '')
        .split(/\r?\n/)
        .find((l) => l.trim())
        ?.trim() ?? null
    return { available: true, version: firstLine ? firstLine.slice(0, 140) : 'detected' }
  } catch {
    return { available: false, version: null }
  }
}

type BinaryInvocation = {
  cmd: string
  prefixArgs: string[]
  available: boolean
  version: string | null
}

async function resolveYtDlp(): Promise<BinaryInvocation> {
  if (cachedYtDlp && Date.now() - cachedYtDlp.at < CAP_CACHE_TTL_MS) {
    return cachedYtDlp.value
  }
  const candidates: Array<{ cmd: string; prefixArgs: string[] }> = [{ cmd: 'yt-dlp', prefixArgs: [] }]
  const os = platform()
  if (os === 'win32') {
    const localAppData = process.env.LOCALAPPDATA || ''
    const home = homedir()
    const winPaths = [
      localAppData ? join(localAppData, 'Microsoft', 'WinGet', 'Links', 'yt-dlp.exe') : '',
      home ? join(home, 'scoop', 'shims', 'yt-dlp.exe') : '',
      home ? join(home, '.local', 'bin', 'yt-dlp.exe') : ''
    ].filter((p) => p && existsSync(p))
    for (const p of winPaths) candidates.push({ cmd: p, prefixArgs: [] })
    candidates.push({ cmd: 'py', prefixArgs: ['-m', 'yt_dlp'] })
    candidates.push({ cmd: 'python', prefixArgs: ['-m', 'yt_dlp'] })
  } else {
    const home = homedir()
    const unixPaths = [
      home ? join(home, '.local', 'bin', 'yt-dlp') : '',
      '/usr/local/bin/yt-dlp',
      '/opt/homebrew/bin/yt-dlp'
    ].filter((p) => p && existsSync(p))
    for (const p of unixPaths) candidates.push({ cmd: p, prefixArgs: [] })
    candidates.push({ cmd: 'python3', prefixArgs: ['-m', 'yt_dlp'] })
  }

  for (const candidate of candidates) {
    const res = await probeBinary(candidate.cmd, [...candidate.prefixArgs, '--version'])
    if (res.available) {
      const value = { ...candidate, available: true, version: res.version }
      cachedYtDlp = { value, at: Date.now() }
      return value
    }
  }
  const value = { cmd: 'yt-dlp', prefixArgs: [], available: false, version: null }
  cachedYtDlp = { value, at: Date.now() }
  return value
}

async function resolveFfmpeg(): Promise<{ available: boolean; version: string | null }> {
  if (cachedFfmpeg && Date.now() - cachedFfmpeg.at < CAP_CACHE_TTL_MS) {
    return cachedFfmpeg.value
  }
  const value = await probeBinary('ffmpeg', ['-version'])
  cachedFfmpeg = { value, at: Date.now() }
  return value
}

export async function probeVideoCapabilities() {
  const [ytDlp, ffmpeg] = await Promise.all([resolveYtDlp(), resolveFfmpeg()])
  const os = platform()
  const installHint =
    os === 'win32'
      ? 'winget install yt-dlp.yt-dlp'
      : os === 'darwin'
        ? 'brew install yt-dlp'
        : 'sudo pacman -S yt-dlp  # ou: pip install -U yt-dlp'
  return {
    ytDlp: { available: ytDlp.available, version: ytDlp.version },
    ffmpeg,
    platform: os,
    installHint,
    supportedDirectExtensions: Object.keys(VIDEO_EXT_TO_MIME),
    supportedCookieBrowsers: [...ALLOWED_COOKIE_BROWSERS]
  }
}

function sanitizeTitle(raw: unknown, fallback: string): string {
  const cleaned =
    typeof raw === 'string'
      ? raw
          .replace(/[\r\n\t]+/g, ' ')
          .trim()
          .slice(0, 200)
      : ''
  return cleaned || fallback
}

function sanitizeFileName(base: string, ext: string): string {
  const safeBase = base
    .replace(/[\\/*?:"<>|\r\n]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 140)
  const cleanExt = ext.replace(/^\./, '').toLowerCase()
  const finalExt = VIDEO_EXT_TO_MIME[cleanExt] ? cleanExt : 'mp4'
  return `${safeBase || 'video'}.${finalExt}`
}

function normalizeSourceUrl(raw: unknown): string | null {
  if (typeof raw !== 'string') return null
  const trimmed = raw.trim()
  if (!trimmed || trimmed.length > 1800) return null
  try {
    const parsed = new URL(trimmed)
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') return parsed.toString()
  } catch {}
  return null
}

function normalizeQuality(raw: unknown): VideoQuality {
  if (raw === '480' || raw === '720' || raw === '1080' || raw === 'best') return raw
  return '720'
}

function normalizeCookieBrowser(raw: unknown): CookieBrowser {
  if (typeof raw !== 'string') return ''
  const clean = raw.trim().toLowerCase()
  return ALLOWED_COOKIE_BROWSERS.has(clean) ? (clean as CookieBrowser) : ''
}

function decodeHtmlAttr(raw: string): string {
  return raw
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .trim()
}

export function extractVideoUrlsFromHtml(html: string, baseUrl: string): {
  title: string | null
  candidates: string[]
} {
  const titleMatch =
    html.match(/<meta[^>]+(?:property|name)=["']og:title["'][^>]+content=["']([^"']{1,300})["']/i) ||
    html.match(/<title[^>]*>([^<]{1,300})<\/title>/i)
  const title = titleMatch ? decodeHtmlAttr(titleMatch[1]) : null

  const found = new Set<string>()
  const add = (raw: string | undefined) => {
    if (!raw) return
    const cleaned = decodeHtmlAttr(raw)
    if (!cleaned || cleaned.startsWith('blob:') || cleaned.startsWith('data:')) return
    try {
      const resolved = new URL(cleaned, baseUrl)
      if (resolved.protocol === 'http:' || resolved.protocol === 'https:') {
        found.add(resolved.toString())
      }
    } catch {}
  }

  const patterns = [
    /<meta[^>]+(?:property|name)=["'](?:og:video:secure_url|og:video:url|og:video|twitter:player:stream)["'][^>]+content=["']([^"']+)["']/gi,
    /<meta[^>]+content=["']([^"']+)["'][^>]+(?:property|name)=["'](?:og:video:secure_url|og:video:url|og:video|twitter:player:stream)["']/gi,
    /<video[^>]+src=["']([^"']+)["']/gi,
    /<source[^>]+src=["']([^"']+)["'][^>]*>/gi
  ]

  for (const re of patterns) {
    let match: RegExpExecArray | null
    while ((match = re.exec(html)) !== null) {
      add(match[1])
      if (found.size >= 12) break
    }
  }

  return { title, candidates: [...found] }
}

function looksLikeDirectVideoUrl(url: URL): string | null {
  const ext = extname(url.pathname).replace(/^\./, '').toLowerCase()
  return VIDEO_EXT_TO_MIME[ext] ? ext : null
}

async function saveVideoMetadata(
  userId: string,
  id: string,
  meta: StoredVideoMeta
): Promise<void> {
  const store = workspaceStoreFor(userId)
  await store.transaction(() => {
    const index = store.read<Record<string, StoredVideoMeta>>('videos/index.json', {})
    index[id] = meta
    store.write('videos/index.json', index)
  })
}

export function listVideos(userId: string): VideoRecord[] {
  const store = workspaceStoreFor(userId)
  const videoIndex = store.read<Record<string, StoredVideoMeta>>('videos/index.json', {})
  const assetIndex = store.read<Record<string, { name: string; size: number }>>(
    'assets/index.json',
    {}
  )

  const out: VideoRecord[] = []
  const seen = new Set<string>()

  for (const [id, meta] of Object.entries(videoIndex)) {
    const asset = assetIndex[id]
    if (!asset) continue
    seen.add(id)
    out.push({
      id,
      title: meta.title || asset.name,
      fileName: meta.fileName || asset.name,
      mimeType: meta.mimeType || 'video/mp4',
      size: asset.size,
      src: `/api/workspace/assets/${encodeURIComponent(id)}?inline=1`,
      sourceUrl: meta.sourceUrl || null,
      duration: typeof meta.duration === 'number' && Number.isFinite(meta.duration) ? meta.duration : null,
      uploader: meta.uploader || null,
      createdAt: meta.createdAt || new Date(0).toISOString()
    })
  }

  for (const [id, asset] of Object.entries(assetIndex)) {
    if (seen.has(id)) continue
    const ext = extname(asset.name).replace(/^\./, '').toLowerCase()
    const mimeType = VIDEO_EXT_TO_MIME[ext]
    if (!mimeType) continue
    out.push({
      id,
      title: asset.name.replace(/\.[^.]+$/, '') || asset.name,
      fileName: asset.name,
      mimeType,
      size: asset.size,
      src: `/api/workspace/assets/${encodeURIComponent(id)}?inline=1`,
      sourceUrl: null,
      duration: null,
      uploader: null,
      createdAt: new Date(0).toISOString()
    })
  }

  out.sort((a, b) => b.createdAt.localeCompare(a.createdAt))
  return out
}

export async function registerUploadedVideo(
  userId: string,
  rawBody: unknown
): Promise<VideoRecord> {
  const body =
    rawBody && typeof rawBody === 'object' && !Array.isArray(rawBody)
      ? (rawBody as Record<string, unknown>)
      : {}
  const assetId = typeof body.assetId === 'string' ? body.assetId.trim() : ''
  if (!assetId || !/^[a-zA-Z0-9_-]{1,100}$/.test(assetId)) {
    throw new AppError('ID de anexo de vídeo inválido', 400)
  }

  const asset = await workspaceServiceFor(userId).assetInfo(assetId)
  const ext = extname(asset.name).replace(/^\./, '').toLowerCase()
  const mimeType =
    typeof body.mimeType === 'string' && /^video\/[a-z0-9.+-]{1,40}$/i.test(body.mimeType)
      ? body.mimeType.toLowerCase()
      : VIDEO_EXT_TO_MIME[ext] || 'video/mp4'

  const meta: StoredVideoMeta = {
    title: sanitizeTitle(body.title, asset.name.replace(/\.[^.]+$/, '') || 'Vídeo local'),
    fileName: asset.name,
    mimeType,
    sourceUrl: normalizeSourceUrl(body.sourceUrl),
    duration:
      typeof body.duration === 'number' && Number.isFinite(body.duration) && body.duration >= 0
        ? Math.round(body.duration)
        : null,
    uploader: typeof body.uploader === 'string' ? body.uploader.trim().slice(0, 120) || null : null,
    createdAt: new Date().toISOString()
  }

  await saveVideoMetadata(userId, assetId, meta)
  return {
    id: assetId,
    title: meta.title,
    fileName: meta.fileName,
    mimeType: meta.mimeType,
    size: asset.size,
    src: `/api/workspace/assets/${encodeURIComponent(assetId)}?inline=1`,
    sourceUrl: meta.sourceUrl,
    duration: meta.duration,
    uploader: meta.uploader,
    createdAt: meta.createdAt
  }
}

export async function deleteVideo(userId: string, id: string) {
  if (!/^[a-zA-Z0-9_-]{1,100}$/.test(id)) throw new AppError('ID de vídeo inválido', 400)
  const store = workspaceStoreFor(userId)
  await store.transaction(() => {
    const index = store.read<Record<string, StoredVideoMeta>>('videos/index.json', {})
    if (Object.hasOwn(index, id)) {
      delete index[id]
      store.write('videos/index.json', index)
    }
  })
  return workspaceServiceFor(userId).deleteAsset(id)
}

function limitByteStream(
  source: ReadableStream<Uint8Array>,
  maxBytes: number,
  onBytes?: (bytes: number) => void
): ReadableStream<Uint8Array> {
  let seen = 0
  return source.pipeThrough(
    new TransformStream<Uint8Array, Uint8Array>({
      transform(chunk, controller) {
        seen += chunk.byteLength
        if (seen > maxBytes) {
          controller.error(
            new AppError(`Vídeo excede o limite de ${Math.round(maxBytes / (1024 * 1024))} MB`, 413)
          )
          return
        }
        onBytes?.(seen)
        controller.enqueue(chunk)
      }
    })
  )
}

async function downloadDirectVideo(
  userId: string,
  url: string,
  customTitle: string | null,
  options?: DownloadOptions & {
    allowHtmlExtract?: boolean
    referer?: string
  }
): Promise<VideoRecord | null> {
  const controller = new AbortController()
  const onExternalAbort = () => controller.abort()
  if (options?.signal) {
    if (options.signal.aborted) throw new AppError('Download cancelado.', 499 as 400)
    options.signal.addEventListener('abort', onExternalAbort, { once: true })
  }
  const timer = setTimeout(() => controller.abort(), 10 * 60 * 1000)
  try {
    const parsedInitial = new URL(url)
    const { response, finalUrl } = await safeOutboundFetch(
      url,
      {
        method: 'GET',
        headers: {
          'user-agent': BROWSER_USER_AGENT,
          accept: 'video/*,text/html,application/xhtml+xml,*/*;q=0.8',
          referer: options?.referer || `${parsedInitial.origin}/`
        },
        signal: controller.signal
      },
      {
        allowLocalhost: options?.allowLocalhost,
        resolveDns: options?.resolveDns,
        fetchFn: options?.fetchFn
      }
    )

    if (!response.ok || !response.body) {
      return null
    }

    const rawMime = (response.headers.get('content-type') || '').split(';')[0].trim().toLowerCase()
    const urlExt = looksLikeDirectVideoUrl(new URL(finalUrl))
    const mimeExt = MIME_TO_EXT[rawMime]
    const isVideoResponse = Boolean(mimeExt || (urlExt && (rawMime === '' || rawMime === 'application/octet-stream' || rawMime.startsWith('video/'))))

    if (!isVideoResponse) {
      if (options?.allowHtmlExtract && (rawMime === 'text/html' || rawMime === 'application/xhtml+xml')) {
        const reader = response.body.getReader()
        const chunks: Uint8Array[] = []
        let readBytes = 0
        try {
          while (readBytes < MAX_HTML_SNIFF_BYTES) {
            const { done, value } = await reader.read()
            if (done) break
            if (value) {
              chunks.push(value)
              readBytes += value.byteLength
            }
          }
        } finally {
          await reader.cancel().catch(() => {})
          reader.releaseLock()
        }
        const html = Buffer.concat(chunks).toString('utf8')
        const extracted = extractVideoUrlsFromHtml(html, finalUrl)
        for (const candidate of extracted.candidates) {
          if (candidate === url || candidate === finalUrl) continue
          try {
            await assertOutboundUrlAllowed(candidate, {
              allowLocalhost: options?.allowLocalhost,
              resolveDns: options?.resolveDns
            })
            const result = await downloadDirectVideo(
              userId,
              candidate,
              customTitle || extracted.title,
              { ...options, allowHtmlExtract: false, referer: finalUrl }
            )
            if (result) return { ...result, sourceUrl: url }
          } catch {
            /* try next candidate */
          }
        }
        return null
      }
      await response.body.cancel().catch(() => {})
      return null
    }

    const contentLength = Number(response.headers.get('content-length') || 0)
    if (Number.isFinite(contentLength) && contentLength > MAX_VIDEO_BYTES) {
      await response.body.cancel().catch(() => {})
      throw new AppError('O vídeo ultrapassa o limite de 4 GB.', 413)
    }

    const ext = mimeExt || urlExt || 'mp4'
    const mimeType = VIDEO_EXT_TO_MIME[ext] || 'video/mp4'
    const urlPathName = decodeURIComponent(new URL(finalUrl).pathname.split('/').pop() || '')
    const fallbackTitle = urlPathName.replace(/\.[^.]+$/, '') || 'Vídeo baixado'
    const title = sanitizeTitle(customTitle, fallbackTitle)
    const fileName = sanitizeFileName(title, ext)

    const started = Date.now()
    let lastProgressAt = 0
    const totalBytes = Number.isFinite(contentLength) && contentLength > 0 ? contentLength : null
    options?.onProgress?.({ ...initialVideoProgress(), stage: 'downloading', totalBytes })
    const saved = await workspaceServiceFor(userId).saveAssetStream(
      limitByteStream(response.body, MAX_VIDEO_BYTES, (downloadedBytes) => {
        const nowMs = Date.now()
        if (nowMs - lastProgressAt < 250 && (!totalBytes || downloadedBytes < totalBytes)) return
        lastProgressAt = nowMs
        const speed = downloadedBytes / Math.max(0.001, (nowMs - started) / 1000)
        options?.onProgress?.({
          stage: 'downloading', downloadedBytes, totalBytes,
          speedBytesPerSecond: speed,
          etaSeconds: totalBytes ? Math.max(0, (totalBytes - downloadedBytes) / speed) : null
        })
      }),
      fileName
    )
    options?.onProgress?.({ ...initialVideoProgress(), stage: 'saving' })
    try {
      const info = await workspaceServiceFor(userId).assetInfo(saved.id)
      const meta: StoredVideoMeta = {
        title,
        fileName,
        mimeType,
        sourceUrl: url,
        duration: null,
        uploader: new URL(finalUrl).hostname,
        createdAt: new Date().toISOString()
      }
      await saveVideoMetadata(userId, saved.id, meta)
      return {
        id: saved.id,
        title: meta.title,
        fileName: meta.fileName,
        mimeType: meta.mimeType,
        size: info.size,
        src: `/api/workspace/assets/${encodeURIComponent(saved.id)}?inline=1`,
        sourceUrl: meta.sourceUrl,
        duration: null,
        uploader: meta.uploader,
        createdAt: meta.createdAt
      }
    } catch (error) {
      await workspaceServiceFor(userId).deleteAsset(saved.id).catch(() => {})
      throw error
    }
  } finally {
    clearTimeout(timer)
    options?.signal?.removeEventListener('abort', onExternalAbort)
  }
}

function buildYtDlpFormat(quality: VideoQuality, hasFfmpeg: boolean): string {
  const cap = quality === 'best' ? '' : `[height<=${quality}]`
  if (hasFfmpeg) {
    return `bestvideo[ext=mp4]${cap}+bestaudio[ext=m4a]/best[ext=mp4]${cap}/bestvideo${cap}+bestaudio/best${cap}/best`
  }
  return `best[ext=mp4]${cap}/best[ext=webm]${cap}/best${cap}/best`
}

export async function downloadVideoFromUrl(
  userId: string,
  rawBody: unknown,
  options?: DownloadOptions
): Promise<VideoRecord> {
  options?.onProgress?.(initialVideoProgress())
  const body =
    rawBody && typeof rawBody === 'object' && !Array.isArray(rawBody)
      ? (rawBody as Record<string, unknown>)
      : {}
  const rawUrl = typeof body.url === 'string' ? body.url.trim() : ''
  if (!rawUrl) throw new AppError('Informe a URL do vídeo para baixar.', 400)

  await assertOutboundUrlAllowed(rawUrl, {
    allowLocalhost: options?.allowLocalhost,
    resolveDns: options?.resolveDns
  })

  const customTitle = typeof body.title === 'string' ? body.title.trim() || null : null
  const quality = normalizeQuality(body.quality)
  const cookiesFromBrowser = normalizeCookieBrowser(body.cookiesFromBrowser)
  const parsedUrl = new URL(rawUrl)

  // 1. Direct video file (.mp4/.webm/.mov/.m4v/.ogv/.mkv or video/* response) works without yt-dlp
  if (looksLikeDirectVideoUrl(parsedUrl)) {
    const direct = await downloadDirectVideo(userId, rawUrl, customTitle, options)
    if (direct) return direct
  }

  // 2. Check yt-dlp availability for YouTube, Vimeo, social/research video pages
  const [ytDlp, ffmpeg] = await Promise.all([resolveYtDlp(), resolveFfmpeg()])
  if (!ytDlp.available) {
    // Try direct video stream OR HTML <video> / og:video extraction before requiring yt-dlp
    const directFallback = await downloadDirectVideo(userId, rawUrl, customTitle, {
      ...options,
      allowHtmlExtract: true
    })
    if (directFallback) return directFallback

    const caps = await probeVideoCapabilities()
    throw new AppError(
      `yt-dlp não encontrado neste computador. Instale com "${caps.installHint}" para baixar vídeos de sites como YouTube/Vimeo/Instagram/TikTok, ou use links diretos (.mp4/.webm) e upload local.`,
      400
    )
  }

  const tmpDir = mkdtempSync(join(videoTempRoot(), 'cathub-video-'))
  try {
    if (options?.signal?.aborted) throw new AppError('Download cancelado.', 400)
    const args = [
      ...ytDlp.prefixArgs,
      '--no-playlist',
      '--no-warnings',
      '--restrict-filenames',
      '--max-filesize',
      '4G',
      '--retries',
      '4',
      '--fragment-retries',
      '4',
      '--extractor-retries',
      '3',
      '--concurrent-fragments',
      '4',
      '--geo-bypass',
      '--no-simulate',
      '--print',
      'after_move:{"title":%(title|null)j,"duration":%(duration|null)j,"uploader":%(uploader|null)j,"channel":%(channel|null)j,"webpage_url":%(webpage_url|null)j}',
      '--progress',
      '--newline',
      '--progress-delta',
      '1',
      '--progress-template',
      'download:cathub-progress:{"status":%(progress.status|null)j,"downloaded_bytes":%(progress.downloaded_bytes|0)j,"total_bytes":%(progress.total_bytes|null)j,"total_bytes_estimate":%(progress.total_bytes_estimate|null)j,"speed":%(progress.speed|null)j,"eta":%(progress.eta|null)j}',
      '--progress-template',
      'postprocess:cathub-progress:{"status":"processing"}',
      ...(cookiesFromBrowser ? ['--cookies-from-browser', cookiesFromBrowser] : []),
      '-f',
      buildYtDlpFormat(quality, ffmpeg.available),
      ...(ffmpeg.available ? ['--merge-output-format', 'mp4', '--remux-video', 'mp4'] : []),
      '-o',
      join(tmpDir, 'video.%(ext)s'),
      '--',
      rawUrl
    ]

    let infoJson: Record<string, unknown> = {}
    try {
      infoJson = await new Promise<Record<string, unknown>>((resolve, reject) => {
        const child = spawn(ytDlp.cmd, args, {
          windowsHide: true,
          detached: process.platform !== 'win32',
          stdio: ['ignore', 'pipe', 'pipe']
        })
        let settled = false
        let timedOut = false
        let aborted = false
        let lastJson: Record<string, unknown> = {}
        let stderrTail = ''

        const finish = (err?: Error) => {
          if (settled) return
          settled = true
          clearTimeout(timeoutId)
          options?.signal?.removeEventListener('abort', onAbort)
          if (err) reject(err)
          else resolve(lastJson)
        }

        const onAbort = () => {
          aborted = true
          killProcessTree(child)
          finish(new AppError('Download cancelado.', 400))
        }
        if (options?.signal) {
          if (options.signal.aborted) {
            onAbort()
            return
          }
          options.signal.addEventListener('abort', onAbort, { once: true })
        }

        const timeoutId = setTimeout(() => {
          timedOut = true
          killProcessTree(child)
          finish(new Error('Tempo limite de 15 minutos excedido ao baixar o vídeo.'))
        }, 15 * 60 * 1000)

        const handleLine = (line: string, isStdout: boolean) => {
          const trimmed = line.trim()
          if (!trimmed) return
          const progress = parseVideoProgress(trimmed)
          if (progress) {
            options?.onProgress?.(progress)
            return
          }
          if (isStdout && trimmed.startsWith('{') && trimmed.endsWith('}')) {
            try {
              const parsed = JSON.parse(trimmed)
              if (parsed && typeof parsed === 'object') {
                lastJson = parsed as Record<string, unknown>
              }
            } catch { /* ignore non-JSON stdout lines */ }
          } else if (!isStdout) {
            stderrTail = (stderrTail + '\n' + trimmed).slice(-16 * 1024)
          }
        }

        for (const [stream, isStdout] of [
          [child.stdout, true] as const,
          [child.stderr, false] as const
        ]) {
          let pending = ''
          stream?.on('data', (chunk: string | Buffer) => {
            pending += chunk.toString()
            const lines = pending.split(/[\r\n]+/)
            pending = lines.pop() || ''
            for (const line of lines) handleLine(line, isStdout)
            if (pending.length > 64 * 1024) pending = ''
          })
          stream?.on('end', () => {
            if (pending) handleLine(pending, isStdout)
            pending = ''
          })
        }

        child.on('error', (err) => finish(err))
        child.on('close', (code) => {
          if (aborted) return
          if (timedOut) return
          if (code === 0) finish()
          else finish(Object.assign(new Error(`yt-dlp encerrou com código ${code}`), { stderr: stderrTail }))
        })
      })
    } catch (error) {
      if (options?.signal?.aborted || (error instanceof AppError && error.message === 'Download cancelado.')) {
        throw new AppError('Download cancelado.', 400)
      }
      // If yt-dlp fails on a regular web page, try direct/HTML video extraction as a rescue fallback.
      const htmlFallback = await downloadDirectVideo(userId, rawUrl, customTitle, {
        ...options,
        allowHtmlExtract: true
      }).catch(() => null)
      if (htmlFallback) return htmlFallback

      const err = error as { stderr?: string; message?: string }
      const detail = (err.stderr || err.message || 'Falha ao executar yt-dlp')
        .split(/\r?\n/)
        .filter((l) => l.trim())
        .slice(-3)
        .join(' ')
        .slice(0, 320)
      throw new AppError(`Não foi possível baixar o vídeo: ${detail}`, 502)
    }

    const downloadedFiles = readdirSync(tmpDir)
      .filter((name) => !name.endsWith('.part') && !name.endsWith('.ytdl') && !name.endsWith('.json'))
      .map((name) => ({ name, full: join(tmpDir, name), size: statSync(join(tmpDir, name)).size }))
      .filter((entry) => entry.size > 0)
      .sort((a, b) => b.size - a.size)

    const picked = downloadedFiles[0]
    if (!picked) {
      throw new AppError('O yt-dlp concluiu sem gerar um arquivo de vídeo reproduzível.', 502)
    }
    if (picked.size > MAX_VIDEO_BYTES) {
      throw new AppError('O vídeo baixado ultrapassa o limite de 4 GB.', 413)
    }

    const ext = extname(picked.name).replace(/^\./, '').toLowerCase()
    const mimeType = VIDEO_EXT_TO_MIME[ext] || 'video/mp4'
    const title = sanitizeTitle(
      customTitle || infoJson.title,
      picked.name.replace(/\.[^.]+$/, '') || 'Vídeo baixado'
    )
    const fileName = sanitizeFileName(title, ext)
    const duration =
      typeof infoJson.duration === 'number' && Number.isFinite(infoJson.duration)
        ? Math.round(infoJson.duration)
        : null
    const uploader =
      typeof infoJson.uploader === 'string'
        ? infoJson.uploader.trim().slice(0, 120) || null
        : typeof infoJson.channel === 'string'
          ? infoJson.channel.trim().slice(0, 120) || null
          : null
    const sourceUrl = normalizeSourceUrl(infoJson.webpage_url) || rawUrl

    options?.onProgress?.({ ...initialVideoProgress(), stage: 'saving' })
    const saved = await workspaceServiceFor(userId).saveAssetFromFile(picked.full, fileName)
    try {
      const assetInfo = await workspaceServiceFor(userId).assetInfo(saved.id)

      const meta: StoredVideoMeta = {
        title,
        fileName,
        mimeType,
        sourceUrl,
        duration,
        uploader,
        createdAt: new Date().toISOString()
      }
      await saveVideoMetadata(userId, saved.id, meta)

      return {
        id: saved.id,
        title: meta.title,
        fileName: meta.fileName,
        mimeType: meta.mimeType,
        size: assetInfo.size,
        src: `/api/workspace/assets/${encodeURIComponent(saved.id)}?inline=1`,
        sourceUrl: meta.sourceUrl,
        duration: meta.duration,
        uploader: meta.uploader,
        createdAt: meta.createdAt
      }
    } catch (error) {
      await workspaceServiceFor(userId).deleteAsset(saved.id).catch(() => {})
      throw error
    }
  } finally {
    safeRemoveTempDir(tmpDir)
  }
}

export async function resolvePlaylistUrls(
  rawBody: unknown,
  options?: { allowLocalhost?: boolean; resolveDns?: boolean; signal?: AbortSignal }
): Promise<{ title: string | null; items: Array<{ url: string; title: string }> }> {
  if (activeResolves >= MAX_CONCURRENT_RESOLVES) {
    throw new AppError('Muitas leituras de playlist em andamento. Aguarde um instante.', 429)
  }
  const body =
    rawBody && typeof rawBody === 'object' && !Array.isArray(rawBody)
      ? (rawBody as Record<string, unknown>)
      : {}
  const rawUrl = typeof body.url === 'string' ? body.url.trim() : ''
  if (!rawUrl) throw new AppError('Informe a URL da playlist para listar os vídeos.', 400)
  await assertOutboundUrlAllowed(rawUrl, options)

  const limit = Math.max(1, Math.min(25, Math.floor(Number(body.limit) || 15)))
  const cookiesFromBrowser = normalizeCookieBrowser(body.cookiesFromBrowser)
  const ytDlp = await resolveYtDlp()
  if (!ytDlp.available) {
    throw new AppError('Instale o yt-dlp para extrair vídeos de playlists.', 400)
  }

  activeResolves++
  try {
    const args = [
      ...ytDlp.prefixArgs,
      '--flat-playlist',
      '--dump-single-json',
      '--no-warnings',
      '--playlist-end',
      String(limit),
      ...(cookiesFromBrowser ? ['--cookies-from-browser', cookiesFromBrowser] : []),
      '--',
      rawUrl
    ]
    const { stdout } = await execFileAsync(ytDlp.cmd, args, {
      timeout: 60_000,
      windowsHide: true,
      maxBuffer: 4 * 1024 * 1024,
      signal: options?.signal
    })
    const parsed = JSON.parse(stdout) as {
      title?: string
      webpage_url?: string
      entries?: Array<{ url?: string; webpage_url?: string; id?: string; title?: string }>
    }
    const entries = Array.isArray(parsed.entries) ? parsed.entries : []
    const items: Array<{ url: string; title: string }> = []
    for (const entry of entries) {
      const candidate = entry.webpage_url || entry.url || ''
      let resolvedUrl = ''
      if (/^https?:\/\//i.test(candidate)) {
        resolvedUrl = candidate
      } else if (entry.id && /youtube\.com|youtu\.be/i.test(rawUrl)) {
        resolvedUrl = `https://www.youtube.com/watch?v=${encodeURIComponent(entry.id)}`
      }
      if (!resolvedUrl) continue
      items.push({
        url: resolvedUrl,
        title: sanitizeTitle(entry.title, `Vídeo ${items.length + 1}`)
      })
      if (items.length >= limit) break
    }
    if (!items.length) {
      return {
        title: sanitizeTitle(parsed.title, 'Vídeo'),
        items: [{ url: parsed.webpage_url || rawUrl, title: sanitizeTitle(parsed.title, 'Vídeo') }]
      }
    }
    return { title: typeof parsed.title === 'string' ? parsed.title.trim() || null : null, items }
  } catch (error) {
    if (error instanceof AppError) throw error
    throw new AppError('Não foi possível ler os vídeos desta playlist.', 502)
  } finally {
    activeResolves = Math.max(0, activeResolves - 1)
  }
}
