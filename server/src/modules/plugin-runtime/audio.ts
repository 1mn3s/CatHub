import { execFile, spawn } from 'node:child_process'
import type { ChildProcess } from 'node:child_process'
import { createHash, randomUUID } from 'node:crypto'
import {
  appendFileSync,
  closeSync,
  createWriteStream,
  existsSync,
  mkdirSync,
  openSync,
  readdirSync,
  readFileSync,
  readSync,
  renameSync,
  rmSync,
  statfsSync,
  statSync,
  unlinkSync,
  writeFileSync
} from 'node:fs'
import { cpus, freemem, platform, totalmem } from 'node:os'
import { dirname, extname, isAbsolute, join, resolve } from 'node:path'
import { promisify } from 'node:util'
import { DATA_DIR } from '../../config.js'
import { logInfo, logWarn } from '../../diagnostics/logger.js'
import { AppError } from '../../http/errors.js'
import { db } from '../../persistence/connection.js'
import { getPlugin } from '../plugins/service.js'
import {
  cancelResourceDownload,
  deleteInstalledResource,
  importManualResource,
  listResources,
  pauseResourceDownload,
  sha256File,
  startResourceDownload
} from '../resources/service.js'
import { safeResolveInside, sanitizeFileName } from '../resources/security.js'
import {
  estimateRecordingHours,
  formatTranscriptionMarkdown,
  formatTranscriptionSrt,
  formatTranscriptionTxt,
  formatTranscriptionVtt,
  parseDshowAudioDevices,
  parsePactlDetailedSources,
  parsePactlShortSources,
  parseWhisperDetectedLanguage,
  parseWhisperJsonOutput,
  parseWhisperProgress,
  validateGgmlHeader
} from './audio-format.js'
import type { AudioMarkerRecord, TranscriptSegment } from './audio-format.js'

const execFileAsync = promisify(execFile)

const VALID_ID = /^[a-f0-9-]{8,64}$/i
const ALLOWED_AUDIO_EXTS = new Set(['.opus', '.ogg', '.webm', '.mp3', '.wav', '.m4a', '.flac', '.aac'])
const EXT_TO_MIME: Record<string, string> = {
  '.opus': 'audio/opus',
  '.ogg': 'audio/ogg',
  '.webm': 'audio/webm',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.m4a': 'audio/mp4',
  '.flac': 'audio/flac',
  '.aac': 'audio/aac'
}
const MIME_TO_EXT: Record<string, string> = {
  'audio/webm': '.webm',
  'audio/webm;codecs=opus': '.webm',
  'audio/ogg': '.ogg',
  'audio/ogg;codecs=opus': '.ogg',
  'audio/opus': '.opus',
  'audio/mpeg': '.mp3',
  'audio/mp3': '.mp3',
  'audio/wav': '.wav',
  'audio/x-wav': '.wav',
  'audio/mp4': '.m4a',
  'audio/x-m4a': '.m4a',
  'audio/flac': '.flac',
  'audio/aac': '.aac'
}

const MIN_FREE_DISK_BYTES = 50 * 1024 * 1024 // 50 MB minimum safety margin

const WHISPER_MODEL_REQUIREMENTS: Record<
  string,
  { tier: 'tiny' | 'base' | 'small' | 'medium' | 'large'; minRamGb: number; recommendedRamGb: number; label: string }
> = {
  'cataudio-whisper-tiny': { tier: 'tiny', minRamGb: 1, recommendedRamGb: 2, label: 'Tiny (~390 MB RAM)' },
  'cataudio-whisper-base': { tier: 'base', minRamGb: 1.5, recommendedRamGb: 2, label: 'Base (~500 MB RAM)' },
  'cataudio-whisper-small': { tier: 'small', minRamGb: 2, recommendedRamGb: 4, label: 'Small (~1,0 GB RAM)' },
  'cataudio-whisper-medium': { tier: 'medium', minRamGb: 4, recommendedRamGb: 8, label: 'Medium (~2,6 GB RAM)' },
  'cataudio-whisper-large-v3-turbo': { tier: 'large', minRamGb: 6, recommendedRamGb: 12, label: 'Large v3 Turbo (~3,2 GB RAM)' }
}

export type AudioSourceKind = 'mic' | 'system' | 'both' | 'import'
export type CaptureEngineKind = 'browser' | 'pipewire' | 'pulseaudio' | 'wasapi' | 'dshow' | 'import'
export type RecordingStatus = 'recording' | 'paused' | 'ready' | 'interrupted'
export type TranscriptionStatus = 'none' | 'queued' | 'transcribing' | 'done' | 'error' | 'cancelled'

export type AudioRecordingRecord = {
  id: string
  title: string
  fileName: string
  mimeType: string
  source: AudioSourceKind
  captureEngine: CaptureEngineKind
  durationSec: number
  sizeBytes: number
  bitrateKbps: number
  status: RecordingStatus
  transcriptionStatus: TranscriptionStatus
  markerCount: number
  streamUrl: string
  downloadUrl: string
  createdAt: string
  updatedAt: string
}

export type TranscriptionRecord = {
  recordingId: string
  modelId: string
  modelName: string
  requestedLanguage: string
  detectedLanguage: string | null
  segments: TranscriptSegment[]
  fullText: string
  personalNotes: string
  durationSec: number
  createdAt: string
  updatedAt: string
}

export type TranscriptionJobState = {
  recordingId: string
  status: 'queued' | 'preparing' | 'transcribing' | 'saving' | 'done' | 'error' | 'cancelled'
  progress: number
  phase: string
  modelId: string
  modelName: string
  requestedLanguage: string
  detectedLanguage: string | null
  useGpu: boolean
  threads: number
  error: string | null
  startedAt: string
  updatedAt: string
}

type ActiveNativeCapture = {
  recordingId: string
  userId: string
  engine: 'pipewire' | 'pulseaudio' | 'dshow' | 'wasapi'
  source: AudioSourceKind
  micDevice: string | null
  systemDevice: string | null
  micVolume: number
  systemVolume: number
  bitrateKbps: number
  segments: string[]
  currentSegmentPath: string | null
  child: ChildProcess | null
  wasapiChild: ChildProcess | null
  status: 'recording' | 'paused'
  accumulatedSec: number
  segmentStartedAt: number | null
  level: number
  lastError: string | null
}

type ActiveTranscriptionJob = {
  state: TranscriptionJobState
  child: ChildProcess | null
  cancelled: boolean
  tempDir: string
}

const activeNativeCaptures = new Map<string, ActiveNativeCapture>()
const activeTranscriptionJobs = new Map<string, ActiveTranscriptionJob>()

function userHash(userId: string): string {
  return createHash('sha256').update(userId).digest('hex').slice(0, 16)
}

export function audioRootDir(): string {
  const dir = join(DATA_DIR, 'cataudio')
  mkdirSync(dir, { recursive: true })
  return dir
}

function userRecordingsDir(userId: string): string {
  const dir = join(audioRootDir(), userHash(userId), 'recordings')
  mkdirSync(dir, { recursive: true })
  return dir
}

function audioTempRoot(): string {
  const dir = join(audioRootDir(), 'tmp')
  mkdirSync(dir, { recursive: true })
  return dir
}

function assertValidId(id: string): string {
  const trimmed = String(id || '').trim()
  if (!VALID_ID.test(trimmed)) {
    throw new AppError('Identificador de gravação inválido', 400)
  }
  return trimmed
}

function killProcessTree(child: ChildProcess | null): void {
  if (!child?.pid) return
  const pid = child.pid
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
      }, 1200).unref()
    }
  } catch {
    try { child.kill('SIGKILL') } catch { /* ignore */ }
  }
}

function safeRm(target: string): void {
  try {
    rmSync(target, { recursive: true, force: true })
  } catch {
    setTimeout(() => {
      try { rmSync(target, { recursive: true, force: true }) } catch { /* ignore */ }
    }, 1500).unref()
  }
}

export function requireCatAudioEnabled(userId: string): void {
  try {
    const audioPlugin = getPlugin(userId, 'cataudio')
    if (audioPlugin.installed && audioPlugin.enabled) return
  } catch {
    // fall through
  }
  // Also allow legacy catmediastudio if installed and enabled
  try {
    const mediaSuite = getPlugin(userId, 'catmediastudio')
    if (mediaSuite.installed && mediaSuite.enabled) return
  } catch {
    // fall through
  }
  throw new AppError(
    'O plugin CatAudio precisa estar instalado e ativado para usar os recursos de áudio.',
    403
  )
}

export function getDiskSpaceInfo(targetDir?: string): {
  dir: string
  freeBytes: number
  totalBytes: number
  lowSpace: boolean
  estimatedHoursAt64k: number
} {
  const dir = targetDir || audioRootDir()
  mkdirSync(dir, { recursive: true })
  try {
    const stats = statfsSync(dir)
    const freeBytes = Number(stats.bavail) * Number(stats.bsize)
    const totalBytes = Number(stats.blocks) * Number(stats.bsize)
    return {
      dir,
      freeBytes,
      totalBytes,
      lowSpace: freeBytes < MIN_FREE_DISK_BYTES * 4,
      estimatedHoursAt64k: estimateRecordingHours(freeBytes, 64)
    }
  } catch {
    return {
      dir,
      freeBytes: 0,
      totalBytes: 0,
      lowSpace: false,
      estimatedHoursAt64k: 0
    }
  }
}

async function probeBinary(
  cmd: string,
  args: string[],
  timeoutMs = 2500
): Promise<{ available: boolean; path: string | null; version: string | null }> {
  try {
    const { stdout, stderr } = await execFileAsync(cmd, args, {
      timeout: timeoutMs,
      windowsHide: true,
      maxBuffer: 256 * 1024
    })
    const firstLine = (stdout || stderr || '').split(/\r?\n/).find((l) => l.trim())?.trim() ?? null
    return { available: true, path: cmd, version: firstLine ? firstLine.slice(0, 140) : 'detected' }
  } catch (err) {
    const e = err as { code?: string | number; stdout?: string; stderr?: string }
    // Some CLI binaries return non-zero on --help while still printing usage
    if (e.code !== 'ENOENT' && (e.stdout || e.stderr)) {
      const firstLine = (e.stdout || e.stderr || '').split(/\r?\n/).find((l) => l.trim())?.trim() ?? null
      if (firstLine && !/not found|não é reconhecido|cannot find/i.test(firstLine)) {
        return { available: true, path: cmd, version: firstLine.slice(0, 140) }
      }
    }
    return { available: false, path: null, version: null }
  }
}

