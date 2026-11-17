import { formatNumber, nonNegative } from './presentation'
import type { ChartRow } from './presentation'
export function Chart({
  title,
  rows,
  unit = '',
  empty = 'Nenhum registro disponível.'
}: {
  title: string
  rows: ChartRow[]
  unit?: string
  empty?: string
}) {
  const valid = (value: unknown): value is number =>
    nonNegative(value) && (unit !== '%' || value <= 100)
  const available = rows.some((r) => valid(r.value) && r.value > 0),
    max = unit === '%' ? 100 : Math.max(1, ...rows.map((r) => (valid(r.value) ? r.value : 0)))
  return (
    <section className="dash-surface">
      <h2>{title}</h2>
      {!available && <p className="dash-empty">{empty}</p>}
      <div className="dash-bars" role="img" aria-label={`${title}. Dados na tabela abaixo.`}>
        {rows.map((r, i) => (
          <div className="dash-bar-row" key={i}>
            <span title={r.label}>{r.label}</span>
            <div className="dash-track">
              <i
                style={{
                  width: `${valid(r.value) ? Math.min(100, (r.value / max) * 100) : 0}%`
                }}
              />
            </div>
            <b>
              {valid(r.value) ? formatNumber(r.value) : '—'}
              {valid(r.value) ? unit : ''}
            </b>
          </div>
        ))}
      </div>
      <details>
        <summary>Tabela de dados acessível</summary>
        <table>
          <caption>{title}</caption>
          <thead>
            <tr>
              <th scope="col">Categoria / data</th>
              <th scope="col">Valor {unit}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={i}>
                <th scope="row">{r.label}</th>
                <td>{valid(r.value) ? formatNumber(r.value, 2) : 'Sem registro válido'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </section>
  )
}
