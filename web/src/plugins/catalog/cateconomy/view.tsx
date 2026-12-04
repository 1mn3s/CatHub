import { useState } from 'react'
import { FilePlus2, Landmark, RefreshCw } from 'lucide-react'
import type { PluginViewProps } from '../../sdk/types'
import { BCB_SERIES_CATALOG, parseBcbSeriesResponse, parseIbgeStatesResponse } from './service'
import type { BcbDataPoint, IbgeState } from './service'

export default function CatEconomyView({ config, host }: PluginViewProps) {
  const [seriesCode, setSeriesCode] = useState(String(config.defaultSeriesCode || '432'))
  const [points, setPoints] = useState<BcbDataPoint[]>([])
  const [states, setStates] = useState<IbgeState[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  const seriesMeta = BCB_SERIES_CATALOG.find((s) => s.code === seriesCode)

  const loadBcbSeries = async (code = seriesCode) => {
    setLoading(true)
    setError('')
    try {
      const res = await host.proxyFetch({
        url: `https://api.bcb.gov.br/dados/serie/bcdata.sgs.${encodeURIComponent(code)}/dados/ultimos/24?formato=json`
      })
      if (!res.ok) throw new Error(`Banco Central SGS retornou HTTP ${res.status}`)
      setPoints(parseBcbSeriesResponse(res.body))
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao consultar Banco Central (SGS).')
    } finally {
      setLoading(false)
    }
  }

  const loadIbge = async () => {
    setLoading(true)
    setError('')
    try {
      const res = await host.proxyFetch({
        url: 'https://servicodados.ibge.gov.br/api/v1/localidades/estados'
      })
      if (!res.ok) throw new Error(`IBGE retornou HTTP ${res.status}`)
      setStates(parseIbgeStatesResponse(res.body))
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao consultar IBGE.')
    } finally {
      setLoading(false)
    }
  }

  const latest = points[points.length - 1]
  const minVal = points.length ? Math.min(...points.map((p) => p.value)) : 0
  const maxVal = points.length ? Math.max(...points.map((p) => p.value)) : 1
  const spark = points
    .map((p, i) => {
      const x = (i / Math.max(1, points.length - 1)) * 560 + 20
      const y = 130 - ((p.value - minVal) / Math.max(1e-6, maxVal - minVal)) * 100
      return `${x.toFixed(1)},${y.toFixed(1)}`
    })
    .join(' ')

  return (
    <div className="eco-stack">
      {error && <div className="hub-alert">{error}</div>}
      <div className="eco-split">
        <section className="hub-card eco-stack">
          <div className="hub-card-head">
            <h3><Landmark size={16} /> Banco Central do Brasil (SGS)</h3>
            {points.length > 0 && (
              <button
                type="button"
                className="hub-btn sm"
                onClick={() =>
                  void host.createNote(
                    `BCB SGS ${seriesCode}: ${seriesMeta?.name || ''}`,
                    `# ${seriesMeta?.name || `Série BCB ${seriesCode}`}\n\n| Data | Valor |\n|---|---|\n${points.map((p) => `| ${p.date} | ${p.value} |`).join('\n')}`
                  )
                }
              >
                <FilePlus2 size={14} /> Nota
              </button>
            )}
          </div>
          <div className="fin-filters">
            <select className="fin-select" style={{ flex: 1 }} value={seriesCode} onChange={(e) => setSeriesCode(e.target.value)}>
              {BCB_SERIES_CATALOG.map((s) => (
                <option key={s.code} value={s.code}>{s.code} — {s.name}</option>
              ))}
            </select>
            <button type="button" className="hub-btn primary sm" disabled={loading} onClick={() => void loadBcbSeries()}>
              <RefreshCw size={14} /> Consultar SGS
            </button>
          </div>
          {latest && (
            <div className="hub-actions">
              <span className="hub-badge ok">Último ({latest.date}): {latest.value}</span>
              <span className="hub-badge">Mín: {minVal} · Máx: {maxVal}</span>
            </div>
          )}
          {points.length > 1 && (
            <svg viewBox="0 0 600 150" style={{ width: '100%', background: 'var(--surface2)', borderRadius: 10, border: '1px solid var(--border)' }}>
              <polyline fill="none" stroke="var(--accent)" strokeWidth="2.5" points={spark} />
            </svg>
          )}
          {points.length > 0 && (
            <div className="eco-table-wrap" style={{ maxHeight: 220, overflow: 'auto' }}>
              <table className="eco-table">
                <thead><tr><th>Data</th><th>Valor</th></tr></thead>
                <tbody>
                  {[...points].reverse().map((p) => (
                    <tr key={p.date}><td>{p.date}</td><td className="eco-mono">{p.value}</td></tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        <section className="hub-card eco-stack">
          <div className="hub-card-head">
            <h3>IBGE — Localidades (Estados do Brasil)</h3>
            <button type="button" className="hub-btn primary sm" disabled={loading} onClick={() => void loadIbge()}>
              <RefreshCw size={14} /> Consultar IBGE
            </button>
          </div>
          {states.length === 0 ? (
            <p className="plugin-desc">Consulte a API oficial de dados abertos do IBGE (zero chave de API).</p>
          ) : (
            <div className="eco-table-wrap" style={{ maxHeight: 340, overflow: 'auto' }}>
              <table className="eco-table">
                <thead><tr><th>UF</th><th>Estado</th><th>Região</th></tr></thead>
                <tbody>
                  {states.map((st) => (
                    <tr key={st.id}>
                      <td><span className="hub-badge accent">{st.sigla}</span></td>
                      <td>{st.nome}</td>
                      <td>{st.regiao}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>
    </div>
  )
}
