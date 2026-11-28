import { useEffect, useState } from 'react'

// Safe recursive-descent math expression evaluator (no eval / no Function).
function evaluateExpression(expr: string): number {
  const input = expr.trim()
  if (!input || input.length > 200) return NaN
  let pos = 0

  const skipWs = () => {
    while (pos < input.length && /\s/.test(input[pos])) pos++
  }

  const parseExpr = (): number => {
    let val = parseTerm()
    while (true) {
      skipWs()
      if (input[pos] === '+') {
        pos++
        val += parseTerm()
      } else if (input[pos] === '-') {
        pos++
        val -= parseTerm()
      } else break
    }
    return val
  }

  const parseTerm = (): number => {
    let val = parsePower()
    while (true) {
      skipWs()
      if (input[pos] === '*') {
        pos++
        val *= parsePower()
      } else if (input[pos] === '/') {
        pos++
        val /= parsePower()
      } else if (input[pos] === '%') {
        pos++
        val %= parsePower()
      } else break
    }
    return val
  }

  const parsePower = (): number => {
    const base = parseUnary()
    skipWs()
    if (input[pos] === '^') {
      pos++
      return Math.pow(base, parsePower())
    }
    return base
  }

  const parseUnary = (): number => {
    skipWs()
    if (input[pos] === '+') {
      pos++
      return parseUnary()
    }
    if (input[pos] === '-') {
      pos++
      return -parseUnary()
    }
    return parsePrimary()
  }

  const parsePrimary = (): number => {
    skipWs()
    if (input[pos] === '(') {
      pos++
      const val = parseExpr()
      skipWs()
      if (input[pos] !== ')') return NaN
      pos++
      return val
    }
    const idMatch = input.slice(pos).match(/^[a-zA-Z]+/)
    if (idMatch) {
      const name = idMatch[0].toLowerCase()
      pos += idMatch[0].length
      if (name === 'pi') return Math.PI
      if (name === 'e') return Math.E
      skipWs()
      if (input[pos] !== '(') return NaN
      pos++
      const arg = parseExpr()
      skipWs()
      if (input[pos] !== ')') return NaN
      pos++
      if (name === 'sqrt') return Math.sqrt(arg)
      if (name === 'abs') return Math.abs(arg)
      if (name === 'sin') return Math.sin(arg)
      if (name === 'cos') return Math.cos(arg)
      if (name === 'tan') return Math.tan(arg)
      if (name === 'log') return Math.log10(arg)
      if (name === 'ln') return Math.log(arg)
      return NaN
    }
    const numMatch = input.slice(pos).match(/^\d+(?:\.\d+)?/)
    if (numMatch) {
      pos += numMatch[0].length
      return Number(numMatch[0])
    }
    return NaN
  }

  const result = parseExpr()
  skipWs()
  return pos === input.length ? result : NaN
}

