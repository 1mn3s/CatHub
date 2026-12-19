import { atomicPrivateWrite, offlineVault } from '../../persistence/vault-crypto.js'
import {
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  unlinkSync
} from 'node:fs'
import { createHash, randomUUID } from 'node:crypto'
import { homedir, hostname, networkInterfaces, platform } from 'node:os'
import { dirname, isAbsolute, join, parse, relative, resolve, sep } from 'node:path'
import { DATA_DIR } from '../../config.js'
import { toMarkdown } from '../../content.js'
import type { RichNode } from '../../content.js'
import { AppError } from '../../http/errors.js'
import { logError, logInfo } from '../../diagnostics/logger.js'
import { listPages, now } from '../library/repository.js'
import { listCards } from '../flashcards/repository.js'
import { workspaceServiceFor, workspaceStoreFor } from '../local-workspace/routes.js'
import { exportBackupWithJson, importBackup } from './service.js'
import { validateBackup } from './validation.js'

export type MirrorHistoryEntry = {
  id: string
  at: string
  status: 'ok' | 'error'
  summary: string
  backupFile: string | null
}

export type MirrorVersionEntry = {
  filename: string
  createdAt: string
  sizeBytes: number
  isLatest: boolean
  versionNumber: number
  verifiedAt?: string | null
}

export type MachineSyncInfo = {
  hostname: string
  platform: string
  platformLabel: string
  defaultSyncDir: string
  localIps: string[]
}

export type MirrorConfig = {
  enabled: boolean
  targetDir: string
  includeNotesMd: boolean
  includeFlashcardsMd: boolean
  includeJsonBackup: boolean
  keepBackups: number
  autoMinutes: number
  lastRunAt: string | null
  lastStatus: 'idle' | 'ok' | 'error'
  lastSummary: string
  lastError: string
  lastVerifiedAt?: string | null
  history?: MirrorHistoryEntry[]
}

export type CloudFolderSuggestion = {
  label: string
  provider: 'google-drive' | 'onedrive' | 'dropbox' | 'syncthing' | 'local'
  path: string
}

export type MirrorRunStats = {
  notesExported: number
  notesRemoved: number
  flashcardsExported: number
  decksExported: number
  backupFile: string | null
  backupSkippedReason?: string
}

type MirrorManifest = {
  version: 1
  updatedAt: string
  noteFiles: string[]
  flashcardFiles: string[]
}

const CONFIG_FILE = 'mirror-config.json'
const MANIFEST_NAME = '.cathub-mirror.json'
const VALID_INTERVALS = new Set([0, 5, 15, 30, 60, 360, 1440])

const DEFAULT_CONFIG: MirrorConfig = {
  enabled: false,
  targetDir: '',
  includeNotesMd: true,
  includeFlashcardsMd: true,
  includeJsonBackup: true,
  keepBackups: 5,
  autoMinutes: 0,
  lastRunAt: null,
  lastStatus: 'idle',
  lastSummary: '',
  lastError: ''
}

const scheduledTimers = new Map<string, ReturnType<typeof setInterval>>()

