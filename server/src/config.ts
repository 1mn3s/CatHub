import { resolve, join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { config as loadDotenv } from 'dotenv'

// src/config.ts e dist/config.js permanecem na mesma profundidade.
export const PROJECT_DIR = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
loadDotenv({ path: join(PROJECT_DIR, '.env'), quiet: true })
export const DATA_DIR = resolve(PROJECT_DIR, process.env.DATA_DIR || './data')
export const UPLOAD_DIR = process.env.UPLOAD_DIR
  ? resolve(PROJECT_DIR, process.env.UPLOAD_DIR)
  : join(DATA_DIR, 'uploads')
const mode = process.env.CATSTUDY_MODE || 'PERSONAL_PASSWORD'
if (!['AUTHENTICATED', 'PERSONAL_LOCAL', 'PERSONAL_PASSWORD'].includes(mode))
  throw Error('Invalid CATSTUDY_MODE')
const host = process.env.HOST || '127.0.0.1'
if (mode !== 'AUTHENTICATED' && !['127.0.0.1', '::1'].includes(host))
  throw Error(`${mode} requires HOST=127.0.0.1 or ::1`)
export const config = {
  mode: mode as 'AUTHENTICATED' | 'PERSONAL_LOCAL' | 'PERSONAL_PASSWORD',
  personalLocal: mode !== 'AUTHENTICATED',
  localPasswordOnly: mode === 'PERSONAL_PASSWORD',
  localPassword: process.env.CATSTUDY_LOCAL_PASSWORD || 'catstudy',
  localOwnerId: process.env.CATSTUDY_LOCAL_OWNER_ID?.trim() || '',
  port: Number(process.env.PORT || 8787),
  host,
  cookieSecure: process.env.COOKIE_SECURE === 'true',
  publicOrigin: process.env.PUBLIC_ORIGIN?.trim().replace(/\/$/, '') || '',
  tailscaleIp:
    process.env.TAILSCALE_IP?.trim().replace(/\/$/, '') ||
    process.env.CATSTUDY_TAILSCALE_IP?.trim().replace(/\/$/, '') ||
    '',
  aiKeepAlive: process.env.CATSTUDY_AI_KEEP_ALIVE?.trim() || '5m'
}
