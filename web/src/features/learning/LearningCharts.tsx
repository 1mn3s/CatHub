import { memo, useMemo, useState } from 'react'
import { dailyTotals, plusDay } from '../../../../server/src/modules/local-workspace/model'
import type { StudySession } from '../../../../server/src/modules/local-workspace/model'

type Row = { label: string; value: number; date?: string; end?: string; subject?: string }

export default memo(function LearningCharts({
  sessions,
  timezone,
  today,
  dailyGoal,
  observations,
  totals: precomputedTotals,
  onDay,
  onSubject
}: {
  sessions: StudySession[]
  timezone: string
  today: string
  dailyGoal: number
  observations: { date: string; graded: number; percent: number | null }[]
  totals?: Record<string, number>
  onDay: (date: string, end?: string) => void
  onSubject: (id: string) => void
}) {
  const [mode, setMode] = useState('daily')
  const totals = useMemo(
    () => precomputedTotals ?? dailyTotals(sessions, timezone),
    [precomputedTotals, sessions, timezone]
  )
  const obsByDate = useMemo(
    () => new Map(observations.map((row) => [row.date, row.graded || 0])),
    [observations]
  )
  const sessionCountByDate = useMemo(() => {
    if (mode !== 'sessions') return null
    const counts = new Map<string, number>()
    for (const session of sessions) {
      for (const date of Object.keys(dailyTotals([session], timezone))) {
        counts.set(date, (counts.get(date) || 0) + 1)
      }
    }
    return counts
  }, [mode, sessions, timezone])

  const rows = useMemo<Row[]>(() => {
    const days = Array.from({ length: 30 }, (_, i) => plusDay(today, i - 29))
    if (['daily', 'goals', 'consistency', 'exercises'].includes(mode))
      return days.map((date) => ({
        label: date,
        date,
        value:
          mode === 'goals'
            ? dailyGoal
              ? Math.min(100, ((totals[date] || 0) / 60000 / dailyGoal) * 100)
              : 0
            : mode === 'consistency'
              ? (totals[date] || 0) > 0
                ? 1
                : 0
              : mode === 'exercises'
                ? obsByDate.get(date) || 0
                : (totals[date] || 0) / 60000
      }))
    if (mode === 'weekly') {
      const entries = Object.entries(totals)
      return Array.from({ length: 12 }, (_, i) => {
        const date = plusDay(today, (i - 11) * 7 - 6)
        const end = plusDay(date, 6)
        let sum = 0
        for (const [day, val] of entries) if (day >= date && day <= end) sum += val
        return { label: `${date} a ${end}`, date, end, value: sum / 60000 }
      })
    }
    if (mode === 'monthly' || mode === 'yearly') {
      const entries = Object.entries(totals)
      const years = [
        ...new Set([today.slice(0, 4), ...entries.map(([day]) => day.slice(0, 4))])
      ].sort()
      const keys =
        mode === 'yearly'
          ? years
          : Array.from(
              { length: 12 },
              (_, i) => `${today.slice(0, 4)}-${String(i + 1).padStart(2, '0')}`
            )
      return keys.map((key) => {
        let sum = 0
        for (const [day, val] of entries) if (day.startsWith(key)) sum += val
        return {
          label: key,
          date: mode === 'yearly' ? key + '-01-01' : key + '-01',
          end:
            mode === 'yearly'
              ? key + '-12-31'
              : plusDay(
                  `${key}-01`,
                  new Date(
                    Date.UTC(Number(key.slice(0, 4)), Number(key.slice(5, 7)), 0)
                  ).getUTCDate() - 1
                ),
          value: sum / 60000
        }
      })
    }
    if (mode === 'sessions')
      return days.map((date) => ({
        label: date,
        date,
        value: sessionCountByDate?.get(date) || 0
      }))
    const subjects = new Map<string, { label: string; value: number }>()
    for (const session of sessions) {
      const id = session.subjectId || ''
      const previous = subjects.get(id) || { label: session.subjectTitle, value: 0 }
      previous.value += session.durationMs / 60000
      subjects.set(id, previous)
    }
    return [...subjects]
      .map(([subject, row]) => ({ ...row, subject }))
      .sort((a, b) => b.value - a.value)
  }, [mode, today, dailyGoal, totals, obsByDate, sessionCountByDate, sessions])

  const max = Math.max(1, ...rows.map((row) => row.value))
  const unit =
    mode === 'goals' ? '%' : ['consistency', 'exercises', 'sessions'].includes(mode) ? '' : ' min'
  return (
    <div className="learning-charts">
      <label>
        Indicador
        <select value={mode} onChange={(event) => setMode(event.target.value)}>
          <option value="daily">Tempo diário</option>
          <option value="weekly">Tempo semanal</option>
          <option value="monthly">Tempo mensal</option>
          <option value="yearly">Evolução anual</option>
          <option value="subjects">Comparar disciplinas</option>
          <option value="goals">Cumprimento de metas</option>
          <option value="exercises">Exercícios concluídos (tentativas)</option>
          <option value="sessions">Sessões realizadas</option>
          <option value="consistency">Consistência de estudos</option>
        </select>
      </label>
      {!rows.some((row) => row.value > 0) && (
        <p className="hybrid-muted">Ainda não há registros para este indicador.</p>
      )}
      <div className="interactive-bars">
        {rows.map((row) => (
          <button
            key={row.label}
            className="interactive-bar"
            title="Explorar registros"
            onClick={() => {
              if (row.date) onDay(row.date, row.end)
              if (row.subject !== undefined) onSubject(row.subject)
            }}
          >
            <span>{row.label}</span>
            <i>
              <b style={{ width: `${(row.value / max) * 100}%` }} />
            </i>
            <strong>
              {row.value.toLocaleString('pt-BR', { maximumFractionDigits: 1 })}
              {unit}
            </strong>
          </button>
        ))}
      </div>
    </div>
  )
})