async function findWhisperBinary(customPath?: string): Promise<{
  available: boolean
  path: string | null
  version: string | null
}> {
  const candidates: string[] = []
  if (customPath && customPath.trim()) {
    const resolved = resolve(customPath.trim())
    if (existsSync(resolved)) candidates.push(resolved)
  }
  const envPath = process.env.CATHUB_WHISPER_BIN?.trim()
  if (envPath && existsSync(envPath)) candidates.push(envPath)
  candidates.push('whisper-cli', 'whisper-cpp')
  if (platform() === 'win32') {
    candidates.push('whisper-cli.exe', 'main.exe')
  }

  for (const bin of candidates) {
    const res = await probeBinary(bin, ['--help'], 2500)
    if (res.available) {
      // Guard against Python OpenAI whisper CLI if binary name was ambiguous
      if (bin === 'whisper-cli' || bin === 'whisper-cpp' || res.version?.toLowerCase().includes('whisper') || customPath || envPath) {
        return { available: true, path: bin, version: res.version }
      }
    }
  }
  return { available: false, path: null, version: null }
}

async function probeGpuAcceleration(): Promise<{
  available: boolean
  backend: 'cuda' | 'vulkan' | 'metal' | 'rocm' | 'none'
  name: string | null
  notes: string
}> {
  const osName = platform()
  if (osName === 'darwin') {
    return { available: true, backend: 'metal', name: 'Apple Metal', notes: 'Aceleração Metal disponível no macOS quando suportada pelo binário whisper.cpp.' }
  }
  // Check NVIDIA CUDA via nvidia-smi
  try {
    const { stdout } = await execFileAsync('nvidia-smi', ['--query-gpu=name', '--format=csv,noheader'], {
      timeout: 2000,
      windowsHide: true,
      maxBuffer: 32 * 1024
    })
    const gpuName = stdout.split(/\r?\n/).find((l) => l.trim())?.trim()
    if (gpuName) {
      return {
        available: true,
        backend: 'cuda',
        name: gpuName,
        notes: 'GPU NVIDIA detectada. A aceleração funcionará se o binário whisper.cpp estiver compilado com CUDA ou Vulkan.'
      }
    }
  } catch {
    // no nvidia-smi
  }
  // Check Vulkan / DRM render node on Linux
  if (osName === 'linux') {
    const vulkan = await probeBinary('vulkaninfo', ['--summary'], 2000)
    if (vulkan.available) {
      return {
        available: true,
        backend: 'vulkan',
        name: 'Vulkan GPU',
        notes: 'Vulkan detectado. A aceleração funcionará se o binário whisper.cpp estiver compilado com Vulkan.'
      }
    }
    if (existsSync('/dev/dri/renderD128')) {
      return {
        available: false,
        backend: 'none',
        name: null,
        notes: 'Dispositivo DRM presente, mas sem CUDA/Vulkan confirmado. Usando CPU por padrão.'
      }
    }
  }
  return {
    available: false,
    backend: 'none',
    name: null,
    notes: 'Nenhuma GPU compatível detectada automaticamente; transcrição executará em CPU.'
  }
}

async function probeAudioDevicesAndBackend(ffmpegAvailable: boolean): Promise<{
  backend: 'pipewire' | 'pulseaudio' | 'wasapi' | 'dshow' | 'browser-only'
  backendLabel: string
  nativeMicCapture: boolean
  nativeSystemCapture: boolean
  browserSystemCaptureHint: string
  devices: Array<{ id: string; label: string; kind: 'mic' | 'monitor'; state?: string }>
  warnings: string[]
}> {
  const osName = platform()
  const warnings: string[] = []

  if (osName === 'linux') {
    let backend: 'pipewire' | 'pulseaudio' | 'browser-only' = 'browser-only'
    let backendLabel = 'Navegador (WebAudio)'
    let devices: Array<{ id: string; label: string; kind: 'mic' | 'monitor'; state?: string }> = []

    try {
      const { stdout: infoOut } = await execFileAsync('pactl', ['info'], { timeout: 2500, maxBuffer: 128 * 1024 })
      const serverLine = infoOut.split(/\r?\n/).find((l) => /^Server Name:/i.test(l)) || ''
      if (/PipeWire/i.test(serverLine)) {
        backend = 'pipewire'
        backendLabel = serverLine.replace(/^Server Name:\s*/i, '').trim() || 'PipeWire (PulseAudio compat)'
      } else {
        backend = 'pulseaudio'
        backendLabel = serverLine.replace(/^Server Name:\s*/i, '').trim() || 'PulseAudio'
      }

      try {
        const { stdout: detailed } = await execFileAsync('pactl', ['list', 'sources'], {
          timeout: 3000,
          maxBuffer: 1024 * 1024
        })
        devices = parsePactlDetailedSources(detailed)
      } catch {
        const { stdout: short } = await execFileAsync('pactl', ['list', 'short', 'sources'], {
          timeout: 2500,
          maxBuffer: 256 * 1024
        })
        devices = parsePactlShortSources(short).map((d) => ({
          id: d.id,
          label: d.name,
          kind: d.kind,
          state: d.state
        }))
      }
    } catch {
      warnings.push(
        'Servidor PipeWire/PulseAudio não acessível via pactl. A captura nativa de áudio interno do Linux requer pactl e PipeWire ou PulseAudio.'
      )
    }

    if (!ffmpegAvailable) {
      warnings.push(
        'FFmpeg não encontrado no sistema. A captura nativa PipeWire/PulseAudio e a conversão para transcrição Whisper precisam do FFmpeg instalado.'
      )
    }

    const hasMonitor = devices.some((d) => d.kind === 'monitor')
    const hasMic = devices.some((d) => d.kind === 'mic')
    const nativeCapable = ffmpegAvailable && (backend === 'pipewire' || backend === 'pulseaudio')
    if (nativeCapable && !hasMonitor) {
      warnings.push('Nenhuma fonte monitor (.monitor) de áudio interno foi listada pelo servidor de som.')
    }

    return {
      backend: nativeCapable ? backend : 'browser-only',
      backendLabel: nativeCapable ? backendLabel : `${backendLabel} (sem FFmpeg/pactl)`,
      nativeMicCapture: nativeCapable && hasMic,
      nativeSystemCapture: nativeCapable && hasMonitor,
      browserSystemCaptureHint:
        'No Linux, prefira a captura nativa PipeWire/PulseAudio (.monitor) para gravar áudio interno sem popups de compartilhamento.',
      devices,
      warnings
    }
  }

  if (osName === 'win32') {
    let devices: Array<{ id: string; label: string; kind: 'mic' | 'monitor' }> = []
    let hasWasapi = false
    const desktopExe = process.env.CATHUB_DESKTOP_EXE?.trim() || ''

    if (desktopExe && existsSync(desktopExe)) {
      try {
        const { stdout } = await execFileAsync(desktopExe, ['--cataudio-wasapi-list'], {
          timeout: 3500,
          windowsHide: true,
          maxBuffer: 256 * 1024
        })
        const parsed = JSON.parse(stdout.trim()) as Array<{
          id?: string
          label?: string
          kind?: string
        }>
        if (Array.isArray(parsed) && parsed.length > 0) {
          for (const item of parsed) {
            if (typeof item.id === 'string' && typeof item.label === 'string') {
              devices.push({ id: item.id, label: item.label, kind: 'monitor' })
            }
          }
          hasWasapi = devices.some((d) => d.kind === 'monitor')
        }
      } catch {
        warnings.push('Falha ao consultar dispositivos WASAPI Loopback nativos; tentando DirectShow/Navegador.')
      }
    }

    if (ffmpegAvailable) {
      try {
        await execFileAsync('ffmpeg', ['-hide_banner', '-list_devices', 'true', '-f', 'dshow', '-i', 'dummy'], {
          timeout: 3500,
          windowsHide: true,
          maxBuffer: 512 * 1024
        })
      } catch (err) {
        const e = err as { stderr?: string }
        if (e.stderr) {
          const dshowDevs = parseDshowAudioDevices(e.stderr)
          for (const d of dshowDevs) {
            // Avoid duplicating loopback if WASAPI already provides native loopback endpoints
            if (d.kind === 'monitor' && hasWasapi) continue
            devices.push(d)
          }
        }
      }
    } else {
      warnings.push('FFmpeg não encontrado no PATH do Windows. Instale o FFmpeg para captura nativa (WASAPI/DirectShow) e transcrição.')
    }

    const hasLoopback = devices.some((d) => d.kind === 'monitor')
    const hasMic = devices.some((d) => d.kind === 'mic')
    if (!hasLoopback) {
      warnings.push(
        'Captura WASAPI Loopback nativa requer o app Desktop CatHub.exe ou um dispositivo loopback DirectShow (Mixagem Estéreo / VB-Cable). Como alternativa, use o modo Navegador com "Compartilhar áudio do sistema".'
      )
    }

    const activeBackend: 'wasapi' | 'dshow' | 'browser-only' =
      ffmpegAvailable && hasWasapi
        ? 'wasapi'
        : ffmpegAvailable && devices.length > 0
          ? 'dshow'
          : 'browser-only'

    return {
      backend: activeBackend,
      backendLabel:
        activeBackend === 'wasapi'
          ? 'Windows WASAPI Loopback + DirectShow'
          : activeBackend === 'dshow'
            ? hasLoopback
              ? 'Windows DirectShow / Loopback + Navegador'
              : 'Windows DirectShow (Microfone) + Navegador (Áudio do Sistema)'
            : 'Navegador (WebAudio)',
      nativeMicCapture: ffmpegAvailable && hasMic,
      nativeSystemCapture: ffmpegAvailable && hasLoopback,
      browserSystemCaptureHint:
        activeBackend === 'wasapi'
          ? 'WASAPI Loopback nativo detectado — capture o áudio interno do Windows diretamente sem precisar de Mixagem Estéreo ou popups.'
          : 'No Windows, você pode capturar áudio interno pelo modo Navegador (selecione "Compartilhar áudio do sistema") ou usar o executável Desktop CatHub.exe com WASAPI Loopback.',
      devices,
      warnings
    }
  }

  return {
    backend: 'browser-only',
    backendLabel: 'Navegador (WebAudio)',
    nativeMicCapture: false,
    nativeSystemCapture: false,
    browserSystemCaptureHint: 'Use a captura pelo navegador para microfone e áudio de tela/guia.',
    devices: [],
    warnings: ['Captura nativa de áudio interno é priorizada para Linux (PipeWire/PulseAudio) e Windows.']
  }
}

