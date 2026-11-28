import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState
} from 'react'
import type { ReactNode } from 'react'
import { Clock, Pause, Play, Square, Volume2, VolumeX } from 'lucide-react'
import { api } from '../../api'
import type { LearningSnapshot } from '../../../../server/src/modules/local-workspace/model'

export type QuickSessionInput = {
  source: 'pomodoro' | 'timer'
  minutes?: number
  subjectId?: string | null
  subjectTitle?: string
  documentId?: string | null
  documentTitle?: string
}

export function playCompletionChime() {
  try {
    if (localStorage.getItem('cathub.pomodoro.sound.v1') === 'off') return
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
    if (!AudioCtx) return
    const ctx = new AudioCtx()
    const now = ctx.currentTime
    ;[523.25, 659.25, 783.99].forEach((freq, i) => {
      const osc = ctx.createOscillator()
      const gain = ctx.createGain()
      osc.type = 'sine'
      osc.frequency.setValueAtTime(freq, now + i * 0.14)
      gain.gain.setValueAtTime(0.0001, now + i * 0.14)
      gain.gain.exponentialRampToValueAtTime(0.12, now + i * 0.14 + 0.03)
      gain.gain.exponentialRampToValueAtTime(0.0001, now + i * 0.14 + 0.45)
      osc.connect(gain)
      gain.connect(ctx.destination)
      osc.start(now + i * 0.14)
      osc.stop(now + i * 0.14 + 0.5)
    })
    window.setTimeout(() => void ctx.close().catch(() => {}), 1200)
  } catch {
    /* Optional browser audio feedback. */
  }
}

