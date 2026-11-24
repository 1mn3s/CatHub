import { useEffect, useState } from 'react'
import { Dialog } from '../../components/Dialog'
import { useLearning } from './LearningContext'
import type { StudySession } from '../../../../server/src/modules/local-workspace/model'
type Reference = { id: string; title: string }
const localInput = (value: string) => {
  const date = new Date(value)
  return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 23)
}
const displayTime = (milliseconds: number) => {
  const seconds = Math.max(0, Math.floor(milliseconds / 1000))
  return `${String(Math.floor(seconds / 3600)).padStart(2, '0')}:${String(Math.floor(seconds / 60) % 60).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`
}
export function TimerTools({
  subjects,
  pages,
  editing,
  onEditEnd
}: {
  subjects: Reference[]
  pages: Reference[]
  editing: StudySession | null
  onEditEnd: () => void
}) {
  const { data, run, busy, clientToken, error } = useLearning()
  const [subject, setSubject] = useState(''),
    [documentId, setDocumentId] = useState('')
  const [focus, setFocus] = useState('25'),
    [manual, setManual] = useState(false),
    [note, setNote] = useState('')
  const [ranges, setRanges] = useState([{ start: '', end: '' }])
  const [tick, setTick] = useState(Date.now()),
    [breakUntil, setBreakUntil] = useState(() => {
      try {
        return Number(sessionStorage.getItem(`cathub.break.${clientToken}`)) || 0
      } catch {
        return 0
      }
    }),
    [breakError, setBreakError] = useState('')
  useEffect(() => {
    if (data) setFocus(String(data.preferences.focusMinutes))
  }, [data?.preferences.focusMinutes])
  useEffect(() => {
    const interval = window.setInterval(() => setTick(Date.now()), 1000)
    return () => clearInterval(interval)
  }, [])
  useEffect(() => {
    try {
      sessionStorage.setItem(`cathub.break.${clientToken}`, String(breakUntil))
    } catch {
      /* Optional pause display. */
    }
  }, [breakUntil, clientToken])
  useEffect(() => {
    if (breakUntil && tick >= breakUntil) {
      setBreakUntil(0)
      if (
        data?.preferences.notifications &&
        typeof Notification !== 'undefined' &&
        Notification.permission === 'granted'
      )
        new Notification('CatHub', {
          body: 'Pausa concluída. Inicie a próxima sessão quando estiver pronto.'
        })
    }
  }, [tick, breakUntil, data?.preferences.notifications])
  useEffect(() => {
    if (editing) {
      setManual(true)
      setSubject(editing.subjectId || '')
      setDocumentId(editing.documentId || '')
      setNote(editing.note)
      setRanges(
        editing.intervals.map((interval) => ({
          start: localInput(interval.start),
          end: localInput(interval.end)
        }))
      )
    }
  }, [editing])
  if (!data) return <p role="status">Carregando acompanhamento local…</p>
  const runtime = data.runtime,
    owner = runtime?.clientToken === clientToken
  const liveDuration = Math.min(
    runtime?.targetMs || Infinity,
    (runtime?.durationMs || 0) +
      (runtime?.status === 'running' ? Math.max(0, tick - Date.parse(data.now)) : 0)
  )
  const references = {
    subjectId: subject || null,
    subjectTitle: subjects.find((item) => item.id === subject)?.title || 'Sem disciplina',
    documentId: documentId || null,
    documentTitle: pages.find((item) => item.id === documentId)?.title || ''
  }
  const selectors = (
    <>
      <label>
        Disciplina da sessão
        <select
          aria-label="Disciplina da sessão"
          value={subject}
          onChange={(event) => setSubject(event.target.value)}
        >
          <option value="">Sem disciplina</option>
          {subjects.map((item) => (
            <option key={item.id} value={item.id}>
              {item.title}
            </option>
          ))}
        </select>
      </label>
      <label>
        Documento da sessão
        <select
          aria-label="Documento da sessão"
          value={documentId}
          onChange={(event) => setDocumentId(event.target.value)}
        >
          <option value="">Sem documento</option>
          {pages.map((item) => (
            <option key={item.id} value={item.id}>
              {item.title}
            </option>
          ))}
        </select>
      </label>
    </>
  )
  const close = () => {
    setManual(false)
    onEditEnd()
    setRanges([{ start: '', end: '' }])
    setNote('')
  }
  return (
    <div className="timer-tools">
      <output className="study-timer" aria-label="Tempo efetivo da sessão">
        {displayTime(runtime ? liveDuration : 0)}
      </output>
      {runtime ? (
        <>
          <p>
            {runtime.status === 'paused' ? 'Pausada' : 'Em andamento'} · {runtime.subjectTitle}
            {runtime.documentTitle && ` · ${runtime.documentTitle}`}
          </p>
          {runtime.reason === 'idle' && <p>Tempo pausado por inatividade.</p>}
          {owner ? (
            <div className="hybrid-actions">
              <button
                className="btn secondary"
                disabled={busy}
                onClick={() =>
                  void run(`/workspace/time/${runtime.status === 'running' ? 'pause' : 'resume'}`, {
                    sessionId: runtime.id
                  })
                }
              >
                {runtime.status === 'running' ? 'Pausar sessão' : 'Retomar sessão'}
              </button>
              <button
                className="btn primary"
                disabled={busy}
                onClick={() => void run('/workspace/time/finish', { sessionId: runtime.id })}
              >
                Finalizar sessão
              </button>
            </div>
          ) : (
            <p role="status">
              Sessão controlada por outra aba. Atualize após finalizá-la; sessões interrompidas são
              recuperadas pelo último checkpoint.
            </p>
          )}
        </>
      ) : (
        <>
          <div className="hybrid-form">{selectors}</div>
          <div className="hybrid-actions">
            <button
              className="btn primary"
              disabled={busy || tick < breakUntil}
              onClick={() =>
                void run('/workspace/time/start', {
                  ...references,
                  requestId: crypto.randomUUID(),
                  source: 'timer'
                })
              }
            >
              Iniciar sessão
            </button>
            <button
              className="btn secondary"
              disabled={busy}
              onClick={() => {
                setManual(true)
                onEditEnd()
                setRanges([{ start: '', end: '' }])
                setNote('')
              }}
            >
              Registrar sessão manual
            </button>
          </div>
          <div className="pomodoro-options">
            <h3>Pomodoro</h3>
            <div className="hybrid-actions">
              {[25, 50, 90].map((value) => (
                <button
                  type="button"
                  className="btn secondary"
                  aria-pressed={Number(focus) === value}
                  key={value}
                  onClick={() => setFocus(String(value))}
                >
                  {value} min
                </button>
              ))}
            </div>
            <label>
              Duração do foco (min)
              <input
                type="number"
                min={1}
                max={240}
                value={focus}
                onChange={(event) => setFocus(event.target.value)}
              />
            </label>
            <button
              className="btn primary"
              disabled={busy || tick < breakUntil || Number(focus) < 1 || Number(focus) > 240}
              onClick={() =>
                void run('/workspace/time/start', {
                  ...references,
                  requestId: crypto.randomUUID(),
                  source: 'pomodoro',
                  minutes: Number(focus)
                })
              }
            >
              Iniciar Pomodoro
            </button>
          </div>
        </>
      )}
      <p className="hybrid-muted">
        Pausa automática após {data.preferences.idleMinutes} min sem interação. Abrir o aplicativo
        não registra estudo.
      </p>
      <div className="hybrid-actions">
        <button
          className="btn secondary"
          disabled={!!runtime}
          onClick={() => {
            setBreakUntil(Date.now() + data.preferences.shortBreak * 60000)
            setBreakError('')
          }}
        >
          Pausa curta · {data.preferences.shortBreak} min
        </button>
        <button
          className="btn secondary"
          disabled={!!runtime}
          onClick={() => setBreakUntil(Date.now() + data.preferences.longBreak * 60000)}
        >
          Pausa longa · {data.preferences.longBreak} min
        </button>
      </div>
      {tick < breakUntil && (
        <p role="status">
          Pausa: {displayTime(breakUntil - tick)} · não conta como estudo.{' '}
          <button className="text-button" onClick={() => setBreakUntil(0)}>
            Encerrar pausa
          </button>
        </p>
      )}
      {breakError && <p role="alert">{breakError}</p>}
      {manual && (
        <Dialog
          className="settings-modal"
          labelledBy="manual-session-title"
          busy={busy}
          onClose={close}
        >
          <div className="modal-heading">
            <h2 id="manual-session-title">
              {editing ? 'Corrigir sessão' : 'Registrar sessão manual'}
            </h2>
            <button className="btn secondary" disabled={busy} onClick={close}>
              Fechar
            </button>
          </div>
          {(error || breakError) && <p role="alert">{error || breakError}</p>}
          <form
            className="hybrid-form"
            onSubmit={(event) => {
              event.preventDefault()
              void (async () => {
                const intervals = ranges.map((range) => ({
                  start: new Date(range.start).toISOString(),
                  end: new Date(range.end).toISOString()
                }))
                const result = await run('/workspace/time/manual', {
                  ...references,
                  ...(editing
                    ? { id: editing.id, revision: editing.revision }
                    : { requestId: crypto.randomUUID() }),
                  startedAt: intervals[0].start,
                  endedAt: intervals[intervals.length - 1].end,
                  intervals,
                  note
                })
                if (result) close()
              })().catch((error) => setBreakError(error.message))
            }}
          >
            {selectors}
            <p>
              Informe apenas intervalos efetivamente estudados. O espaço entre eles é uma pausa e
              não será contado.
            </p>
            {ranges.map((range, index) => (
              <fieldset key={index}>
                <legend>Intervalo {index + 1}</legend>
                <label>
                  Início
                  <input
                    aria-label={`Início do intervalo ${index + 1}`}
                    type="datetime-local"
                    step="0.001"
                    required
                    value={range.start}
                    onChange={(event) =>
                      setRanges((previous) =>
                        previous.map((value, i) =>
                          i === index ? { ...value, start: event.target.value } : value
                        )
                      )
                    }
                  />
                </label>
                <label>
                  Fim
                  <input
                    aria-label={`Fim do intervalo ${index + 1}`}
                    type="datetime-local"
                    step="0.001"
                    required
                    value={range.end}
                    onChange={(event) =>
                      setRanges((previous) =>
                        previous.map((value, i) =>
                          i === index ? { ...value, end: event.target.value } : value
                        )
                      )
                    }
                  />
                </label>
                {ranges.length > 1 && (
                  <button
                    type="button"
                    className="text-button"
                    onClick={() => setRanges((previous) => previous.filter((_, i) => i !== index))}
                  >
                    Remover intervalo {index + 1}
                  </button>
                )}
              </fieldset>
            ))}
            <button
              type="button"
              className="btn secondary"
              onClick={() => setRanges((previous) => [...previous, { start: '', end: '' }])}
            >
              Adicionar intervalo
            </button>
            <label>
              Observação
              <textarea
                value={note}
                maxLength={1000}
                onChange={(event) => setNote(event.target.value)}
              />
            </label>
            <button className="btn primary" disabled={busy}>
              Salvar sessão
            </button>
          </form>
        </Dialog>
      )}
    </div>
  )
}
