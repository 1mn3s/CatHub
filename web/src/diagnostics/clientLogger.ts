export type ClientLogLevel = 'INFO' | 'WARN' | 'ERROR' | 'FATAL'
export type ClientProcessLayer = 'renderer' | 'gpu' | 'lifecycle'

export type ShutdownFlushResult = {
  ok: boolean
  unsavedCount: number
  draftsPersisted: boolean
  reason?: string
}

export type ShutdownFlushHandler = () => Promise<ShutdownFlushResult>

type ClientLogPayload = {
  level: ClientLogLevel
  scope: string
  message: string
  processLayer?: ClientProcessLayer
  route?: string
  stack?: string
  componentStack?: string
  extra?: Record<string, unknown>
}

declare global {
  interface Window {
    __cathubPrepareShutdown?: (flushId: string) => Promise<ShutdownFlushResult>
  }
}

type ActiveWorkerEntry = {
  id: number
  kind: string
  dispose: () => void
}

let installed = false
let sending = false
let recentCount = 0
let windowStart = Date.now()
let shutdownFlushHandler: ShutdownFlushHandler | null = null
let nextWorkerEntryId = 1
const activeWorkers = new Map<number, ActiveWorkerEntry>()
let longTaskCount = 0
let maxLongTaskMs = 0

export function registerActiveWorker(kind: string, dispose: () => void): () => void {
  const id = nextWorkerEntryId++
  activeWorkers.set(id, { id, kind, dispose })
  return () => {
    activeWorkers.delete(id)
  }
}

export function getActiveWorkerSummary(): { total: number; byKind: Record<string, number> } {
  const byKind: Record<string, number> = {}
  for (const entry of activeWorkers.values()) {
    byKind[entry.kind] = (byKind[entry.kind] || 0) + 1
  }
  return { total: activeWorkers.size, byKind }
}

export function disposeAllActiveWorkers(): number {
  const entries = [...activeWorkers.values()]
  activeWorkers.clear()
  for (const entry of entries) {
    try {
      entry.dispose()
    } catch {
      // Never throw during worker teardown
    }
  }
  return entries.length
}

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

function collectRuntimeContext(): Record<string, unknown> | undefined {
  if (typeof window === 'undefined') return undefined
  const nav = typeof navigator !== 'undefined' ? navigator : null
  const workers = getActiveWorkerSummary()
  return {
    visibility: typeof document !== 'undefined' ? document.visibilityState : 'unknown',
    dpr: typeof window.devicePixelRatio === 'number' ? window.devicePixelRatio : undefined,
    viewport: `${window.innerWidth}x${window.innerHeight}`,
    platform: nav?.platform || undefined,
    hardwareConcurrency: nav?.hardwareConcurrency || undefined,
    activeWorkers: workers.total,
    ...(workers.total > 0 ? { workerKinds: workers.byKind } : {}),
    ...(longTaskCount > 0 ? { longTaskCount, maxLongTaskMs: Math.round(maxLongTaskMs) } : {})
  }
}

export function registerShutdownFlushHandler(handler: ShutdownFlushHandler): () => void {
  shutdownFlushHandler = handler
  return () => {
    if (shutdownFlushHandler === handler) {
      shutdownFlushHandler = null
    }
  }
}

export async function runShutdownPersistenceFlush(
  flushId: string,
  timeoutMs = 3800
): Promise<ShutdownFlushResult> {
  const handler = shutdownFlushHandler
  let result: ShutdownFlushResult
  if (!handler) {
    result = {
      ok: true,
      unsavedCount: 0,
      draftsPersisted: true,
      reason: 'no-active-editor'
    }
  } else {
    try {
      let timer: ReturnType<typeof setTimeout> | undefined
      result = await Promise.race([
        handler(),
        new Promise<ShutdownFlushResult>((resolve) => {
          timer = setTimeout(() => {
            resolve({
              ok: false,
              unsavedCount: 1,
              draftsPersisted: false,
              reason: 'flush-timeout'
            })
          }, timeoutMs)
        })
      ]).finally(() => {
        if (timer !== undefined) clearTimeout(timer)
      })
    } catch (error) {
      result = {
        ok: false,
        unsavedCount: 1,
        draftsPersisted: false,
        reason: error instanceof Error ? error.message.slice(0, 100) : 'flush-error'
      }
    }
  }

  try {
    await fetch('/api/internal/flush-ack', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify({
        flushId,
        ok: result.ok,
        unsavedCount: result.unsavedCount,
        draftsPersisted: result.draftsPersisted,
        reason: result.reason
      }),
      keepalive: true
    })
  } catch {
    // Best-effort ack; desktop host handles timeout/fallback safely
  } finally {
    // Terminate Web Workers cleanly before GTK/WebKitWebProcess enters exit().
    disposeAllActiveWorkers()
  }
  return result
}

