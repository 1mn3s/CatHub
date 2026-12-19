import { assertAttachmentUnlocked } from './access.js'
import { randomUUID } from 'node:crypto'
import { join } from 'node:path'
import { mkdir, readFile, writeFile, unlink } from 'node:fs/promises'
import { UPLOAD_DIR } from '../../config.js'
import { AppError } from '../../http/errors.js'
import {
  deleteUploadsByIds,
  findUpload,
  insertUpload,
  iterateReferencedUploadStrings,
  listUploads
} from './repository.js'
import { validImage, extFromMime } from './validation.js'

const UPLOAD_URL_RE = /\/api\/uploads\/([a-f0-9-]{36})/gi

export async function saveImage(userId: string, file: unknown) {
  if (!(file instanceof File)) throw new AppError('Selecione uma imagem', 400)
  const bytes = Buffer.from(await file.arrayBuffer())
  if (!validImage(bytes, file.type))
    throw new AppError('Imagem inválida ou maior que 5 MB (PNG, JPG, WEBP e GIF)', 400)
  const id = randomUUID(),
    storedName = id + extFromMime[file.type]
  await mkdir(UPLOAD_DIR, { recursive: true })
  const path = join(UPLOAD_DIR, storedName)
  await writeFile(path, bytes, { flag: 'wx' })
  try {
    insertUpload({
      id,
      user_id: userId,
      original_name: file.name.slice(0, 160) || 'imagem',
      stored_name: storedName,
      mime: file.type,
      size: bytes.length,
      created_at: new Date().toISOString()
    })
  } catch (error) {
    await unlink(path).catch(() => {})
    throw error
  }
  return { id, url: `/api/uploads/${id}`, mime: file.type, size: bytes.length }
}

export function checkImageAccess(id: string, userId: string) {
  assertAttachmentUnlocked(userId, `/api/uploads/${id}`)
  const row = findUpload(id, userId)
  if (!row) throw new AppError('Arquivo não encontrado', 404)
  return row
}

export async function readImage(id: string, userId: string) {
  const row = checkImageAccess(id, userId)
  const path = join(UPLOAD_DIR, row.stored_name)
  try {
    const bytes = await readFile(path)
    return { id: row.id, mime: row.mime, bytes }
  } catch (err: any) {
    if (err?.code === 'ENOENT') throw new AppError('Arquivo não existe no disco', 404)
    throw err
  }
}

export function findOrphanUploads(userId: string) {
  const uploads = listUploads(userId)
  if (!uploads.length) return { count: 0, totalBytes: 0, items: [] as Array<{ id: string; name: string; size: number; createdAt: string }> }
  const referenced = new Set<string>()
  for (const text of iterateReferencedUploadStrings(userId)) {
    UPLOAD_URL_RE.lastIndex = 0
    let match: RegExpExecArray | null
    while ((match = UPLOAD_URL_RE.exec(text))) referenced.add(match[1].toLowerCase())
  }
  const orphans = uploads.filter((u) => !referenced.has(u.id.toLowerCase()))
  const totalBytes = orphans.reduce((sum, u) => sum + u.size, 0)
  return {
    count: orphans.length,
    totalBytes,
    items: orphans.map((u) => ({
      id: u.id,
      name: u.original_name,
      size: u.size,
      createdAt: u.created_at
    })),
    rows: orphans
  }
}

export async function deleteOrphanUploads(userId: string) {
  const { rows } = findOrphanUploads(userId)
  if (!rows || !rows.length) return { deleted: 0, freedBytes: 0 }
  const ids = rows.map((r) => r.id)
  const freedBytes = rows.reduce((sum, r) => sum + r.size, 0)
  const deleted = deleteUploadsByIds(userId, ids)
  await Promise.all(
    rows.map((r) => unlink(join(UPLOAD_DIR, r.stored_name)).catch(() => {}))
  )
  return { deleted, freedBytes }
}
