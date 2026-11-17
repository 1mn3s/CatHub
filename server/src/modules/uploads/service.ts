import { randomUUID } from 'node:crypto'
import { join } from 'node:path'
import { existsSync, readFileSync, writeFileSync, unlinkSync } from 'node:fs'
import { UPLOAD_DIR } from '../../config.js'
import { AppError } from '../../http/errors.js'
import { findUpload, insertUpload } from './repository.js'
import { validImage, extFromMime } from './validation.js'

export async function saveImage(userId: string, file: unknown) {
  if (!(file instanceof File)) throw new AppError('Selecione uma imagem', 400)
  const bytes = Buffer.from(await file.arrayBuffer())
  if (!validImage(bytes, file.type))
    throw new AppError('Imagem inválida ou maior que 5 MB (PNG, JPG, WEBP e GIF)', 400)
  const id = randomUUID(),
    storedName = id + extFromMime[file.type]
  const path = join(UPLOAD_DIR, storedName)
  writeFileSync(path, bytes, { flag: 'wx' })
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
    unlinkSync(path)
    throw error
  }
  return { id, url: `/api/uploads/${id}`, mime: file.type, size: bytes.length }
}
export function readImage(id: string, userId: string) {
  const row = findUpload(id, userId)
  if (!row) throw new AppError('Arquivo não encontrado', 404)
  const path = join(UPLOAD_DIR, row.stored_name)
  if (!existsSync(path)) throw new AppError('Arquivo não existe no disco', 404)
  return { mime: row.mime, bytes: readFileSync(path) }
}
