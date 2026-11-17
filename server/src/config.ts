import { resolve, join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { config as loadDotenv } from 'dotenv'

// src/config.ts e dist/config.js permanecem na mesma profundidade.
export const PROJECT_DIR = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
loadDotenv({ path: join(PROJECT_DIR, '.env'), quiet: true })
export const DATA_DIR = resolve(PROJECT_DIR, process.env.DATA_DIR || './data')
export const UPLOAD_DIR = join(DATA_DIR, 'uploads')
export const config = {
  port: Number(process.env.PORT || 8787),
  host: process.env.HOST || '127.0.0.1',
  cookieSecure: process.env.COOKIE_SECURE === 'true',
  publicOrigin: process.env.PUBLIC_ORIGIN?.trim().replace(/\/$/, '') || ''
}
