import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { api } from '../../api'
import type { LearningSnapshot } from '../../../../server/src/modules/local-workspace/model'

type Learning = {
  data: LearningSnapshot | null
  error: string
  busy: boolean
  clientToken: string
  reload: () => Promise<void>
  run: (path: string, body: object, method?: string) => Promise<boolean>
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
    lastActivity = useRef(Date.now())
  current.current = data
  const activeDocument = useRef({ documentId, documentTitle })
  activeDocument.current = { documentId, documentTitle }
  const reload = useCallback(async () => {
    const result = await api<LearningSnapshot>('/workspace/learning')
    offset.current = Date.parse(result.now) - Date.now()
    current.current = result
    setData(result)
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
      polling = false
    const activity = (event?: Event) => {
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
      if (polling || inflight.current || disposed) return
      polling = true
      void (async () => {
        const previous = current.current,
          runtime = previous?.runtime
        if (runtime?.clientToken === clientToken)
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
          runtime?.source === 'pomodoro' &&
          runtime.clientToken === clientToken &&
          !current.current?.runtime &&
          current.current?.sessions.some(
            (session) => session.id === runtime.id && session.status === 'completed'
          ) &&
          previous?.preferences.notifications &&
          typeof Notification !== 'undefined' &&
          Notification.permission === 'granted'
        )
          new Notification('CatHub', { body: 'Sessão de foco concluída. Hora de fazer uma pausa.' })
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
  return (
    <Context.Provider value={{ data, error, busy, clientToken, reload, run }}>
      {children}
    </Context.Provider>
  )
}
export function LearningIndicator() {
  const { data, run, clientToken, busy } = useLearning()
  const runtime = data?.runtime
  if (!runtime) return null
  return (
    <span className="study-session-status">
      <span>{runtime.status === 'running' ? 'Estudo em andamento' : 'Estudo pausado'}</span>
      {runtime.clientToken === clientToken && (
        <button
          type="button"
          disabled={busy}
          onClick={() =>
            void run(`/workspace/time/${runtime.status === 'running' ? 'pause' : 'resume'}`, {
              sessionId: runtime.id
            })
          }
        >
          {runtime.status === 'running' ? 'Pausar' : 'Retomar'}
        </button>
      )}
    </span>
  )
}