export async function probeAudioCapabilities(userId: string) {
  let customWhisperPath = ''
  try {
    const plugin = getPlugin(userId, 'cataudio')
    if (typeof plugin.config.whisperBinaryPath === 'string') {
      customWhisperPath = plugin.config.whisperBinaryPath.trim()
    }
  } catch {
    // ignore
  }

  const [ffmpeg, ffprobe, whisper, gpu] = await Promise.all([
    probeBinary('ffmpeg', ['-version']),
    probeBinary('ffprobe', ['-version']),
    findWhisperBinary(customWhisperPath),
    probeGpuAcceleration()
  ])

  const audio = await probeAudioDevicesAndBackend(ffmpeg.available)
  const disk = getDiskSpaceInfo()
  const totalMemBytes = totalmem()
  const freeMemBytes = freemem()
  const cpuCount = Math.max(1, cpus().length)

  return {
    os: {
      platform: platform(),
      cpus: cpuCount,
      recommendedThreads: Math.max(1, Math.min(4, cpuCount > 1 ? cpuCount - 1 : 1)),
      totalMemoryBytes: totalMemBytes,
      freeMemoryBytes: freeMemBytes
    },
    disk,
    audio,
    binaries: {
      ffmpeg,
      ffprobe,
      whisper
    },
    gpu,
    transcriptionReady: whisper.available && ffmpeg.available,
    storagePolicy: {
      recordingsDir: userRecordingsDir(userId),
      syncExcluded: true,
      note: 'Gravações de áudio e modelos Whisper ficam armazenados apenas localmente e nunca são enviados ao GitHub Sync ou servidores externos.'
    }
  }
}

type RecordingRow = {
  id: string
  user_id: string
  title: string
  file_name: string
  file_path: string
  mime_type: string
  source: string
  capture_engine: string
  duration_sec: number
  size_bytes: number
  bitrate_kbps: number
  status: string
  transcription_status: string
  created_at: string
  updated_at: string
  marker_count?: number
}

function rowToRecording(row: RecordingRow): AudioRecordingRecord {
  return {
    id: row.id,
    title: row.title,
    fileName: row.file_name,
    mimeType: row.mime_type,
    source: (row.source as AudioSourceKind) || 'mic',
    captureEngine: (row.capture_engine as CaptureEngineKind) || 'browser',
    durationSec: Number(row.duration_sec || 0),
    sizeBytes: Number(row.size_bytes || 0),
    bitrateKbps: Number(row.bitrate_kbps || 64),
    status: (row.status as RecordingStatus) || 'ready',
    transcriptionStatus: (row.transcription_status as TranscriptionStatus) || 'none',
    markerCount: Number(row.marker_count || 0),
    streamUrl: `/api/plugin-runtime/audio/recordings/${row.id}/stream`,
    downloadUrl: `/api/plugin-runtime/audio/recordings/${row.id}/download`,
    createdAt: row.created_at,
    updatedAt: row.updated_at
  }
}

export function listRecordings(userId: string): AudioRecordingRecord[] {
  const rows = db
    .prepare(
      `SELECT r.*, (SELECT COUNT(*) FROM cataudio_markers m WHERE m.recording_id = r.id) AS marker_count
       FROM cataudio_recordings r
       WHERE r.user_id = ?
       ORDER BY r.created_at DESC`
    )
    .all(userId) as RecordingRow[]
  return rows.map(rowToRecording)
}

export function getRecordingRow(userId: string, rawId: string): RecordingRow {
  const id = assertValidId(rawId)
  const row = db
    .prepare(
      `SELECT r.*, (SELECT COUNT(*) FROM cataudio_markers m WHERE m.recording_id = r.id) AS marker_count
       FROM cataudio_recordings r
       WHERE r.id = ? AND r.user_id = ?`
    )
    .get(id, userId) as RecordingRow | undefined
  if (!row) {
    throw new AppError('Gravação não encontrada', 404)
  }
  return row
}

export function getRecording(userId: string, rawId: string): AudioRecordingRecord {
  return rowToRecording(getRecordingRow(userId, rawId))
}

async function probeAudioDurationSec(filePath: string): Promise<number | null> {
  if (!existsSync(filePath)) return null
  try {
    const { stdout } = await execFileAsync(
      'ffprobe',
      ['-v', 'error', '-show_entries', 'format=duration', '-of', 'default=noprint_wrappers=1:nokey=1', filePath],
      { timeout: 6000, windowsHide: true, maxBuffer: 64 * 1024 }
    )
    const parsed = Number.parseFloat(stdout.trim())
    if (Number.isFinite(parsed) && parsed > 0) return Number(parsed.toFixed(2))
  } catch {
    // ffprobe unavailable or container lacks duration
  }
  return null
}

function buildNativeFfmpegArgs(
  capture: ActiveNativeCapture,
  outputPath: string,
  wasapiFormat?: { format: string; sampleRate: number; channels: number }
): string[] {
  const inputFmt = capture.engine === 'dshow' || capture.engine === 'wasapi' ? 'dshow' : 'pulse'
  const args: string[] = ['-hide_banner', '-y']

  const micVol = Math.max(0, Math.min(2, capture.micVolume)).toFixed(2)
  const sysVol = Math.max(0, Math.min(2, capture.systemVolume)).toFixed(2)
  const bitrate = `${Math.max(24, Math.min(192, capture.bitrateKbps))}k`

  if (capture.engine === 'wasapi' && wasapiFormat && (capture.source === 'system' || capture.source === 'both')) {
    // Input 0 = raw PCM piped from CatHub.exe --cataudio-wasapi-capture
    args.push(
      '-f', wasapiFormat.format,
      '-ar', String(wasapiFormat.sampleRate),
      '-ac', String(wasapiFormat.channels),
      '-i', 'pipe:0'
    )
    if (capture.source === 'both' && capture.micDevice) {
      args.push('-f', 'dshow', '-i', capture.micDevice)
      args.push(
        '-filter_complex',
        `[0:a]volume=${sysVol}[a0];[1:a]volume=${micVol}[a1];[a0][a1]amix=inputs=2:duration=longest:dropout_transition=2,astats=metadata=1:reset=5:length=0.25,ametadata=print:direct=1:key=lavfi.astats.Overall.RMS_level:file=-[out]`,
        '-map',
        '[out]'
      )
    } else {
      args.push(
        '-af',
        `volume=${sysVol},astats=metadata=1:reset=5:length=0.25,ametadata=print:direct=1:key=lavfi.astats.Overall.RMS_level:file=-`
      )
    }
  } else if (capture.source === 'both' && capture.micDevice && capture.systemDevice) {
    args.push('-f', inputFmt, '-i', capture.micDevice)
    args.push('-f', inputFmt, '-i', capture.systemDevice)
    args.push(
      '-filter_complex',
      `[0:a]volume=${micVol}[a0];[1:a]volume=${sysVol}[a1];[a0][a1]amix=inputs=2:duration=longest:dropout_transition=2,astats=metadata=1:reset=5:length=0.25,ametadata=print:direct=1:key=lavfi.astats.Overall.RMS_level:file=-[out]`,
      '-map',
      '[out]'
    )
  } else if (capture.source === 'system' && capture.systemDevice) {
    args.push('-f', inputFmt, '-i', capture.systemDevice)
    args.push(
      '-af',
      `volume=${sysVol},astats=metadata=1:reset=5:length=0.25,ametadata=print:direct=1:key=lavfi.astats.Overall.RMS_level:file=-`
    )
  } else {
    const dev = capture.micDevice || 'default'
    args.push('-f', inputFmt, '-i', dev)
    args.push(
      '-af',
      `volume=${micVol},astats=metadata=1:reset=5:length=0.25,ametadata=print:direct=1:key=lavfi.astats.Overall.RMS_level:file=-`
    )
  }

  args.push('-c:a', 'libopus', '-b:a', bitrate, '-vbr', 'on', '-application', 'voip', '-flush_packets', '1', '-f', 'ogg', outputPath)
  return args
}

function attachFfmpegListeners(capture: ActiveNativeCapture, child: ChildProcess): void {
  const parseRmsLine = (chunk: Buffer) => {
    const text = chunk.toString('utf8')
    const matches = text.match(/RMS_level=(-?\d+(?:\.\d+)?)/g)
    if (matches && matches.length > 0) {
      const last = matches[matches.length - 1]
      const val = Number.parseFloat(last.split('=')[1])
      if (Number.isFinite(val)) {
        capture.level = Math.max(0, Math.min(1, (val + 60) / 54))
      }
    }
  }

  child.stdout?.on('data', parseRmsLine)
  child.stderr?.on('data', (chunk: Buffer) => {
    parseRmsLine(chunk)
    const msg = chunk.toString('utf8')
    if (/No such file|Cannot open|Input\/output error|Permission denied|Error opening/i.test(msg)) {
      capture.lastError = msg.trim().slice(0, 240)
    }
  })

  child.on('error', (err) => {
    capture.lastError = err.message
    capture.child = null
  })

  child.on('exit', () => {
    if (capture.child === child) {
      capture.child = null
    }
  })
}

