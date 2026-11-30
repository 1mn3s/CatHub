import { db } from '../../persistence/connection.js'
import { AppError } from '../../http/errors.js'
import { passwordHashAsync, verifyPasswordAsync } from './passwords.js'
import { createSession, deleteExpiredSessions } from './repository.js'

type LockRow = {
  user_id: string
  enabled: number
  password_hash: string
  updated_at: string
}

export function getLocalLockRow(userId: string): LockRow | undefined {
  if (!userId) return undefined
  return db
    .prepare('SELECT user_id, enabled, password_hash, updated_at FROM local_lock_settings WHERE user_id = ?')
    .get(userId) as LockRow | undefined
}

export function isDynamicLocalLockEnabled(userId: string): boolean {
  const row = getLocalLockRow(userId)
  return Boolean(row && row.enabled === 1 && row.password_hash)
}

export function getLocalLockStatus(userId: string, envForced: boolean) {
  const row = getLocalLockRow(userId)
  const dynamicEnabled = Boolean(row && row.enabled === 1 && row.password_hash)
  return {
    enabled: envForced || dynamicEnabled,
    source: envForced ? ('env' as const) : dynamicEnabled ? ('app' as const) : ('none' as const),
    canConfigure: !envForced,
    updatedAt: row?.updated_at ?? null
  }
}

export async function configureLocalLock(
  userId: string,
  rawBody: unknown
): Promise<{ enabled: boolean; token?: string; updatedAt: string }> {
  const body = rawBody && typeof rawBody === 'object' ? (rawBody as Record<string, unknown>) : {}
  const enable = Boolean(body.enabled)
  const existing = getLocalLockRow(userId)
  const currentlyEnabled = Boolean(existing && existing.enabled === 1 && existing.password_hash)

  if (currentlyEnabled) {
    const currentPassword = typeof body.currentPassword === 'string' ? body.currentPassword : ''
    if (!currentPassword || !(await verifyPasswordAsync(currentPassword, existing!.password_hash))) {
      throw new AppError('Senha atual incorreta.', 401)
    }
  }

  const now = new Date().toISOString()

  if (!enable) {
    db.prepare(
      `INSERT INTO local_lock_settings (user_id, enabled, password_hash, updated_at)
       VALUES (?, 0, '', ?)
       ON CONFLICT(user_id) DO UPDATE SET enabled = 0, password_hash = '', updated_at = excluded.updated_at`
    ).run(userId, now)
    return { enabled: false, updatedAt: now }
  }

  const password = typeof body.password === 'string' ? body.password : ''
  if (password.length < 4) {
    throw new AppError('A senha local deve ter pelo menos 4 caracteres.', 400)
  }
  if (password.length > 1024) {
    throw new AppError('A senha excede o tamanho máximo permitido.', 400)
  }

  const hash = await passwordHashAsync(password)
  db.prepare(
    `INSERT INTO local_lock_settings (user_id, enabled, password_hash, updated_at)
     VALUES (?, 1, ?, ?)
     ON CONFLICT(user_id) DO UPDATE SET enabled = 1, password_hash = excluded.password_hash, updated_at = excluded.updated_at`
  ).run(userId, hash, now)

  deleteExpiredSessions()
  const token = createSession(userId)
  return { enabled: true, token, updatedAt: now }
}

export function createDynamicLocalUnlockService() {
  let attempts = 0
  let until = 0
  return async (input: unknown, user: { id: string; username: string }) => {
    const row = getLocalLockRow(user.id)
    if (!row || row.enabled !== 1 || !row.password_hash) {
      throw new AppError('Trava por senha não está ativa.', 409)
    }
    if (until <= Date.now()) {
      attempts = 0
      until = Date.now() + 15 * 60_000
    }
    if (attempts >= 6) throw new AppError('Muitas tentativas. Aguarde 15 minutos.', 429)
    const password =
      input && typeof input === 'object' && 'password' in input ? input.password : null
    if (
      typeof password !== 'string' ||
      password.length > 1024 ||
      !(await verifyPasswordAsync(password, row.password_hash))
    ) {
      attempts++
      throw new AppError('Senha incorreta.', 401)
    }
    attempts = 0
    deleteExpiredSessions()
    return { user, token: createSession(user.id) }
  }
}
