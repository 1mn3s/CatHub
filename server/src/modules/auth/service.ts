import { randomUUID } from 'node:crypto'
import { config } from '../../config.js'
import { AppError } from '../../http/errors.js'
import { seedPages } from '../library/service.js'
import { seedAreas } from '../curriculum/default-areas.js'
import { db } from '../../persistence/connection.js'
import { credentials } from './validation.js'
import { passwordHash, verifyPassword } from './passwords.js'
import {
  createSession,
  deleteExpiredSessions,
  findAccount,
  hasAccount,
  insertAccount
} from './repository.js'

export function setupAccount(input: unknown) {
  const { username, password } = credentials(input, true)
  if (hasAccount()) throw new AppError('O sistema já possui uma conta; faça login.', 409)
  const id = randomUUID()
  insertAccount(id, username, passwordHash(password), () => {
    seedPages(id)
    seedAreas(db, id)
  })
  return { user: { id, username }, token: createSession(id) }
}

export function createLoginService() {
  const attempts = new Map<string, { count: number; until: number }>()
  return (input: unknown) => {
    const { username, password } = credentials(input)
    const key = username.toLowerCase().slice(0, 60),
      existing = attempts.get(key)
    if (existing && existing.until > Date.now() && existing.count >= 6)
      throw new AppError('Muitas tentativas. Aguarde 15 minutos.', 429)
    const user = findAccount(username)
    if (!user || !verifyPassword(password, user.password_hash)) {
      const active =
        existing && existing.until > Date.now()
          ? existing
          : { count: 0, until: Date.now() + 15 * 60_000 }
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
  return (input: unknown, user: { id: string; username: string }) => {
    if (until <= Date.now()) {
      attempts = 0
      until = Date.now() + 15 * 60_000
    }
    if (attempts >= 6) throw new AppError('Muitas tentativas. Aguarde 15 minutos.', 429)
    const password =
      input && typeof input === 'object' && 'password' in input ? input.password : null
    if (typeof password !== 'string' || password.length > 1024 || !verifyPassword(password, hash)) {
      attempts++
      throw new AppError('Senha incorreta.', 401)
    }
    attempts = 0
    deleteExpiredSessions()
    return { user, token: createSession(user.id) }
  }
}
