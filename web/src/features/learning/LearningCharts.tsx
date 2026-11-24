import { useState } from 'react'
import { dailyTotals, plusDay } from '../../../../server/src/modules/local-workspace/model'
import type { StudySession } from '../../../../server/src/modules/local-workspace/model'
export default function LearningCharts({
  sessions,
  timezone,
  today,
  dailyGoal,
  observations,
  onDay,
  onSubject
}: {
  sessions: StudySession[]
  timezone: string
  today: string
  dailyGoal: number
  observations: { date: string; graded: number; percent: number | null }[]
  onDay: (date: string, end?: string) => void
  onSubject: (id: string) => void
}) {
  const [mode, setMode] = useState('daily')
  const totals = dailyTotals(sessions, timezone)
  type Row = { label: string; value: number; date?: string; end?: string; subject?: string }
  let rows: Row[] = []
  const days = Array.from({ length: 30 }, (_, i) => plusDay(today, i - 29))
  if (['daily', 'goals', 'consistency', 'exercises'].includes(mode))
    rows = days.map((date) => ({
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
              ? observations.find((row) => row.date === date)?.graded || 0
              : (totals[date] || 0) / 60000
    }))
  else if (mode === 'weekly')
    rows = Array.from({ length: 12 }, (_, i) => {
      const date = plusDay(today, (i - 11) * 7 - 6)
      return {
        label: `${date} a ${plusDay(date, 6)}`,
        date,
        end: plusDay(date, 6),
        value:
          Object.entries(totals)
            .filter(([day]) => day >= date && day <= plusDay(date, 6))
            .reduce((sum, [, value]) => sum + value, 0) / 60000
      }
    })
  else if (mode === 'monthly' || mode === 'yearly') {
    const years = [
      ...new Set([today.slice(0, 4), ...Object.keys(totals).map((day) => day.slice(0, 4))])
    ].sort()
    const keys =
      mode === 'yearly'
        ? years
        : Array.from(
            { length: 12 },
            (_, i) => `${today.slice(0, 4)}-${String(i + 1).padStart(2, '0')}`
          )
    rows = keys.map((key) => ({
      label: key,
      date: mode === 'yearly' ? key + '-01-01' : key + '-01',
      end:
        mode === 'yearly'
          ? key + '-12-31'
          : plusDay(
              `${key}-01`,
              new Date(Date.UTC(Number(key.slice(0, 4)), Number(key.slice(5, 7)), 0)).getUTCDate() -
                1
            ),
      value:
        Object.entries(totals)
          .filter(([day]) => day.startsWith(key))
          .reduce((sum, [, value]) => sum + value, 0) / 60000
    }))
  } else if (mode === 'sessions')
    rows = days.map((date) => ({
      label: date,
      date,
      value: sessions.filter((session) => Object.hasOwn(dailyTotals([session], timezone), date))
        .length
    }))
  else {
    const subjects = new Map<string, { label: string; value: number }>()
    for (const session of sessions) {
      const id = session.subjectId || ''
      const previous = subjects.get(id) || { label: session.subjectTitle, value: 0 }
      previous.value += session.durationMs / 60000
      subjects.set(id, previous)
    }
    rows = [...subjects]
      .map(([subject, row]) => ({ ...row, subject }))
      .sort((a, b) => b.value - a.value)
  }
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
      <p className="hybrid-muted">
        Clique em uma barra para explorar os registros do período ou da disciplina. Exercícios
        concluídos consideram tentativas com resultado automático ou correção registrada.
      </p>
    </div>
  )
}
