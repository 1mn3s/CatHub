import { useEffect, useMemo, useState } from 'react'
import { FilePlus2, Sigma } from 'lucide-react'
import type { PluginViewProps, RuntimeCapabilities } from '../../sdk/types'
import {
  findNumericalRoots,
  numericalIntegralSimpson,
  sampleFunction,
  symbolicDiff
} from './service'

export default function CatMathView({ config, host }: PluginViewProps) {
  const [expr1, setExpr1] = useState('x^3 - 3*x')
  const [expr2, setExpr2] = useState('2*sin(x)')
  const [xMin, setXMin] = useState(Number(config.xMin ?? -6))
  const [xMax, setXMax] = useState(Number(config.xMax ?? 6))
  const [intA, setIntA] = useState(0)
  const [intB, setIntB] = useState(2)
  const [caps, setCaps] = useState<RuntimeCapabilities | null>(null)

  useEffect(() => {
    void host.getCapabilities().then(setCaps).catch(() => {})
  }, [])

  const analysis = useMemo(() => {
    try {
      const pts1 = sampleFunction(expr1, xMin, xMax)
      const pts2 = expr2.trim() ? sampleFunction(expr2, xMin, xMax) : []
      const diff = symbolicDiff(expr1)
      const integral = numericalIntegralSimpson(expr1, intA, intB)
      const roots = findNumericalRoots(expr1, xMin, xMax)
      return { pts1, pts2, diff, integral, roots, error: '' }
    } catch (err) {
      return {
        pts1: [],
        pts2: [],
        diff: '',
        integral: NaN,
        roots: [],
        error: err instanceof Error ? err.message : 'Expressão inválida'
      }
    }
  }, [expr1, expr2, xMin, xMax, intA, intB])

  const allY = [...analysis.pts1, ...analysis.pts2].map((p) => p.y)
  const yMin = allY.length ? Math.max(-50, Math.min(...allY, -2)) : -5
  const yMax = allY.length ? Math.min(50, Math.max(...allY, 2)) : 5
  const W = 640
  const H = 340
  const mapX = (x: number) => ((x - xMin) / Math.max(0.001, xMax - xMin)) * W
  const mapY = (y: number) => H - ((y - yMin) / Math.max(0.001, yMax - yMin)) * H

  const toPolyline = (pts: Array<{ x: number; y: number }>) =>
    pts
      .filter((p) => p.y >= yMin && p.y <= yMax)
      .map((p) => `${mapX(p.x).toFixed(1)},${mapY(p.y).toFixed(1)}`)
      .join(' ')

  return (
    <div className="eco-stack">
      <section className="hub-card eco-stack">
        <div className="hub-card-head">
          <h3><Sigma size={16} /> Laboratório Matemático (Plotter + Cálculo Simbólico/Numérico)</h3>
          <div className="hub-actions">
            <span className={`hub-badge ${caps?.binaries.sympy?.available ? 'ok' : ''}`}>
              SymPy Local: {caps?.binaries.sympy?.available ? 'Disponível' : 'Não detectado (Math.js ativo)'}
            </span>
            <button
              type="button"
              className="hub-btn sm"
              onClick={() =>
                void host.createNote(
                  `Estudo de Função: ${expr1}`,
                  `# Análise de $f(x) = ${expr1}$\n\n- **Derivada:** \`${analysis.diff}\`\n- **Raízes em [${xMin}, ${xMax}]:** ${analysis.roots.join(', ') || 'nenhuma'}\n- **Integral em [${intA}, ${intB}]:** ${Number.isFinite(analysis.integral) ? analysis.integral.toFixed(6) : 'N/A'}\n`
                )
              }
            >
              <FilePlus2 size={14} /> Salvar em Nota
            </button>
          </div>
        </div>
        <div className="hub-form-grid">
          <label className="hub-field">
            <span>f(x) principal (verde/accent)</span>
            <input type="text" className="eco-mono" value={expr1} onChange={(e) => setExpr1(e.target.value)} />
          </label>
          <label className="hub-field">
            <span>g(x) secundária (opcional, laranja)</span>
            <input type="text" className="eco-mono" value={expr2} onChange={(e) => setExpr2(e.target.value)} />
          </label>
        </div>
        <div className="fin-filters">
          <label className="hub-field"><span>X mín</span><input type="number" style={{ width: 90 }} value={xMin} onChange={(e) => setXMin(Number(e.target.value))} /></label>
          <label className="hub-field"><span>X máx</span><input type="number" style={{ width: 90 }} value={xMax} onChange={(e) => setXMax(Number(e.target.value))} /></label>
          <label className="hub-field"><span>Integral a</span><input type="number" style={{ width: 90 }} value={intA} onChange={(e) => setIntA(Number(e.target.value))} /></label>
          <label className="hub-field"><span>Integral b</span><input type="number" style={{ width: 90 }} value={intB} onChange={(e) => setIntB(Number(e.target.value))} /></label>
        </div>
        {analysis.error && <div className="hub-alert">{analysis.error}</div>}
      </section>

      <div className="eco-split">
        <section className="hub-card">
          <svg viewBox={`0 0 ${W} ${H}`} style={{ width: '100%', background: 'var(--surface2)', borderRadius: 10, border: '1px solid var(--border)' }}>
            {yMin < 0 && yMax > 0 && (
              <line x1="0" y1={mapY(0)} x2={W} y2={mapY(0)} stroke="var(--muted)" strokeWidth="1" strokeDasharray="4 4" />
            )}
            {xMin < 0 && xMax > 0 && (
              <line x1={mapX(0)} y1="0" x2={mapX(0)} y2={H} stroke="var(--muted)" strokeWidth="1" strokeDasharray="4 4" />
            )}
            <polyline fill="none" stroke="var(--accent)" strokeWidth="2.5" points={toPolyline(analysis.pts1)} />
            {analysis.pts2.length > 0 && (
              <polyline fill="none" stroke="#f59e0b" strokeWidth="2" points={toPolyline(analysis.pts2)} />
            )}
            {analysis.roots.map((r) => (
              <circle key={r} cx={mapX(r)} cy={mapY(0)} r="4" fill="#ef4444" />
            ))}
          </svg>
        </section>

        <section className="hub-card eco-stack">
          <h3>Resultados Analíticos e Numéricos</h3>
          <div><strong>Derivada simbólica f'(x):</strong> <pre className="eco-pre" style={{ marginTop: 4 }}>{analysis.diff || '—'}</pre></div>
          <div>
            <strong>Integral definida ∫[{intA}, {intB}] f(x) dx (Simpson):</strong>{' '}
            <span className="hub-badge ok">
              {Number.isFinite(analysis.integral) ? analysis.integral.toFixed(6) : 'Indefinida'}
            </span>
          </div>
          <div>
            <strong>Raízes aproximadas em [{xMin}, {xMax}]:</strong>{' '}
            {analysis.roots.length > 0 ? analysis.roots.join(', ') : 'Nenhuma raiz real detectada no intervalo'}
          </div>
        </section>
      </div>
    </div>
  )
}