type Learning = {
  data: LearningSnapshot | null
  error: string
  busy: boolean
  clientToken: string
  reload: () => Promise<void>
  run: (path: string, body: object, method?: string) => Promise<boolean>
  startQuickSession: (input: QuickSessionInput) => Promise<boolean>
}
const Context = createContext<Learning | null>(null)
export const useLearning = () => {
  const value = useContext(Context)
  if (!value) throw Error('LearningProvider ausente')
  return value
}
export function LearningProvider({
  userId,
  documentId,
  documentTitle,
  children
}: {
  userId: string
  documentId: string | null
  documentTitle: string
  children: ReactNode
}) {
  const [data, setData] = useState<LearningSnapshot | null>(null),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false)
  const [clientToken] = useState(() => {
    try {
      const key = `cathub.time.client.${userId}`
      const stored = sessionStorage.getItem(key)
      if (stored) return stored
      const id = crypto.randomUUID()
      sessionStorage.setItem(key, id)
      return id
    } catch {
      return crypto.randomUUID()
    }
  })
  const current = useRef(data),
    inflight = useRef(false),
    offset = useRef(0),
    lastActivity = useRef(Date.now()),
    lastSnapshotSig = useRef('')
  current.current = data
  const activeDocument = useRef({ documentId, documentTitle })
  activeDocument.current = { documentId, documentTitle }
  const reload = useCallback(async () => {
    const result = await api<LearningSnapshot>('/workspace/learning')
    offset.current = Date.parse(result.now) - Date.now()
    current.current = result
    // Skip re-rendering consumers if only server clock changed and no session is active
    const sig = JSON.stringify({ ...result, now: '' })
    if (sig !== lastSnapshotSig.current || result.runtime) {
      lastSnapshotSig.current = sig
      setData(result)
    }
    setError('')
  }, [])
  const run = useCallback(
    async (path: string, body: object, method = 'POST') => {
      if (inflight.current) return false
      inflight.current = true
      setBusy(true)
      const previous = current.current
      const payload = body as Record<string, any>
      if (previous && path === '/workspace/learning/layout' && Array.isArray(payload.widgets)) {
        const next = { ...previous, layout: { ...previous.layout, widgets: payload.widgets } }
        current.current = next
        setData(next)
      }
      if (previous && path === '/workspace/learning/tasks' && payload.id) {
        const next = {
          ...previous,
          tasks: previous.tasks.map((task) =>
            task.id === payload.id ? { ...task, completed: payload.completed === true } : task
          )
        }
        current.current = next
        setData(next)
      }
      try {
        await api(path, { method, body: JSON.stringify({ clientToken, ...body }) })
        await reload()
        return true
      } catch (error) {
        await reload().catch(() => {})
        setError(error instanceof Error ? error.message : 'Falha no acompanhamento local')
        return false
      } finally {
        inflight.current = false
        setBusy(false)
      }
    },
    [clientToken, reload]
  )
  useEffect(() => {
    void reload().catch((error) => setError(error.message))
  }, [reload])
  useEffect(() => {
    const runtime = current.current?.runtime
    if (
      runtime?.source === 'editor' &&
      runtime.clientToken === clientToken &&
      runtime.documentId !== documentId &&
      runtime.status === 'running'
    )
      void run('/workspace/time/pause', { sessionId: runtime.id })
  }, [documentId, clientToken, run])
  useEffect(() => {
    let disposed = false,
      polling = false,
      lastPointerCheck = 0
    const activity = (event?: Event) => {
      if (event?.type === 'pointermove') {
        const now = Date.now()
        if (now - lastPointerCheck < 500) return
        lastPointerCheck = now
      }
      const editing = current.current?.runtime?.source === 'editor'
      if (
        !document.hidden &&
        (!editing || (event?.target instanceof Element && !!event.target.closest('.tiptap-body')))
      )
        lastActivity.current = Date.now() + offset.current
    }
    const input = (event: Event) => {
      activity(event)
      if (
        !(event.target instanceof Element) ||
        !event.target.closest('.tiptap-body') ||
        !current.current?.preferences.trackEditing ||
        !activeDocument.current.documentId ||
        document.hidden
      )
        return
      const runtime = current.current.runtime
      if (runtime) {
        if (runtime.source === 'editor' && runtime.clientToken === clientToken) {
          if (runtime.documentId !== activeDocument.current.documentId)
            void (async () => {
              if (await run('/workspace/time/finish', { sessionId: runtime.id }))
                await run('/workspace/time/start', {
                  requestId: crypto.randomUUID(),
                  source: 'editor',
                  ...activeDocument.current
                })
            })()
          else if (runtime.status === 'paused')
            void run('/workspace/time/resume', { sessionId: runtime.id })
        }
      } else
        void run('/workspace/time/start', {
          requestId: crypto.randomUUID(),
          source: 'editor',
          ...activeDocument.current
        })
    }
    const pause = () => {
      const runtime = current.current?.runtime
      if (runtime?.clientToken === clientToken && runtime.status === 'running')
        void run('/workspace/time/pause', { sessionId: runtime.id })
    }
    const visibility = () => {
      if (document.hidden) pause()
      else {
        activity()
        void reload().catch(() => {})
      }
    }
    const unload = () => {
      const runtime = current.current?.runtime
      if (runtime?.clientToken === clientToken && runtime.status === 'running')
        navigator.sendBeacon(
          '/api/workspace/time/pause',
          new Blob([JSON.stringify({ clientToken, sessionId: runtime.id })], {
            type: 'application/json'
          })
        )
    }
    const timer = window.setInterval(() => {
      if (polling || inflight.current || disposed || document.hidden) return
      const previous = current.current,
        runtime = previous?.runtime
      // Only poll continuously while a study session is active.
      if (!runtime) return
      polling = true
      void (async () => {
        if (runtime.clientToken === clientToken)
          await api('/workspace/time/heartbeat', {
            method: 'POST',
            body: JSON.stringify({
              clientToken,
              sessionId: runtime.id,
              lastActivityAt: new Date(lastActivity.current).toISOString()
            })
          })
        if (disposed) return
        await reload()
        if (
          runtime.source === 'pomodoro' &&
          runtime.clientToken === clientToken &&
          !current.current?.runtime &&
          current.current?.sessions.some(
            (session) => session.id === runtime.id && session.status === 'completed'
          )
        ) {
          playCompletionChime()
          if (
            previous?.preferences.notifications &&
            typeof Notification !== 'undefined' &&
            Notification.permission === 'granted'
          )
            new Notification('CatHub', { body: 'Sessão de foco concluída. Hora de fazer uma pausa.' })
        }
      })()
        .catch((error) => {
          if (!disposed) setError(error.message)
        })
        .finally(() => {
          polling = false
        })
    }, 10000)
    for (const name of ['keydown', 'pointerdown', 'pointermove', 'scroll'])
      document.addEventListener(name, activity, { passive: true, capture: true })
    document.addEventListener('input', input)
    document.addEventListener('visibilitychange', visibility)
    window.addEventListener('pagehide', unload)
    return () => {
      disposed = true
      clearInterval(timer)
      for (const name of ['keydown', 'pointerdown', 'pointermove', 'scroll'])
        document.removeEventListener(name, activity, true)
      document.removeEventListener('input', input)
      document.removeEventListener('visibilitychange', visibility)
      window.removeEventListener('pagehide', unload)
    }
  }, [clientToken, reload, run])
  const startQuickSession = useCallback(
    async (input: QuickSessionInput) => {
      const runtime = current.current?.runtime
      if (runtime && runtime.clientToken === clientToken) {
        if (runtime.status === 'paused') {
          return run('/workspace/time/resume', { sessionId: runtime.id })
        }
        return true
      }
      return run('/workspace/time/start', {
        requestId: crypto.randomUUID(),
        source: input.source,
        ...(input.source === 'pomodoro' ? { minutes: input.minutes ?? 25 } : {}),
        subjectId: input.subjectId ?? null,
        subjectTitle: input.subjectTitle || 'Sem disciplina',
        documentId: input.documentId ?? activeDocument.current.documentId ?? null,
        documentTitle: input.documentTitle ?? activeDocument.current.documentTitle ?? ''
      })
    },
    [clientToken, run]
  )
  const contextValue = useMemo(
    () => ({ data, error, busy, clientToken, reload, run, startQuickSession }),
    [data, error, busy, clientToken, reload, run, startQuickSession]
  )
  return <Context.Provider value={contextValue}>{children}</Context.Provider>
}

