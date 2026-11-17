type Row = { label: string; value: number | null }
export function Chart({
  title,
  rows,
  unit = '',
  empty = 'Nenhum registro disponível.'
}: {
  title: string
  rows: Row[]
  unit?: string
  empty?: string
}) {
  const available = rows.some((r) => r.value !== null && r.value > 0),
    max = unit === '%' ? 100 : Math.max(1, ...rows.map((r) => r.value || 0))
  return (
    <section className="dash-surface">
      <h2>{title}</h2>
      {!available && <p className="dash-empty">{empty}</p>}
      <div className="dash-bars" role="img" aria-label={`${title}. Dados na tabela abaixo.`}>
        {rows.map((r, i) => (
          <div className="dash-bar-row" key={i}>
            <span title={r.label}>{r.label}</span>
            <div className="dash-track">
              <i style={{ width: `${(100 * (r.value || 0)) / max}%` }} />
            </div>
            <b>
              {r.value === null
                ? '—'
                : r.value.toLocaleString('pt-BR', { maximumFractionDigits: 1 })}
              {r.value === null ? '' : unit}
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
              <th>Categoria / data</th>
              <th>Valor {unit}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={i}>
                <th scope="row">{r.label}</th>
                <td>
                  {r.value === null
                    ? 'Sem avaliação'
                    : r.value.toLocaleString('pt-BR', {
                        maximumFractionDigits: 2
                      })}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </section>
  )
}
