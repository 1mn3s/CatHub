import { exportImportMetadata, importImportMetadata } from '../curriculum-import/backup.js'
import { exportDashboard, importDashboard } from '../dashboard/backup.js'
import { exportLearning, importLearning } from '../assessment/backup.js'
import { exportExercises, importExercises } from '../exercises/service.js'
import { randomUUID } from 'node:crypto'
import { join } from 'node:path'
import { existsSync, mkdirSync, readFileSync, writeFileSync, unlinkSync } from 'node:fs'
import { UPLOAD_DIR } from '../../config.js'
import { AppError } from '../../http/errors.js'
import { listPages, now } from '../library/repository.js'
import { assertNoLockedFoldersForBackup } from '../library/service.js'
import { listUploads } from '../uploads/repository.js'
import { cleanTitle, cleanTags, normalizeDoc } from '../../content.js'
import { validImage, extFromMime } from '../uploads/validation.js'
import { insertBackup } from './repository.js'
import { validateBackup } from './validation.js'
import { exportCurriculum, prepareCurriculum, insertCurriculum } from '../curriculum/backup.js'
import { exportFlashcards, importFlashcards } from '../flashcards/backup.js'
import { exportFinance, importFinance } from '../finance/backup.js'
import { exportCalendar, importCalendar } from '../calendar/backup.js'
import { exportPlugins, importPlugins } from '../plugins/backup.js'

export const BACKUP_INVENTORY = {
  included: [
    'pages (incluindo hashes de proteção de pastas)',
    'uploads (imagens/anexos referenciados)',
    'curriculum, exercises, learning, dashboard, curriculumImport',
    'flashcards, finance, calendar, plugins'
  ],
  excluded: [
    'ai-cloud-keys.json (chaves de API de IA protegidas pelo cofre do sistema)',
    '.cathub-master.dpapi / .cathub-master.key (chave mestra local do dispositivo)',
    'sync_config.client_password_enc (senha de sincronização vinculada ao dispositivo)',
    'sessions e sessões de desbloqueio de pastas em memória',
    'logs de diagnóstico'
  ],
  requiresReentryAfterRestore: [
    'Chaves de API de IA em nuvem (Configurações → IA)',
    'Senha do cliente de sincronização (Configurações → Sincronização)',
    'Credenciais de login / desbloqueio de pastas protegidas na nova sessão'
  ]
} as const

export function exportBackupWithJson(uid: string) {
  assertNoLockedFoldersForBackup(uid)
  const pages = listPages(uid).map((p) => ({
    id: p.id,
    parentId: p.parent_id,
    title: p.title,
    content: JSON.parse(p.content_json),
    tags: JSON.parse(p.tags_json),
    pinned: !!p.pinned,
    createdAt: p.created_at,
    updatedAt: p.updated_at
  }))
  const files = listUploads(uid)
  if (pages.length > 10000 || files.length > 500)
    throw new AppError(
      'Biblioteca excede os limites do JSON. Copie integralmente o diretório de dados.',
      413
    )
  const total = files.reduce((acc, f) => acc + f.size, 0)
  if (total > 40 * 1024 * 1024)
    throw new AppError(
      'Mais de 40 MB de imagens. Faça backup manual do diretório data/; exportação ZIP será adicionada em uma versão futura.',
      413
    )
  const uploads = files
    .filter((f) => existsSync(join(UPLOAD_DIR, f.stored_name)))
    .map((f) => ({
      id: f.id,
      originalName: f.original_name,
      mime: f.mime,
      base64: readFileSync(join(UPLOAD_DIR, f.stored_name)).toString('base64')
    }))
  const payload = {
    format: 'lm-study-hub-backup',
    version: 6,
    exportedAt: now(),
    pages,
    uploads,
    curriculum: exportCurriculum(uid),
    exercises: exportExercises(uid),
    learning: exportLearning(uid),
    dashboard: exportDashboard(uid),
    curriculumImport: exportImportMetadata(uid),
    flashcards: exportFlashcards(uid),
    finance: exportFinance(uid),
    calendar: exportCalendar(uid),
    plugins: exportPlugins(uid),
    inventory: BACKUP_INVENTORY
  }
  const json = JSON.stringify(payload, null, 2)
  if (Buffer.byteLength(json) > 60 * 1024 * 1024)
    throw new AppError('Backup excede 60 MB. Copie integralmente o diretório de dados.', 413)
  return { payload, json }
}

export function exportBackup(uid: string) {
  return exportBackupWithJson(uid).payload
}

