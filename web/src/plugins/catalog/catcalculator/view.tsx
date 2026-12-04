import { useRef, useState } from 'react'
import { Calculator, FilePlus2, Trash2 } from 'lucide-react'
import type { PluginViewProps } from '../../sdk/types'
import { evaluateMathExpression, symbolicDerivative, symbolicSimplify } from './service'
import type { CalcEvalResult } from './service'

const QUICK_KEYS = [
  '7', '8', '9', '/', 'sqrt(', 'sin(',
  '4', '5', '6', '*', '^', 'cos(',
  '1', '2', '3', '-', 'pi', 'tan(',
  '0', '.', '(', ')', '+', 'log('
]

export default function CatCalculatorView({ config, host }: PluginViewProps) {
  const [expr, setExpr] = useState('sin(pi / 4)^2 + cos(pi / 4)^2')
  const [history, setHistory] = useState<CalcEvalResult[]>([])
  const [symbolicOut, setSymbolicOut] = useState('')
  const [error, setError] = useState('')
  const scopeRef = useRef<Record<string, unknown>>({})

  const precision = Number(config.precision || 8)

  const runEval = () => {
    setError('')
    const res = evaluateMathExpression(expr, scopeRef.current, precision)
    if (res.error) {
      setError(res.error)
      return
    }
    setHistory((prev) => [res, ...prev.slice(0, 29)])
  }

  const runDerivative = () => {
    setError('')
    try {
      setSymbolicOut(`d/dx (${expr}) = ${symbolicDerivative(expr, 'x')}`)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível derivar simbolicamente.')
    }
  }

  const runSimplify = () => {
    setError('')
    try {
      setSymbolicOut(`simplify(${expr}) = ${symbolicSimplify(expr)}`)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível simplificar.')
    }
  }

  return (
    <div className="eco-split">
      <section className="hub-card eco-stack">
        <div className="hub-card-head">
          <h3><Calculator size={16} /> Calculadora Científica (Math.js)</h3>
        </div>
        <input
          type="text"
          className="fin-input eco-mono"
          style={{ width: '100%', fontSize: '1rem', height: 44 }}
          value={expr}
          onChange={(e) => setExpr(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && runEval()}
          placeholder="Ex.: det([[1,2],[3,4]]), 5 cm to inch, x = 42, (2+3i)^2"
        />
        <div className="hub-actions">
          <button type="button" className="hub-btn primary" onClick={runEval}>= Calcular</button>
          <button type="button" className="hub-btn sm" onClick={runDerivative}>d/dx Derivar</button>
          <button type="button" className="hub-btn sm" onClick={runSimplify}>Simplificar</button>
          <button type="button" className="hub-btn sm" onClick={() => setExpr('')}>Limpar</button>
        </div>
        {error && <div className="hub-alert">{error}</div>}
        {symbolicOut && <pre className="eco-pre">{symbolicOut}</pre>}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(6, 1fr)', gap: 6 }}>
          {QUICK_KEYS.map((k) => (
            <button key={k} type="button" className="hub-btn sm eco-mono" onClick={() => setExpr((prev) => prev + k)}>
              {k}
            </button>
          ))}
        </div>
      </section>

      <section className="hub-card eco-stack">
        <div className="hub-card-head">
          <h3>Histórico ({history.length})</h3>
          <div className="hub-actions">
            <button
              type="button"
              className="hub-btn sm"
              disabled={history.length === 0}
              onClick={() =>
                void host.createNote(
                  'Cálculos CatCalculator',
                  `# Histórico de Cálculos\n\n${history.map((h) => `- \`${h.expression}\` = **${h.result}**`).join('\n')}`
                )
              }
            >
              <FilePlus2 size={14} /> Nota
            </button>
            <button
              type="button"
              className="hub-btn sm danger-ghost"
              onClick={() => {
                setHistory([])
                scopeRef.current = {}
              }}
            >
              <Trash2 size={14} />
            </button>
          </div>
        </div>
        {history.length === 0 ? (
          <p className="plugin-desc">Suporta variáveis (<code>a = 5</code>), matrizes, números complexos e conversão de unidades.</p>
        ) : (
          <div className="eco-stack">
            {history.map((h, i) => (
              <div key={i} style={{ padding: 10, borderRadius: 10, border: '1px solid var(--border)', background: 'var(--surface2)' }}>
                <div className="eco-mono" style={{ color: 'var(--muted)' }}>{h.expression}</div>
                <div className="eco-mono" style={{ fontSize: '1.05rem', fontWeight: 700 }}>= {h.result}</div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  )
}
