import { randomBytes } from 'node:crypto'
import { db, stmt } from '../../persistence/connection.js'
import { hashToken } from './passwords.js'

const SQL = {
  insertSession: 'INSERT INTO sessions (token_hash,user_id,expires_at) VALUES (?,?,?)',
  getSession: `SELECT u.id, u.username, s.expires_at FROM sessions s
    JOIN users u ON u.id=s.user_id WHERE s.token_hash=? AND s.expires_at>?`,
  hasAccount: 'SELECT COUNT(*) n FROM users',
  listUsersAuth: 'SELECT id, username, password_hash FROM users ORDER BY created_at, id',
  claimLocalProfile: 'UPDATE users SET username=?, password_hash=? WHERE id=?',
  findAccount: 'SELECT id,username,password_hash FROM users WHERE username=?',
  insertAccount: 'INSERT INTO users(id,username,password_hash,created_at) VALUES(?,?,?,?)',
  deleteSession: 'DELETE FROM sessions WHERE token_hash=?',
  deleteExpired: 'DELETE FROM sessions WHERE expires_at<=?'
}

export const createSession = (userId: string) => {
  const token = randomBytes(32).toString('base64url')
  stmt(SQL.insertSession).run(hashToken(token), userId, Date.now() + 14 * 24 * 3600_000)
  return token
}
export const getSession = (token: string) => {
  if (!token || token.length > 256) return null
  return stmt(SQL.getSession).get(hashToken(token), Date.now()) as
    | { id: string; username: string; expires_at: number }
    | undefined
}

export const hasAccount = () => (stmt(SQL.hasAccount).get() as { n: number }).n > 0
export function hasLoginableAccount() {
  const users = stmt(SQL.listUsersAuth).all() as Array<{
    id: string
    username: string
    password_hash: string
  }>
  if (users.length === 0) return false
  if (users.length === 1 && users[0].password_hash === '!personal-local!') return false
  return true
}
export function claimSingleLocalProfile(username: string, passwordHash: string) {
  return db.transaction(() => {
    const users = stmt(SQL.listUsersAuth).all() as Array<{
      id: string
      username: string
      password_hash: string
    }>
    if (users.length !== 1 || users[0].password_hash !== '!personal-local!') return null
    stmt(SQL.claimLocalProfile).run(username, passwordHash, users[0].id)
    return { id: users[0].id, username }
  })()
}
export const findAccount = (username: string) =>
  stmt(SQL.findAccount).get(username) as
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
    stmt(SQL.insertAccount).run(id, username, passwordHash, new Date().toISOString())
    seed()
  })()
}
export const deleteSession = (token: string) => stmt(SQL.deleteSession).run(hashToken(token))
export const deleteExpiredSessions = () => stmt(SQL.deleteExpired).run(Date.now())
