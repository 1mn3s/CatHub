import { gzipSync } from 'node:zlib'
import { AppError } from '../../http/errors.js'
import { gunzipWithLimit } from '../../http/stream-limits.js'
import { exportBackupWithJson, importBackup } from '../backup/service.js'
import { decryptWithPassphrase, encryptWithPassphrase } from '../sync/crypto.js'
import type { EncryptedEnvelope } from '../sync/crypto.js'

export type EncryptedVaultFile = {
  format: 'cathub-encrypted-vault'
  version: 1
  createdAt: string
  cipher: 'aes-256-gcm'
  kdf: 'scrypt'
  compression: 'gzip'
  payload: EncryptedEnvelope
}

export function validateVaultPassphrase(passphrase: unknown): string {
  const value = typeof passphrase === 'string' ? passphrase : ''
  if (value.length < 6) {
    throw new AppError('A frase-secreta do cofre deve ter pelo menos 6 caracteres.', 400)
  }
  if (value.length > 512) {
    throw new AppError('A frase-secreta do cofre é muito longa.', 400)
  }
  return value
}

export function createEncryptedVault(userId: string, rawPassphrase: unknown) {
  const passphrase = validateVaultPassphrase(rawPassphrase)
  const { payload, json } = exportBackupWithJson(userId)
  const compressedBase64 = gzipSync(Buffer.from(json, 'utf8')).toString('base64')
  const encrypted = encryptWithPassphrase(compressedBase64, passphrase)
  const createdAt = new Date().toISOString()

  const vault: EncryptedVaultFile = {
    format: 'cathub-encrypted-vault',
    version: 1,
    createdAt,
    cipher: 'aes-256-gcm',
    kdf: 'scrypt',
    compression: 'gzip',
    payload: encrypted
  }

  const vaultJson = JSON.stringify(vault)
  const stamp = createdAt.replace(/[:.]/g, '-').slice(0, 19)
  const filename = `cathub-vault-${stamp}.cathub.enc`

  return {
    vault,
    vaultJson,
    filename,
    sizeBytes: Buffer.byteLength(vaultJson, 'utf8'),
    stats: {
      pages: payload.pages.length,
      uploads: payload.uploads.length,
      flashcards: payload.flashcards?.length ?? 0,
      financeTransactions: payload.finance?.transactions?.length ?? 0,
      calendarFeeds: payload.calendar?.feeds?.length ?? 0
    }
  }
}

export const MAX_VAULT_TEXT_BYTES = 65 * 1024 * 1024
export const MAX_VAULT_DECOMPRESSED_BYTES = 65 * 1024 * 1024

export function decryptVaultPayload(
  rawVaultText: string,
  rawPassphrase: unknown,
  maxDecompressedBytes = MAX_VAULT_DECOMPRESSED_BYTES
): unknown {
  const passphrase = validateVaultPassphrase(rawPassphrase)
  if (Buffer.byteLength(rawVaultText, 'utf8') > MAX_VAULT_TEXT_BYTES) {
    throw new AppError('Arquivo do cofre excede o limite seguro de 65 MB.', 413)
  }
  let parsed: Partial<EncryptedVaultFile>
  try {
    parsed = JSON.parse(rawVaultText) as Partial<EncryptedVaultFile>
  } catch {
    throw new AppError('Arquivo do cofre inválido (não é um arquivo .cathub.enc válido).', 400)
  }
  if (
    parsed.format !== 'cathub-encrypted-vault' ||
    parsed.version !== 1 ||
    !parsed.payload
  ) {
    throw new AppError('Formato de cofre criptografado incompatível.', 400)
  }

  let compressedBase64: string
  try {
    compressedBase64 = decryptWithPassphrase(parsed.payload, passphrase)
  } catch {
    throw new AppError(
      'Frase-secreta incorreta ou arquivo do cofre adulterado. Nenhuma nota foi alterada.',
      400
    )
  }

  try {
    const plainJson = gunzipWithLimit(
      Buffer.from(compressedBase64, 'base64'),
      maxDecompressedBytes,
      'Conteúdo descomprimido do cofre excede o limite seguro.'
    ).toString('utf8')
    return JSON.parse(plainJson)
  } catch (err) {
    if (err instanceof AppError) throw err
    throw new AppError('Conteúdo interno do cofre corrompido.', 400)
  }
}

export function decryptAndRestoreVault(
  userId: string,
  rawVaultText: string,
  rawPassphrase: unknown
) {
  const backupPayload = decryptVaultPayload(rawVaultText, rawPassphrase)
  const restored = importBackup(userId, backupPayload)
  return { ok: true, restored }
}