export function importBackup(uid: string, input: unknown) {
  validateBackup(input)
  const pageIds = new Map<string, string>(),
    uploadIds = new Map<string, string>(),
    staged: string[] = []
  try {
    const uploadRecords: Array<{
      id: string
      stored: string
      name: string
      mime: string
      size: number
    }> = []
    if (input.uploads.length) mkdirSync(UPLOAD_DIR, { recursive: true })
    for (const item of input.uploads) {
      if (
        !item ||
        typeof item.id !== 'string' ||
        uploadIds.has(item.id) ||
        typeof item.base64 !== 'string' ||
        typeof item.mime !== 'string' ||
        !Object.hasOwn(extFromMime, item.mime) ||
        item.base64.length > 8_000_000
      )
        throw new AppError('Arquivo inválido no backup', 400)
      const buf = Buffer.from(item.base64, 'base64')
      if (!validImage(buf, item.mime)) throw new AppError('Imagem inválida no backup', 400)
      const id = randomUUID(),
        stored = id + extFromMime[item.mime]
      writeFileSync(join(UPLOAD_DIR, stored), buf, { flag: 'wx' })
      staged.push(stored)
      uploadRecords.push({
        id,
        stored,
        name: String(item.originalName || 'imagem').slice(0, 160),
        mime: item.mime,
        size: buf.length
      })
      uploadIds.set(item.id, id)
    }
    for (const item of input.pages) {
      if (!item || typeof item.id !== 'string' || pageIds.has(item.id))
        throw new AppError('Página inválida ou duplicada', 400)
      pageIds.set(item.id, randomUUID())
    }
    const pageRecords = input.pages.map((item: any) => {
      const title = cleanTitle(item.title) || 'Página importada'
      let json = JSON.stringify(normalizeDoc(item.content))
      for (const [oldId, newId] of uploadIds)
        json = json.replaceAll(`/api/uploads/${oldId}`, `/api/uploads/${newId}`)
      const content = normalizeDoc(JSON.parse(json))
      return {
        id: pageIds.get(item.id)!,
        parentId: pageIds.get(item.parentId) || null,
        title,
        content,
        tags: cleanTags(item.tags),
        pinned: !!item.pinned
      }
    })
    // Validar hierarquia antes da transação: ciclos corrompem a navegação.
    const parents = new Map<string, string | null>(
      pageRecords.map((p: { id: string; parentId: string | null }) => [p.id, p.parentId])
    )
    for (const page of pageRecords) {
      const visited = new Set<string>()
      let next: string | null = page.id
      while (next) {
        if (visited.has(next)) throw new AppError('Hierarquia cíclica no backup', 400)
        visited.add(next)
        next = parents.get(next) || null
      }
    }
    const curriculum =
      input.version >= 2 ? prepareCurriculum(input.curriculum, pageIds, uploadIds) : []
    let importedFlashcards = 0
    let importedFinance = { accounts: 0, transactions: 0, budgets: 0, goals: 0 }
    let importedCalendarFeeds = 0
    insertBackup(uid, uploadRecords, pageRecords, () => {
      insertCurriculum(uid, curriculum)
      const contexts = new Map(curriculum.map((item) => [item.originalId, item.id]))
      const exerciseIds = importExercises(uid, input.exercises || [], contexts, uploadIds)
      importLearning(uid, input.learning, contexts, exerciseIds, uploadIds)
      importDashboard(uid, input.dashboard, contexts)
      importImportMetadata(uid, input.curriculumImport, contexts)
      importedFlashcards = importFlashcards(uid, input.flashcards, pageIds, contexts)
      importedFinance = importFinance(uid, input.finance)
      importedCalendarFeeds = importCalendar(uid, input.calendar)
      importPlugins(uid, input.plugins)
    })
    return {
      ok: true,
      importedPages: pageRecords.length,
      importedImages: uploadRecords.length,
      importedCurriculum: curriculum.length,
      importedFlashcards,
      importedFinanceAccounts: importedFinance.accounts,
      importedFinanceTransactions: importedFinance.transactions,
      importedFinanceBudgets: importedFinance.budgets,
      importedFinanceGoals: importedFinance.goals,
      importedCalendarFeeds
    }
  } catch (error) {
    for (const f of staged) {
      try {
        unlinkSync(join(UPLOAD_DIR, f))
      } catch {}
    }
    if (error instanceof AppError) throw error
    throw new AppError(
      'Backup inválido ou não foi possível restaurar. Nenhum registro foi importado.',
      400
    )
  }
}