async function spawnNativeSegment(capture: ActiveNativeCapture): Promise<void> {
  const dir = userRecordingsDir(capture.userId)
  const segIndex = capture.segments.length
  const segPath = safeResolveInside(dir, `${capture.recordingId}.seg${String(segIndex).padStart(3, '0')}.ogg`)
  capture.segments.push(segPath)
  capture.currentSegmentPath = segPath
  capture.segmentStartedAt = Date.now()
  capture.status = 'recording'

  if (capture.engine === 'wasapi' && (capture.source === 'system' || capture.source === 'both')) {
    const desktopExe = process.env.CATHUB_DESKTOP_EXE?.trim() || ''
    if (!desktopExe || !existsSync(desktopExe)) {
      throw new AppError('Executável Desktop CatHub.exe indisponível para captura WASAPI Loopback.', 400)
    }
    const wasapiChild = spawn(
      desktopExe,
      ['--cataudio-wasapi-capture', '--device', capture.systemDevice || 'wasapi:default'],
      { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true }
    )
    capture.wasapiChild = wasapiChild

    const fmt = await new Promise<{ format: string; sampleRate: number; channels: number }>((resolveFmt, rejectFmt) => {
      let errText = ''
      let settled = false
      const timer = setTimeout(() => {
        if (settled) return
        settled = true
        killProcessTree(wasapiChild)
        rejectFmt(new AppError('Timeout ao inicializar captura WASAPI Loopback no Windows.', 503))
      }, 6000)

      wasapiChild.stderr?.on('data', (chunk: Buffer) => {
        errText += chunk.toString('utf8')
        if (settled) return
        const match = errText.match(/CATHUB_WASAPI_FORMAT:(\{[^\r\n]+\})/)
        if (match) {
          try {
            const parsed = JSON.parse(match[1]) as { format: string; sampleRate: number; channels: number }
            settled = true
            clearTimeout(timer)
            resolveFmt(parsed)
          } catch {
            // wait for complete line
          }
        }
      })
      wasapiChild.once('exit', (code) => {
        if (!settled) {
          settled = true
          clearTimeout(timer)
          rejectFmt(new AppError(`Falha na captura WASAPI Loopback (código ${code}): ${errText.trim().slice(0, 200)}`, 503))
        }
      })
      wasapiChild.once('error', (err) => {
        if (!settled) {
          settled = true
          clearTimeout(timer)
          rejectFmt(new AppError(`Erro ao iniciar WASAPI Loopback: ${err.message}`, 503))
        }
      })
    })

    const args = buildNativeFfmpegArgs(capture, segPath, fmt)
    const child = spawn('ffmpeg', args, {
      stdio: ['pipe', 'pipe', 'pipe'],
      windowsHide: true
    })
    capture.child = child
    if (wasapiChild.stdout && child.stdin) {
      wasapiChild.stdout.pipe(child.stdin)
      child.stdin.on('error', () => { /* pipe closed on stop */ })
    }
    attachFfmpegListeners(capture, child)
    return
  }

  const args = buildNativeFfmpegArgs(capture, segPath)
  const child = spawn('ffmpeg', args, {
    stdio: ['pipe', 'pipe', 'pipe'],
    windowsHide: true,
    detached: process.platform !== 'win32'
  })
  capture.child = child
  attachFfmpegListeners(capture, child)
}

async function stopNativeSegmentProcess(capture: ActiveNativeCapture): Promise<void> {
  const child = capture.child
  const wasapiChild = capture.wasapiChild
  capture.wasapiChild = null
  if (capture.segmentStartedAt) {
    capture.accumulatedSec += (Date.now() - capture.segmentStartedAt) / 1000
    capture.segmentStartedAt = null
  }
  capture.level = 0

  if (wasapiChild) {
    killProcessTree(wasapiChild)
  }

  if (!child) return

  await new Promise<void>((resolveStop) => {
    let settled = false
    const done = () => {
      if (settled) return
      settled = true
      resolveStop()
    }
    child.once('exit', done)
    try {
      if (wasapiChild) {
        child.stdin?.end()
      } else {
        child.stdin?.write('q\n')
        child.stdin?.end()
      }
    } catch {
      // fallback to SIGINT/SIGTERM
    }
    setTimeout(() => {
      if (!settled) {
        try {
          if (process.platform !== 'win32' && child.pid) {
            process.kill(-child.pid, 'SIGINT')
          } else {
            child.kill('SIGTERM')
          }
        } catch {
          killProcessTree(child)
        }
      }
    }, 1200).unref()
    setTimeout(() => {
      if (!settled) {
        killProcessTree(child)
        done()
      }
    }, 3500).unref()
  })
  capture.child = null
}

function getNativeCaptureSizeBytes(capture: ActiveNativeCapture): number {
  let total = 0
  for (const seg of capture.segments) {
    try {
      if (existsSync(seg)) total += statSync(seg).size
    } catch {
      // ignore
    }
  }
  return total
}

export async function startRecordingSession(userId: string, rawBody: unknown): Promise<AudioRecordingRecord> {
  const body = rawBody && typeof rawBody === 'object' ? (rawBody as Record<string, unknown>) : {}
  const disk = getDiskSpaceInfo()
  if (disk.totalBytes > 0 && disk.freeBytes < MIN_FREE_DISK_BYTES) {
    throw new AppError(
      'Espaço em disco insuficiente (< 50 MB livres). Libere espaço antes de iniciar uma nova gravação.',
      503
    )
  }

  const sourceRaw = String(body.source || 'mic')
  const source: AudioSourceKind = ['mic', 'system', 'both'].includes(sourceRaw)
    ? (sourceRaw as AudioSourceKind)
    : 'mic'
  const engineRaw = String(body.captureEngine || 'browser')
  const captureEngine: CaptureEngineKind = ['browser', 'pipewire', 'pulseaudio', 'dshow', 'wasapi'].includes(engineRaw)
    ? (engineRaw as CaptureEngineKind)
    : 'browser'

  const bitrateKbps = Math.max(24, Math.min(192, Math.round(Number(body.bitrateKbps) || 64)))
  const now = new Date().toISOString()
  const defaultTitle = `Gravação ${now.slice(0, 10)} ${now.slice(11, 16)}`
  const title = (typeof body.title === 'string' && body.title.trim() ? body.title.trim() : defaultTitle).slice(0, 160)

  const id = randomUUID()
  const dir = userRecordingsDir(userId)

  const isNative = captureEngine === 'pipewire' || captureEngine === 'pulseaudio' || captureEngine === 'dshow' || captureEngine === 'wasapi'
  if (isNative) {
    // Only one native recording per user at a time
    for (const active of activeNativeCaptures.values()) {
      if (active.userId === userId) {
        throw new AppError('Já existe uma gravação nativa em andamento. Finalize-a antes de iniciar outra.', 409)
      }
    }
  }

  const reqMime = typeof body.mimeType === 'string' ? body.mimeType.trim().toLowerCase() : ''
  const ext = isNative ? '.ogg' : MIME_TO_EXT[reqMime] || '.webm'
  const mimeType = isNative ? 'audio/ogg' : EXT_TO_MIME[ext] || 'audio/webm'
  const fileName = `${id}${ext}`
  const finalPath = safeResolveInside(dir, fileName)
  const partPath = safeResolveInside(dir, `${id}.part${ext}`)

  if (!isNative) {
    // Create empty part file immediately for incremental writes
    writeFileSync(partPath, Buffer.alloc(0))
  }

  db.prepare(
    `INSERT INTO cataudio_recordings (
      id, user_id, title, file_name, file_path, mime_type, source, capture_engine,
      duration_sec, size_bytes, bitrate_kbps, status, transcription_status, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, 0, ?, 'recording', 'none', ?, ?)`
  ).run(id, userId, title, fileName, finalPath, mimeType, source, captureEngine, bitrateKbps, now, now)

  if (isNative) {
    const micDevice = typeof body.micDevice === 'string' && body.micDevice.trim() ? body.micDevice.trim() : null
    const systemDevice = typeof body.systemDevice === 'string' && body.systemDevice.trim() ? body.systemDevice.trim() : null
    if ((source === 'system' || source === 'both') && !systemDevice) {
      db.prepare('DELETE FROM cataudio_recordings WHERE id = ?').run(id)
      throw new AppError('Selecione um dispositivo de áudio interno (.monitor ou loopback) para captura nativa.', 400)
    }
    const capture: ActiveNativeCapture = {
      recordingId: id,
      userId,
      engine: captureEngine,
      source,
      micDevice,
      systemDevice,
      micVolume: Number.isFinite(Number(body.micVolume)) ? Number(body.micVolume) : 1,
      systemVolume: Number.isFinite(Number(body.systemVolume)) ? Number(body.systemVolume) : 1,
      bitrateKbps,
      segments: [],
      currentSegmentPath: null,
      child: null,
      wasapiChild: null,
      status: 'recording',
      accumulatedSec: 0,
      segmentStartedAt: null,
      level: 0,
      lastError: null
    }
    activeNativeCaptures.set(id, capture)
    try {
      await spawnNativeSegment(capture)
    } catch (err) {
      activeNativeCaptures.delete(id)
      db.prepare('DELETE FROM cataudio_recordings WHERE id = ?').run(id)
      throw err
    }
  }

  logInfo('cataudio.recording', 'Sessão de gravação iniciada', {
    recordingId: id,
    source,
    captureEngine,
    bitrateKbps
  })

  return getRecording(userId, id)
}

export function appendRecordingChunk(
  userId: string,
  rawId: string,
  chunk: Buffer,
  elapsedSec?: number
): { sizeBytes: number; durationSec: number } {
  const row = getRecordingRow(userId, rawId)
  if (row.status !== 'recording' && row.status !== 'paused') {
    throw new AppError('Esta gravação já foi finalizada.', 409)
  }
  const dir = userRecordingsDir(userId)
  const ext = extname(row.file_name) || '.webm'
  const partPath = safeResolveInside(dir, `${row.id}.part${ext}`)

  if (chunk.byteLength > 0) {
    appendFileSync(partPath, chunk)
  }

  const sizeBytes = existsSync(partPath) ? statSync(partPath).size : row.size_bytes
  const durationSec =
    typeof elapsedSec === 'number' && Number.isFinite(elapsedSec) && elapsedSec >= 0
      ? Math.max(row.duration_sec, Number(elapsedSec.toFixed(2)))
      : row.duration_sec
  const now = new Date().toISOString()

  db.prepare(
    'UPDATE cataudio_recordings SET size_bytes = ?, duration_sec = ?, updated_at = ? WHERE id = ? AND user_id = ?'
  ).run(sizeBytes, durationSec, now, row.id, userId)

  return { sizeBytes, durationSec }
}

export async function pauseRecordingSession(userId: string, rawId: string, elapsedSec?: number): Promise<AudioRecordingRecord> {
  const row = getRecordingRow(userId, rawId)
  const capture = activeNativeCaptures.get(row.id)
  if (capture) {
    await stopNativeSegmentProcess(capture)
    capture.status = 'paused'
  }
  const durationSec = capture
    ? Number(capture.accumulatedSec.toFixed(2))
    : typeof elapsedSec === 'number' && Number.isFinite(elapsedSec)
      ? Math.max(row.duration_sec, Number(elapsedSec.toFixed(2)))
      : row.duration_sec
  const sizeBytes = capture ? getNativeCaptureSizeBytes(capture) : row.size_bytes
  db.prepare(
    `UPDATE cataudio_recordings SET status = 'paused', duration_sec = ?, size_bytes = ?, updated_at = ? WHERE id = ? AND user_id = ?`
  ).run(durationSec, sizeBytes, new Date().toISOString(), row.id, userId)
  return getRecording(userId, row.id)
}

