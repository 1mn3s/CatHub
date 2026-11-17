import { resolve, join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { config as loadDotenv } from 'dotenv'

// src/config.ts e dist/config.js permanecem na mesma profundidade.
export const PROJECT_DIR = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
loadDotenv({ path: join(PROJECT_DIR, '.env'), quiet: true })
export const DATA_DIR = resolve(PROJECT_DIR, process.env.DATA_DIR || './data')
export const UPLOAD_DIR = join(DATA_DIR, 'uploads')
const mode = process.env.CATSTUDY_MODE || 'AUTHENTICATED'
if (!['AUTHENTICATED', 'PERSONAL_LOCAL'].includes(mode)) throw Error('Invalid CATSTUDY_MODE')
const host = process.env.HOST || '127.0.0.1'
if (mode === 'PERSONAL_LOCAL' && !['127.0.0.1', '::1'].includes(host))
  throw Error('PERSONAL_LOCAL requires HOST=127.0.0.1 or ::1')
export const config = {
  personalLocal: mode === 'PERSONAL_LOCAL',
  localOwnerId: process.env.CATSTUDY_LOCAL_OWNER_ID?.trim() || '',
  port: Number(process.env.PORT || 8787),
  host,
  cookieSecure: process.env.COOKIE_SECURE === 'true',
  publicOrigin: process.env.PUBLIC_ORIGIN?.trim().replace(/\/$/, '') || ''
}
