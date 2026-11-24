import { useEffect, useState } from 'react'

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
  useEffect(() => {
    if (language !== 'calculator' || !source || source.length > 16000) return
    try {
      const value = JSON.parse(source)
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
  const persist = (next: { left?: string; right?: string; operation?: string }) =>
    onChange?.(JSON.stringify({ left, right, operation, ...next }))
  if (language === 'calculator') {
    const a = Number(left),
      b = Number(right)
    const result =
      operation === '+' ? a + b : operation === '-' ? a - b : operation === '*' ? a * b : a / b
    return (
      <div className="interactive-calculator" contentEditable={false}>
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
          {Number.isFinite(result) ? result : 'Resultado indefinido'}
        </output>
      </div>
    )
  }
  try {
    const values: unknown = JSON.parse(source)
    if (
      !Array.isArray(values) ||
      values.length < 2 ||
      values.length > 500 ||
      values.some((n) => typeof n !== 'number' || !Number.isFinite(n) || Math.abs(n) > 1e9)
    )
      throw Error('Use um array JSON com 2 a 500 números finitos.')
    const max = Math.max(...values),
      min = Math.min(...values),
      span = max - min || 1
    const points = values
      .map((n, i) => `${10 + (i / (values.length - 1)) * 580},${180 - ((n - min) / span) * 160}`)
      .join(' ')
    return (
      <figure className="chart-preview">
        <svg viewBox="0 0 600 200" role="img" aria-label="Gráfico de linhas dos valores do bloco">
          <polyline points={points} fill="none" stroke="currentColor" strokeWidth="2" />
        </svg>
        <figcaption>
          {values.length} valores · mínimo {min} · máximo {max}
        </figcaption>
      </figure>
    )
  } catch (e) {
    return <p role="alert">{e instanceof Error ? e.message : 'Dados inválidos'}</p>
  }
}
