import { appendFileSync, closeSync, existsSync, mkdirSync, openSync, readSync, renameSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { DATA_DIR } from '../config.js'

export type LogLevel = 'INFO' | 'WARN' | 'ERROR' | 'FATAL'

const MAX_LOG_BYTES = 10 * 1024 * 1024
const REDACT_KEYS = /pass|password|secret|token|authorization|cookie|apikey|api_key|credential/i

export function getLogDir(dataDir = DATA_DIR): string {
  return join(dataDir, 'logs')
}

export function getLogFilePath(dataDir = DATA_DIR): string {
  const override = process.env.CATHUB_LOG_FILE?.trim()
  if (override) return override
  return join(getLogDir(dataDir), 'cathub-debug.log')
}

function sanitizeValue(value: unknown, depth = 0): unknown {
  if (depth > 4) return '[max-depth]'
  if (value === null || value === undefined) return value
  if (value instanceof Error) {
    return {
      name: value.name,
      message: value.message,
      stack: value.stack?.slice(0, 4000),
      cause: value.cause ? sanitizeValue(value.cause, depth + 1) : undefined
    }
  }
  if (typeof value === 'string') {
    return value.length > 4000 ? `${value.slice(0, 4000)}…[truncated]` : value
  }
  if (typeof value === 'number' || typeof value === 'boolean') return value
  if (Array.isArray(value)) {
    return value.slice(0, 25).map((item) => sanitizeValue(item, depth + 1))
  }
  if (typeof value === 'object') {
    const out: Record<string, unknown> = {}
    for (const [k, v] of Object.entries(value as Record<string, unknown>).slice(0, 40)) {
      out[k] = REDACT_KEYS.test(k) ? '[REDACTED]' : sanitizeValue(v, depth + 1)
    }
    return out
  }
  return String(value)
}

function ensureLogFileReady(filePath: string) {
  mkdirSync(dirname(filePath), { recursive: true })
  if (existsSync(filePath)) {
    try {
      const size = statSync(filePath).size
      if (size > MAX_LOG_BYTES) {
        const rotated = filePath.replace(/\.log$/i, '.prev.log')
        renameSync(filePath, rotated)
      }
    } catch {
      // Ignore rotation failures so logging never crashes the app
    }
  }
}

export function writeLog(
  level: LogLevel,
  scope: string,
  message: string,
  meta?: Record<string, unknown>,
  dataDir = DATA_DIR
) {
  const ts = new Date().toISOString()
  const cleanScope = String(scope || 'app').replace(/[\r\n]+/g, ' ').slice(0, 60)
  const cleanMsg = String(message || '').replace(/[\r\n]+/g, ' ').slice(0, 2000)
  let metaSuffix = ''
  if (meta && Object.keys(meta).length > 0) {
    try {
      metaSuffix = ' | ' + JSON.stringify(sanitizeValue(meta))
    } catch {
      metaSuffix = ' | {"meta":"[unserializable]"}'
    }
  }
  const line = `[${ts}] [${level}] [${cleanScope}] ${cleanMsg}${metaSuffix}\n`
  const filePath = getLogFilePath(dataDir)
  try {
    ensureLogFileReady(filePath)
    appendFileSync(filePath, line, 'utf8')
  } catch {
    // Logging must never crash business logic
  }
}

export function logInfo(scope: string, message: string, meta?: Record<string, unknown>) {
  writeLog('INFO', scope, message, meta)
}

export function logWarn(scope: string, message: string, meta?: Record<string, unknown>) {
  writeLog('WARN', scope, message, meta)
}

export function logError(
  scope: string,
  message: string,
  error?: unknown,
  meta?: Record<string, unknown>
) {
  const merged: Record<string, unknown> = { ...(meta || {}) }
  if (error !== undefined) {
    merged.error = error
  }
  writeLog('ERROR', scope, message, merged)
}

export function logFatal(
  scope: string,
  message: string,
  error?: unknown,
  meta?: Record<string, unknown>
) {
  const merged: Record<string, unknown> = { ...(meta || {}) }
  if (error !== undefined) {
    merged.error = error
  }
  writeLog('FATAL', scope, message, merged)
}

export function readRecentLogs(maxLines = 400, dataDir = DATA_DIR) {
  const filePath = getLogFilePath(dataDir)
  if (!existsSync(filePath)) {
    return { path: filePath, sizeBytes: 0, totalLines: 0, content: '' }
  }
  const sizeBytes = statSync(filePath).size
  if (sizeBytes === 0) {
    return { path: filePath, sizeBytes: 0, totalLines: 0, content: '' }
  }
  const tailBytes = Math.min(sizeBytes, 512 * 1024)
  const buffer = Buffer.allocUnsafe(tailBytes)
  const fd = openSync(filePath, 'r')
  let bytesRead = 0
  try {
    bytesRead = readSync(fd, buffer, 0, tailBytes, sizeBytes - tailBytes)
  } finally {
    closeSync(fd)
  }
  let raw = buffer.subarray(0, bytesRead).toString('utf8')
  if (tailBytes < sizeBytes) {
    const firstNewline = raw.indexOf('\n')
    if (firstNewline >= 0) raw = raw.slice(firstNewline + 1)
  }
  const allLines = raw.split(/\r?\n/)
  const trimmed = allLines.length > maxLines ? allLines.slice(-maxLines) : allLines
  return {
    path: filePath,
    sizeBytes,
    totalLines: allLines.filter(Boolean).length,
    content: trimmed.join('\n')
  }
}

export function clearLogs(dataDir = DATA_DIR) {
  const filePath = getLogFilePath(dataDir)
  ensureLogFileReady(filePath)
  writeFileSync(filePath, '', 'utf8')
  writeLog('INFO', 'diagnostics', 'Arquivo de logs limpo pelo usuário', undefined, dataDir)
  return filePath
}
