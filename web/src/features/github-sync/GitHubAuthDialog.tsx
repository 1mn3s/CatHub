import { useCallback, useEffect, useId, useRef, useState } from 'react'
import { Check, Copy, ExternalLink, Loader2, RefreshCw, X } from 'lucide-react'
import { Dialog } from '../../components/Dialog'
import { cancelGitHubAuth, pollGitHubAuthStatus, startGitHubAuth } from './api'
import type { GitHubAuthStartResponse, GitHubAuthStatusState } from './types'

type Props = {
  onAuthorized: () => void
  onClose: () => void
}

function formatCountdown(seconds: number): string {
  const clamped = Math.max(0, Math.floor(seconds))
  const m = Math.floor(clamped / 60)
  const s = clamped % 60
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
}

export function GitHubAuthDialog({ onAuthorized, onClose }: Props) {
  const titleId = useId()
  const [session, setSession] = useState<GitHubAuthStartResponse | null>(null)
  const [state, setState] = useState<'starting' | GitHubAuthStatusState>('starting')
  const [errorMsg, setErrorMsg] = useState<string | null>(null)
  const [remainingSec, setRemainingSec] = useState(0)
  const [copied, setCopied] = useState(false)

  const sessionIdRef = useRef<string | null>(null)
  const settledRef = useRef(false)
  const abortRef = useRef<AbortController | null>(null)
  const pollTimerRef = useRef<number | null>(null)

  const stopPolling = useCallback(() => {
    if (pollTimerRef.current !== null) {
      window.clearTimeout(pollTimerRef.current)
      pollTimerRef.current = null
    }
    if (abortRef.current) {
      abortRef.current.abort()
      abortRef.current = null
    }
  }, [])

  const startFlow = useCallback(async () => {
    stopPolling()
    settledRef.current = false
    sessionIdRef.current = null
    setSession(null)
    setErrorMsg(null)
    setCopied(false)
    setState('starting')

    try {
      const started = await startGitHubAuth()
      sessionIdRef.current = started.sessionId
      setSession(started)
      setRemainingSec(Math.max(1, Math.floor(started.expiresIn || 900)))
      setState('pending')
    } catch (err) {
      setState('error')
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Não foi possível iniciar a autenticação com o GitHub.'
      )
    }
  }, [stopPolling])

  useEffect(() => {
    void startFlow()
    return () => {
      stopPolling()
      const sid = sessionIdRef.current
      if (sid && !settledRef.current) {
        void cancelGitHubAuth(sid).catch(() => {})
      }
    }
  }, [startFlow, stopPolling])

  // Countdown timer
  useEffect(() => {
    if (state !== 'pending' || !session) return
    const timer = window.setInterval(() => {
      setRemainingSec((prev) => {
        if (prev <= 1) {
          stopPolling()
          settledRef.current = true
          setState('expired')
          return 0
        }
        return prev - 1
      })
    }, 1000)
    return () => window.clearInterval(timer)
  }, [state, session, stopPolling])

  // Device flow polling respecting backend interval
  useEffect(() => {
    if (state !== 'pending' || !session) return
    let active = true
    const intervalMs = Math.max(1, Number(session.interval) || 5) * 1000

    const scheduleNext = () => {
      if (!active) return
      pollTimerRef.current = window.setTimeout(async () => {
        if (!active) return
        const ctrl = new AbortController()
        abortRef.current = ctrl
        try {
          const res = await pollGitHubAuthStatus(session.sessionId, ctrl.signal)
          if (!active) return
          if (res.state === 'authorized') {
            settledRef.current = true
            stopPolling()
            setState('authorized')
            if (res.profileChanged) { window.location.reload(); return }
            onAuthorized()
            return
          }
          if (res.state === 'expired' || res.state === 'denied' || res.state === 'error') {
            settledRef.current = true
            stopPolling()
            setState(res.state)
            if (res.error) setErrorMsg(res.error)
            return
          }
          scheduleNext()
        } catch (err) {
          if (!active) return
          if (err instanceof DOMException && err.name === 'AbortError') return
          settledRef.current = true
          stopPolling()
          setState('error')
          setErrorMsg(
            err instanceof Error
              ? err.message
              : 'Erro ao verificar a autorização no GitHub.'
          )
        }
      }, intervalMs)
    }

    scheduleNext()
    return () => {
      active = false
      stopPolling()
    }
  }, [state, session, onAuthorized, stopPolling])

  const handleCancel = useCallback(async () => {
    stopPolling()
    const sid = sessionIdRef.current
    settledRef.current = true
    sessionIdRef.current = null
    if (sid) {
      await cancelGitHubAuth(sid).catch(() => {})
    }
    onClose()
  }, [stopPolling, onClose])

  const handleCopy = useCallback(async () => {
    if (!session?.userCode) return
    try {
      await navigator.clipboard.writeText(session.userCode)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 2000)
    } catch {
      // Fallback without throwing
    }
  }, [session?.userCode])

  const handleOpenGitHub = useCallback(() => {
    if (!session?.verificationUri) return
    window.open(session.verificationUri, '_blank', 'noopener,noreferrer')
  }, [session?.verificationUri])

  return (
    <Dialog labelledBy={titleId} className="ghs-auth-dialog" onClose={() => void handleCancel()}>
      <div className="dialog-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
        <h3 id={titleId} className="ghs-title">
          Conectar ao GitHub
        </h3>
        <button
          type="button"
          className="btn ghost sm"
          onClick={() => void handleCancel()}
          aria-label="Fechar"
        >
          <X size={16} />
        </button>
      </div>

      {state === 'starting' && (
        <div className="ghs-auth-status" style={{ padding: '16px 0' }}>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
            <Loader2 size={15} className="spin" />
            Solicitando código de autorização…
          </span>
        </div>
      )}

      {state === 'pending' && session && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <p className="ghs-subtitle">
            Copie o código abaixo, abra o GitHub e autorize o acesso neste dispositivo.
          </p>

          <div className="ghs-code-box">
            <code className="ghs-user-code" aria-label="Código de autorização">
              {session.userCode}
            </code>
            <button type="button" className="btn ghost sm" onClick={() => void handleCopy()}>
              {copied ? <Check size={14} /> : <Copy size={14} />}
              {copied ? 'Copiado' : 'Copiar código'}
            </button>
          </div>

          <div className="ghs-actions">
            <button type="button" className="btn primary" onClick={handleOpenGitHub}>
              <ExternalLink size={14} />
              Abrir GitHub
            </button>
            <button type="button" className="btn ghost" onClick={() => void handleCancel()}>
              Cancelar
            </button>
          </div>

          <div className="ghs-auth-status" role="status" aria-live="polite">
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              <Loader2 size={13} className="spin" />
              Aguardando autorização…
            </span>
            <span>Expira em {formatCountdown(remainingSec)}</span>
          </div>
        </div>
      )}

      {(state === 'expired' || state === 'denied' || state === 'error') && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <p className="ghs-note is-error" role="alert">
            {state === 'expired'
              ? 'O código de autorização expirou antes da confirmação.'
              : state === 'denied'
                ? 'A autorização foi recusada no GitHub.'
                : errorMsg || 'Não foi possível concluir a autenticação com o GitHub.'}
          </p>
          <div className="ghs-actions">
            <button type="button" className="btn primary" onClick={() => void startFlow()}>
              <RefreshCw size={14} />
              Tentar novamente
            </button>
            <button type="button" className="btn ghost" onClick={() => void handleCancel()}>
              Cancelar
            </button>
          </div>
        </div>
      )}
    </Dialog>
  )
}
