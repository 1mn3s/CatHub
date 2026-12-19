import { db } from '../../persistence/connection.js'
import { AppError } from '../../http/errors.js'

// Keep legacy implementations and saved credentials intact. Transfers require
// an explicit opt-in and cannot run alongside the active GitHub provider.
export function legacySyncAllowed(userId?: string, folder = false) {
  if (process.env[folder ? 'CATHUB_ENABLE_LEGACY_FOLDER_SYNC' : 'CATHUB_ENABLE_LEGACY_SYNC'] !== '1') return false
  const owner = userId || (db.prepare('SELECT id FROM users ORDER BY created_at LIMIT 1').get() as { id: string } | undefined)?.id
  if (!owner) return true
  const row = db.prepare('SELECT provider FROM github_sync_config WHERE user_id=?').get(owner) as { provider: string } | undefined
  return row?.provider !== 'github'
}
export function assertLegacySyncAllowed(userId?: string) {
  if (!legacySyncAllowed(userId)) throw new AppError('Transporte legado desativado. Configure o GitHub Sync.', 409, { code: 'LEGACY_SYNC_DISABLED', paused: true })
}
