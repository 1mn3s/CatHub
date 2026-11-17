import { randomBytes, scryptSync, timingSafeEqual, createHash } from 'node:crypto'

export const hashToken = (token: string) => createHash('sha256').update(token).digest('hex')
export const passwordHash = (password: string) => {
  const salt = randomBytes(16).toString('hex')
  return `${salt}:${scryptSync(password, salt, 64).toString('hex')}`
}
export const verifyPassword = (password: string, saved: string) => {
  const [salt, digest] = saved.split(':')
  if (!salt || !digest || digest.length !== 128) return false
  const a = scryptSync(password, salt, 64)
  const b = Buffer.from(digest, 'hex')
  return a.length === b.length && timingSafeEqual(a, b)
}
