// Pure domain types/calendar functions; also consumed by the React client.
export type Interval = { start: string; end: string }
export type StudySession = {
  version: 1
  id: string
  revision: number
  subjectId: string | null
  subjectTitle: string
  documentId: string | null
  documentTitle: string
  startedAt: string
  endedAt: string | null
  intervals: Interval[]
  durationMs: number
  source: 'manual' | 'timer' | 'pomodoro' | 'editor'
  status: 'running' | 'paused' | 'completed' | 'interrupted'
  note: string
}
export type Runtime = StudySession & {
  clientToken: string
  openSince: string | null
  lastHeartbeat: string
  lastActivityAt: string
  targetMs: number | null
  reason: 'user' | 'idle' | 'target' | 'recovered'
}
export type Preferences = {
  revision: number
  timezone: string
  idleMinutes: number
  trackEditing: boolean
  thresholds: [number, number, number]
  focusMinutes: number
  shortBreak: number
  longBreak: number
  notifications: boolean
}
export type Goals = { revision: number; dailyMinutes: number; weeklyMinutes: number }
export const widgetNames = {
  summary: 'Seu ritmo',
  timer: 'Sessão e Pomodoro',
  goals: 'Metas',
  heatmap: 'Mapa de calor',
  tasks: 'Planejamento diário',
  calendar: 'Calendário',
  distribution: 'Tempo por disciplina',
  analytics: 'Análise de aprendizagem',
  pending: 'Exercícios pendentes',
  reviews: 'Revisão espaçada',
  recent: 'Documentos recentes',
  progress: 'Progresso acadêmico'
} as const
export type WidgetId = keyof typeof widgetNames
export type Layout = {
  revision: number
  widgets: {
    id: WidgetId
    visible: boolean
    width: 'small' | 'wide' | 'full'
    height: 'auto' | 'tall'
  }[]
}
export type Task = {
  id: string
  revision: number
  date: string
  title: string
  completed: boolean
  subjectId: string | null
  documentId: string | null
}
export type LearningSnapshot = {
  now: string
  preferences: Preferences
  goals: Goals
  layout: Layout
  tasks: Task[]
  runtime: Runtime | null
  sessions: StudySession[]
  recovered: boolean
}
export type LibraryMetadata = Record<string, { kind: 'folder' | 'document'; icon: string }>
export const defaultLayout = (): Layout => ({
  revision: 0,
  widgets: (Object.keys(widgetNames) as WidgetId[]).map((id) => ({
    id,
    visible: true,
    width: id === 'heatmap' || id === 'analytics' ? 'full' : 'small',
    height: 'auto'
  }))
})
export const defaultPreferences = (): Preferences => ({
  revision: 0,
  timezone: 'America/Sao_Paulo',
  idleMinutes: 5,
  trackEditing: false,
  thresholds: [50, 100, 150],
  focusMinutes: 25,
  shortBreak: 5,
  longBreak: 15,
  notifications: false
})
export const intervalDuration = (intervals: Interval[]) =>
  intervals.reduce(
    (sum, interval) => sum + Date.parse(interval.end) - Date.parse(interval.start),
    0
  )
const formatters = new Map<string, Intl.DateTimeFormat>()
export function localDay(value: string | number, timezone: string): string {
  let formatter = formatters.get(timezone)
  if (!formatter) {
    formatter = new Intl.DateTimeFormat('en', {
      timeZone: timezone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit'
    })
    formatters.set(timezone, formatter)
  }
  const parts = formatter.formatToParts(new Date(value))
  const part = (name: string) => parts.find((part) => part.type === name)!.value
  return `${part('year')}-${part('month')}-${part('day')}`
}
export function plusDay(day: string, delta: number): string {
  const date = new Date(`${day}T12:00:00Z`)
  date.setUTCDate(date.getUTCDate() + delta)
  return date.toISOString().slice(0, 10)
}
export function splitInterval(
  interval: Interval,
  timezone: string
): { date: string; milliseconds: number }[] {
  const rows: { date: string; milliseconds: number }[] = []
  let cursor = Date.parse(interval.start)
  const end = Date.parse(interval.end)
  if (
    !Number.isFinite(cursor) ||
    !Number.isFinite(end) ||
    end < cursor ||
    end - cursor > 31 * 86400000
  )
    throw Error('Intervalo inválido')
  while (cursor < end) {
    const day = localDay(cursor, timezone)
    let boundary = Math.min(end, cursor + 36 * 3600000)
    if (localDay(boundary - 1, timezone) !== day) {
      let low = cursor + 1,
        high = boundary
      while (low < high) {
        const mid = Math.floor((low + high) / 2)
        if (localDay(mid, timezone) === day) low = mid + 1
        else high = mid
      }
      boundary = low
    }
    rows.push({ date: day, milliseconds: boundary - cursor })
    cursor = boundary
  }
  return rows
}
export function dailyTotals(sessions: StudySession[], timezone: string, subjectId = '') {
  const totals: Record<string, number> = {}
  for (const session of sessions)
    if (!subjectId || session.subjectId === subjectId)
      for (const interval of session.intervals)
        for (const row of splitInterval(interval, timezone))
          totals[row.date] = (totals[row.date] || 0) + row.milliseconds
  return totals
}
export function calendarDays(year: number): string[] {
  if (!Number.isInteger(year) || year < 1970 || year > 2200) throw Error('Ano inválido')
  const days: string[] = []
  let day = `${year}-01-01`
  while (day.startsWith(String(year))) {
    days.push(day)
    day = plusDay(day, 1)
  }
  return days
}
export const intensity = (
  milliseconds: number,
  thresholds: [number, number, number] = [50, 100, 150]
) =>
  milliseconds <= 0 ? 0 : 1 + thresholds.filter((minimum) => milliseconds / 60000 >= minimum).length
export function consistency(totals: Record<string, number>, today: string) {
  const days = Object.keys(totals)
    .filter((day) => totals[day] > 0 && day <= today)
    .sort()
  let best = 0,
    streak = 0,
    previous = ''
  for (const day of days) {
    streak = previous && plusDay(previous, 1) === day ? streak + 1 : 1
    previous = day
    best = Math.max(best, streak)
  }
  let current = 0,
    cursor = totals[today] ? today : plusDay(today, -1)
  while (totals[cursor] > 0) {
    current++
    cursor = plusDay(cursor, -1)
  }
  return { current, best, activeDays: days.length }
}
