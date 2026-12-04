import { useMemo, useState } from 'react'
import { BarChart3, FilePlus2 } from 'lucide-react'
import type { PluginViewProps } from '../../sdk/types'
import { computeDescriptiveStats, computeLinearRegression, parseNumberSeries } from './service'

export default function CatStatisticsView({ config, host }: PluginViewProps) {
  const [rawValues, setRawValues] = useState('12, 15, 18, 19, 21, 22, 22, 25, 29, 31, 35, 42')
  const [rawPairs, setRawPairs] = useState('1, 2.1\n2, 3.9\n3, 6.2\n4, 8.1\n5, 9.8')

  const statsRes = useMemo(() => {
    try {
      return { data: computeDescriptiveStats(parseNumberSeries(rawValues), Number(config.histogramBins || 8)), error: '' }
    } catch (err) {
      return { data: null, error: err instanceof Error ? err.message : 'Dados inválidos' }
    }
  }, [rawValues, config.histogramBins])

  const regRes = useMemo(() => {
    try {
      return { data: computeLinearRegression(rawPairs), error: '' }
    } catch (err) {
      return { data: null, error: err instanceof Error ? err.message : 'Pares inválidos' }
    }
  }, [rawPairs])

  const maxBin = Math.max(1, ...(statsRes.data?.bins.map((b) => b.count) ?? [1]))

  return (
    <div className="eco-stack">
      <div className="eco-split">
        <section className="hub-card eco-stack">
          <div className="hub-card-head">
            <h3><BarChart3 size={16} /> Estatística Descritiva (Simple Statistics)</h3>
            {statsRes.data && (
              <button
                type="button"
                className="hub-btn sm"
                onClick={() =>
                  void host.createNote(
                    'Relatório Estatístico (CatStatistics)',
                    `# Análise Estatística\n\n- **N:** ${statsRes.data!.count}\n- **Média:** ${statsRes.data!.mean.toFixed(4)}\n- **Mediana:** ${statsRes.data!.median.toFixed(4)}\n- **Moda:** ${statsRes.data!.mode}\n- **Desvio-padrão:** ${statsRes.data!.stdDev.toFixed(4)}\n- **Variância:** ${statsRes.data!.variance.toFixed(4)}\n- **Q1 / Q3 / IQR:** ${statsRes.data!.q1.toFixed(3)} / ${statsRes.data!.q3.toFixed(3)} / ${statsRes.data!.iqr.toFixed(3)}\n`
                  )
                }
              >
                <FilePlus2 size={14} /> Nota
              </button>
            )}
          </div>
          <label className="hub-field">
            <span>Série numérica (separada por vírgula, espaço ou linha)</span>
            <textarea rows={4} className="eco-mono" value={rawValues} onChange={(e) => setRawValues(e.target.value)} />
          </label>
          {statsRes.error && <div className="hub-alert">{statsRes.error}</div>}
          {statsRes.data && (
            <>
              <div className="eco-table-wrap">
                <table className="eco-table">
                  <tbody>
                    <tr><th>N / Soma</th><td>{statsRes.data.count} / {statsRes.data.sum.toFixed(3)}</td><th>Mín / Máx</th><td>{statsRes.data.min} / {statsRes.data.max}</td></tr>
                    <tr><th>Média</th><td>{statsRes.data.mean.toFixed(4)}</td><th>Mediana</th><td>{statsRes.data.median.toFixed(4)}</td></tr>
                    <tr><th>Moda</th><td>{statsRes.data.mode}</td><th>Desvio-Padrão</th><td>{statsRes.data.stdDev.toFixed(4)}</td></tr>
                    <tr><th>Variância</th><td>{statsRes.data.variance.toFixed(4)}</td><th>Q1 / Q3 / IQR</th><td>{statsRes.data.q1.toFixed(2)} / {statsRes.data.q3.toFixed(2)} / {statsRes.data.iqr.toFixed(2)}</td></tr>
                  </tbody>
                </table>
              </div>
              <div>
                <strong style={{ fontSize: '0.84rem' }}>Histograma</strong>
                <div style={{ display: 'flex', alignItems: 'flex-end', gap: 6, height: 110, marginTop: 8 }}>
                  {statsRes.data.bins.map((b) => (
                    <div key={b.label} style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', height: '100%', justifyContent: 'flex-end' }}>
                      <div
                        title={`${b.label}: ${b.count}`}
                        style={{
                          width: '100%',
                          height: `${Math.max(6, (b.count / maxBin) * 84)}%`,
                          background: 'var(--accent)',
                          borderRadius: '6px 6px 2px 2px'
                        }}
                      />
                      <span style={{ fontSize: 10, color: 'var(--muted)', marginTop: 4 }}>{b.count}</span>
                    </div>
                  ))}
                </div>
              </div>
            </>
          )}
        </section>

        <section className="hub-card eco-stack">
          <h3>Regressão Linear (X, Y)</h3>
          <label className="hub-field">
            <span>Pares X, Y (um par por linha)</span>
            <textarea rows={6} className="eco-mono" value={rawPairs} onChange={(e) => setRawPairs(e.target.value)} />
          </label>
          {regRes.error && <div className="hub-alert">{regRes.error}</div>}
          {regRes.data && (
            <div className="hub-kpi" style={{ background: 'var(--surface2)' }}>
              <div className="hub-kpi-label">Modelo Ajustado ({regRes.data.pairs.length} pontos)</div>
              <div className="hub-kpi-value eco-mono" style={{ fontSize: '1.15rem' }}>{regRes.data.equation}</div>
              <div className="hub-kpi-sub">Coeficiente de determinação R² = {regRes.data.rSquared.toFixed(5)}</div>
            </div>
          )}
        </section>
      </div>
    </div>
  )
}