function formatLiveClock(ms: number) {
  const totalSec = Math.max(0, Math.floor(ms / 1000))
  const h = Math.floor(totalSec / 3600)
  const m = Math.floor((totalSec % 3600) / 60)
  const s = totalSec % 60
  return h > 0
    ? `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
    : `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
}

function LiveTimerClock({
  status,
  baseMs,
  syncedAt,
  targetMs
}: {
  status: string
  baseMs: number
  syncedAt: number
  targetMs: number | null
}) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (status !== 'running') return
    const id = window.setInterval(() => setNow(Date.now()), 1000)
    return () => window.clearInterval(id)
  }, [status])
  const elapsed = status === 'running' ? baseMs + Math.max(0, now - syncedAt) : baseMs
  const shown = targetMs ? Math.max(0, targetMs - elapsed) : elapsed
  return <strong className="live-timer-clock">{formatLiveClock(shown)}</strong>
}

export function LearningIndicator({
  documentId,
  documentTitle,
  subjectId,
  subjectTitle,
  allowQuickStart = false
}: {
  documentId?: string | null
  documentTitle?: string
  subjectId?: string | null
  subjectTitle?: string
  allowQuickStart?: boolean
} = {}) {
  const { data, run, startQuickSession, clientToken, busy } = useLearning()
  const [menuOpen, setMenuOpen] = useState(false)
  const [soundOn, setSoundOn] = useState(() => {
    try {
      return localStorage.getItem('cathub.pomodoro.sound.v1') !== 'off'
    } catch {
      return true
    }
  })
  const popRef = useRef<HTMLDivElement>(null)
  const runtime = data?.runtime
  const syncedAt = useMemo(() => (data?.now ? Date.parse(data.now) : Date.now()), [data?.now])

  useEffect(() => {
    if (!menuOpen) return
    const onOutside = (event: MouseEvent) => {
      if (popRef.current && !popRef.current.contains(event.target as Node)) setMenuOpen(false)
    }
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setMenuOpen(false)
    }
    document.addEventListener('mousedown', onOutside)
    window.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onOutside)
      window.removeEventListener('keydown', onKey)
    }
  }, [menuOpen])

  const toggleSound = () => {
    const next = !soundOn
    setSoundOn(next)
    try {
      localStorage.setItem('cathub.pomodoro.sound.v1', next ? 'on' : 'off')
    } catch {}
  }

  if (!runtime) {
    if (!allowQuickStart) return null
    return (
      <div className="quick-pomodoro-wrap" ref={popRef}>
        <button
          type="button"
          className="icon-btn header-icon-btn quick-study-trigger"
          title="Iniciar sessão de estudo / Pomodoro"
          aria-label="Iniciar sessão de estudo"
          aria-expanded={menuOpen}
          disabled={busy}
          onClick={() => setMenuOpen((v) => !v)}
        >
          <Clock size={19} />
        </button>
        {menuOpen && (
          <div className="quick-pomodoro-popover" role="dialog" aria-label="Iniciar estudo rápido">
            <div className="quick-pomodoro-head">
              <strong>Estudar agora</strong>
              <button
                type="button"
                className="icon-btn sm"
                title={soundOn ? 'Desativar som do Pomodoro' : 'Ativar som do Pomodoro'}
                aria-label={soundOn ? 'Desativar som' : 'Ativar som'}
                onClick={toggleSound}
              >
                {soundOn ? <Volume2 size={15} /> : <VolumeX size={15} />}
              </button>
            </div>
            {(documentTitle || subjectTitle) && (
              <p className="quick-pomodoro-context">
                {subjectTitle || documentTitle}
              </p>
            )}
            <div className="quick-pomodoro-presets">
              {[25, 50, 90].map((min) => (
                <button
                  key={min}
                  type="button"
                  className="btn secondary sm"
                  disabled={busy}
                  onClick={() => {
                    setMenuOpen(false)
                    void startQuickSession({
                      source: 'pomodoro',
                      minutes: min,
                      documentId,
                      documentTitle,
                      subjectId,
                      subjectTitle
                    })
                  }}
                >
                  <Play size={13} /> {min}m
                </button>
              ))}
            </div>
            <button
              type="button"
              className="btn primary sm quick-pomodoro-free"
              disabled={busy}
              onClick={() => {
                setMenuOpen(false)
                void startQuickSession({
                  source: 'timer',
                  documentId,
                  documentTitle,
                  subjectId,
                  subjectTitle
                })
              }}
            >
              Cronômetro livre
            </button>
          </div>
        )}
      </div>
    )
  }

  return (
    <span className="study-session-status">
      <LiveTimerClock
        status={runtime.status}
        baseMs={runtime.durationMs}
        syncedAt={syncedAt}
        targetMs={runtime.targetMs}
      />
      <span>{runtime.status === 'running' ? 'Estudo em andamento' : 'Estudo pausado'}</span>
      {runtime.clientToken === clientToken && (
        <>
          <button
            type="button"
            disabled={busy}
            title={runtime.status === 'running' ? 'Pausar sessão' : 'Retomar sessão'}
            onClick={() =>
              void run(`/workspace/time/${runtime.status === 'running' ? 'pause' : 'resume'}`, {
                sessionId: runtime.id
              })
            }
          >
            {runtime.status === 'running' ? <Pause size={12} /> : <Play size={12} />}{' '}
            {runtime.status === 'running' ? 'Pausar' : 'Retomar'}
          </button>
          <button
            type="button"
            disabled={busy}
            title="Concluir sessão"
            onClick={() => void run('/workspace/time/finish', { sessionId: runtime.id })}
          >
            <Square size={11} /> Concluir
          </button>
        </>
      )}
    </span>
  )
}
