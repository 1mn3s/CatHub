import { allDocuments } from '../knowledge-ingest/repository.js'
import { allPages, revisions, db } from '../knowledge/repository.js'
import { trashList } from '../knowledge/service.js'
import { exportImportMetadata, importImportMetadata } from '../curriculum-import/backup.js'
import { exportDashboard, importDashboard } from '../dashboard/backup.js'
import { exportLearning, importLearning } from '../assessment/backup.js'
import { exportExercises, importExercises } from '../exercises/service.js'
import { plainText } from '../../content.js'
import { createHash, randomUUID } from 'node:crypto'
import { join } from 'node:path'
import { existsSync, readFileSync, writeFileSync, unlinkSync } from 'node:fs'
import { UPLOAD_DIR } from '../../config.js'
import { AppError } from '../../http/errors.js'
import { listPages, now } from '../library/repository.js'
import { listUploads } from '../uploads/repository.js'
import { cleanTitle, cleanTags, normalizeDoc } from '../../content.js'
import { validImage, extFromMime } from '../uploads/validation.js'
import { insertBackup } from './repository.js'
import { validateBackup } from './validation.js'
import { exportCurriculum, prepareCurriculum, insertCurriculum } from '../curriculum/backup.js'

export function exportBackup(uid: string, bundle = false) {
  if(!bundle && allDocuments(uid).length)throw new AppError('Documentos presentes. Exporte o pacote completo em Conhecimento > Backup com arquivos.',409)
  const pages = allPages(uid).map((p) => ({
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
  const uploads = files.map((f) => {
    if (!existsSync(join(UPLOAD_DIR, f.stored_name)))
      throw new AppError(
        'Backup não exportado: há imagem indisponível. Verifique os anexos e preserve uma cópia do diretório de dados.',
        409
      )
    return {
      id: f.id,
      originalName: f.original_name,
      mime: f.mime,
      base64: readFileSync(join(UPLOAD_DIR, f.stored_name)).toString('base64')
    }
  })
  const payload = {
    format: 'lm-study-hub-backup',
    version: 7,
    knowledge: {
      trash: trashList(uid).map((p) => ({
        pageId: p.id,
        batchId: p.batch_id,
        deletedAt: p.deleted_at
      })),
      revisions: allPages(uid).flatMap((p) => revisions(uid, p.id))
    },
    exportedAt: now(),
    pages,
    uploads,
    curriculum: exportCurriculum(uid),
    exercises: exportExercises(uid),
    learning: exportLearning(uid),
    dashboard: exportDashboard(uid),
    curriculumImport: exportImportMetadata(uid)
  }
  if (Buffer.byteLength(JSON.stringify(payload, null, 2)) > 60 * 1024 * 1024)
    throw new AppError('Backup excede 60 MB. Copie integralmente o diretório de dados.', 413)
  return payload
}

export function importBackup(uid: string, input: unknown, afterImport?: (maps:{pageIds:Map<string,string>;uploadIds:Map<string,string>})=>void) {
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
    insertBackup(uid, uploadRecords, pageRecords, () => {
      if (input.version === 7) {
        const k = input.knowledge as { trash: any[]; revisions: any[] }
        if (
          !k ||
          !Array.isArray(k.trash) ||
          !Array.isArray(k.revisions) ||
          k.revisions.length > 300000
        )
          throw new AppError('Histórico inválido', 400)
        const counts = new Map<string, number>()
        const revisionBytes = new Map<string,number>()
        for (const r of [...k.revisions].reverse()) {
          const pid = pageIds.get(r.page_id)
          if (!pid || typeof r.snapshot_json !== 'string' || typeof r.created_at !== 'string')
            throw new AppError('Revisão inválida', 400)
          counts.set(pid, (counts.get(pid) || 0) + 1)
          if (counts.get(pid)! > 30) throw new AppError('Retenção inválida', 400)
          const snap = JSON.parse(r.snapshot_json)
          let json = JSON.stringify(normalizeDoc(JSON.parse(snap.content_json)))
          for (const [oldId, newId] of uploadIds)
            json = json.replaceAll(`/api/uploads/${oldId}`, `/api/uploads/${newId}`)
          const content = JSON.parse(json)
          const saved = JSON.stringify({
            title: cleanTitle(snap.title) || 'Sem título',
            content_json: json,
            plain_text: plainText(content),
            tags_json: JSON.stringify(cleanTags(JSON.parse(snap.tags_json))),
            pinned: snap.pinned ? 1 : 0
          })
          revisionBytes.set(pid,(revisionBytes.get(pid)||0)+Buffer.byteLength(saved))
          if(revisionBytes.get(pid)!>8*1024*1024)throw new AppError('Historico excede limite por pagina',400)
          db.prepare('INSERT INTO page_revisions VALUES(?,?,?,?,?,?,?)').run(
            randomUUID(),
            pid,
            uid,
            'imported',
            saved,
            createHash('sha256').update(saved).digest('hex'),
            r.created_at
          )
        }
        const batches = new Map<string, string>()
        for (const t of k.trash) {
          const pid = pageIds.get(t.pageId)
          if (!pid || typeof t.batchId !== 'string' || typeof t.deletedAt !== 'string')
            throw new AppError('Lixeira inválida', 400)
          if (!batches.has(t.batchId)) batches.set(t.batchId, randomUUID())
          db.prepare('INSERT INTO page_trash VALUES(?,?,?,?)').run(
            pid,
            uid,
            batches.get(t.batchId),
            t.deletedAt
          )
        }
        // An active descendant of a deleted page would be unreachable.
        for (const p of pageRecords)
          if (
            p.parentId &&
            db.prepare('SELECT 1 FROM page_trash WHERE page_id=?').get(p.parentId) &&
            !db.prepare('SELECT 1 FROM page_trash WHERE page_id=?').get(p.id)
          )
            throw new AppError('Lixeira inconsistente', 400)
      }
      insertCurriculum(uid, curriculum)
      const contexts = new Map(curriculum.map((item) => [item.originalId, item.id]))
      const exerciseIds = importExercises(uid, input.exercises || [], contexts, uploadIds)
      importLearning(uid, input.learning, contexts, exerciseIds, uploadIds)
      importDashboard(uid, input.dashboard, contexts)
      importImportMetadata(uid, input.curriculumImport, contexts)
      afterImport?.({pageIds,uploadIds})
    })
    return {
      ok: true,
      importedPages: pageRecords.length,
      importedImages: uploadRecords.length,
      importedCurriculum: curriculum.length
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
