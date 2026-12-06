import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto'
import { AppError } from '../../http/errors.js'
import type { CloudCiphertext } from './supabase-transport.js'

// The random cloud key is wrapped by OfflineVault, including its password/recovery wrappers.
// Neither the local master password nor the unwrapped cloud key is sent to Supabase.
export function encryptCloudItem(value: unknown, key: Buffer, owner: string, id: string): CloudCiphertext {
  const iv = randomBytes(12)
  const cipher = createCipheriv('aes-256-gcm', key, iv)
  cipher.setAAD(Buffer.from(`cathub-cloud-v1:${owner}:${id}`))
  const data = Buffer.concat([cipher.update(JSON.stringify(value), 'utf8'), cipher.final()])
  return { v: 1, iv: iv.toString('base64'), tag: cipher.getAuthTag().toString('base64'), data: data.toString('base64') }
}

export function decryptCloudItem(value: CloudCiphertext, key: Buffer, owner: string, id: string): unknown {
  try {
    if (value?.v !== 1 || typeof value.iv !== 'string' || typeof value.tag !== 'string' || typeof value.data !== 'string') throw Error()
    const iv = Buffer.from(value.iv, 'base64'), tag = Buffer.from(value.tag, 'base64')
    if (iv.length !== 12 || tag.length !== 16) throw Error()
    const decipher = createDecipheriv('aes-256-gcm', key, iv)
    decipher.setAAD(Buffer.from(`cathub-cloud-v1:${owner}:${id}`))
    decipher.setAuthTag(tag)
    return JSON.parse(Buffer.concat([decipher.update(Buffer.from(value.data, 'base64')), decipher.final()]).toString('utf8'))
  } catch { throw new AppError('Uma nota da nuvem está corrompida ou pertence a outro cofre. Nenhum dado foi importado nesta tentativa.', 409) }
}
