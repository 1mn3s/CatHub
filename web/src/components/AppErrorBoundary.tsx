import React from 'react'
import { reportClientLog } from '../diagnostics/clientLogger'

type State = {
  error: Error | null
  componentStack: string
}

function isChunkLoadError(error: Error): boolean {
  const msg = `${error.name || ''} ${error.message || ''}`
  return /Failed to fetch dynamically imported module|Importing a module script failed|ChunkLoadError|Loading chunk \d+ failed/i.test(msg)
}

export class AppErrorBoundary extends React.Component<{ children: React.ReactNode }, State> {
  state: State = { error: null, componentStack: '' }

  static getDerivedStateFromError(error: Error): Partial<State> {
    return { error }
  }

  componentDidCatch(error: Error, info: React.ErrorInfo) {
    if (isChunkLoadError(error)) {
      try {
        const key = 'cathub_chunk_reload_at'
        const last = Number(sessionStorage.getItem(key) || '0')
        if (Date.now() - last > 15_000) {
          sessionStorage.setItem(key, String(Date.now()))
          window.location.reload()
          return
        }
      } catch {
        // ignore storage errors and fall through to boundary UI
      }
    }
    const componentStack = info?.componentStack || ''
    this.setState({ componentStack })
    reportClientLog({
      level: 'FATAL',
      scope: 'react.errorBoundary',
      message: `${error.name || 'Error'}: ${error.message || 'Falha de renderização'}`,
      stack: error.stack,
      componentStack
    })
  }

  render() {
    if (!this.state.error) return this.props.children

    const err = this.state.error
    return (
      <div
        style={{
          minHeight: '100vh',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          padding: 24,
          background: 'var(--bg, #0f172a)',
          color: 'var(--text, #f1f5f9)',
          fontFamily: 'system-ui, -apple-system, Segoe UI, sans-serif'
        }}
      >
        <div
          style={{
            maxWidth: 640,
            width: '100%',
            background: 'var(--surface, #1e293b)',
            border: '1px solid var(--border, #334155)',
            borderRadius: 12,
            padding: 24
          }}
        >
          <h2 style={{ margin: '0 0 8px', fontSize: 20 }}>
            Erro inesperado
          </h2>
          <p style={{ margin: '0 0 16px', opacity: 0.8, fontSize: 14 }}>
            Registrado em <code>cathub-debug.log</code>.
          </p>
          <pre
            style={{
              margin: '0 0 16px',
              padding: 12,
              borderRadius: 8,
              background: 'rgba(0,0,0,0.35)',
              overflowX: 'auto',
              fontSize: 12,
              maxHeight: 200,
              whiteSpace: 'pre-wrap'
            }}
          >
            {`${err.name}: ${err.message}\n${err.stack || ''}`.slice(0, 2000)}
          </pre>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
            <button
              type="button"
              onClick={() => window.location.reload()}
              style={{
                padding: '9px 14px',
                borderRadius: 8,
                border: 'none',
                background: '#38bdf8',
                color: '#0f172a',
                fontWeight: 600,
                cursor: 'pointer'
              }}
            >
              Recarregar tela
            </button>
            <button
              type="button"
              onClick={() => {
                window.location.hash = '#/dashboard'
                window.location.reload()
              }}
              style={{
                padding: '9px 14px',
                borderRadius: 8,
                border: '1px solid #475569',
                background: 'transparent',
                color: 'inherit',
                cursor: 'pointer'
              }}
            >
              Voltar para o início
            </button>
            <a
              href="/api/diagnostics/logs?download=1"
              download="cathub-debug.log"
              style={{
                padding: '9px 14px',
                borderRadius: 8,
                border: '1px solid #475569',
                color: 'inherit',
                textDecoration: 'none'
              }}
            >
              Baixar cathub-debug.log
            </a>
          </div>
        </div>
      </div>
    )
  }
}
