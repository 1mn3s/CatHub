import { randomBytes, scrypt, scryptSync, timingSafeEqual, createHash } from 'node:crypto'

export const hashToken = (token: string) => createHash('sha256').update(token).digest('hex')

const scryptAsync = (password: string, salt: string) =>
  new Promise<Buffer>((resolve, reject) =>
    scrypt(password, salt, 64, (err, derived) => (err ? reject(err) : resolve(derived)))
  )

export const passwordHash = (password: string) => {
  const salt = randomBytes(16).toString('hex')
  return `${salt}:${scryptSync(password, salt, 64).toString('hex')}`
}

export const passwordHashAsync = async (password: string) => {
  const salt = randomBytes(16).toString('hex')
  const derived = await scryptAsync(password, salt)
  return `${salt}:${derived.toString('hex')}`
}

export const verifyPassword = (password: string, saved: string) => {
  const [salt, digest] = saved.split(':')
  if (!salt || !digest || digest.length !== 128) return false
  const a = scryptSync(password, salt, 64)
  const b = Buffer.from(digest, 'hex')
  return a.length === b.length && timingSafeEqual(a, b)
}

export const verifyPasswordAsync = async (password: string, saved: string) => {
  const [salt, digest] = saved.split(':')
  if (!salt || !digest || digest.length !== 128) return false
  const a = await scryptAsync(password, salt)
  const b = Buffer.from(digest, 'hex')
  return a.length === b.length && timingSafeEqual(a, b)
}
