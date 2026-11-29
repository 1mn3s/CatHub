import { Hono } from 'hono'
import type { AppEnv } from '../http/types.js'
import { clearLogs, getLogFilePath, readRecentLogs, writeLog } from './logger.js'
import type { LogLevel } from './logger.js'

const VALID_LEVELS = new Set<LogLevel>(['INFO', 'WARN', 'ERROR', 'FATAL'])

export function diagnosticsRoutes() {
  const r = new Hono<AppEnv>()

  r.post('/diagnostics/client-log', async (c) => {
    const body = (await c.req.json().catch(() => null)) as Record<string, unknown> | null
    if (!body || typeof body !== 'object') {
      return c.json({ ok: false, error: 'Payload inválido' }, 400)
    }
    const rawLevel = String(body.level || 'ERROR').toUpperCase() as LogLevel
    const level: LogLevel = VALID_LEVELS.has(rawLevel) ? rawLevel : 'ERROR'
    const scope = `client.${String(body.scope || 'runtime').replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 40)}`
    const message = String(body.message || 'Erro no cliente').slice(0, 2000)
    const meta: Record<string, unknown> = {}
    if (body.route) meta.route = String(body.route).slice(0, 300)
    if (body.stack) meta.stack = String(body.stack).slice(0, 4000)
    if (body.componentStack) meta.componentStack = String(body.componentStack).slice(0, 4000)
    if (body.extra && typeof body.extra === 'object') meta.extra = body.extra
    meta.userAgent = c.req.header('user-agent')?.slice(0, 240)

    writeLog(level, scope, message, meta)
    return c.json({ ok: true, logPath: getLogFilePath() })
  })

  r.get('/diagnostics/logs', (c) => {
    const linesParam = Number(c.req.query('lines') || 500)
    const maxLines = Number.isFinite(linesParam) ? Math.max(20, Math.min(5000, Math.floor(linesParam))) : 500
    const data = readRecentLogs(maxLines)
    if (c.req.query('download') === '1' || c.req.query('download') === 'true') {
      c.header('Content-Type', 'text/plain; charset=utf-8')
      c.header('Content-Disposition', 'attachment; filename="cathub-debug.log"')
      return c.body(data.content || '(arquivo de logs vazio até o momento)\n')
    }
    return c.json({ ok: true, ...data })
  })

  r.delete('/diagnostics/logs', (c) => {
    const path = clearLogs()
    return c.json({ ok: true, path })
  })

  return r
}
