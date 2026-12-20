import { useCallback, useEffect, useRef, useState } from 'react'
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  Loader2,
  RefreshCw,
  ShieldCheck
} from 'lucide-react'
import { githubSyncAdapter } from '../adapter'
import { extractErrorCode, formatCountdown } from '../helpers'
import type { GitHubAuthStartResponse, GitHubAuthStatusState } from '../types'

type Props = {
  authenticated: boolean
  username: string | null
  appSlug: string
  onAuthorized: () => Promise<void> | void
  onGoToStep: (step: number) => void
  onCancelWizard: () => void
  registerCancelHook: (fn: (() => Promise<void>) | null) => void
}

export function WizardAuthStep({
  authenticated,
  username,
  appSlug,
  onAuthorized,
  onGoToStep,
  onCancelWizard,
  registerCancelHook
}: Props) {
  const [session, setSession] = useState<GitHubAuthStartResponse | null>(null)
  const [state, setState] = useState<'idle' | 'starting' | GitHubAuthStatusState>(
    authenticated ? 'authorized' : 'idle'
  )
  const [errorMsg, setErrorMsg] = useState<string | null>(null)
  const [errorCode, setErrorCode] = useState<string | null>(null)
  const [remainingSec, setRemainingSec] = useState<number | null>(null)
  const [copied, setCopied] = useState(false)

  const sessionIdRef = useRef<string | null>(null)
  const settledRef = useRef(false)
  const abortRef = useRef<AbortController | null>(null)
  const pollTimerRef = useRef<number | null>(null)
  const copyTimerRef = useRef<number | null>(null)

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

  const cancelActiveSession = useCallback(async () => {
    stopPolling()
    const sid = sessionIdRef.current
    settledRef.current = true
    sessionIdRef.current = null
    if (sid) {
      await githubSyncAdapter.cancelAuth(sid).catch(() => {})
    }
  }, [stopPolling])

  useEffect(() => {
    registerCancelHook(cancelActiveSession)
    return () => {
      registerCancelHook(null)
    }
  }, [registerCancelHook, cancelActiveSession])

  useEffect(() => {
    return () => {
      stopPolling()
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current)
      const sid = sessionIdRef.current
      if (sid && !settledRef.current) {
        void githubSyncAdapter.cancelAuth(sid).catch(() => {})
      }
    }
  }, [stopPolling])

  const startFlow = useCallback(async () => {
    await cancelActiveSession()
    settledRef.current = false
    setSession(null)
    setErrorMsg(null)
    setErrorCode(null)
    setCopied(false)
    setRemainingSec(null)
    setState('starting')

    try {
      const started = await githubSyncAdapter.startAuth()
      sessionIdRef.current = started.sessionId
      setSession(started)
      setRemainingSec(
        Number.isFinite(started.expiresIn) && started.expiresIn > 0
          ? Math.floor(started.expiresIn)
          : null
      )
      setState('pending')
    } catch (err) {
      setState('error')
      setErrorCode(extractErrorCode(err))
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Não foi possível iniciar a autenticação com o GitHub.'
      )
    }
  }, [cancelActiveSession])

  // Countdown timer when backend provides expiresIn
  useEffect(() => {
    if (state !== 'pending' || remainingSec === null) return
    const timer = window.setInterval(() => {
      setRemainingSec((prev) => {
        if (prev === null) return null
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
  }, [state, remainingSec !== null, stopPolling])

  // Backend-driven Device Flow status polling (respecting backend interval)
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
          const res = await githubSyncAdapter.pollAuthStatus(session.sessionId, ctrl.signal)
          if (!active) return
          if (res.state === 'authorized') {
            settledRef.current = true
            sessionIdRef.current = null
            stopPolling()
            setState('authorized')
            if (res.profileChanged) {
              window.location.reload()
              return
            }
            await onAuthorized()
            return
          }
          if (res.state === 'expired' || res.state === 'denied' || res.state === 'error') {
            settledRef.current = true
            sessionIdRef.current = null
            stopPolling()
            setState(res.state)
            setErrorCode(res.code || null)
            if (res.error) setErrorMsg(res.error)
            return
          }
          scheduleNext()
        } catch (err) {
          if (!active) return
          if (err instanceof DOMException && err.name === 'AbortError') return
          settledRef.current = true
          sessionIdRef.current = null
          stopPolling()
          setState('error')
          setErrorCode(extractErrorCode(err))
          setErrorMsg(
            err instanceof Error
              ? err.message
              : 'Não foi possível verificar o status da autorização.'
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

  const handleCopyCode = useCallback(async () => {
    if (!session?.userCode) return
    try {
      await navigator.clipboard.writeText(session.userCode)
      setCopied(true)
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current)
      copyTimerRef.current = window.setTimeout(() => setCopied(false), 1800)
    } catch {
      /* Clipboard unavailable */
    }
  }, [session?.userCode])

  const handleOpenGitHub = useCallback(() => {
    if (!session?.verificationUri) return
    window.open(session.verificationUri, '_blank', 'noopener,noreferrer')
  }, [session?.verificationUri])

  const handleCancelAuth = useCallback(async () => {
    await cancelActiveSession()
    setSession(null)
    setState('idle')
  }, [cancelActiveSession])

  const needsAppReconfig =
    errorCode === 'INVALID_CLIENT_ID' ||
    errorCode === 'APP_MISMATCH' ||
    errorCode === 'APP_NOT_CONFIGURED'
  const needsGitHubSettings =
    errorCode === 'DEVICE_FLOW_DISABLED' ||
    errorCode === 'APP_PERMISSIONS' ||
    errorCode === 'APP_OWNER_MISMATCH'

  if (state === 'authorized' || (authenticated && state === 'idle')) {
    return (
      <div className="ghs-wizard-stack">
        <div className="ghs-callout is-ok" role="status">
          <CheckCircle2 size={18} aria-hidden="true" />
          <div>
            <strong>Conta GitHub autenticada</strong>
            <p>
              Autorizado como <strong>{username ? `@${username}` : 'conta GitHub'}</strong> para o
              aplicativo <code>{appSlug || 'GitHub App'}</code>.
            </p>
          </div>
        </div>
        <div className="ghs-actions">
          <button type="button" className="btn secondary sm" onClick={() => void startFlow()}>
            <RefreshCw size={13} aria-hidden="true" />
            Reautorizar dispositivo
          </button>
        </div>
      </div>
    )
  }

  return (
    <div className="ghs-wizard-stack">
      <p className="ghs-subtitle">
        A autenticação usa o <strong>Device Flow</strong> oficial do GitHub, gerenciado com
        segurança pelo servidor local do CatHub. Nenhuma senha é solicitada aqui.
      </p>

      {state === 'idle' && (
        <div className="ghs-auth-idle">
          <div className="ghs-callout">
            <ShieldCheck size={16} aria-hidden="true" />
            <div>
              <strong>Pronto para autorizar</strong>
              <p>
                Clique abaixo para gerar um código temporário e aprovar este dispositivo na sua
                conta do GitHub.
              </p>
            </div>
          </div>
          <div className="ghs-actions">
            <button type="button" className="btn primary" onClick={() => void startFlow()}>
              Gerar código de autorização
            </button>
          </div>
        </div>
      )}

      {state === 'starting' && (
        <div className="ghs-inline-status" role="status" aria-live="polite">
          <Loader2 size={15} className="spin" aria-hidden="true" />
          <span>Solicitando código temporário ao backend…</span>
        </div>
      )}

      {state === 'pending' && session && (
        <div className="ghs-auth-device-box">
          <div className="ghs-code-box">
            <div>
              <span className="ghs-copy-label">Código temporário de autorização</span>
              <code className="ghs-user-code" aria-label="Código temporário de autorização">
                {session.userCode}
              </code>
            </div>
            <button
              type="button"
              className="btn secondary sm"
              onClick={() => void handleCopyCode()}
            >
              {copied ? <Check size={14} aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />}
              <span>{copied ? 'Copiado' : 'Copiar código'}</span>
            </button>
          </div>

          <div className="ghs-actions">
            <button type="button" className="btn primary" onClick={handleOpenGitHub}>
              <ExternalLink size={14} aria-hidden="true" />
              <span>Abrir GitHub</span>
            </button>
            <button
              type="button"
              className="btn secondary"
              onClick={() => void handleCancelAuth()}
            >
              Cancelar autorização
            </button>
          </div>

          <div className="ghs-auth-status" role="status" aria-live="polite">
            <span className="ghs-inline-status">
              <Loader2 size={13} className="spin" aria-hidden="true" />
              <span>Autorização pendente… confirme o código no GitHub</span>
            </span>
            {remainingSec !== null && (
              <span className="ghs-auth-timer">
                Tempo restante: <strong>{formatCountdown(remainingSec)}</strong>
              </span>
            )}
          </div>
        </div>
      )}

      {(state === 'expired' || state === 'denied' || state === 'error') && (
        <div className="ghs-wizard-stack">
          <div className="ghs-callout is-error" role="alert">
            <AlertTriangle size={16} aria-hidden="true" />
            <div>
              <strong>
                {state === 'expired'
                  ? 'Código expirado'
                  : state === 'denied'
                    ? 'Autorização recusada'
                    : 'Não foi possível concluir a autenticação'}
              </strong>
              <p>
                {state === 'expired'
                  ? 'O código temporário expirou antes da confirmação no GitHub.'
                  : state === 'denied'
                    ? 'A solicitação foi cancelada ou recusada no GitHub.'
                    : errorMsg || 'Verifique sua conexão e as configurações do seu GitHub App.'}
              </p>
            </div>
          </div>

          <div className="ghs-actions">
            <button type="button" className="btn primary" onClick={() => void startFlow()}>
              <RefreshCw size={14} aria-hidden="true" />
              <span>Tentar novamente</span>
            </button>
            {needsAppReconfig && (
              <button type="button" className="btn secondary" onClick={() => onGoToStep(3)}>
                Revisar Client ID e Slug
              </button>
            )}
            {needsGitHubSettings && (
              <button type="button" className="btn secondary" onClick={() => onGoToStep(2)}>
                Revisar checklist do GitHub App
              </button>
            )}
            <button type="button" className="btn quiet" onClick={onCancelWizard}>
              Cancelar
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