export async function resumeRecordingSession(userId: string, rawId: string): Promise<AudioRecordingRecord> {
  const row = getRecordingRow(userId, rawId)
  const capture = activeNativeCaptures.get(row.id)
  if (capture && capture.status === 'paused') {
    await spawnNativeSegment(capture)
  }
  db.prepare(
    `UPDATE cataudio_recordings SET status = 'recording', updated_at = ? WHERE id = ? AND user_id = ?`
  ).run(new Date().toISOString(), row.id, userId)
  return getRecording(userId, row.id)
}

export function getActiveNativeStatus(userId: string): {
  active: boolean
  recordingId: string | null
  title: string | null
  status: 'idle' | 'recording' | 'paused'
  source: AudioSourceKind | null
  engine: CaptureEngineKind | null
  elapsedSec: number
  level: number
  sizeBytes: number
  error: string | null
} {
  for (const capture of activeNativeCaptures.values()) {
    if (capture.userId !== userId) continue
    const extraSec = capture.segmentStartedAt ? (Date.now() - capture.segmentStartedAt) / 1000 : 0
    const row = db
      .prepare('SELECT title FROM cataudio_recordings WHERE id = ?')
      .get(capture.recordingId) as { title: string } | undefined
    return {
      active: true,
      recordingId: capture.recordingId,
      title: row?.title || 'Gravação',
      status: capture.status,
      source: capture.source,
      engine: capture.engine,
      elapsedSec: Number((capture.accumulatedSec + extraSec).toFixed(2)),
      level: capture.level,
      sizeBytes: getNativeCaptureSizeBytes(capture),
      error: capture.lastError
    }
  }
  return {
    active: false,
    recordingId: null,
    title: null,
    status: 'idle',
    source: null,
    engine: null,
    elapsedSec: 0,
    level: 0,
    sizeBytes: 0,
    error: null
  }
}

async function concatSegmentsWithFfmpeg(segments: string[], finalPath: string): Promise<void> {
  const existing = segments.filter((s) => existsSync(s) && statSync(s).size > 0)
  if (existing.length === 0) {
    throw new AppError('Nenhum dado de áudio foi capturado.', 400)
  }
  if (existing.length === 1) {
    renameSync(existing[0], finalPath)
    return
  }
  const listPath = `${finalPath}.concat.txt`
  const listContent = existing.map((p) => `file '${p.replace(/'/g, "'\\''")}'`).join('\n')
  writeFileSync(listPath, listContent, 'utf8')
  try {
    await execFileAsync(
      'ffmpeg',
      ['-hide_banner', '-y', '-f', 'concat', '-safe', '0', '-i', listPath, '-c', 'copy', finalPath],
      { timeout: 120_000, windowsHide: true, maxBuffer: 512 * 1024 }
    )
  } finally {
    try { unlinkSync(listPath) } catch { /* ignore */ }
    for (const seg of existing) {
      try { unlinkSync(seg) } catch { /* ignore */ }
    }
  }
}

export async function finalizeRecordingSession(
  userId: string,
  rawId: string,
  rawBody?: unknown
): Promise<AudioRecordingRecord> {
  const row = getRecordingRow(userId, rawId)
  const body = rawBody && typeof rawBody === 'object' ? (rawBody as Record<string, unknown>) : {}
  const dir = userRecordingsDir(userId)
  const ext = extname(row.file_name) || '.webm'
  const finalPath = safeResolveInside(dir, row.file_name)
  const partPath = safeResolveInside(dir, `${row.id}.part${ext}`)

  let trackedDuration =
    typeof body.durationSec === 'number' && Number.isFinite(body.durationSec) && body.durationSec > 0
      ? Number(body.durationSec.toFixed(2))
      : row.duration_sec

  const capture = activeNativeCaptures.get(row.id)
  if (capture) {
    await stopNativeSegmentProcess(capture)
    activeNativeCaptures.delete(row.id)
    trackedDuration = Math.max(trackedDuration, Number(capture.accumulatedSec.toFixed(2)))
    await concatSegmentsWithFfmpeg(capture.segments, finalPath)
  } else if (existsSync(partPath)) {
    if (existsSync(finalPath)) unlinkSync(finalPath)
    renameSync(partPath, finalPath)
  }

  if (!existsSync(finalPath)) {
    throw new AppError('Arquivo da gravação não encontrado em disco.', 404)
  }

  const sizeBytes = statSync(finalPath).size
  const probedDuration = await probeAudioDurationSec(finalPath)
  const finalDuration = probedDuration && probedDuration > 0 ? probedDuration : trackedDuration
  const nextTitle =
    typeof body.title === 'string' && body.title.trim() ? body.title.trim().slice(0, 160) : row.title
  const now = new Date().toISOString()

  db.prepare(
    `UPDATE cataudio_recordings
     SET title = ?, file_path = ?, duration_sec = ?, size_bytes = ?, status = 'ready', updated_at = ?
     WHERE id = ? AND user_id = ?`
  ).run(nextTitle, finalPath, finalDuration, sizeBytes, now, row.id, userId)

  logInfo('cataudio.recording', 'Gravação finalizada em disco', {
    recordingId: row.id,
    durationSec: finalDuration,
    sizeBytes
  })

  return getRecording(userId, row.id)
}

export async function recoverInterruptedRecording(userId: string, rawId: string): Promise<AudioRecordingRecord> {
  const row = getRecordingRow(userId, rawId)
  if (row.status !== 'interrupted' && row.status !== 'recording' && row.status !== 'paused') {
    return rowToRecording(row)
  }
  const dir = userRecordingsDir(userId)
  const ext = extname(row.file_name) || '.webm'
  const finalPath = safeResolveInside(dir, row.file_name)
  const partPath = safeResolveInside(dir, `${row.id}.part${ext}`)

  // Check for native segments first
  const segFiles = readdirSync(dir)
    .filter((f) => f.startsWith(`${row.id}.seg`) && f.endsWith('.ogg'))
    .sort()
    .map((f) => safeResolveInside(dir, f))

  if (segFiles.length > 0) {
    await concatSegmentsWithFfmpeg(segFiles, finalPath)
  } else if (existsSync(partPath) && statSync(partPath).size > 0) {
    // Try lossless remux with ffmpeg so WebM/OGG duration header is clean; fallback to rename
    const remuxPath = safeResolveInside(dir, `${row.id}.recovered${ext}`)
    let remuxed = false
    try {
      await execFileAsync(
        'ffmpeg',
        ['-hide_banner', '-y', '-i', partPath, '-c', 'copy', remuxPath],
        { timeout: 60_000, windowsHide: true, maxBuffer: 256 * 1024 }
      )
      if (existsSync(remuxPath) && statSync(remuxPath).size > 0) {
        if (existsSync(finalPath)) unlinkSync(finalPath)
        renameSync(remuxPath, finalPath)
        try { unlinkSync(partPath) } catch { /* ignore */ }
        remuxed = true
      }
    } catch {
      try { if (existsSync(remuxPath)) unlinkSync(remuxPath) } catch { /* ignore */ }
    }
    if (!remuxed) {
      if (existsSync(finalPath)) unlinkSync(finalPath)
      renameSync(partPath, finalPath)
    }
  } else if (!existsSync(finalPath) || statSync(finalPath).size === 0) {
    throw new AppError('Nenhum dado recuperável encontrado em disco para esta gravação.', 404)
  }

  const sizeBytes = statSync(finalPath).size
  const probed = await probeAudioDurationSec(finalPath)
  const durationSec = probed && probed > 0 ? probed : row.duration_sec
  const now = new Date().toISOString()

  db.prepare(
    `UPDATE cataudio_recordings SET file_path = ?, duration_sec = ?, size_bytes = ?, status = 'ready', updated_at = ? WHERE id = ? AND user_id = ?`
  ).run(finalPath, durationSec, sizeBytes, now, row.id, userId)

  logInfo('cataudio.recording', 'Gravação interrompida recuperada com sucesso', {
    recordingId: row.id,
    durationSec,
    sizeBytes
  })

  return getRecording(userId, row.id)
}

export function renameRecording(userId: string, rawId: string, rawTitle: unknown): AudioRecordingRecord {
  const row = getRecordingRow(userId, rawId)
  const title = typeof rawTitle === 'string' ? rawTitle.trim() : ''
  if (!title) {
    throw new AppError('Informe um nome válido para a gravação', 400)
  }
  db.prepare('UPDATE cataudio_recordings SET title = ?, updated_at = ? WHERE id = ? AND user_id = ?').run(
    title.slice(0, 160),
    new Date().toISOString(),
    row.id,
    userId
  )
  return getRecording(userId, row.id)
}

export async function deleteRecording(userId: string, rawId: string): Promise<{ deleted: true; id: string }> {
  const row = getRecordingRow(userId, rawId)
  // Cancel active capture or transcription if running
  const capture = activeNativeCaptures.get(row.id)
  if (capture) {
    await stopNativeSegmentProcess(capture)
    activeNativeCaptures.delete(row.id)
  }
  if (activeTranscriptionJobs.has(row.id)) {
    cancelTranscription(userId, row.id)
  }

  const dir = userRecordingsDir(userId)
  const ext = extname(row.file_name) || '.webm'
  const candidates = [
    row.file_path,
    safeResolveInside(dir, `${row.id}.part${ext}`)
  ]
  try {
    for (const f of readdirSync(dir)) {
      if (f.startsWith(`${row.id}.seg`)) candidates.push(safeResolveInside(dir, f))
    }
  } catch {
    // ignore
  }
  for (const file of candidates) {
    try {
      if (file && existsSync(file)) unlinkSync(file)
    } catch {
      // ignore
    }
  }

  db.prepare('DELETE FROM cataudio_recordings WHERE id = ? AND user_id = ?').run(row.id, userId)
  logInfo('cataudio.recording', 'Gravação excluída', { recordingId: row.id })
  return { deleted: true, id: row.id }
}

