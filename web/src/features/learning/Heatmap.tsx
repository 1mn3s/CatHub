import { memo, useMemo } from 'react'
import {
  calendarDays,
  consistency,
  intensity,
  plusDay
} from '../../../../server/src/modules/local-workspace/model'

const dateFormatter = new Intl.DateTimeFormat('pt-BR', { timeZone: 'UTC' })
const labels = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb']

export const minutes = (milliseconds: number) =>
  (milliseconds / 60000).toLocaleString('pt-BR', { maximumFractionDigits: 1 })

export const Heatmap = memo(function Heatmap({
  year,
  period,
  month,
  totals,
  thresholds,
  selected,
  today,
  onSelect
}: {
  year: number
  period: 'year' | 'quarter' | 'month'
  month: number
  totals: Record<string, number>
  thresholds: [number, number, number]
  selected: string
  today: string
  onSelect: (date: string) => void
}) {
  const days = useMemo(
    () =>
      calendarDays(year).filter(
        (date) =>
          period === 'year' ||
          (period === 'month' && Number(date.slice(5, 7)) === month) ||
          (period === 'quarter' &&
            Math.floor((Number(date.slice(5, 7)) - 1) / 3) === Math.floor((month - 1) / 3))
      ),
    [year, period, month]
  )
  const { sum, active, elapsed, streak, startDay, selectedInDays } = useMemo(() => {
    let sum = 0,
      active = 0,
      elapsed = 0
    const subset: Record<string, number> = {}
    let selectedInDays = false
    for (const day of days) {
      const value = totals[day] || 0
      subset[day] = value
      sum += value
      if (value > 0) active++
      if (day <= today) elapsed++
      if (day === selected) selectedInDays = true
    }
    const lastDay = days[days.length - 1]
    const streak = consistency(subset, today < lastDay ? today : lastDay)
    const startDay = new Date(days[0] + 'T12:00Z').getUTCDay()
    return { sum, active, elapsed, streak, startDay, selectedInDays }
  }, [days, totals, today, selected])

  return (
    <div className="learning-heatmap">
      <div className="heatmap-statistics">
        <span>
          <strong>{(sum / 3600000).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} h</strong>{' '}
          no período
        </span>
        <span>
          <strong>{minutes(sum / Math.max(1, elapsed))} min</strong> por dia decorrido
        </span>
        <span>
          <strong>{active}</strong> dias ativos
        </span>
        <span>
          <strong>{streak.best}</strong> maior sequência
        </span>
        <span>
          <strong>{streak.current}</strong> sequência ao fim do período
        </span>
      </div>
      <div className="heatmap-scroller">
        <div className="heatmap-weekdays" aria-hidden="true">
          {Array.from({ length: 7 }, (_, row) => (
            <span key={row}>{labels[(startDay + row) % 7]}</span>
          ))}
        </div>
        <div
          className="heatmap-grid"
          role="grid"
          aria-label={`Calendário de estudo ${year}`}
          aria-rowcount={7}
          aria-colcount={Math.ceil(days.length / 7)}
        >
          {days.map((day, index) => {
            const label = `${dateFormatter.format(new Date(day + 'T12:00Z'))}: ${minutes(totals[day] || 0)} minutos de estudo`
            return (
              <button
                type="button"
                role="gridcell"
                key={day}
                id={`heat-${day}`}
                aria-label={label}
                title={label}
                aria-selected={day === selected}
                data-date={day}
                data-level={intensity(totals[day] || 0, thresholds)}
                tabIndex={day === selected || (!selectedInDays && index === 0) ? 0 : -1}
                onClick={() => onSelect(day)}
                onKeyDown={(event) => {
                  const step = { ArrowLeft: -7, ArrowRight: 7, ArrowUp: -1, ArrowDown: 1 }[
                    event.key
                  ]
                  if (step === undefined) return
                  event.preventDefault()
                  const next = days[Math.max(0, Math.min(days.length - 1, index + step))]
                  onSelect(next)
                  document.getElementById(`heat-${next}`)?.focus()
                }}
              />
            )
          })}
        </div>
      </div>
      <div className="heatmap-legend">
        <span>Menos</span>
        {[0, 1, 2, 3, 4].map((level) => (
          <i data-level={level} key={level} />
        ))}
        <span>Mais</span>
        <small>
          Colunas de sete dias consecutivos a partir de {days[0]}; cada célula é uma data real.
        </small>
      </div>
      <label className="selected-day-control">
        Dia selecionado
        <input
          type="date"
          value={selected}
          onChange={(event) => {
            if (/^\d{4}-\d{2}-\d{2}$/.test(event.target.value)) onSelect(event.target.value)
          }}
        />
      </label>
      <button type="button" className="text-button" onClick={() => onSelect(plusDay(selected, -1))}>
        Dia anterior
      </button>{' '}
      <button type="button" className="text-button" onClick={() => onSelect(plusDay(selected, 1))}>
        Dia seguinte
      </button>
    </div>
  )
})
