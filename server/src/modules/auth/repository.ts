import { randomBytes } from 'node:crypto'
import { db } from '../../persistence/connection.js'
import { hashToken } from './passwords.js'

export const createSession = (userId: string) => {
  const token = randomBytes(32).toString('base64url')
  db.prepare('INSERT INTO sessions (token_hash,user_id,expires_at) VALUES (?,?,?)').run(
    hashToken(token),
    userId,
    Date.now() + 14 * 24 * 3600_000
  )
  return token
}
export const getSession = (token: string) => {
  if (!token || token.length > 256) return null
  return db
    .prepare(
      `SELECT u.id, u.username, s.expires_at FROM sessions s
  JOIN users u ON u.id=s.user_id WHERE s.token_hash=? AND s.expires_at>?`
    )
    .get(hashToken(token), Date.now()) as
    | { id: string; username: string; expires_at: number }
    | undefined
}

export const hasAccount = () =>
  (db.prepare('SELECT COUNT(*) n FROM users').get() as { n: number }).n > 0
export const findAccount = (username: string) =>
  db.prepare('SELECT id,username,password_hash FROM users WHERE username=?').get(username) as
    | { id: string; username: string; password_hash: string }
    | undefined
export function insertAccount(
  id: string,
  username: string,
  passwordHash: string,
  seed: () => void
) {
  db.transaction(() => {
    if (hasAccount()) throw Error('Account already configured')
    db.prepare('INSERT INTO users(id,username,password_hash,created_at) VALUES(?,?,?,?)').run(
      id,
      username,
      passwordHash,
      new Date().toISOString()
    )
    seed()
  })()
}
export const deleteSession = (token: string) =>
  db.prepare('DELETE FROM sessions WHERE token_hash=?').run(hashToken(token))
export const deleteExpiredSessions = () =>
  db.prepare('DELETE FROM sessions WHERE expires_at<=?').run(Date.now())