export async function importExternalAudioFile(
  userId: string,
  params: { fileName: string; mimeType?: string; title?: string; file: File }
): Promise<AudioRecordingRecord> {
  const disk = getDiskSpaceInfo()
  if (disk.totalBytes > 0 && disk.freeBytes < Math.max(MIN_FREE_DISK_BYTES, params.file.size + 20 * 1024 * 1024)) {
    throw new AppError('Espaço em disco insuficiente para importar este arquivo de áudio.', 503)
  }

  const cleanOrig = sanitizeFileName(params.fileName || 'audio.opus')
  let ext = extname(cleanOrig).toLowerCase()
  if (!ALLOWED_AUDIO_EXTS.has(ext)) {
    const inferred = params.mimeType ? MIME_TO_EXT[params.mimeType.toLowerCase()] : undefined
    if (inferred && ALLOWED_AUDIO_EXTS.has(inferred)) {
      ext = inferred
    } else {
      throw new AppError(
        `Formato de áudio não suportado (${ext || 'desconhecido'}). Use Opus, OGG, WebM, MP3, WAV, M4A, FLAC ou AAC.`,
        400
      )
    }
  }

  const id = randomUUID()
  const dir = userRecordingsDir(userId)
  const fileName = `${id}${ext}`
  const destPath = safeResolveInside(dir, fileName)
  const mimeType = EXT_TO_MIME[ext] || params.mimeType || 'audio/ogg'

  // Stream file directly to disk without buffering huge multi-hour files in RAM
  const reader = params.file.stream().getReader()
  const ws = createWriteStream(destPath)
  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      if (value) {
        await new Promise<void>((resolveWrite, rejectWrite) => {
          ws.write(Buffer.from(value), (err) => (err ? rejectWrite(err) : resolveWrite()))
        })
      }
    }
  } catch (err) {
    ws.destroy()
    try { unlinkSync(destPath) } catch { /* ignore */ }
    throw err
  } finally {
    await new Promise<void>((r) => ws.end(() => r()))
    reader.releaseLock()
  }

  const sizeBytes = statSync(destPath).size
  if (sizeBytes === 0) {
    try { unlinkSync(destPath) } catch { /* ignore */ }
    throw new AppError('Arquivo de áudio vazio.', 400)
  }

  const probedDuration = (await probeAudioDurationSec(destPath)) || 0
  const baseTitle = cleanOrig.replace(/\.[^.]+$/, '')
  const title = (params.title?.trim() || baseTitle || 'Áudio importado').slice(0, 160)
  const now = new Date().toISOString()

  db.prepare(
    `INSERT INTO cataudio_recordings (
      id, user_id, title, file_name, file_path, mime_type, source, capture_engine,
      duration_sec, size_bytes, bitrate_kbps, status, transcription_status, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, 'import', 'import', ?, ?, 0, 'ready', 'none', ?, ?)`
  ).run(id, userId, title, fileName, destPath, mimeType, probedDuration, sizeBytes, now, now)

  logInfo('cataudio.recording', 'Arquivo de áudio externo importado', {
    recordingId: id,
    sizeBytes,
    durationSec: probedDuration
  })

  return getRecording(userId, id)
}

export function getRecordingStreamInfo(userId: string, rawId: string): {
  filePath: string
  mimeType: string
  sizeBytes: number
  downloadFileName: string
} {
  const row = getRecordingRow(userId, rawId)
  let targetPath = row.file_path
  if (!existsSync(targetPath)) {
    const ext = extname(row.file_name) || '.webm'
    const partPath = safeResolveInside(userRecordingsDir(userId), `${row.id}.part${ext}`)
    if (existsSync(partPath)) targetPath = partPath
    else throw new AppError('Arquivo de áudio não encontrado em disco', 404)
  }
  const sizeBytes = statSync(targetPath).size
  const ext = extname(targetPath) || '.webm'
  const safeBase = sanitizeFileName(row.title.replace(/\s+/g, '-').slice(0, 80) || row.id)
  return {
    filePath: targetPath,
    mimeType: row.mime_type || EXT_TO_MIME[ext] || 'audio/webm',
    sizeBytes,
    downloadFileName: safeBase.endsWith(ext) ? safeBase : `${safeBase}${ext}`
  }
}

// ==================== MARKERS ====================

export function listMarkers(userId: string, rawRecordingId: string): AudioMarkerRecord[] {
  const rec = getRecordingRow(userId, rawRecordingId)
  const rows = db
    .prepare(
      'SELECT id, recording_id, time_sec, label, created_at FROM cataudio_markers WHERE recording_id = ? AND user_id = ? ORDER BY time_sec ASC'
    )
    .all(rec.id, userId) as Array<{
    id: string
    recording_id: string
    time_sec: number
    label: string
    created_at: string
  }>
  return rows.map((r) => ({
    id: r.id,
    recordingId: r.recording_id,
    timeSec: Number(r.time_sec),
    label: r.label,
    createdAt: r.created_at
  }))
}

export function addMarker(userId: string, rawRecordingId: string, rawBody: unknown): AudioMarkerRecord {
  const rec = getRecordingRow(userId, rawRecordingId)
  const body = rawBody && typeof rawBody === 'object' ? (rawBody as Record<string, unknown>) : {}
  const timeSec = Number(body.timeSec)
  if (!Number.isFinite(timeSec) || timeSec < 0) {
    throw new AppError('Timestamp inválido para o marcador', 400)
  }
  const label = (typeof body.label === 'string' && body.label.trim() ? body.label.trim() : 'Marcador').slice(0, 240)
  const id = randomUUID()
  const now = new Date().toISOString()
  db.prepare(
    'INSERT INTO cataudio_markers (id, recording_id, user_id, time_sec, label, created_at) VALUES (?, ?, ?, ?, ?, ?)'
  ).run(id, rec.id, userId, Number(timeSec.toFixed(2)), label, now)
  return { id, recordingId: rec.id, timeSec: Number(timeSec.toFixed(2)), label, createdAt: now }
}

export function deleteMarker(userId: string, rawRecordingId: string, rawMarkerId: string): { deleted: true } {
  const rec = getRecordingRow(userId, rawRecordingId)
  const markerId = assertValidId(rawMarkerId)
  db.prepare('DELETE FROM cataudio_markers WHERE id = ? AND recording_id = ? AND user_id = ?').run(
    markerId,
    rec.id,
    userId
  )
  return { deleted: true }
}

// ==================== WHISPER MODEL MANAGER ====================

function checkFileGgmlIntegrity(filePath: string): { valid: boolean; reason?: string } {
  if (!existsSync(filePath)) return { valid: false, reason: 'Arquivo não encontrado em disco.' }
  const stat = statSync(filePath)
  if (stat.size < 1024 * 1024) {
    return { valid: false, reason: 'Arquivo muito pequeno para ser um modelo Whisper GGML válido (< 1 MB).' }
  }
  const buf = Buffer.alloc(16)
  const fd = openSync(filePath, 'r')
  try {
    readSync(fd, buf, 0, 16, 0)
  } finally {
    closeSync(fd)
  }
  return validateGgmlHeader(buf)
}

export function listWhisperModels(userId: string) {
  const { resources, storage } = listResources(userId, 'cataudio')
  const totalRamGb = totalmem() / (1024 * 1024 * 1024)

  const installedPaths = new Map<string, string>()
  const rows = db
    .prepare(`SELECT id, file_path FROM installed_resources WHERE user_id = ? AND plugin_id = 'cataudio'`)
    .all(userId) as Array<{ id: string; file_path: string }>
  for (const r of rows) installedPaths.set(r.id, r.file_path)

  const models = resources.map((res) => {
    const req = WHISPER_MODEL_REQUIREMENTS[res.id] || {
      tier: 'custom' as const,
      minRamGb: 1,
      recommendedRamGb: 2,
      label: 'Modelo GGML personalizado'
    }
    const filePath = installedPaths.get(res.id)
    const ggmlCheck = res.installed && filePath ? checkFileGgmlIntegrity(filePath) : null
    return {
      ...res,
      tier: req.tier,
      minRamGb: req.minRamGb,
      recommendedRamGb: req.recommendedRamGb,
      requirementsLabel: req.label,
      compatible: totalRamGb >= req.minRamGb,
      recommended: totalRamGb >= req.recommendedRamGb,
      ggmlValid: ggmlCheck ? ggmlCheck.valid : null,
      integrityNote: ggmlCheck && !ggmlCheck.valid ? ggmlCheck.reason : null
    }
  })

  return { models, storage, hostRamGb: Number(totalRamGb.toFixed(1)) }
}

export async function downloadWhisperModel(userId: string, modelId: string) {
  return startResourceDownload(userId, modelId)
}

export function pauseWhisperModelDownload(userId: string, modelId: string) {
  return pauseResourceDownload(userId, modelId)
}

export function cancelWhisperModelDownload(userId: string, modelId: string) {
  return cancelResourceDownload(userId, modelId)
}

export async function verifyWhisperModel(userId: string, modelId: string) {
  const row = db
    .prepare(`SELECT id, file_path, sha256 FROM installed_resources WHERE user_id = ? AND id = ? AND plugin_id = 'cataudio'`)
    .get(userId, modelId) as { id: string; file_path: string; sha256: string | null } | undefined
  if (!row || !existsSync(row.file_path)) {
    throw new AppError('Modelo Whisper não encontrado em disco.', 404)
  }
  const ggml = checkFileGgmlIntegrity(row.file_path)
  const sha256 = await sha256File(row.file_path)
  const hashMatches = !row.sha256 || row.sha256.toLowerCase() === sha256.toLowerCase()
  const valid = ggml.valid && hashMatches
  if (valid && !row.sha256) {
    db.prepare('UPDATE installed_resources SET sha256 = ?, verified = 1 WHERE user_id = ? AND id = ?').run(
      sha256,
      userId,
      modelId
    )
  }
  return {
    modelId,
    valid,
    ggmlValid: ggml.valid,
    hashMatches,
    sha256,
    reason: !ggml.valid ? ggml.reason : !hashMatches ? 'Checksum SHA-256 divergiu do arquivo originalmente instalado.' : null
  }
}

export async function importWhisperModelFile(userId: string, file: File, name?: string) {
  const head = Buffer.from(await file.slice(0, 16).arrayBuffer())
  const headerCheck = validateGgmlHeader(head)
  if (!headerCheck.valid) {
    throw new AppError(headerCheck.reason || 'Arquivo não é um modelo GGML válido para whisper.cpp.', 400)
  }
  const buffer = Buffer.from(await file.arrayBuffer())
  return importManualResource(userId, {
    pluginId: 'cataudio',
    name: name?.trim() || file.name,
    fileName: file.name,
    license: 'MIT',
    buffer
  })
}