export function reportClientLog(payload: ClientLogPayload) {
  if (sending || !allowLog()) return
  sending = true
  try {
    const runtime = collectRuntimeContext()
    const mergedExtra: Record<string, unknown> = {
      ...(payload.extra || {}),
      processLayer: payload.processLayer || 'renderer',
      ...(runtime ? { runtime } : {})
    }
    const body = JSON.stringify({
      ...payload,
      extra: mergedExtra,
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

  window.__cathubPrepareShutdown = (flushId: string) => runShutdownPersistenceFlush(flushId)

  // Ensure active Web Workers (WASM/OCR/layout) terminate cleanly on page teardown.
  window.addEventListener('pagehide', () => {
    disposeAllActiveWorkers()
  })

  // Lightweight long-task instrumentation when supported by the WebView runtime.
  if (typeof PerformanceObserver !== 'undefined') {
    try {
      const supported = PerformanceObserver.supportedEntryTypes
      if (Array.isArray(supported) && supported.includes('longtask')) {
        const observer = new PerformanceObserver((list) => {
          for (const entry of list.getEntries()) {
            if (entry.duration >= 250) {
              longTaskCount += 1
              if (entry.duration > maxLongTaskMs) maxLongTaskMs = entry.duration
            }
          }
        })
        observer.observe({ type: 'longtask', buffered: false })
      }
    } catch {
      // Optional instrumentation; ignore unsupported engines
    }
  }

  window.addEventListener('error', (event) => {
    reportClientLog({
      level: 'ERROR',
      scope: 'window.error',
      processLayer: 'renderer',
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
      processLayer: 'renderer',
      message: err ? `${err.name}: ${err.message}` : String(reason || 'Promise rejeitada sem tratamento'),
      stack: err?.stack
    })
  })

  // Distinguish GPU/WebGL driver/process resets from JS renderer crashes without allocating a WebGL context.
  window.addEventListener(
    'webglcontextlost',
    (event) => {
      const target = event.target as HTMLElement | null
      reportClientLog({
        level: 'WARN',
        scope: 'gpu.webglcontextlost',
        processLayer: 'gpu',
        message: 'Contexto WebGL/GPU perdido no WebView',
        extra: {
          targetTag: target?.tagName || 'unknown',
          statusMessage: (event as { statusMessage?: string }).statusMessage || undefined
        }
      })
    },
    true
  )

  window.addEventListener(
    'webglcontextrestored',
    (event) => {
      const target = event.target as HTMLElement | null
      reportClientLog({
        level: 'INFO',
        scope: 'gpu.webglcontextrestored',
        processLayer: 'gpu',
        message: 'Contexto WebGL/GPU restaurado no WebView',
        extra: {
          targetTag: target?.tagName || 'unknown'
        }
      })
    },
    true
  )

  const origConsoleError = console.error.bind(console)
  console.error = (...args: unknown[]) => {
    origConsoleError(...args)
    const msg = formatArgs(args)
    if (msg && !msg.includes('/api/diagnostics/')) {
      const firstErr = args.find((a) => a instanceof Error) as Error | undefined
      reportClientLog({
        level: 'ERROR',
        scope: 'console.error',
        processLayer: 'renderer',
        message: msg,
        stack: firstErr?.stack
      })
    }
  }
}