export function InteractivePreview({
  language,
  source,
  onChange
}: {
  language: string
  source: string
  onChange?: (source: string) => void
}) {
  const [left, setLeft] = useState('0'),
    [right, setRight] = useState('0')
  const [operation, setOperation] = useState('+')
  const [expression, setExpression] = useState('')
  const [calcMode, setCalcMode] = useState<'basic' | 'expr'>('basic')

  useEffect(() => {
    if (language !== 'calculator' || !source || source.length > 16000) return
    try {
      const value = JSON.parse(source)
      if (typeof value.expression === 'string') {
        setExpression(value.expression)
        setCalcMode('expr')
      }
      if (
        typeof value.left === 'string' &&
        value.left.length <= 100 &&
        typeof value.right === 'string' &&
        value.right.length <= 100 &&
        ['+', '-', '*', '/'].includes(value.operation)
      ) {
        setLeft(value.left)
        setRight(value.right)
        setOperation(value.operation)
      }
    } catch {
      /* Code source stays intact when it is not calculator state. */
    }
  }, [language, source])

  const persist = (next: {
    left?: string
    right?: string
    operation?: string
    expression?: string
  }) => onChange?.(JSON.stringify({ left, right, operation, ...next }))

  if (language === 'calculator') {
    const a = Number(left),
      b = Number(right)
    const basicResult =
      operation === '+' ? a + b : operation === '-' ? a - b : operation === '*' ? a * b : a / b
    const exprResult = expression.trim() ? evaluateExpression(expression) : NaN

    return (
      <div className="interactive-calculator" contentEditable={false}>
        <div className="calc-mode-tabs">
          <button
            type="button"
            className={`btn sm ${calcMode === 'basic' ? 'primary' : 'secondary'}`}
            onClick={() => setCalcMode('basic')}
          >
            Básica
          </button>
          <button
            type="button"
            className={`btn sm ${calcMode === 'expr' ? 'primary' : 'secondary'}`}
            onClick={() => setCalcMode('expr')}
          >
            Expressão científica
          </button>
        </div>
        {calcMode === 'basic' ? (
          <>
            <label>
              Primeiro número
              <input
                type="number"
                value={left}
                onChange={(e) => {
                  setLeft(e.target.value)
                  persist({ left: e.target.value })
                }}
              />
            </label>
            <label>
              Operação
              <select
                aria-label="Operação"
                value={operation}
                onChange={(e) => {
                  setOperation(e.target.value)
                  persist({ operation: e.target.value })
                }}
              >
                {['+', '-', '*', '/'].map((op) => (
                  <option key={op}>{op}</option>
                ))}
              </select>
            </label>
            <label>
              Segundo número
              <input
                type="number"
                value={right}
                onChange={(e) => {
                  setRight(e.target.value)
                  persist({ right: e.target.value })
                }}
              />
            </label>
            <output aria-live="polite">
              {Number.isFinite(basicResult) ? basicResult : 'Resultado indefinido'}
            </output>
          </>
        ) : (
          <div className="calc-expr-row">
            <input
              type="text"
              aria-label="Expressão matemática"
              placeholder="Ex.: sqrt(16) + 2^3 * pi"
              value={expression}
              onChange={(e) => {
                setExpression(e.target.value)
                persist({ expression: e.target.value })
              }}
            />
            <output aria-live="polite">
              {expression.trim()
                ? Number.isFinite(exprResult)
                  ? `= ${Number(exprResult.toFixed(8))}`
                  : 'Expressão inválida'
                : 'Digite uma expressão (sqrt, sin, cos, log, ^, pi, e)'}
            </output>
          </div>
        )}
      </div>
    )
  }

  try {
    const parsed: unknown = JSON.parse(source)
    let values: number[] = []
    let labels: string[] = []
    let chartType: 'line' | 'bar' = 'line'
    let title = ''

    if (Array.isArray(parsed)) {
      values = parsed as number[]
    } else if (parsed && typeof parsed === 'object' && Array.isArray((parsed as { values?: unknown }).values)) {
      const obj = parsed as { values: unknown[]; labels?: unknown[]; type?: string; title?: string }
      values = obj.values as number[]
      if (Array.isArray(obj.labels)) labels = obj.labels.map((l) => String(l).slice(0, 24))
      if (obj.type === 'bar') chartType = 'bar'
      if (typeof obj.title === 'string') title = obj.title.slice(0, 80)
    }

    if (
      !Array.isArray(values) ||
      values.length < 2 ||
      values.length > 500 ||
      values.some((n) => typeof n !== 'number' || !Number.isFinite(n) || Math.abs(n) > 1e9)
    )
      throw Error('Use um array JSON [2,5,3] ou { "type":"bar"|"line", "values":[...], "labels":[...] }.')

    const max = Math.max(...values),
      min = Math.min(...values),
      span = max - min || 1

    if (chartType === 'bar') {
      const barMin = Math.min(0, min)
      const barSpan = max - barMin || 1
      const slot = 560 / values.length
      const barW = Math.max(4, Math.min(48, slot * 0.72))
      return (
        <figure className="chart-preview">
          <svg viewBox="0 0 600 210" role="img" aria-label={title || 'Gráfico de barras do bloco'}>
            {values.map((n, i) => {
              const h = Math.max(2, ((n - barMin) / barSpan) * 155)
              const x = 20 + i * slot + (slot - barW) / 2
              const y = 175 - h
              return (
                <g key={i}>
                  <rect x={x} y={y} width={barW} height={h} rx={3} fill="currentColor" opacity={0.82}>
                    <title>{`${labels[i] ?? `#${i + 1}`}: ${n}`}</title>
                  </rect>
                  {labels[i] && values.length <= 16 && (
                    <text
                      x={x + barW / 2}
                      y={196}
                      textAnchor="middle"
                      fontSize="11"
                      fill="currentColor"
                      opacity={0.75}
                    >
                      {labels[i]}
                    </text>
                  )}
                </g>
              )
            })}
          </svg>
          <figcaption>
            {title ? `${title} · ` : ''}
            {values.length} valores · mínimo {min} · máximo {max}
          </figcaption>
        </figure>
      )
    }

    const points = values
      .map((n, i) => `${10 + (i / (values.length - 1)) * 580},${180 - ((n - min) / span) * 160}`)
      .join(' ')
    return (
      <figure className="chart-preview">
        <svg viewBox="0 0 600 200" role="img" aria-label={title || 'Gráfico de linhas dos valores do bloco'}>
          <polyline points={points} fill="none" stroke="currentColor" strokeWidth="2" />
          {values.length <= 40 &&
            values.map((n, i) => {
              const cx = 10 + (i / (values.length - 1)) * 580
              const cy = 180 - ((n - min) / span) * 160
              return (
                <circle key={i} cx={cx} cy={cy} r={3.2} fill="currentColor">
                  <title>{`${labels[i] ?? `#${i + 1}`}: ${n}`}</title>
                </circle>
              )
            })}
        </svg>
        <figcaption>
          {title ? `${title} · ` : ''}
          {values.length} valores · mínimo {min} · máximo {max}
        </figcaption>
      </figure>
    )
  } catch (e) {
    return <p role="alert">{e instanceof Error ? e.message : 'Dados inválidos'}</p>
  }
}
