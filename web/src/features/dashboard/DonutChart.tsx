import { donutData, formatNumber, nonNegative } from './presentation'
import type { ChartRow } from './presentation'

const palette = ['var(--accent)', '#547dab', '#b87843', '#8b6db2', '#548d9c', '#b95d7d', '#929aa5']

const format = (value: number) => (value > 0 && value < 0.01 ? '<0,01' : formatNumber(value, 2))

/** A compact breakdown chart for mutually exclusive parts of one total. */
export function DonutChart({
  title,
  rows,
  unit = ''
}: {
  title: string
  rows: ChartRow[]
  unit?: string
}) {
  const { total, segments: visible } = donutData(rows)
  const circumference = 2 * Math.PI * 54
  let offset = 0

  return (
    <section className="dash-surface">
      <h2>{title}</h2>
      {total === null || total === 0 ? (
        <p className="dash-empty">
          {total === null
            ? 'Total fora do intervalo suportado. Consulte os registros na tabela.'
            : 'Nenhuma hora registrada por disciplina.'}
        </p>
      ) : (
        <div className="dash-donut-layout">
          <div className="dash-donut-figure">
            <svg viewBox="0 0 144 144" aria-hidden="true" focusable="false">
              <circle
                cx="72"
                cy="72"
                r="54"
                fill="none"
                stroke="var(--surface3)"
                strokeWidth="22"
              />
              {visible.map((row, index) => {
                const length = Math.max(
                  0,
                  Math.min(circumference - offset, (row.value / total) * circumference)
                )
                const start = offset
                offset += length
                return (
                  <circle
                    key={row.label + index}
                    cx="72"
                    cy="72"
                    r="54"
                    fill="none"
                    stroke={palette[index % palette.length]}
                    strokeWidth="22"
                    strokeDasharray={`${length} ${circumference - length}`}
                    strokeDashoffset={-start}
                    transform="rotate(-90 72 72)"
                  />
                )
              })}
            </svg>
            <div className="dash-donut-center">
              <strong>
                {format(total)} {unit}
              </strong>
              <span>Total</span>
            </div>
          </div>
          <ul className="dash-donut-legend" aria-label="Distribuição por disciplina">
            {visible.map((row, index) => (
              <li key={row.label + index}>
                <span
                  className="dash-donut-swatch"
                  style={{ background: palette[index % palette.length] }}
                />
                <span className="dash-donut-name">{row.label}</span>
                <strong>
                  {(row.value / total) * 100 < 0.1
                    ? '<0,1'
                    : formatNumber((row.value / total) * 100)}
                  %
                </strong>
              </li>
            ))}
          </ul>
        </div>
      )}
      <details>
        <summary>Tabela de dados acessível</summary>
        <table>
          <caption>{title}</caption>
          <thead>
            <tr>
              <th scope="col">Disciplina</th>
              <th scope="col">Horas</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row, index) => (
              <tr key={row.label + index}>
                <th scope="row">{row.label}</th>
                <td>{nonNegative(row.value) ? format(row.value) : 'Sem registro válido'}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {!rows.length && <p className="dash-empty">Nenhuma disciplina com tempo registrado.</p>}
      </details>
    </section>
  )
}
