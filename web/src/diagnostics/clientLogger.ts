export type ClientLogLevel = 'INFO' | 'WARN' | 'ERROR' | 'FATAL'

type ClientLogPayload = {
  level: ClientLogLevel
  scope: string
  message: string
  route?: string
  stack?: string
  componentStack?: string
  extra?: Record<string, unknown>
}

let installed = false
let sending = false
let recentCount = 0
let windowStart = Date.now()

function allowLog(): boolean {
  const now = Date.now()
  if (now - windowStart > 10_000) {
    windowStart = now
    recentCount = 0
  }
  if (recentCount >= 40) return false
  recentCount += 1
  return true
}

export function reportClientLog(payload: ClientLogPayload) {
  if (sending || !allowLog()) return
  sending = true
  try {
    const body = JSON.stringify({
      ...payload,
      route: payload.route || (typeof window !== 'undefined' ? window.location.hash || window.location.pathname : '')
    })
    void fetch('/api/diagnostics/client-log', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      credentials: 'same-origin',
      body,
      keepalive: true
    }).catch(() => {})
  } catch {
    // Never throw from client logger
  } finally {
    sending = false
  }
}

export function reportClientError(
  scope: string,
  error: unknown,
  extra?: Record<string, unknown>
) {
  const err = error instanceof Error ? error : null
  const message = err ? `${err.name}: ${err.message}` : String(error || 'Erro desconhecido')
  reportClientLog({
    level: 'ERROR',
    scope,
    message,
    stack: err?.stack,
    extra
  })
}

function formatArgs(args: unknown[]): string {
  return args
    .map((a) => {
      if (a instanceof Error) return `${a.name}: ${a.message}`
      if (typeof a === 'string') return a
      try {
        return JSON.stringify(a)
      } catch {
        return String(a)
      }
    })
    .join(' ')
    .slice(0, 1800)
}

export function installGlobalClientLogger() {
  if (installed || typeof window === 'undefined') return
  installed = true

  window.addEventListener('error', (event) => {
    reportClientLog({
      level: 'ERROR',
      scope: 'window.error',
      message: event.message || 'Erro JavaScript não tratado',
      stack: event.error instanceof Error ? event.error.stack : `${event.filename}:${event.lineno}:${event.colno}`,
      extra: {
        filename: event.filename,
        lineno: event.lineno,
        colno: event.colno
      }
    })
  })

  window.addEventListener('unhandledrejection', (event) => {
    const reason = event.reason
    const err = reason instanceof Error ? reason : null
    reportClientLog({
      level: 'ERROR',
      scope: 'window.unhandledrejection',
      message: err ? `${err.name}: ${err.message}` : String(reason || 'Promise rejeitada sem tratamento'),
      stack: err?.stack
    })
  })

  const origConsoleError = console.error.bind(console)
  console.error = (...args: unknown[]) => {
    origConsoleError(...args)
    const msg = formatArgs(args)
    if (msg && !msg.includes('/api/diagnostics/')) {
      const firstErr = args.find((a) => a instanceof Error) as Error | undefined
      reportClientLog({
        level: 'ERROR',
        scope: 'console.error',
        message: msg,
        stack: firstErr?.stack
      })
    }
  }
}