export function deleteWhisperModel(userId: string, modelId: string) {
  return deleteInstalledResource(userId, modelId)
}

// ==================== LOCAL TRANSCRIPTION (whisper.cpp) ====================

export function getTranscription(userId: string, rawRecordingId: string): TranscriptionRecord | null {
  const rec = getRecordingRow(userId, rawRecordingId)
  const row = db
    .prepare('SELECT * FROM cataudio_transcriptions WHERE recording_id = ? AND user_id = ?')
    .get(rec.id, userId) as
    | {
        recording_id: string
        model_id: string
        model_name: string
        requested_language: string
        detected_language: string | null
        segments_json: string
        full_text: string
        personal_notes: string
        duration_sec: number
        created_at: string
        updated_at: string
      }
    | undefined

  if (!row) return null
  let segments: TranscriptSegment[] = []
  try {
    const parsed = JSON.parse(row.segments_json)
    if (Array.isArray(parsed)) segments = parsed as TranscriptSegment[]
  } catch {
    segments = []
  }

  return {
    recordingId: row.recording_id,
    modelId: row.model_id,
    modelName: row.model_name,
    requestedLanguage: row.requested_language,
    detectedLanguage: row.detected_language,
    segments,
    fullText: row.full_text,
    personalNotes: row.personal_notes || '',
    durationSec: Number(row.duration_sec || rec.duration_sec || 0),
    createdAt: row.created_at,
    updatedAt: row.updated_at
  }
}

export function updateTranscription(
  userId: string,
  rawRecordingId: string,
  rawBody: unknown
): TranscriptionRecord {
  const existing = getTranscription(userId, rawRecordingId)
  if (!existing) {
    throw new AppError('Transcrição não encontrada para esta gravação.', 404)
  }
  const body = rawBody && typeof rawBody === 'object' ? (rawBody as Record<string, unknown>) : {}

  let segments = existing.segments
  if (Array.isArray(body.segments)) {
    segments = body.segments
      .filter((s): s is Record<string, unknown> => Boolean(s && typeof s === 'object'))
      .map((s, idx) => ({
        id: typeof s.id === 'string' && s.id.trim() ? s.id.trim().slice(0, 64) : `seg_${idx + 1}`,
        startSec: Math.max(0, Number(s.startSec) || 0),
        endSec: Math.max(0, Number(s.endSec) || 0),
        text: typeof s.text === 'string' ? s.text.trim() : ''
      }))
      .filter((s) => s.text.length > 0)
  }

  const fullText =
    typeof body.fullText === 'string' && !Array.isArray(body.segments)
      ? body.fullText
      : segments.map((s) => s.text).join('\n')

  const personalNotes =
    typeof body.personalNotes === 'string' ? body.personalNotes.slice(0, 200_000) : existing.personalNotes
  const detectedLanguage =
    typeof body.detectedLanguage === 'string' && body.detectedLanguage.trim()
      ? body.detectedLanguage.trim().slice(0, 16)
      : existing.detectedLanguage
  const now = new Date().toISOString()

  db.prepare(
    `UPDATE cataudio_transcriptions
     SET segments_json = ?, full_text = ?, personal_notes = ?, detected_language = ?, updated_at = ?
     WHERE recording_id = ? AND user_id = ?`
  ).run(JSON.stringify(segments), fullText, personalNotes, detectedLanguage, now, existing.recordingId, userId)

  return getTranscription(userId, existing.recordingId)!
}

export function exportTranscriptionContent(
  userId: string,
  rawRecordingId: string,
  format: 'md' | 'txt' | 'srt' | 'vtt'
): { content: string; mimeType: string; fileName: string } {
  const rec = getRecordingRow(userId, rawRecordingId)
  const tr = getTranscription(userId, rec.id)
  if (!tr) {
    throw new AppError('Esta gravação ainda não possui transcrição.', 404)
  }
  const markers = listMarkers(userId, rec.id)
  const baseName = sanitizeFileName(rec.title.replace(/\s+/g, '-').slice(0, 80) || rec.id)
  const lang = tr.detectedLanguage || (tr.requestedLanguage !== 'auto' ? tr.requestedLanguage : null)

  if (format === 'md') {
    return {
      content: formatTranscriptionMarkdown({
        title: rec.title,
        createdAt: rec.created_at,
        durationSec: tr.durationSec || rec.duration_sec,
        language: lang,
        modelName: tr.modelName,
        segments: tr.segments,
        markers,
        personalNotes: tr.personalNotes
      }),
      mimeType: 'text/markdown; charset=utf-8',
      fileName: `${baseName}.md`
    }
  }
  if (format === 'srt') {
    return {
      content: formatTranscriptionSrt(tr.segments),
      mimeType: 'application/x-subrip; charset=utf-8',
      fileName: `${baseName}.srt`
    }
  }
  if (format === 'vtt') {
    return {
      content: formatTranscriptionVtt(tr.segments),
      mimeType: 'text/vtt; charset=utf-8',
      fileName: `${baseName}.vtt`
    }
  }
  return {
    content: formatTranscriptionTxt(tr.segments),
    mimeType: 'text/plain; charset=utf-8',
    fileName: `${baseName}.txt`
  }
}

export function getTranscriptionJobState(recordingId: string): TranscriptionJobState | null {
  return activeTranscriptionJobs.get(recordingId)?.state ?? null
}

export function listActiveTranscriptionJobs(userId: string): TranscriptionJobState[] {
  const userIds = new Set(
    (
      db.prepare('SELECT id FROM cataudio_recordings WHERE user_id = ?').all(userId) as Array<{ id: string }>
    ).map((r) => r.id)
  )
  const out: TranscriptionJobState[] = []
  for (const [recId, job] of activeTranscriptionJobs.entries()) {
    if (userIds.has(recId)) out.push(job.state)
  }
  return out
}

