import { randomUUID } from 'node:crypto'
import { config } from '../../config.js'
import { AppError } from '../../http/errors.js'
import { db } from '../../persistence/connection.js'
import { credentials } from './validation.js'
import { passwordHash, passwordHashAsync, verifyPasswordAsync } from './passwords.js'
import {
  claimSingleLocalProfile,
  createSession,
  deleteExpiredSessions,
  findAccount,
  hasAccount,
  hasLoginableAccount,
  insertAccount
} from './repository.js'

export async function setupAccount(input: unknown) {
  const { username, password } = credentials(input, true)
  if (hasLoginableAccount()) throw new AppError('O sistema já possui uma conta; faça login.', 409)
  const hash = await passwordHashAsync(password)
  if (hasAccount()) {
    const claimed = claimSingleLocalProfile(username, hash)
    if (!claimed) throw new AppError('O sistema já possui uma conta; faça login.', 409)
    return { user: claimed, token: createSession(claimed.id) }
  }
  const id = randomUUID()
  insertAccount(id, username, hash, () => {
    // Fresh accounts start completely empty (0 notes, 0 curriculum areas).
    db.prepare('INSERT OR IGNORE INTO curriculum_initialization(user_id) VALUES(?)').run(id)
  })
  return { user: { id, username }, token: createSession(id) }
}

export function createLoginService() {
  const attempts = new Map<string, { count: number; until: number }>()
  return async (input: unknown) => {
    const { username, password } = credentials(input)
    const now = Date.now()
    if (attempts.size > 100) {
      for (const [k, v] of attempts) if (v.until <= now) attempts.delete(k)
    }
    const key = username.toLowerCase().slice(0, 60),
      existing = attempts.get(key)
    if (existing && existing.until > now && existing.count >= 6)
      throw new AppError('Muitas tentativas. Aguarde 15 minutos.', 429)
    const user = findAccount(username)
    if (!user || !(await verifyPasswordAsync(password, user.password_hash))) {
      const active =
        existing && existing.until > now ? existing : { count: 0, until: now + 15 * 60_000 }
      active.count++
      attempts.set(key, active)
      throw new AppError('Usuário ou senha incorretos', 401)
    }
    attempts.delete(key)
    const token = createSession(user.id)
    deleteExpiredSessions()
    return { user: { id: user.id, username: user.username }, token }
  }
}

export function createLocalUnlockService() {
  const hash = passwordHash(config.localPassword)
  let attempts = 0,
    until = 0
  return async (input: unknown, user: { id: string; username: string }) => {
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
      !(await verifyPasswordAsync(password, hash))
    ) {
      attempts++
      throw new AppError('Senha incorreta.', 401)
    }
    attempts = 0
    deleteExpiredSessions()
    return { user, token: createSession(user.id) }
  }
}
