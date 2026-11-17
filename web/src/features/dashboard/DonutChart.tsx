type Row = { label: string; value: number | null }

const palette = [
  'var(--accent)',
  '#547dab',
  '#b87843',
  '#8b6db2',
  '#548d9c',
  '#b95d7d',
  '#929aa5'
]

const format = (value: number) =>
  value.toLocaleString('pt-BR', { maximumFractionDigits: 1 })

/** A compact breakdown chart for mutually exclusive parts of one total. */
export function DonutChart({
  title,
  rows,
  unit = ''
}: {
  title: string
  rows: Row[]
  unit?: string
}) {
  const positive = rows
    .filter((row): row is { label: string; value: number } =>
      typeof row.value === 'number' && Number.isFinite(row.value) && row.value > 0
    )
    .sort((a, b) => b.value - a.value)
  const visible = positive.slice(0, 6)
  const other = positive.slice(6).reduce((sum, row) => sum + row.value, 0)
  if (other > 0) visible.push({ label: 'Outros', value: other })
  const total = positive.reduce((sum, row) => sum + row.value, 0)
  const circumference = 2 * Math.PI * 54
  let offset = 0

  return (
    <section className="dash-surface">
      <h2>{title}</h2>
      {total === 0 ? (
        <p className="dash-empty">Nenhuma hora registrada por disciplina.</p>
      ) : (
        <div className="dash-donut-layout">
          <div className="dash-donut-figure">
            <svg viewBox="0 0 144 144" aria-hidden="true" focusable="false">
              <circle cx="72" cy="72" r="54" fill="none" stroke="var(--surface3)" strokeWidth="22" />
              {visible.map((row, index) => {
                const length = (row.value / total) * circumference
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
              <strong>{format(total)} {unit}</strong>
              <span>Total</span>
            </div>
          </div>
          <ul className="dash-donut-legend" aria-label="Distribuição por disciplina">
            {visible.map((row, index) => (
              <li key={row.label + index}>
                <span className="dash-donut-swatch" style={{ background: palette[index % palette.length] }} />
                <span className="dash-donut-name">{row.label}</span>
                <strong>{format((100 * row.value) / total)}%</strong>
              </li>
            ))}
          </ul>
        </div>
      )}
      <details>
        <summary>Tabela de dados acessível</summary>
        <table>
          <caption>{title}</caption>
          <thead><tr><th scope="col">Disciplina</th><th scope="col">Horas</th></tr></thead>
          <tbody>
            {rows.map((row, index) => (
              <tr key={row.label + index}>
                <th scope="row">{row.label}</th>
                <td>{row.value === null ? 'Sem registro' : format(row.value)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </section>
  )
}