function sanitizeSegment(raw: string, fallback: string): string {
  const cleaned = raw
    .replace(/[\\/:*?"<>|\r\n\t]+/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/^\.+|\.+$/g, '')
    .trim()
    .slice(0, 90)
  return cleaned || fallback
}

function isProtectedSystemDir(resolvedPath: string): boolean {
  const normalized = resolvedPath.replace(/[\\/]+$/, '')
  if (!normalized || normalized === '/') return true
  if (/^[A-Za-z]:$/.test(normalized)) return true
  const lower = normalized.toLowerCase()
  const blocked = [
    '/etc',
    '/usr',
    '/bin',
    '/sbin',
    '/var',
    '/boot',
    '/proc',
    '/sys',
    '/dev',
    '/system',
    '/library',
    'c:\\windows',
    'c:\\program files',
    'c:\\program files (x86)',
    'c:\\programdata'
  ]
  return blocked.some((b) => lower === b || lower.startsWith(b + sep))
}

function isInsideDir(candidate: string, base: string): boolean {
  const rel = relative(resolve(base), resolve(candidate))
  return rel === '' || (!rel.startsWith('..') && !isAbsolute(rel))
}

export function validateTargetDir(raw: unknown): string {
  const trimmed = typeof raw === 'string' ? raw.trim() : ''
  if (!trimmed) return ''
  if (!isAbsolute(trimmed)) {
    throw new AppError(
      'Informe um caminho absoluto da pasta (ex.: G:\\Meu Drive\\CatHub ou /home/usuario/Drive/CatHub).',
      400
    )
  }
  const resolved = resolve(trimmed)
  if (isProtectedSystemDir(resolved)) {
    throw new AppError('Pasta de sistema não permitida para backup.', 400)
  }
  if (isInsideDir(resolved, DATA_DIR) || isInsideDir(DATA_DIR, resolved)) {
    throw new AppError(
      'Escolha uma pasta fora do diretório interno de dados do CatHub (DATA_DIR).',
      400
    )
  }
  if (existsSync(resolved)) {
    const stat = lstatSync(resolved)
    if (!stat.isDirectory()) {
      throw new AppError('O caminho informado existe, mas não é uma pasta.', 400)
    }
  } else {
    // Ensure at least the parent drive/root exists so typos like Z:\nonexistent fail cleanly
    let probe = dirname(resolved)
    let foundExisting = false
    for (let depth = 0; depth < 3; depth++) {
      if (existsSync(probe)) {
        foundExisting = true
        break
      }
      const next = dirname(probe)
      if (next === probe) break
      probe = next
    }
    if (!foundExisting) {
      throw new AppError('Pasta-mãe ou unidade não encontrada no computador.', 400)
    }
  }
  return resolved
}

export function detectCloudFolders(): CloudFolderSuggestion[] {
  const home = homedir()
  const candidates: Array<{
    label: string
    provider: CloudFolderSuggestion['provider']
    base: string | undefined
  }> = [
    { label: 'OneDrive', provider: 'onedrive', base: process.env.OneDrive },
    { label: 'OneDrive', provider: 'onedrive', base: process.env.OneDriveConsumer },
    { label: 'OneDrive Trabalho', provider: 'onedrive', base: process.env.OneDriveCommercial },
    { label: 'OneDrive', provider: 'onedrive', base: join(home, 'OneDrive') },
    { label: 'Google Drive (G:)', provider: 'google-drive', base: 'G:\\Meu Drive' },
    { label: 'Google Drive (G:)', provider: 'google-drive', base: 'G:\\My Drive' },
    { label: 'Google Drive (H:)', provider: 'google-drive', base: 'H:\\Meu Drive' },
    { label: 'Google Drive (H:)', provider: 'google-drive', base: 'H:\\My Drive' },
    { label: 'Google Drive', provider: 'google-drive', base: join(home, 'Google Drive') },
    { label: 'Google Drive', provider: 'google-drive', base: join(home, 'GoogleDrive') },
    { label: 'Dropbox', provider: 'dropbox', base: join(home, 'Dropbox') },
    ...(existsSync(join(home, 'Sync', '.stfolder'))
      ? [{ label: 'Syncthing (Sync)', provider: 'syncthing' as const, base: join(home, 'Sync') }]
      : []),
    { label: 'Syncthing', provider: 'syncthing', base: join(home, 'Syncthing') },
    { label: 'Documentos (Este PC)', provider: 'local', base: join(home, 'Documents') },
    { label: 'Documentos (Este PC)', provider: 'local', base: join(home, 'Documentos') },
    { label: 'Área de Trabalho (Este PC)', provider: 'local', base: join(home, 'Desktop') }
  ]

  const seen = new Set<string>()
  const suggestions: CloudFolderSuggestion[] = []
  for (const item of candidates) {
    if (!item.base) continue
    const resolvedBase = resolve(item.base)
    if (seen.has(resolvedBase.toLowerCase())) continue
    try {
      if (existsSync(resolvedBase) && lstatSync(resolvedBase).isDirectory()) {
        seen.add(resolvedBase.toLowerCase())
        suggestions.push({
          label: item.label,
          provider: item.provider,
          path: join(resolvedBase, 'CatHub')
        })
      }
    } catch {
      /* ignore inaccessible drives */
    }
  }
  return suggestions.slice(0, 6)
}

export function getMachineSyncInfo(): MachineSyncInfo {
  const suggestions = detectCloudFolders()
  const localPref = suggestions.find((s) => s.provider === 'local')
  const defaultSyncDir =
    suggestions[0]?.path || localPref?.path || join(homedir(), 'CatHub-Sync')

  const localIps: string[] = []
  try {
    const nets = networkInterfaces()
    for (const entries of Object.values(nets)) {
      for (const info of entries || []) {
        if (info.family === 'IPv4' && !info.internal && info.address) {
          if (!localIps.includes(info.address)) localIps.push(info.address)
        }
      }
    }
  } catch {
    /* ignore */
  }

  const osPlatform = platform()
  const platformLabel =
    osPlatform === 'win32' ? 'Windows' : osPlatform === 'darwin' ? 'macOS' : 'Linux'

  return {
    hostname: hostname() || 'Este computador',
    platform: osPlatform,
    platformLabel,
    defaultSyncDir,
    localIps: localIps.slice(0, 4)
  }
}

export function getMirrorConfig(userId: string): MirrorConfig {
  const store = workspaceStoreFor(userId)
  const raw = store.read<Partial<MirrorConfig>>(CONFIG_FILE, {})
  const history = Array.isArray(raw.history)
    ? raw.history
        .filter((h): h is MirrorHistoryEntry => Boolean(h && typeof h.at === 'string'))
        .slice(0, 12)
    : []
  return {
    ...DEFAULT_CONFIG,
    ...raw,
    enabled: Boolean(raw.enabled),
    targetDir: typeof raw.targetDir === 'string' ? raw.targetDir : '',
    includeNotesMd: raw.includeNotesMd !== false,
    includeFlashcardsMd: raw.includeFlashcardsMd !== false,
    includeJsonBackup: raw.includeJsonBackup !== false,
    keepBackups:
      typeof raw.keepBackups === 'number' && raw.keepBackups >= 1 && raw.keepBackups <= 20
        ? Math.floor(raw.keepBackups)
        : 5,
    autoMinutes:
      typeof raw.autoMinutes === 'number' && VALID_INTERVALS.has(raw.autoMinutes)
        ? raw.autoMinutes
        : 0,
    history
  }
}

export function getMirrorSafety(userId: string) {
  const cfg = getMirrorConfig(userId)
  let sameVolume: boolean | null = null
  if (cfg.targetDir) {
    try {
      let probe = resolve(cfg.targetDir)
      while (!existsSync(probe) && dirname(probe) !== probe) probe = dirname(probe)
      sameVolume = statSync(probe).dev === statSync(DATA_DIR).dev
      if (process.platform === 'win32' && parse(probe).root.toLowerCase() === parse(DATA_DIR).root.toLowerCase()) sameVolume = true
    } catch { /* unavailable external drive */ }
  }
  return { configured: !!cfg.targetDir, sameVolume, encrypted: offlineVault.enabled, lastVerifiedAt: cfg.lastVerifiedAt || null, galleryIncluded: false }
}

async function saveMirrorConfigState(userId: string, config: MirrorConfig): Promise<MirrorConfig> {
  const store = workspaceStoreFor(userId)
  await store.transaction(() => {
    store.write(CONFIG_FILE, config)
  })
  return config
}

export function stopMirrorSchedule(userId?: string) {
  if (userId) {
    const existing = scheduledTimers.get(userId)
    if (existing) {
      clearInterval(existing)
      scheduledTimers.delete(userId)
    }
    return
  }
  for (const [id, timer] of scheduledTimers) {
    clearInterval(timer)
    scheduledTimers.delete(id)
  }
}

export function ensureMirrorSchedule(userId: string) {
  if (scheduledTimers.has(userId)) return
  try {
    const cfg = getMirrorConfig(userId)
    if (cfg.enabled && cfg.targetDir && cfg.autoMinutes > 0) {
      refreshMirrorSchedule(userId, cfg)
    }
  } catch {
    /* optional background mirror */
  }
}

export function refreshMirrorSchedule(userId: string, cfg: MirrorConfig) {
  stopMirrorSchedule(userId)
  if (!cfg.enabled || !cfg.targetDir || cfg.autoMinutes <= 0) return
  const intervalMs = cfg.autoMinutes * 60_000
  const timer = setInterval(() => {
    void runMirror(userId).catch((err) => {
      logError('backup.mirror.auto', 'Auto mirror failed', err)
    })
  }, intervalMs)
  timer.unref()
  scheduledTimers.set(userId, timer)
}

export async function updateMirrorConfig(userId: string, input: unknown): Promise<MirrorConfig> {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new AppError('Configuração de espelhamento inválida', 400)
  }
  const data = input as Record<string, unknown>
  const prev = getMirrorConfig(userId)

  const targetDir = 'targetDir' in data ? validateTargetDir(data.targetDir) : prev.targetDir
  const enabled = 'enabled' in data ? Boolean(data.enabled) : prev.enabled
  if (enabled && !targetDir) {
    throw new AppError('Informe a pasta de destino antes de ativar o espelhamento.', 400)
  }

  const autoMinutes =
    'autoMinutes' in data
      ? Number(data.autoMinutes)
      : prev.autoMinutes
  if (!VALID_INTERVALS.has(autoMinutes)) {
    throw new AppError('Intervalo automático inválido.', 400)
  }

  const keepBackupsRaw = 'keepBackups' in data ? Number(data.keepBackups) : prev.keepBackups
  const keepBackups = Math.max(1, Math.min(20, Math.floor(Number.isFinite(keepBackupsRaw) ? keepBackupsRaw : 5)))

  const next: MirrorConfig = {
    ...prev,
    enabled,
    targetDir,
    includeNotesMd:
      'includeNotesMd' in data ? Boolean(data.includeNotesMd) : prev.includeNotesMd,
    includeFlashcardsMd:
      'includeFlashcardsMd' in data
        ? Boolean(data.includeFlashcardsMd)
        : prev.includeFlashcardsMd,
    includeJsonBackup:
      'includeJsonBackup' in data ? Boolean(data.includeJsonBackup) : prev.includeJsonBackup,
    keepBackups,
    autoMinutes
  }

  await saveMirrorConfigState(userId, next)
  refreshMirrorSchedule(userId, next)
  return next
}

function readMirrorText(path: string, password?: string, recovery = false) {
  const text = readFileSync(path, 'utf8')
  let parsed: { format?: string }
  try { parsed = JSON.parse(text) } catch { return text }
  if (parsed?.format !== 'cathub-offline-encrypted') return text
  const decoded = offlineVault.importValue(parsed, password, recovery) as { text: string }
  return decoded.text
}

function writeFileAtomic(filePath: string, content: string) {
  const protectedContent = offlineVault.enabled ? JSON.stringify(offlineVault.exportValue({ text: content })) : content
  atomicPrivateWrite(filePath, Buffer.from(protectedContent))
}

function yamlEscape(value: string): string {
  if (/[:#[\]{},&*?|<>=!%@`'"\n]/.test(value) || /^\s|\s$/.test(value)) {
    return JSON.stringify(value)
  }
  return value
}

function buildNoteMarkdown(page: {
  id: string
  title: string
  content_json: string
  tags_json: string
  pinned: number
  updated_at: string
}): string {
  const tags = (JSON.parse(page.tags_json || '[]') as string[]).filter(Boolean)
  const fmLines = ['---', `title: ${yamlEscape(page.title)}`]
  if (tags.length) fmLines.push(`tags: [${tags.map(yamlEscape).join(', ')}]`)
  if (page.pinned) fmLines.push('pinned: true')
  fmLines.push(`updatedAt: ${page.updated_at}`)
  fmLines.push('---', '')

  let body = ''
  try {
    const parsed = JSON.parse(page.content_json) as RichNode
    body = toMarkdown(parsed).trim()
  } catch {
    body = ''
  }
  return `${fmLines.join('\n')}\n# ${page.title}\n\n${body ? `${body}\n` : ''}`
}

function buildFlashcardsMarkdown(
  cards: Array<{ deck: string; card_type: string; front: string; back: string }>
): string {
  const byDeck = new Map<string, typeof cards>()
  for (const card of cards) {
    const deck = card.deck || 'Geral'
    const list = byDeck.get(deck) || []
    list.push(card)
    byDeck.set(deck, list)
  }
  const sections: string[] = []
  for (const [deck, list] of byDeck.entries()) {
    const blocks = [`# ${deck}`]
    for (const card of list) {
      if (card.card_type === 'cloze') {
        blocks.push(
          card.back.trim() ? `${card.front.trim()}\nNota: ${card.back.trim()}` : card.front.trim()
        )
      } else {
        blocks.push(`Q: ${card.front.trim()}\nA: ${card.back.trim()}`)
      }
    }
    sections.push(blocks.join('\n\n'))
  }
  return sections.join('\n\n') + (sections.length ? '\n' : '')
}

function readManifest(targetDir: string): MirrorManifest | null {
  const manifestPath = join(targetDir, MANIFEST_NAME)
  if (!existsSync(manifestPath)) return null
  try {
    const parsed = JSON.parse(readMirrorText(manifestPath)) as Partial<MirrorManifest>
    if (parsed.version !== 1) return null
    return {
      version: 1,
      updatedAt: String(parsed.updatedAt || ''),
      noteFiles: Array.isArray(parsed.noteFiles)
        ? parsed.noteFiles.filter((x): x is string => typeof x === 'string')
        : [],
      flashcardFiles: Array.isArray(parsed.flashcardFiles)
        ? parsed.flashcardFiles.filter((x): x is string => typeof x === 'string')
        : []
    }
  } catch {
    return null
  }
}

function removeEmptyParentDirs(startDir: string, stopDir: string) {
  let cursor = resolve(startDir)
  const limit = resolve(stopDir)
  while (cursor !== limit && cursor.startsWith(limit + sep)) {
    try {
      if (readdirSync(cursor).length > 0) break
      rmSync(cursor, { recursive: false })
      cursor = dirname(cursor)
    } catch {
      break
    }
  }
}

export async function runMirror(userId: string): Promise<{
  ok: true
  config: MirrorConfig
  stats: MirrorRunStats
}> {
  const cfg = getMirrorConfig(userId)
  const targetDir = validateTargetDir(cfg.targetDir)
  if (!targetDir) {
    throw new AppError('Configure primeiro uma pasta de destino para o espelho/backup.', 400)
  }

  try {
    mkdirSync(targetDir, { recursive: true })
    const prevManifest = readManifest(targetDir)
    const nextNoteFiles: string[] = []
    const nextFlashcardFiles: string[] = []
    let notesExported = 0
    let notesRemoved = 0
    let flashcardsExported = 0
    let decksExported = 0
    let backupFile: string | null = null
    let backupSkippedReason: string | undefined

    // 1. Mirror Notes as Markdown preserving folder tree
    if (cfg.includeNotesMd) {
      const notesRoot = join(targetDir, 'notas')
      mkdirSync(notesRoot, { recursive: true })
      const pages = listPages(userId)
      const libraryMeta = await workspaceServiceFor(userId).library()
      const pageById = new Map(pages.map((p) => [p.id, p]))
      const hasChildren = new Set<string>()
      for (const p of pages) {
        if (p.parent_id) hasChildren.add(p.parent_id)
      }

      const folderRelDir = new Map<string, string>()
      const usedPaths = new Set<string>()

      const uniqueRelPath = (dirRel: string, baseName: string, ext: string): string => {
        let candidate = dirRel ? `${dirRel}/${baseName}${ext}` : `${baseName}${ext}`
        let n = 2
        while (usedPaths.has(candidate.toLowerCase())) {
          candidate = dirRel ? `${dirRel}/${baseName} (${n++})${ext}` : `${baseName} (${n++})${ext}`
        }
        usedPaths.add(candidate.toLowerCase())
        return candidate
      }

      const resolveContainerDir = (id: string, stack = new Set<string>()): string => {
        const cached = folderRelDir.get(id)
        if (cached !== undefined) return cached
        const item = pageById.get(id)
        if (!item || stack.has(id)) return ''
        stack.add(id)
        const parentDir = item.parent_id ? resolveContainerDir(item.parent_id, stack) : ''
        const seg = sanitizeSegment(item.title, 'Pasta')
        const rel = uniqueRelPath(parentDir, seg, '')
        folderRelDir.set(id, rel)
        return rel
      }

      // First resolve directories for folders & pages with children
      for (const p of pages) {
        if (libraryMeta[p.id]?.kind === 'folder' || hasChildren.has(p.id)) {
          const relDir = resolveContainerDir(p.id)
          if (relDir) mkdirSync(join(notesRoot, ...relDir.split('/')), { recursive: true })
        }
      }

      // Write Markdown files for all non-folder pages
      for (const p of pages) {
        if (libraryMeta[p.id]?.kind === 'folder') continue
        const parentDir = p.parent_id ? resolveContainerDir(p.parent_id) : ''
        const baseName = sanitizeSegment(p.title, 'Nota')
        const relFile = uniqueRelPath(parentDir, baseName, '.md')
        const fullPath = join(notesRoot, ...relFile.split('/'))
        writeFileAtomic(fullPath, buildNoteMarkdown(p))
        nextNoteFiles.push(relFile)
        notesExported++
      }

      // Remove only previously managed .md files that were deleted/renamed
      const currentSet = new Set(nextNoteFiles.map((f) => f.toLowerCase()))
      for (const oldRel of prevManifest?.noteFiles || []) {
        if (currentSet.has(oldRel.toLowerCase())) continue
        const full = resolve(notesRoot, ...oldRel.split('/'))
        if (isInsideDir(full, notesRoot) && existsSync(full)) {
          try {
            unlinkSync(full)
            removeEmptyParentDirs(dirname(full), notesRoot)
            notesRemoved++
          } catch {
            /* ignore locked files */
          }
        }
      }
    }

    // 2. Mirror Flashcards as standard Markdown
    if (cfg.includeFlashcardsMd) {
      const fcRoot = join(targetDir, 'flashcards')
      mkdirSync(fcRoot, { recursive: true })
      const cards = listCards(userId, {})
      if (cards.length > 0) {
        const allRel = 'todos-flashcards.md'
        writeFileAtomic(join(fcRoot, allRel), buildFlashcardsMarkdown(cards))
        nextFlashcardFiles.push(allRel)

        const byDeck = new Map<string, typeof cards>()
        for (const c of cards) {
          const deck = c.deck || 'Geral'
          const list = byDeck.get(deck) || []
          list.push(c)
          byDeck.set(deck, list)
        }
        const usedDeckFiles = new Set<string>([allRel])
        for (const [deck, list] of byDeck.entries()) {
          const safe = sanitizeSegment(deck, 'Baralho')
          let rel = `${safe}.md`
          let n = 2
          while (usedDeckFiles.has(rel.toLowerCase())) {
            rel = `${safe} (${n++}).md`
          }
          usedDeckFiles.add(rel.toLowerCase())
          writeFileAtomic(join(fcRoot, rel), buildFlashcardsMarkdown(list))
          nextFlashcardFiles.push(rel)
          decksExported++
        }
        flashcardsExported = cards.length
      }

      const currentFcSet = new Set(nextFlashcardFiles.map((f) => f.toLowerCase()))
      for (const oldRel of prevManifest?.flashcardFiles || []) {
        if (currentFcSet.has(oldRel.toLowerCase())) continue
        const full = resolve(fcRoot, oldRel)
        if (isInsideDir(full, fcRoot) && existsSync(full)) {
          try {
            unlinkSync(full)
          } catch {
            /* ignore */
          }
        }
      }
    }

    // 3. Full JSON Backup Snapshot with rotation
    if (cfg.includeJsonBackup) {
      const backupsRoot = join(targetDir, 'backups')
      mkdirSync(backupsRoot, { recursive: true })
      try {
        const { json } = exportBackupWithJson(userId)
        const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 23)
        let filename = `cathub-backup-${stamp}.json`
        let seq = 2
        while (existsSync(join(backupsRoot, filename))) {
          filename = `cathub-backup-${stamp}-${seq++}.json`
        }
        writeFileAtomic(join(backupsRoot, filename), json)
        verifySnapshot(join(backupsRoot, filename), true)
        backupFile = filename

        // Rotate old snapshots keeping the newest N
        const snapshots = readdirSync(backupsRoot)
          .filter((name) => /^cathub-backup-[\dT-]+\.json$/i.test(name))
          .sort()
          .reverse()
        for (const stale of snapshots.slice(cfg.keepBackups)) {
          try {
            unlinkSync(join(backupsRoot, stale))
            if (existsSync(join(backupsRoot, stale + '.sha256'))) unlinkSync(join(backupsRoot, stale + '.sha256'))
          } catch {
            /* ignore */
          }
        }
      } catch (err) {
        backupSkippedReason =
          err instanceof Error ? err.message : 'Backup JSON excedeu o limite.'
      }
      if (backupSkippedReason) throw new AppError(`Não foi possível criar e verificar o backup: ${backupSkippedReason}`, 409)
    }

    // Write manifest tracking managed files
    const manifest: MirrorManifest = {
      version: 1,
      updatedAt: now(),
      noteFiles: nextNoteFiles,
      flashcardFiles: nextFlashcardFiles
    }
    writeFileAtomic(join(targetDir, MANIFEST_NAME), JSON.stringify(manifest, null, 2) + '\n')

    const parts: string[] = []
    if (cfg.includeNotesMd) parts.push(`${notesExported} nota(s) .md`)
    if (cfg.includeFlashcardsMd) parts.push(`${flashcardsExported} flashcard(s)`)
    if (backupFile) parts.push('cópia versionada salva')
    else if (backupSkippedReason) parts.push('JSON ignorado')

    const runAt = now()
    const summaryText = parts.join(' · ') || 'Concluído'
    const nextHistory: MirrorHistoryEntry[] = [
      {
        id: randomUUID(),
        at: runAt,
        status: 'ok' as const,
        summary: summaryText,
        backupFile
      },
      ...(cfg.history || [])
    ].slice(0, 12)

    const updated = await saveMirrorConfigState(userId, {
      ...cfg,
      targetDir,
      lastRunAt: runAt,
      lastVerifiedAt: backupFile ? now() : cfg.lastVerifiedAt,
      lastStatus: 'ok',
      lastSummary: summaryText,
      lastError: backupSkippedReason || '',
      history: nextHistory
    })
    logInfo('backup.mirror', `Mirror completed for ${userId}: ${updated.lastSummary}`)

    return {
      ok: true,
      config: updated,
      stats: {
        notesExported,
        notesRemoved,
        flashcardsExported,
        decksExported,
        backupFile,
        backupSkippedReason
      }
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Falha ao gravar na pasta de backup.'
    const failAt = now()
    const nextHistory: MirrorHistoryEntry[] = [
      {
        id: randomUUID(),
        at: failAt,
        status: 'error' as const,
        summary: message,
        backupFile: null
      },
      ...(cfg.history || [])
    ].slice(0, 12)
    await saveMirrorConfigState(userId, {
      ...cfg,
      lastRunAt: failAt,
      lastStatus: 'error',
      lastError: message,
      history: nextHistory
    }).catch(() => {})
    throw err instanceof AppError ? err : new AppError(message, 409)
  }
}

const BACKUP_SNAPSHOT_RE = /^cathub-backup-[\dT-]+\.json$/i

function verifySnapshot(path: string, record = false, password?: string, recovery = false) {
  if (lstatSync(path).isSymbolicLink() || statSync(path).size > 90 * 1024 * 1024) throw new AppError('Arquivo de backup inválido ou acima do limite.', 400)
  const bytes = readFileSync(path), digest = createHash('sha256').update(bytes).digest('hex')
  const checksumPath = path + '.sha256'
  if (existsSync(checksumPath)) {
    if (lstatSync(checksumPath).isSymbolicLink()) throw new AppError('Verificação de backup redirecionada.', 409)
    let expected: { sha256: string }
    try {
      if (statSync(checksumPath).size > 4096) throw Error('Invalid checksum')
      expected = JSON.parse(readFileSync(checksumPath, 'utf8'))
      if (!expected || typeof expected.sha256 !== 'string' || !/^[a-f0-9]{64}$/.test(expected.sha256)) throw Error('Invalid checksum')
    } catch { throw new AppError('O registro de integridade desta cópia está corrompido. Preserve o arquivo e use outra versão.', 409) }
    if (expected.sha256 !== digest) throw new AppError('O backup foi alterado ou corrompido. Nenhuma nota foi restaurada.', 409)
  }
  let data: unknown
  try { data = JSON.parse(readMirrorText(path, password, recovery)) }
  catch (error) {
    if (error instanceof AppError) throw error
    throw new AppError('O backup não pôde ser lido. Preserve o arquivo e escolha outra versão.', 400)
  }
  validateBackup(data)
  const ids = new Set<string>()
  for (const page of data.pages) {
    if (!page || typeof page.id !== 'string' || ids.has(page.id) || typeof page.title !== 'string' || page.content?.type !== 'doc')
      throw new AppError('Backup contém uma nota inválida ou duplicada.', 400)
    ids.add(page.id)
  }
  const parents = new Map(data.pages.map(page => [page.id, page.parentId]))
  const checked = new Set<string>()
  for (const page of data.pages) {
    const visited = new Set<string>()
    let parent = page.id
    while (parent && !checked.has(parent)) {
      if (!ids.has(parent) || visited.has(parent)) throw new AppError('Hierarquia inválida no backup.', 400)
      visited.add(parent); parent = parents.get(parent) || null
    }
    for (const id of visited) checked.add(id)
  }
  const checkedAt = now()
  if (record) atomicPrivateWrite(checksumPath, Buffer.from(JSON.stringify({ sha256: digest, verifiedAt: checkedAt })))
  return { valid: true as const, checkedAt, pages: data.pages.length, encrypted: bytes.toString('utf8', 0, 100).includes('cathub-offline-encrypted'), sha256: digest }
}

export async function verifyMirrorVersion(userId: string, rawFilename: unknown, password?: string, recovery = false) {
  const filename = typeof rawFilename === 'string' ? rawFilename : ''
  if (!BACKUP_SNAPSHOT_RE.test(filename)) throw new AppError('Nome de versão inválido.', 400)
  const cfg = getMirrorConfig(userId), target = validateTargetDir(cfg.targetDir)
  if (!target) throw new AppError('Escolha uma pasta de backup.', 400)
  const file = resolve(target, 'backups', filename)
  if (!isInsideDir(file, target) || !existsSync(file)) throw new AppError('Backup não encontrado nesta pasta.', 404)
  const result = verifySnapshot(file, true, password, recovery)
  await saveMirrorConfigState(userId, { ...cfg, lastVerifiedAt: result.checkedAt })
  return result
}

export function listMirrorVersions(userId: string): MirrorVersionEntry[] {
  const cfg = getMirrorConfig(userId)
  if (!cfg.targetDir) return []
  let targetDir: string
  try {
    targetDir = validateTargetDir(cfg.targetDir)
  } catch {
    return []
  }
  const backupsRoot = join(targetDir, 'backups')
  if (!existsSync(backupsRoot)) return []
  try {
    const names = readdirSync(backupsRoot)
      .filter((name) => BACKUP_SNAPSHOT_RE.test(name))
      .sort()
      .reverse()
    return names.map((filename, index) => {
      const fullPath = join(backupsRoot, filename)
      let sizeBytes = 0
      let createdAt = ''
      let verifiedAt: string | null = null
      try {
        const st = statSync(fullPath)
        sizeBytes = st.size
        createdAt = st.mtime.toISOString()
        if (existsSync(fullPath + '.sha256')) verifiedAt = JSON.parse(readFileSync(fullPath + '.sha256', 'utf8')).verifiedAt || null
      } catch {
        /* ignore */
      }
      return {
        filename,
        createdAt,
        verifiedAt,
        sizeBytes,
        isLatest: index === 0,
        versionNumber: names.length - index
      }
    })
  } catch {
    return []
  }
}

export async function restoreMirrorVersion(
  userId: string,
  rawFilename: unknown,
  password?: string,
  recovery = false
): Promise<{
  ok: true
  restoredFrom: string
  safetyBackupFile: string | null
  versions: MirrorVersionEntry[]
  config: MirrorConfig
}> {
  const filename = typeof rawFilename === 'string' ? rawFilename.trim() : ''
  if (!BACKUP_SNAPSHOT_RE.test(filename)) {
    throw new AppError('Nome de versão de backup inválido.', 400)
  }
  const cfg = getMirrorConfig(userId)
  const targetDir = validateTargetDir(cfg.targetDir)
  if (!targetDir) {
    throw new AppError('Configure primeiro a pasta de sincronização local.', 400)
  }
  const backupsRoot = join(targetDir, 'backups')
  const filePath = resolve(backupsRoot, filename)
  if (!isInsideDir(filePath, backupsRoot) || !existsSync(filePath)) {
    throw new AppError('Versão de backup não encontrada nesta pasta.', 404)
  }

  let parsed: unknown
  verifySnapshot(filePath, false, password, recovery)
  try {
    parsed = JSON.parse(readMirrorText(filePath, password, recovery))
  } catch {
    throw new AppError('Arquivo de versão corrompido ou JSON inválido.', 400)
  }

  // Create an automatic safety snapshot before restoring so current state is never lost.
  let safetyBackupFile: string | null = null
  try {
    const { json } = exportBackupWithJson(userId)
    const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 23)
    safetyBackupFile = `cathub-backup-${stamp}.json`
    let sequence = 2
    while (existsSync(join(backupsRoot, safetyBackupFile))) safetyBackupFile = `cathub-backup-${stamp}-${sequence++}.json`
    writeFileAtomic(join(backupsRoot, safetyBackupFile), json)
    verifySnapshot(join(backupsRoot, safetyBackupFile), true)
  } catch {
    throw new AppError('Não foi possível criar e verificar a cópia do estado atual. A restauração foi interrompida sem importar notas.', 409)
  }

  importBackup(userId, parsed)

  const restoreAt = now()
  const summaryText = `Restaurado de ${filename}`
  const updated = await saveMirrorConfigState(userId, {
    ...cfg,
    lastRunAt: restoreAt,
    lastStatus: 'ok',
    lastSummary: summaryText,
    lastError: '',
    history: [
      {
        id: randomUUID(),
        at: restoreAt,
        status: 'ok' as const,
        summary: summaryText,
        backupFile: filename
      },
      ...(cfg.history || [])
    ].slice(0, 12)
  })

  return {
    ok: true,
    restoredFrom: filename,
    safetyBackupFile,
    versions: listMirrorVersions(userId),
    config: updated
  }
}
