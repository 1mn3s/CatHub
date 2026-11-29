import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowDown,
  ArrowUp,
  BarChart3,
  BookOpen,
  Calendar,
  History,
  Layers,
  LayoutDashboard,
  LayoutGrid,
  Menu,
  Moon,
  Network,
  RefreshCw,
  Settings2,
  SlidersHorizontal,
  Sun,
  Target,
  Trash2
} from 'lucide-react'
import { AppSidebar, HeaderNav } from '../../components/AppSidebar'
import { SidebarTools } from '../../components/SidebarTools'
import { AsyncFeature } from '../../components/AsyncFeature'
import { Dialog } from '../../components/Dialog'
import { WorkspaceTabs } from '../../components/WorkspaceTabs'
import { api, download } from '../../api'
import type { PageMeta } from '../../types'
import type { Item } from '../curriculum/types'
import { useLearning } from '../learning/LearningContext'
import { Heatmap, minutes } from '../learning/Heatmap'
import { TimerTools } from '../learning/TimerTools'
import {
  calendarDays,
  consistency,
  dailyTotals,
  localDay,
  plusDay,
  splitInterval,
  widgetNames
} from '../../../../server/src/modules/local-workspace/model'
import type {
  Preferences,
  StudySession,
  WidgetId
} from '../../../../server/src/modules/local-workspace/model'
import './hybrid.css'

const Charts = lazy(() => import('../learning/LearningCharts'))
const dashboardSections = [
  { id: 'overview', label: 'Visão geral', widgets: ['summary', 'goals', 'recent'] },
  { id: 'study', label: 'Estudar', widgets: ['timer', 'tasks', 'calendar'] },
  {
    id: 'history',
    label: 'Histórico e gráficos',
    widgets: ['heatmap', 'distribution', 'analytics']
  },
  { id: 'progress', label: 'Prática e progresso', widgets: ['pending', 'reviews', 'progress'] },
  { id: 'all', label: 'Todos os widgets', widgets: Object.keys(widgetNames) }
]
const loadLegacy = () =>
  import('./LegacyDashboard').then((module) => ({ default: module.LegacyDashboard }))