export async function startTranscriptionJob(
  userId: string,
  rawRecordingId: string,
  rawBody?: unknown,
  testOverrides?: {
    whisperBin?: string
    ffmpegBin?: string
    skipConvert?: boolean
    awaitCompletion?: boolean
  }
): Promise<TranscriptionJobState> {
  const rec = getRecordingRow(userId, rawRecordingId)
  if (rec.status !== 'ready') {
    throw new AppError('Finalize ou recupere a gravação antes de iniciar a transcrição.', 409)
  }
  if (!existsSync(rec.file_path)) {
    throw new AppError('Arquivo de áudio original não encontrado em disco.', 404)
  }
  const existing = activeTranscriptionJobs.get(rec.id)
  if (existing && ['queued', 'preparing', 'transcribing', 'saving'].includes(existing.state.status)) {
    return existing.state
  }

  const body = rawBody && typeof rawBody === 'object' ? (rawBody as Record<string, unknown>) : {}
  const modelId = typeof body.modelId === 'string' && body.modelId.trim() ? body.modelId.trim() : ''
  if (!modelId) {
    throw new AppError('Selecione um modelo Whisper instalado antes de transcrever.', 400)
  }

  const modelRow = db
    .prepare(
      `SELECT id, name, file_path FROM installed_resources WHERE user_id = ? AND id = ? AND plugin_id = 'cataudio'`
    )
    .get(userId, modelId) as { id: string; name: string; file_path: string } | undefined
  if (!modelRow || !existsSync(modelRow.file_path)) {
    throw new AppError('O modelo Whisper selecionado não está instalado. Baixe-o em Configurações.', 400)
  }
  if (!testOverrides?.whisperBin) {
    const ggmlCheck = checkFileGgmlIntegrity(modelRow.file_path)
    if (!ggmlCheck.valid) {
      throw new AppError(`Modelo Whisper corrompido ou inválido: ${ggmlCheck.reason}`, 400)
    }
  }

  let customBin = ''
  try {
    const plugin = getPlugin(userId, 'cataudio')
    if (typeof plugin.config.whisperBinaryPath === 'string') customBin = plugin.config.whisperBinaryPath.trim()
  } catch {
    // ignore
  }

  const whisperBin = testOverrides?.whisperBin
    ? { available: true, path: testOverrides.whisperBin }
    : await findWhisperBinary(customBin)
  if (!whisperBin.available || !whisperBin.path) {
    throw new AppError(
      'Binário whisper.cpp (whisper-cli) não encontrado. Instale o whisper.cpp no sistema ou informe o caminho do executável em Configurações.',
      400
    )
  }

  const ffmpegBin = testOverrides?.ffmpegBin || 'ffmpeg'
  if (!testOverrides?.skipConvert && !testOverrides?.ffmpegBin) {
    const ff = await probeBinary('ffmpeg', ['-version'])
    if (!ff.available) {
      throw new AppError(
        'FFmpeg não encontrado no sistema. Ele é necessário para preparar o áudio (16 kHz mono WAV) para o whisper.cpp.',
        400
      )
    }
  }

  const language = typeof body.language === 'string' && /^[a-z]{2,4}$/i.test(body.language.trim())
    ? body.language.trim().toLowerCase()
    : 'auto'
  const cpuCount = Math.max(1, cpus().length)
  const threads = Math.max(
    1,
    Math.min(cpuCount, Math.round(Number(body.threads) || Math.max(1, Math.min(4, cpuCount - 1 || 1))))
  )
  const useGpu = body.useGpu === true

  const now = new Date().toISOString()
  const tempDir = join(audioTempRoot(), `job-${rec.id}-${Date.now()}`)
  mkdirSync(tempDir, { recursive: true })

  const state: TranscriptionJobState = {
    recordingId: rec.id,
    status: 'preparing',
    progress: 2,
    phase: 'Preparando áudio (16 kHz mono WAV)…',
    modelId: modelRow.id,
    modelName: modelRow.name,
    requestedLanguage: language,
    detectedLanguage: language === 'auto' ? null : language,
    useGpu,
    threads,
    error: null,
    startedAt: now,
    updatedAt: now
  }

  const job: ActiveTranscriptionJob = {
    state,
    child: null,
    cancelled: false,
    tempDir
  }
  activeTranscriptionJobs.set(rec.id, job)

  db.prepare(`UPDATE cataudio_recordings SET transcription_status = 'transcribing', updated_at = ? WHERE id = ?`).run(
    now,
    rec.id
  )

  const runPromise = (async () => {
    try {
      const wavPath = join(tempDir, 'input.wav')
      const outPrefix = join(tempDir, 'transcript')
      const jsonOutPath = `${outPrefix}.json`

      // Phase 1: Convert to 16 kHz mono 16-bit PCM WAV (streaming on disk, low RAM)
      const inputForWhisper = testOverrides?.skipConvert ? rec.file_path : wavPath
      if (!testOverrides?.skipConvert) {
        await new Promise<void>((resolveConvert, rejectConvert) => {
          const child = spawn(
            ffmpegBin,
            ['-hide_banner', '-y', '-i', rec.file_path, '-ar', '16000', '-ac', '1', '-c:a', 'pcm_s16le', wavPath],
            {
              stdio: ['ignore', 'ignore', 'pipe'],
              windowsHide: true,
              detached: process.platform !== 'win32'
            }
          )
          job.child = child
          let stderrTail = ''
          child.stderr?.on('data', (chunk: Buffer) => {
            stderrTail = (stderrTail + chunk.toString('utf8')).slice(-600)
          })
          child.on('error', rejectConvert)
          child.on('exit', (code) => {
            if (job.child === child) job.child = null
            if (job.cancelled) return rejectConvert(new Error('CANCELLED'))
            if (code !== 0) return rejectConvert(new Error(`Falha ao preparar áudio com FFmpeg: ${stderrTail.trim() || `código ${code}`}`))
            resolveConvert()
          })
        })
      }

      if (job.cancelled) throw new Error('CANCELLED')

      // Phase 2: Run whisper.cpp in isolated child process
      state.status = 'transcribing'
      state.progress = 10
      state.phase = `Transcrevendo localmente (${modelRow.name} · ${useGpu ? 'GPU' : `CPU ${threads} threads`})…`
      state.updatedAt = new Date().toISOString()

      const whisperArgs = [
        '-m', modelRow.file_path,
        '-f', inputForWhisper,
        '-l', language,
        '-t', String(threads),
        '-oj',
        '-of', outPrefix,
        '-pp'
      ]
      if (!useGpu) {
        whisperArgs.push('-ng')
      }

      await new Promise<void>((resolveRun, rejectRun) => {
        const binPath = whisperBin.path!
        const binDir = isAbsolute(binPath) ? dirname(binPath) : undefined
        const spawnEnv = { ...process.env }
        if (binDir && process.platform === 'linux') {
          spawnEnv.LD_LIBRARY_PATH = spawnEnv.LD_LIBRARY_PATH
            ? `${binDir}:${spawnEnv.LD_LIBRARY_PATH}`
            : binDir
        }
        const child = spawn(binPath, whisperArgs, {
          stdio: ['ignore', 'pipe', 'pipe'],
          windowsHide: true,
          detached: process.platform !== 'win32',
          ...(binDir ? { cwd: binDir } : {}),
          env: spawnEnv
        })
        job.child = child
        let errBuf = ''

        const handleOutput = (chunk: Buffer) => {
          const text = chunk.toString('utf8')
          for (const line of text.split(/\r?\n/)) {
            const pct = parseWhisperProgress(line)
            if (pct !== null) {
              state.progress = Math.min(97, Math.max(10, Math.round(10 + pct * 0.87)))
              state.updatedAt = new Date().toISOString()
            }
            const detected = parseWhisperDetectedLanguage(line)
            if (detected) {
              state.detectedLanguage = detected
            }
          }
        }

        child.stdout?.on('data', handleOutput)
        child.stderr?.on('data', (chunk: Buffer) => {
          handleOutput(chunk)
          errBuf = (errBuf + chunk.toString('utf8')).slice(-800)
        })
        child.on('error', rejectRun)
        child.on('exit', (code) => {
          if (job.child === child) job.child = null
          if (job.cancelled) return rejectRun(new Error('CANCELLED'))
          if (code !== 0) {
            return rejectRun(new Error(`whisper.cpp encerrou com código ${code}. ${errBuf.trim().slice(-240)}`))
          }
          resolveRun()
        })
      })

      if (job.cancelled) throw new Error('CANCELLED')

      // Phase 3: Parse JSON segments & persist
      state.status = 'saving'
      state.progress = 98
      state.phase = 'Salvando transcrição local…'
      state.updatedAt = new Date().toISOString()

      if (!existsSync(jsonOutPath)) {
        throw new Error('O whisper.cpp concluiu sem gerar o arquivo JSON esperado.')
      }
      const rawJson = readFileSync(jsonOutPath, 'utf8')
      const parsed = parseWhisperJsonOutput(rawJson)
      const finalLang = parsed.detectedLanguage || state.detectedLanguage || (language !== 'auto' ? language : null)
      const fullText = parsed.segments.map((s) => s.text).join('\n')
      const savedAt = new Date().toISOString()

      db.prepare(
        `INSERT INTO cataudio_transcriptions (
          recording_id, user_id, model_id, model_name, requested_language, detected_language,
          segments_json, full_text, personal_notes, duration_sec, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, '', ?, ?, ?)
        ON CONFLICT(recording_id) DO UPDATE SET
          model_id = excluded.model_id,
          model_name = excluded.model_name,
          requested_language = excluded.requested_language,
          detected_language = excluded.detected_language,
          segments_json = excluded.segments_json,
          full_text = excluded.full_text,
          duration_sec = excluded.duration_sec,
          updated_at = excluded.updated_at`
      ).run(
        rec.id,
        userId,
        modelRow.id,
        modelRow.name,
        language,
        finalLang,
        JSON.stringify(parsed.segments),
        fullText,
        rec.duration_sec,
        savedAt,
        savedAt
      )

      db.prepare(`UPDATE cataudio_recordings SET transcription_status = 'done', updated_at = ? WHERE id = ?`).run(
        savedAt,
        rec.id
      )

      state.status = 'done'
      state.progress = 100
      state.detectedLanguage = finalLang
      state.phase = 'Transcrição concluída!'
      state.updatedAt = savedAt

      // Privacy: log only technical metadata, NEVER transcript content
      logInfo('cataudio.transcription', 'Transcrição local concluída', {
        recordingId: rec.id,
        modelId: modelRow.id,
        segmentsCount: parsed.segments.length,
        detectedLanguage: finalLang
      })
    } catch (err) {
      const finishedAt = new Date().toISOString()
      if (job.cancelled || (err instanceof Error && err.message === 'CANCELLED')) {
        state.status = 'cancelled'
        state.phase = 'Transcrição cancelada pelo usuário'
        state.error = null
        state.updatedAt = finishedAt
        db.prepare(`UPDATE cataudio_recordings SET transcription_status = 'cancelled', updated_at = ? WHERE id = ?`).run(
          finishedAt,
          rec.id
        )
        logInfo('cataudio.transcription', 'Transcrição cancelada pelo usuário', { recordingId: rec.id })
      } else {
        const message = err instanceof Error ? err.message : 'Erro desconhecido na transcrição'
        state.status = 'error'
        state.phase = 'Erro na transcrição'
        state.error = message
        state.updatedAt = finishedAt
        db.prepare(`UPDATE cataudio_recordings SET transcription_status = 'error', updated_at = ? WHERE id = ?`).run(
          finishedAt,
          rec.id
        )
        logWarn('cataudio.transcription', 'Falha na transcrição local', { recordingId: rec.id, error: message })
      }
    } finally {
      safeRm(tempDir)
      // Release job entry after brief retention window so UI polling can read final status
      setTimeout(() => {
        if (activeTranscriptionJobs.get(rec.id) === job) {
          activeTranscriptionJobs.delete(rec.id)
        }
      }, 60_000).unref()
    }
  })()

  if (testOverrides?.awaitCompletion) {
    await runPromise
  }

  return state
}

export function cancelTranscription(userId: string, rawRecordingId: string): TranscriptionJobState {
  const rec = getRecordingRow(userId, rawRecordingId)
  const job = activeTranscriptionJobs.get(rec.id)
  if (!job) {
    db.prepare(`UPDATE cataudio_recordings SET transcription_status = 'cancelled', updated_at = ? WHERE id = ? AND transcription_status = 'transcribing'`).run(
      new Date().toISOString(),
      rec.id
    )
    return {
      recordingId: rec.id,
      status: 'cancelled',
      progress: 0,
      phase: 'Cancelada',
      modelId: '',
      modelName: '',
      requestedLanguage: 'auto',
      detectedLanguage: null,
      useGpu: false,
      threads: 1,
      error: null,
      startedAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    }
  }
  job.cancelled = true
  killProcessTree(job.child)
  job.child = null
  job.state.status = 'cancelled'
  job.state.phase = 'Cancelando transcrição…'
  job.state.updatedAt = new Date().toISOString()
  safeRm(job.tempDir)
  return job.state
}

// ==================== LIFECYCLE (CRASH RECOVERY & CLEAN SHUTDOWN) ====================

export function initCatAudioRuntime(): void {
  try {
    // Mark any leftover in-progress recordings from a previous crash/forced close as recoverable
    const res = db
      .prepare(
        `UPDATE cataudio_recordings SET status = 'interrupted', updated_at = ? WHERE status IN ('recording', 'paused')`
      )
      .run(new Date().toISOString())
    if (res.changes > 0) {
      logInfo('cataudio.recovery', 'Gravações interrompidas marcadas para recuperação', { count: res.changes })
    }
    // Reset stale transcribing statuses from unexpected exit
    db.prepare(
      `UPDATE cataudio_recordings SET transcription_status = 'error', updated_at = ? WHERE transcription_status IN ('queued', 'transcribing')`
    ).run(new Date().toISOString())

    // Clean orphaned temporary transcription directories
    const tmp = join(DATA_DIR, 'cataudio', 'tmp')
    if (existsSync(tmp)) {
      for (const name of readdirSync(tmp)) {
        if (name.startsWith('job-')) safeRm(join(tmp, name))
      }
    }
  } catch {
    // DB may not be migrated yet in isolated test harness
  }
}

export function shutdownCatAudioRuntime(): void {
  for (const capture of activeNativeCaptures.values()) {
    killProcessTree(capture.wasapiChild)
    capture.wasapiChild = null
    killProcessTree(capture.child)
    capture.child = null
  }
  activeNativeCaptures.clear()

  for (const job of activeTranscriptionJobs.values()) {
    job.cancelled = true
    killProcessTree(job.child)
    job.child = null
    safeRm(job.tempDir)
  }
  activeTranscriptionJobs.clear()
}