type Academic = {
  counts: {
    topics: number
    mastered: number
    answered: number
    accuracy: number | null
    reviewsPending: number
    reviewsOverdue: number
  }
  subjects: { id: string; title: string }[]
  areas: { id: string; title: string; total: number; mastered: number }[]
  pending: { id: string; title: string; context_id: string | null }[]
  pendingAssessments: { id: string; count: number }[]
  todayPlan: {
    reviews: { id: string; topic_id: string | null; title: string | null; due: string }[]
  }
  accuracy: { date: string; graded: number; percent: number | null }[]
  exerciseProgress: {
    completed: number
    daily: { date: string; count: number }[]
    pending: { id: string; context_id: string | null; title: string }[]
    records: {
      id: string
      context_id: string | null
      title: string
      date: string
      seconds: number
      result: string
    }[]
  }
}
type Props = {
  username: string
  theme: 'dark' | 'light'
  onTheme: () => void
  onSettings?: () => void
  onLegacy: () => void
  onCurriculum: (id?: string) => void
  onChat?: () => void
  onFlashcards?: () => void
  onGraph?: () => void
  onOpenPage: (id: string) => void
  pages: PageMeta[]
}
export function Dashboard({
  username,
  theme,
  onTheme,
  onSettings,
  onLegacy,
  onCurriculum,
  onChat,
  onFlashcards,
  onGraph,
  onOpenPage,
  pages
}: Props) {
  const { data, error, busy, run, reload } = useLearning()
  const [academic, setAcademic] = useState<Academic | null>(null),
    [items, setItems] = useState<Item[]>([]),
    [academicError, setAcademicError] = useState('')
  const [flashcardStats, setFlashcardStats] = useState<{ total: number; due: number; reviewedToday: number } | null>(null)
  const [plannerDeadlines, setPlannerDeadlines] = useState<
    Array<{ id: string; title: string; dueDate: string; overdue: boolean }>
  >([])
  const [sidebar, setSidebar] = useState(false),
    [legacy, setLegacy] = useState(false),
    [customize, setCustomize] = useState(false)
  const [preferences, setPreferences] = useState<Preferences | null>(null),
    [editing, setEditing] = useState<StudySession | null>(null)
  const [year, setYear] = useState(Number(localDay(Date.now(), 'America/Sao_Paulo').slice(0, 4)))
  const [period, setPeriod] = useState<'year' | 'quarter' | 'month'>('year'),
    [month, setMonth] = useState(Number(localDay(Date.now(), 'America/Sao_Paulo').slice(5, 7)))
  const [selectedDay, setSelectedDay] = useState(localDay(Date.now(), 'America/Sao_Paulo')),
    [subject, setSubject] = useState('')
  const [taskTitle, setTaskTitle] = useState(''),
    [taskSubject, setTaskSubject] = useState(''),
    [taskDocument, setTaskDocument] = useState('')
  const [dragging, setDragging] = useState<WidgetId | null>(null)
  const [historyEnd, setHistoryEnd] = useState<string | null>(null)
  const [section, setSection] = useState(() => {
    try {
      const saved = localStorage.getItem('cathub.dashboard.section.v1')
      return dashboardSections.some((view) => view.id === saved) ? saved! : 'overview'
    } catch {
      return 'overview'
    }
  })
  const changeSection = (value: string) => {
    setSection(value)
    try {
      localStorage.setItem('cathub.dashboard.section.v1', value)
    } catch {
      /* Optional view preference. */
    }
    document.querySelector('.hybrid-main')?.scrollTo({ top: 0 })
  }
  const activeSection = dashboardSections.find((view) => view.id === section)!
  const visibleWidgets =
    data?.layout.widgets.filter(
      (widget) => widget.visible && (customize || activeSection.widgets.includes(widget.id))
    ) || []
  const singleColumn =
    visibleWidgets.filter(
      (widget) => !['summary', 'heatmap', 'analytics', 'calendar', 'progress'].includes(widget.id)
    ).length <= 1
  const showHistory = () => {
    changeSection('history')
    requestAnimationFrame(() =>
      document.querySelector('[data-widget="heatmap"]')?.scrollIntoView({ block: 'start' })
    )
  }
  const academicRequest = useRef(0)
  const reloadAcademic = useCallback(async () => {
    if (!data?.preferences.timezone) return
    const request = ++academicRequest.current
    try {
      const [result, curriculum, fc, planner] = await Promise.all([
        api<Academic>(`/dashboard/stats?timezone=${encodeURIComponent(data.preferences.timezone)}`),
        api<{ items: Item[] }>('/curriculum/items'),
        api<{ total: number; due: number; reviewedToday: number }>('/flashcards/stats').catch(() => null),
        api<{ cards: Record<string, { status: string; dueDate?: string | null }> }>(
          '/workspace/planner'
        ).catch(() => null)
      ])
      if (request !== academicRequest.current) return
      setAcademic(result)
      setItems(curriculum.items)
      setFlashcardStats(fc)
      if (planner?.cards) {
        const titleById = new Map(curriculum.items.map((i) => [i.id, i.title]))
        const todayStr = localDay(Date.now(), data.preferences.timezone)
        const weekAhead = plusDay(todayStr, 7)
        const upcoming = Object.entries(planner.cards)
          .filter(
            ([id, card]) =>
              card.dueDate &&
              card.status !== 'completed' &&
              card.dueDate <= weekAhead &&
              titleById.has(id)
          )
          .map(([id, card]) => ({
            id,
            title: titleById.get(id)!,
            dueDate: card.dueDate!,
            overdue: card.dueDate! < todayStr
          }))
          .sort((a, b) => a.dueDate.localeCompare(b.dueDate))
          .slice(0, 4)
        setPlannerDeadlines(upcoming)
      }
      setAcademicError('')
    } catch (error) {
      setAcademicError(error instanceof Error ? error.message : 'Falha ao consultar progresso')
    }
  }, [data?.preferences.timezone])
  useEffect(() => {
    void reloadAcademic()
  }, [reloadAcademic])
  useEffect(() => {
    if (data) {
      const today = localDay(data.now, data.preferences.timezone)
      setSelectedDay(today)
      setYear(Number(today.slice(0, 4)))
      setMonth(Number(today.slice(5, 7)))
    }
  }, [data?.preferences.timezone])
  const sessions = useMemo(() => {
    if (!data) return []
    const active = data.runtime
    if (!active || data.sessions.some((session) => session.id === active.id)) return data.sessions
    const current: StudySession = {
      ...active,
      intervals: [
        ...active.intervals,
        ...(active.openSince ? [{ start: active.openSince, end: data.now }] : [])
      ]
    }
    return [...data.sessions, current]
  }, [data?.sessions, data?.runtime, data?.now])
  const timezone = data?.preferences.timezone || 'America/Sao_Paulo',
    today = localDay(data?.now || Date.now(), timezone)
  const filtered = useMemo(
    () =>
      sessions.filter(
        (session) =>
          !subject || (subject === '__none' ? !session.subjectId : session.subjectId === subject)
      ),
    [sessions, subject]
  )
  const totals = useMemo(() => dailyTotals(filtered, timezone), [filtered, timezone])
  const allTotals = useMemo(() => dailyTotals(sessions, timezone), [sessions, timezone])
  const exerciseRecords = useMemo(() => {
    const nodes = new Map(items.map((item) => [item.id, item]))
    return (academic?.exerciseProgress.records || []).filter((entry) => {
      if (!subject) return true
      let node = entry.context_id ? nodes.get(entry.context_id) : undefined
      const visited = new Set<string>()
      while (node && !visited.has(node.id) && node.kind !== 'subject') {
        visited.add(node.id)
        node = node.parentId ? nodes.get(node.parentId) : undefined
      }
      const id = node?.kind === 'subject' ? node.id : null
      return subject === '__none' ? !id : id === subject
    })
  }, [academic?.exerciseProgress.records, items, subject])
  const exerciseDays = useMemo(() => {
    const counts = new Map<string, number>()
    for (const entry of exerciseRecords) counts.set(entry.date, (counts.get(entry.date) || 0) + 1)
    return [...counts].map(([date, graded]) => ({ date, graded, percent: null }))
  }, [exerciseRecords])
  const days = useMemo(() => calendarDays(year), [year])
  const selectedSessions = useMemo(() => {
    const end = historyEnd || selectedDay
    return filtered.filter((session) =>
      Object.keys(dailyTotals([session], timezone)).some((day) => day >= selectedDay && day <= end)
    )
  }, [filtered, timezone, selectedDay, historyEnd])
  const selectDay = useCallback((day: string) => {
    if (
      !/^\d{4}-\d{2}-\d{2}$/.test(day) ||
      Number(day.slice(0, 4)) < 1970 ||
      Number(day.slice(0, 4)) > 2200
    )
      return
    setSelectedDay(day)
    setHistoryEnd(null)
    setYear(Number(day.slice(0, 4)))
    setMonth(Number(day.slice(5, 7)))
  }, [])
  const { streak, total, weekTime } = useMemo(() => {
    const streak = consistency(allTotals, today)
    let total = 0
    for (const value of Object.values(allTotals)) total += value
    const monday = plusDay(today, -((new Date(today + 'T12:00Z').getUTCDay() + 6) % 7))
    let weekTime = 0
    for (let i = 0; i < 7; i++) weekTime += allTotals[plusDay(monday, i)] || 0
    return { streak, total, weekTime }
  }, [allTotals, today])
  const activeSubjects = useMemo(() => {
    const byId = new Map(items.map((item) => [item.id, item]))
    const set = new Set<string>()
    for (const item of items) {
      if (item.status !== 'studying') continue
      let node: Item | undefined = item
      const visited = new Set<string>()
      while (node && !visited.has(node.id)) {
        visited.add(node.id)
        if (node.kind === 'subject') {
          set.add(node.id)
          break
        }
        node = node.parentId ? byId.get(node.parentId) : undefined
      }
    }
    if (data?.runtime?.subjectId) set.add(data.runtime.subjectId)
    return set
  }, [items, data?.runtime?.subjectId])
  const taskCountByDate = useMemo(() => {
    const map = new Map<string, number>()
    for (const task of data?.tasks || []) map.set(task.date, (map.get(task.date) || 0) + 1)
    return map
  }, [data?.tasks])
  const updateWidget = (id: WidgetId, patch: object) =>
    data &&
    void run(
      '/workspace/learning/layout',
      {
        ...data.layout,
        widgets: data.layout.widgets.map((widget) =>
          widget.id === id ? { ...widget, ...patch } : widget
        )
      },
      'PUT'
    )
  const reorder = (id: WidgetId, target: number) => {
    if (!data) return
    const widgets = [...data.layout.widgets],
      from = widgets.findIndex((widget) => widget.id === id)
    if (target < 0 || target >= widgets.length) return
    const [widget] = widgets.splice(from, 1)
    widgets.splice(target, 0, widget)
    void run('/workspace/learning/layout', { ...data.layout, widgets }, 'PUT')
  }
  const subjects = academic?.subjects || []
  const recent = useMemo(
    () => [...pages].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).slice(0, 6),
    [pages]
  )
  const history = (
    <div className="day-history">
      <h3>
        Histórico de{' '}
        {new Date(selectedDay + 'T12:00Z').toLocaleDateString('pt-BR', { timeZone: 'UTC' })}
        {historyEnd &&
          ` a ${new Date(historyEnd + 'T12:00Z').toLocaleDateString('pt-BR', { timeZone: 'UTC' })}`}
      </h3>
      {!selectedSessions.length && (
        <p className="hybrid-muted">Nenhuma sessão registrada neste dia com o filtro atual.</p>
      )}
      {selectedSessions.map((session) => {
        const effective = session.intervals
          .flatMap((interval) => splitInterval(interval, timezone))
          .filter((row) => row.date >= selectedDay && row.date <= (historyEnd || selectedDay))
          .reduce((sum, row) => sum + row.milliseconds, 0)
        return (
          <article className="session-history-row" key={session.id}>
            <div>
              <strong>{session.subjectTitle}</strong>
              <span>
                {session.documentTitle || 'Sem documento'} · {minutes(effective)} min efetivos ·{' '}
                {session.source === 'manual'
                  ? 'registro manual'
                  : session.source === 'editor'
                    ? 'edição ativa'
                    : session.source}
              </span>
              <small>
                {new Date(session.startedAt).toLocaleTimeString('pt-BR', { timeZone: timezone })} —{' '}
                {session.endedAt
                  ? new Date(session.endedAt).toLocaleTimeString('pt-BR', { timeZone: timezone })
                  : 'em andamento'}{' '}
                · {session.intervals.length} intervalos
              </small>
              {session.status === 'interrupted' && (
                <small>Sessão interrompida recuperada pelo último checkpoint</small>
              )}
              {session.note && <p>{session.note}</p>}
            </div>
            {session.endedAt && (
              <button
                className="text-button"
                onClick={() => {
                  setEditing(session)
                  changeSection('study')
                }}
              >
                Corrigir sessão
              </button>
            )}
            {session.documentId && pages.some((page) => page.id === session.documentId) && (
              <button className="text-button" onClick={() => onOpenPage(session.documentId!)}>
                Abrir documento
              </button>
            )}
          </article>
        )
      })}
      {exerciseRecords
        .filter((entry) => entry.date >= selectedDay && entry.date <= (historyEnd || selectedDay))
        .map((entry) => (
          <article key={entry.id} className="session-history-row">
            <div>
              <strong>{entry.title}</strong>
              <span>
                Exercício · {entry.seconds} segundos registrados · {entry.result}
              </span>
            </div>
            <button
              className="text-button"
              onClick={() => onCurriculum(entry.context_id || undefined)}
            >
              Abrir exercícios da disciplina
            </button>
          </article>
        ))}
    </div>
  )
  const widgetBody = (id: WidgetId) => {
    if (!data) return <p role="status">Lendo registros locais…</p>
    if (id === 'summary')
      return (
        <>
          <div className="hybrid-summary">
            <div>
              <strong>
                {(total / 3600000).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} h
              </strong>
              <span>Tempo total de estudo</span>
            </div>
            <div>
              <strong>{streak.current}</strong>
              <span>Dias na sequência atual</span>
            </div>
            <div>
              <strong>{activeSubjects.size}</strong>
              <span>Disciplinas ativas</span>
            </div>
          </div>
          {(flashcardStats || plannerDeadlines.length > 0) && (
            <div className="dashboard-pulse-row" aria-label="Atalhos de revisão e prazos">
              {flashcardStats && onFlashcards && (
                <button
                  type="button"
                  className="dashboard-pulse-pill"
                  onClick={onFlashcards}
                >
                  <Layers size={13} />
                  {flashcardStats.due > 0
                    ? `${flashcardStats.due} flashcard(s) para revisar`
                    : `Flashcards em dia (${flashcardStats.reviewedToday} hoje)`}
                </button>
              )}
              {plannerDeadlines.map((dl) => (
                <button
                  key={dl.id}
                  type="button"
                  className={`dashboard-pulse-pill ${dl.overdue ? 'is-overdue' : ''}`}
                  onClick={() => onCurriculum(dl.id)}
                >
                  <Calendar size={13} />
                  {dl.title} · {dl.dueDate.slice(8, 10)}/{dl.dueDate.slice(5, 7)}
                </button>
              ))}
            </div>
          )}
          <button className="text-button" onClick={() => setLegacy(true)}>
            Consultar registros anteriores
          </button>
        </>
      )
    if (id === 'timer')
      return (
        <TimerTools
          subjects={subjects}
          pages={pages}
          editing={editing}
          onEditEnd={() => {
            setEditing(null)
            if (editing) changeSection('history')
          }}
        />
      )
    if (id === 'goals')
      return (
        <>
          <label className="goal-progress">
            Hoje · {minutes(allTotals[today] || 0)} / {data.goals.dailyMinutes} min
            <progress
              max={Math.max(1, data.goals.dailyMinutes)}
              value={(allTotals[today] || 0) / 60000}
            />
          </label>
          <label className="goal-progress">
            Semana · {minutes(weekTime)} / {data.goals.weeklyMinutes} min
            <progress max={Math.max(1, data.goals.weeklyMinutes)} value={weekTime / 60000} />
          </label>
          <details className="hybrid-goal-edit">
            <summary>{data.goals.revision ? 'Editar metas' : 'Definir metas'}</summary>
            <form
              key={data.goals.revision}
              className="hybrid-form"
              onSubmit={(event) => {
                event.preventDefault()
                const values = new FormData(event.currentTarget)
                void run(
                  '/workspace/learning/goals',
                  {
                    revision: data.goals.revision,
                    dailyMinutes: Number(values.get('daily')),
                    weeklyMinutes: Number(values.get('weekly'))
                  },
                  'PUT'
                )
              }}
            >
              <label>
                Meta diária (min)
                <input
                  type="number"
                  name="daily"
                  min={0}
                  max={1440}
                  defaultValue={data.goals.dailyMinutes}
                  required
                />
              </label>
              <label>
                Meta semanal (min)
                <input
                  type="number"
                  name="weekly"
                  min={0}
                  max={10080}
                  defaultValue={data.goals.weeklyMinutes}
                  required
                />
              </label>
              <button className="btn secondary" disabled={busy}>
                Salvar metas
              </button>
            </form>
          </details>
        </>
      )
    if (id === 'heatmap')
      return (
        <>
          <div className="hybrid-filters">
            <label>
              Ano
              <select
                aria-label="Ano"
                value={year}
                onChange={(event) => setYear(Number(event.target.value))}
              >
                {Array.from(
                  { length: Number(today.slice(0, 4)) - 1968 },
                  (_, i) => Number(today.slice(0, 4)) + 1 - i
                ).map((value) => (
                  <option key={value}>{value}</option>
                ))}
              </select>
            </label>
            <label>
              Período
              <select
                aria-label="Período"
                value={period}
                onChange={(event) => setPeriod(event.target.value as typeof period)}
              >
                <option value="year">Anual</option>
                <option value="quarter">Trimestral</option>
                <option value="month">Mensal</option>
              </select>
            </label>
            {period !== 'year' && (
              <label>
                Mês de referência
                <select
                  aria-label="Mês de referência"
                  value={month}
                  onChange={(event) => setMonth(Number(event.target.value))}
                >
                  {Array.from({ length: 12 }, (_, i) => (
                    <option key={i} value={i + 1}>
                      {new Date(2026, i, 1).toLocaleString('pt-BR', { month: 'long' })}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <label>
              Filtrar por disciplina
              <select
                aria-label="Filtrar por disciplina"
                value={subject}
                onChange={(event) => setSubject(event.target.value)}
              >
                <option value="">Todas as disciplinas</option>
                <option value="__none">Sem disciplina</option>
                {subjects.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.title}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <Heatmap
            year={year}
            period={period}
            month={month}
            totals={totals}
            thresholds={data.preferences.thresholds}
            selected={selectedDay}
            today={today}
            onSelect={selectDay}
          />
          {history}
        </>
      )
    if (id === 'tasks')
      return (
        <>
          <label>
            Data do planejamento
            <input
              type="date"
              value={selectedDay}
              onChange={(event) => selectDay(event.target.value)}
            />
          </label>
          <form
            className="hybrid-form"
            onSubmit={(event) => {
              event.preventDefault()
              void (async () => {
                if (
                  await run('/workspace/learning/tasks', {
                    date: selectedDay,
                    title: taskTitle,
                    subjectId: taskSubject || null,
                    documentId: taskDocument || null
                  })
                )
                  setTaskTitle('')
              })()
            }}
          >
            <label>
              Próxima tarefa
              <input
                value={taskTitle}
                onChange={(event) => setTaskTitle(event.target.value)}
                maxLength={300}
                required
              />
            </label>
            <label>
              Disciplina da tarefa
              <select value={taskSubject} onChange={(event) => setTaskSubject(event.target.value)}>
                <option value="">Sem disciplina</option>
                {subjects.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.title}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Documento da tarefa
              <select
                value={taskDocument}
                onChange={(event) => setTaskDocument(event.target.value)}
              >
                <option value="">Sem documento</option>
                {pages.map((page) => (
                  <option key={page.id} value={page.id}>
                    {page.title}
                  </option>
                ))}
              </select>
            </label>
            <button className="btn secondary" disabled={busy}>
              Adicionar tarefa
            </button>
          </form>
          <div className="daily-tasks">
            {data.tasks
              .filter((task) => task.date === selectedDay)
              .map((task) => (
                <label key={task.id}>
                  <input
                    type="checkbox"
                    checked={task.completed}
                    disabled={busy}
                    onChange={(event) =>
                      void run('/workspace/learning/tasks', {
                        ...task,
                        completed: event.target.checked
                      })
                    }
                  />
                  <span>{task.title}</span>
                  {task.documentId && (
                    <button
                      type="button"
                      className="text-button"
                      onClick={() => onOpenPage(task.documentId!)}
                    >
                      Abrir
                    </button>
                  )}
                  <button
                    type="button"
                    className="icon-btn"
                    title={`Excluir tarefa ${task.title}`}
                    aria-label={`Excluir tarefa ${task.title}`}
                    disabled={busy}
                    onClick={() =>
                      void api(
                        `/workspace/learning/tasks/${encodeURIComponent(task.date)}/${encodeURIComponent(task.id)}`,
                        { method: 'DELETE' }
                      )
                        .then(() => reload())
                        .catch((err) =>
                          setAcademicError(
                            err instanceof Error ? err.message : 'Falha ao excluir tarefa'
                          )
                        )
                    }
                  >
                    <Trash2 size={14} />
                  </button>
                </label>
              ))}
            {!data.tasks.some((task) => task.date === selectedDay) && (
              <p className="hybrid-muted">Seu dia ainda não tem tarefas planejadas.</p>
            )}
          </div>
        </>
      )
    if (id === 'calendar')
      return (
        <>
          <label>
            Mês do calendário
            <input
              type="month"
              min="1970-01"
              max="2200-12"
              value={`${year}-${String(month).padStart(2, '0')}`}
              onChange={(event) => {
                if (
                  event.target.value &&
                  Number(event.target.value.slice(0, 4)) >= 1970 &&
                  Number(event.target.value.slice(0, 4)) <= 2200
                ) {
                  setYear(Number(event.target.value.slice(0, 4)))
                  setMonth(Number(event.target.value.slice(5, 7)))
                }
              }}
            />
          </label>
          <div className="activity-calendar">
            {['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'].map((label) => (
              <span className="calendar-weekday" key={label} aria-hidden="true">
                {label}
              </span>
            ))}
            {Array.from(
              {
                length: new Date(`${year}-${String(month).padStart(2, '0')}-01T12:00Z`).getUTCDay()
              },
              (_, i) => (
                <span key={`empty-${i}`} aria-hidden="true" />
              )
            )}
            {days
              .filter((day) => Number(day.slice(5, 7)) === month)
              .map((day) => (
                <button
                  key={day}
                  aria-label={`Atividades de ${day}`}
                  aria-pressed={day === selectedDay}
                  onClick={() => selectDay(day)}
                >
                  <strong>{Number(day.slice(-2))}</strong>
                  <small>{minutes(totals[day] || 0)} min</small>
                  <small>{taskCountByDate.get(day) || 0} tarefas</small>
                </button>
              ))}
          </div>
          {history}
        </>
      )
    if (id === 'distribution') {
      const map = new Map<string, { title: string; value: number }>()
      for (const session of sessions) {
        const key = session.subjectId || '__none',
          previous = map.get(key) || { title: session.subjectTitle, value: 0 }
        previous.value += session.durationMs
        map.set(key, previous)
      }
      const rows = [...map].sort((a, b) => b[1].value - a[1].value),
        max = Math.max(1, ...rows.map(([, row]) => row.value))
      return rows.length ? (
        <div className="interactive-bars">
          {rows.map(([id, row]) => (
            <button
              className="interactive-bar"
              key={id}
              onClick={() => {
                setSubject(id)
                showHistory()
              }}
            >
              <span>{row.title}</span>
              <i>
                <b style={{ width: (row.value / max) * 100 + '%' }} />
              </i>
              <strong>{minutes(row.value)} min</strong>
            </button>
          ))}
        </div>
      ) : (
        <p className="hybrid-muted">Nenhuma sessão por disciplina.</p>
      )
    }
    if (id === 'analytics')
      return (
        <Suspense fallback={<p role="status">Carregando gráficos…</p>}>
          <Charts
            sessions={filtered}
            timezone={timezone}
            today={today}
            dailyGoal={data.goals.revision ? data.goals.dailyMinutes : 0}
            observations={exerciseDays}
            totals={totals}
            onDay={(day, end) => {
              selectDay(day)
              setHistoryEnd(end || null)
              showHistory()
            }}
            onSubject={(id) => {
              setSubject(id || '__none')
              showHistory()
            }}
          />
        </Suspense>
      )
    if (id === 'pending')
      return (
        <>
          <p>
            {academic?.exerciseProgress.completed || 0} questões concluídas com resposta avaliada.
          </p>
          {academic?.exerciseProgress.pending.map((entry) => (
            <button
              key={entry.id}
              className="hybrid-link"
              onClick={() => onCurriculum(entry.context_id || undefined)}
            >
              {entry.title}
              <small>Ainda não respondida</small>
            </button>
          ))}
          {academic?.pending.length ? (
            academic.pending.map((item) => (
              <button
                className="hybrid-link"
                key={item.id}
                onClick={() => onCurriculum(item.context_id || undefined)}
              >
                {item.title}
              </button>
            ))
          ) : (
            <p className="hybrid-muted">Nenhum exercício aguardando correção.</p>
          )}
          {academic?.pendingAssessments.map((item) => (
            <button className="hybrid-link" key={item.id} onClick={() => onCurriculum()}>
              {item.count} respostas de avaliação aguardando correção
            </button>
          ))}
          <button className="text-button" onClick={() => onCurriculum()}>
            Abrir exercícios e avaliações
          </button>
        </>
      )
    if (id === 'reviews')
      return (
        <>
          {academic?.todayPlan.reviews.length ? (
            academic.todayPlan.reviews.map((review) => (
              <button
                className="hybrid-link"
                key={review.id}
                onClick={() => onCurriculum(review.topic_id || undefined)}
              >
                {review.title || 'Tópico removido'}
                <small>{review.due}</small>
              </button>
            ))
          ) : (
            <p className="hybrid-muted">Nenhuma revisão prevista até hoje.</p>
          )}
          <button className="text-button" onClick={() => onCurriculum()}>
            Abrir revisão espaçada
          </button>
        </>
      )
    if (id === 'recent')
      return recent.length ? (
        <div>
          {recent.map((page) => (
            <button className="hybrid-link" key={page.id} onClick={() => onOpenPage(page.id)}>
              {page.title}
              <small>{new Date(page.updatedAt).toLocaleDateString('pt-BR')}</small>
            </button>
          ))}
        </div>
      ) : (
        <p className="hybrid-muted">Nenhum documento recente.</p>
      )
    return (
      <>
        <p>
          <strong>{academic?.counts.mastered || 0}</strong> / {academic?.counts.topics || 0} tópicos
          dominados · {academic?.counts.answered || 0} respostas registradas
        </p>
        {academic?.areas.map((area) => (
          <button className="academic-progress" key={area.id} onClick={() => onCurriculum(area.id)}>
            <span>{area.title}</span>
            <progress value={area.mastered} max={Math.max(1, area.total)} />
            <small>
              {area.mastered}/{area.total}
            </small>
          </button>
        ))}
      </>
    )
  }
  if (legacy)
    return (
      <AsyncFeature
        loader={loadLegacy}
        label="Registros anteriores"
        onExit={() => setLegacy(false)}
      >
        {(Legacy) => (
          <Legacy
            username={username}
            theme={theme}
            onTheme={onTheme}
            onLegacy={onLegacy}
            onCurriculum={onCurriculum}
            onChat={onChat}
            onReturn={() => setLegacy(false)}
          />
        )}
      </AsyncFeature>
    )
  return (
    <div className="app-shell hybrid-shell">
      <AppSidebar
        active="dashboard"
        open={sidebar}
        onOpen={() => setSidebar(true)}
        onClose={() => setSidebar(false)}
        onLibrary={onLegacy}
        onCurriculum={() => onCurriculum()}
        onDashboard={() => setSidebar(false)}
        onChat={onChat}
        onFlashcards={onFlashcards}
        onGraph={onGraph}
        footer={
          <div className="sidebar-quick-links" aria-label="Atalhos do painel">
            {onFlashcards && (
              <button
                type="button"
                className="sidebar-quick-btn"
                title="Revisão ativa com Flashcards (SM-2)"
                aria-label="Flashcards"
                onClick={() => {
                  setSidebar(false)
                  onFlashcards()
                }}
              >
                <Layers size={14} />{' '}
                <span>
                  Flashcards{flashcardStats && flashcardStats.due > 0 ? ` (${flashcardStats.due})` : ''}
                </span>
              </button>
            )}
            {onGraph && (
              <button
                type="button"
                className="sidebar-quick-btn"
                title="Grafo de conhecimento"
                aria-label="Grafo de conhecimento"
                onClick={() => {
                  setSidebar(false)
                  onGraph()
                }}
              >
                <Network size={14} /> <span>Grafo</span>
              </button>
            )}
            <button
              type="button"
              className="sidebar-quick-btn"
              title="Ver registros anteriores do painel"
              aria-label="Registros anteriores"
              onClick={() => {
                setSidebar(false)
                setLegacy(true)
              }}
            >
              <History size={14} /> <span>Histórico</span>
            </button>
          </div>
        }
      >
        <div className="sidebar-section-title">
          <span>PAINEL DE ESTUDOS</span>
        </div>
        <div className="tree-list hybrid-sidebar-list">
          {dashboardSections.map((view) => {
            const SectionIcon =
              view.id === 'study'
                ? BookOpen
                : view.id === 'history'
                  ? BarChart3
                  : view.id === 'practice'
                    ? Target
                    : view.id === 'all'
                      ? LayoutGrid
                      : LayoutDashboard
            return (
              <div key={view.id} className={`tree-item ${section === view.id ? 'selected' : ''}`}>
                <button
                  type="button"
                  className="tree-select"
                  onClick={() => {
                    changeSection(view.id)
                    setSidebar(false)
                  }}
                >
                  <SectionIcon size={15} />
                  <span>{view.label}</span>
                </button>
              </div>
            )
          })}
        </div>
      </AppSidebar>
      <div className="hybrid-workspace">
        <header className="topbar hybrid-header">
          <div className="topbar-left">
            <button
              className="icon-btn mobile-only"
              aria-label="Abrir menu"
              onClick={() => setSidebar(true)}
            >
              <Menu size={22} />
            </button>
            <HeaderNav
              active="dashboard"
              onLibrary={onLegacy}
              onCurriculum={() => onCurriculum()}
              onDashboard={() => setSidebar(false)}
              onChat={onChat}
              onFlashcards={onFlashcards}
              onGraph={onGraph}
            />
            <div className="hybrid-header-title">
              <h1>Painel de aprendizagem</h1>
              <p>{new Date(today + 'T12:00Z').toLocaleDateString('pt-BR', { timeZone: 'UTC' })}</p>
            </div>
          </div>
          <div className="hybrid-actions">
            <button
              className={`icon-btn header-icon-btn ${customize ? 'active-action' : ''}`}
              title="Personalizar widgets"
              aria-label="Personalizar widgets"
              onClick={() => {
                if (!customize) changeSection('all')
                setCustomize((value) => !value)
              }}
              aria-pressed={customize}
            >
              <SlidersHorizontal size={21} />
            </button>
            <button
              className="icon-btn header-icon-btn"
              title="Atualizar dashboard"
              aria-label="Atualizar dashboard"
              disabled={busy}
              onClick={() => {
                void reload().catch(() => {})
                void reloadAcademic()
              }}
            >
              <RefreshCw size={21} />
            </button>
            <SidebarTools />
            <button
              className="icon-btn header-icon-btn"
              title="Trocar tema"
              aria-label="Trocar tema"
              onClick={onTheme}
            >
              {theme === 'dark' ? <Sun size={21} /> : <Moon size={21} />}
            </button>
            <button
              className="icon-btn header-icon-btn"
              title="Configurações"
              aria-label="Configurações"
              onClick={() => (onSettings ? onSettings() : data && setPreferences({ ...data.preferences }))}
            >
              <Settings2 size={21} />
            </button>
          </div>
        </header>
        <WorkspaceTabs
          id="learning-section"
          label="Seções do painel"
          tabs={dashboardSections}
          value={section}
          onChange={(value) => {
            setCustomize(false)
            changeSection(value)
          }}
        />
        <main id="main-content" tabIndex={-1} className="hybrid-main">
          {(error || academicError) && (
            <p role="alert" className="error-banner">
              {error || academicError}
            </p>
          )}
          {data?.recovered && (
            <p role="status">
              Uma sessão interrompida foi recuperada com o tempo confirmado antes da interrupção.
            </p>
          )}
          {!data && <p role="status">Lendo seus registros locais…</p>}
          {customize && data && (
            <div className="widget-visibility">
              <h2>Widgets visíveis</h2>
              {data.layout.widgets.map((widget) => (
                <label key={widget.id}>
                  <input
                    type="checkbox"
                    checked={widget.visible}
                    disabled={busy}
                    onChange={(event) => updateWidget(widget.id, { visible: event.target.checked })}
                  />
                  {widgetNames[widget.id]}
                </label>
              ))}
              <button
                className="text-button"
                onClick={() =>
                  void download('/workspace/backup', 'cathub-acompanhamento.json').catch((error) =>
                    setAcademicError(error.message)
                  )
                }
              >
                Exportar acompanhamento e configurações
              </button>
            </div>
          )}
          {!visibleWidgets.length && data && <p className="hybrid-muted">Nenhum widget visível.</p>}
          <div
            className={`hybrid-grid ${section !== 'all' && !customize ? `section-layout ${singleColumn ? 'section-single-column' : ''}` : ''}`}
            role="tabpanel"
            id={`learning-section-${section}-panel`}
            aria-labelledby={`learning-section-${section}-tab`}
          >
            {data?.layout.widgets.map(
              (widget, index) =>
                widget.visible &&
                (customize || activeSection.widgets.includes(widget.id)) && (
                  <section
                    key={widget.id}
                    data-widget={widget.id}
                    className={`hybrid-widget width-${widget.width} height-${widget.height}`}
                    draggable={customize && !busy}
                    onDragStart={() => setDragging(widget.id)}
                    onDragOver={(event) => customize && event.preventDefault()}
                    onDrop={(event) => {
                      event.preventDefault()
                      if (dragging) reorder(dragging, index)
                      setDragging(null)
                    }}
                  >
                    <header className="widget-heading">
                      <h2>{widgetNames[widget.id]}</h2>
                      {customize && (
                        <div className="widget-controls">
                          <button
                            className="icon-btn"
                            aria-label={`Mover ${widgetNames[widget.id]} para cima`}
                            disabled={busy || index === 0}
                            onClick={() => reorder(widget.id, index - 1)}
                          >
                            <ArrowUp size={14} />
                          </button>
                          <button
                            className="icon-btn"
                            aria-label={`Mover ${widgetNames[widget.id]} para baixo`}
                            disabled={busy || index === data.layout.widgets.length - 1}
                            onClick={() => reorder(widget.id, index + 1)}
                          >
                            <ArrowDown size={14} />
                          </button>
                          <select
                            aria-label={`Largura de ${widgetNames[widget.id]}`}
                            disabled={busy}
                            value={widget.width}
                            onChange={(event) =>
                              updateWidget(widget.id, { width: event.target.value })
                            }
                          >
                            <option value="small">Compacto</option>
                            <option value="wide">Amplo</option>
                            <option value="full">Linha inteira</option>
                          </select>
                          <select
                            aria-label={`Altura de ${widgetNames[widget.id]}`}
                            disabled={busy}
                            value={widget.height}
                            onChange={(event) =>
                              updateWidget(widget.id, { height: event.target.value })
                            }
                          >
                            <option value="auto">Automática</option>
                            <option value="tall">Expandida</option>
                          </select>
                        </div>
                      )}
                    </header>
                    <div className="widget-body">{widgetBody(widget.id)}</div>
                  </section>
                )
            )}
          </div>
          {editing &&
            data &&
            (!data.layout.widgets.find((widget) => widget.id === 'timer')?.visible ||
              (!customize && !activeSection.widgets.includes('timer'))) && (
              <TimerTools
                subjects={subjects}
                pages={pages}
                editing={editing}
                onEditEnd={() => {
                  setEditing(null)
                  if (editing) changeSection('history')
                }}
              />
            )}
          <footer className="hybrid-footer">
            <button className="text-button" onClick={() => setLegacy(true)}>
              Registros anteriores, metas mensais, projetos e certificações
            </button>
            <span>Seus registros permanecem neste dispositivo.</span>
          </footer>
        </main>
        {preferences && (
          <Dialog
            labelledBy="learning-preferences-title"
            className="settings-modal"
            busy={busy}
            onClose={() => setPreferences(null)}
          >
            <div className="modal-heading">
              <h2 id="learning-preferences-title">Preferências de aprendizagem</h2>
              <button
                className="btn secondary"
                disabled={busy}
                onClick={() => setPreferences(null)}
              >
                Fechar
              </button>
            </div>
            <form
              className="hybrid-form"
              onSubmit={(event) => {
                event.preventDefault()
                void (async () => {
                  if (await run('/workspace/learning/preferences', preferences, 'PUT'))
                    setPreferences(null)
                })()
              }}
            >
              <label>
                Fuso horário
                <input
                  required
                  value={preferences.timezone}
                  onChange={(event) =>
                    setPreferences((value) => value && { ...value, timezone: event.target.value })
                  }
                />
              </label>
              <label>
                Inatividade antes de pausar (min)
                <input
                  type="number"
                  min={1}
                  max={120}
                  value={preferences.idleMinutes}
                  onChange={(event) =>
                    setPreferences(
                      (value) => value && { ...value, idleMinutes: Number(event.target.value) }
                    )
                  }
                />
              </label>
              <label>
                <input
                  type="checkbox"
                  checked={preferences.trackEditing}
                  onChange={(event) =>
                    setPreferences(
                      (value) => value && { ...value, trackEditing: event.target.checked }
                    )
                  }
                />
                Registrar edição ativa (opcional; começa somente ao editar)
              </label>
              <fieldset>
                <legend>Faixas do mapa de calor (minutos)</legend>
                {preferences.thresholds.map((value, index) => (
                  <label key={index}>
                    Início do nível {index + 2}
                    <input
                      type="number"
                      min={1}
                      max={1440}
                      value={value}
                      onChange={(event) =>
                        setPreferences(
                          (previous) =>
                            previous && {
                              ...previous,
                              thresholds: previous.thresholds.map((value, i) =>
                                i === index ? Number(event.target.value) : value
                              ) as Preferences['thresholds']
                            }
                        )
                      }
                    />
                  </label>
                ))}
              </fieldset>
              {(
                [
                  ['focusMinutes', 'Foco padrão', 240],
                  ['shortBreak', 'Pausa curta', 60],
                  ['longBreak', 'Pausa longa', 120]
                ] as const
              ).map(([key, label, max]) => (
                <label key={key}>
                  {label} (min)
                  <input
                    type="number"
                    min={1}
                    max={max}
                    value={preferences[key]}
                    onChange={(event) =>
                      setPreferences(
                        (value) => value && { ...value, [key]: Number(event.target.value) }
                      )
                    }
                  />
                </label>
              ))}
              <label>
                <input
                  type="checkbox"
                  checked={preferences.notifications}
                  onChange={(event) => {
                    const enabled = event.target.checked
                    if (!enabled)
                      setPreferences((value) => value && { ...value, notifications: false })
                    else if (typeof Notification !== 'undefined')
                      void Notification.requestPermission().then((permission) =>
                        setPreferences(
                          (value) => value && { ...value, notifications: permission === 'granted' }
                        )
                      )
                  }}
                />
                Notificações locais opcionais
              </label>
              {error && <p role="alert">{error}</p>}
              <button className="btn primary" disabled={busy}>
                Salvar preferências
              </button>
            </form>
          </Dialog>
        )}
      </div>
    </div>
  )
}
