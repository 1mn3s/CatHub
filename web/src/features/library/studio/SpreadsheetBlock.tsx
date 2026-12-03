import { useMemo, useState } from 'react'
import { defaultSpreadsheet, safeParseJson, type SpreadsheetData } from './types'

export function colIndexToLetter(index: number): string {
  let n = index
  let label = ''
  while (n >= 0) {
    label = String.fromCharCode((n % 26) + 65) + label
    n = Math.floor(n / 26) - 1
  }
  return label
}

function letterToColIndex(letters: string): number {
  let result = 0
  for (let i = 0; i < letters.length; i++) {
    result = result * 26 + (letters.charCodeAt(i) - 64)
  }
  return result - 1
}

function parseRef(ref: string): { col: number; row: number } | null {
  const m = ref.toUpperCase().match(/^([A-Z]+)(\d+)$/)
  if (!m) return null
  return { col: letterToColIndex(m[1]), row: Number(m[2]) - 1 }
}

function expandRange(startRef: string, endRef: string): string[] {
  const a = parseRef(startRef)
  const b = parseRef(endRef)
  if (!a || !b) return []
  const c1 = Math.min(a.col, b.col)
  const c2 = Math.max(a.col, b.col)
  const r1 = Math.min(a.row, b.row)
  const r2 = Math.max(a.row, b.row)
  const out: string[] = []
  for (let r = r1; r <= r2; r++) {
    for (let c = c1; c <= c2; c++) {
      out.push(`${colIndexToLetter(c)}${r + 1}`)
    }
  }
  return out
}

function safeEvalArithmetic(expr: string): number {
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
    let val = parseUnary()
    while (true) {
      skipWs()
      if (input[pos] === '*') {
        pos++
        val *= parseUnary()
      } else if (input[pos] === '/') {
        pos++
        val /= parseUnary()
      } else break
    }
    return val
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
    const m = input.slice(pos).match(/^\d+(?:\.\d+)?/)
    if (m) {
      pos += m[0].length
      return Number(m[0])
    }
    return NaN
  }
  const val = parseExpr()
  skipWs()
  return pos === input.length ? val : NaN
}

export function evaluateCell(
  ref: string,
  cells: Record<string, string>,
  visited = new Set<string>()
): string {
  const raw = cells[ref] ?? ''
  if (!raw.startsWith('=')) return raw
  if (visited.has(ref)) return '#CICLO'
  const nextVisited = new Set(visited)
  nextVisited.add(ref)

  let formula = raw.slice(1).trim()

  const getNumericValues = (argsRaw: string): number[] => {
    const nums: number[] = []
    for (const part of argsRaw.split(',').map((s) => s.trim()).filter(Boolean)) {
      const rangeMatch = part.match(/^([A-Za-z]+\d+):([A-Za-z]+\d+)$/)
      if (rangeMatch) {
        for (const cellRef of expandRange(rangeMatch[1], rangeMatch[2])) {
          const v = Number(evaluateCell(cellRef, cells, nextVisited))
          if (Number.isFinite(v)) nums.push(v)
        }
      } else if (/^[A-Za-z]+\d+$/.test(part)) {
        const v = Number(evaluateCell(part.toUpperCase(), cells, nextVisited))
        if (Number.isFinite(v)) nums.push(v)
      } else {
        const v = Number(part)
        if (Number.isFinite(v)) nums.push(v)
      }
    }
    return nums
  }

  formula = formula.replace(
    /\b(SUM|AVG|AVERAGE|MIN|MAX|COUNT)\s*\(([^)]*)\)/gi,
    (_, fnName: string, argsRaw: string) => {
      const nums = getNumericValues(argsRaw)
      const fn = fnName.toUpperCase()
      if (fn === 'COUNT') return String(nums.length)
      if (!nums.length) return '0'
      if (fn === 'SUM') return String(nums.reduce((a, b) => a + b, 0))
      if (fn === 'AVG' || fn === 'AVERAGE')
        return String(nums.reduce((a, b) => a + b, 0) / nums.length)
      if (fn === 'MIN') return String(Math.min(...nums))
      if (fn === 'MAX') return String(Math.max(...nums))
      return '0'
    }
  )

  let hasCycle = false
  formula = formula.replace(/\b([A-Za-z]+\d+)\b/g, (_, cellRef: string) => {
    const evaluated = evaluateCell(cellRef.toUpperCase(), cells, nextVisited)
    if (evaluated === '#CICLO') {
      hasCycle = true
      return '0'
    }
    const num = Number(evaluated)
    return Number.isFinite(num) ? String(num) : '0'
  })
  if (hasCycle) return '#CICLO'

  const result = safeEvalArithmetic(formula)
  if (!Number.isFinite(result)) return '#ERRO'
  return Number.isInteger(result) ? String(result) : String(Number(result.toFixed(2)))
}

export function SpreadsheetBlock({
  source,
  onChange,
  readOnly = false
}: {
  source: string
  onChange?: (next: string) => void
  readOnly?: boolean
}) {
  const data = useMemo<SpreadsheetData>(() => {
    const parsed = safeParseJson<Partial<SpreadsheetData>>(source, {})
    const fallback = defaultSpreadsheet()
    return {
      title: typeof parsed.title === 'string' ? parsed.title : fallback.title,
      rows: typeof parsed.rows === 'number' && parsed.rows >= 2 ? Math.min(parsed.rows, 30) : fallback.rows,
      cols: typeof parsed.cols === 'number' && parsed.cols >= 2 ? Math.min(parsed.cols, 12) : fallback.cols,
      cells: parsed.cells && typeof parsed.cells === 'object' ? parsed.cells : fallback.cells
    }
  }, [source])

  const [selected, setSelected] = useState('A1')

  const commit = (next: SpreadsheetData) => {
    if (readOnly) return
    onChange?.(JSON.stringify(next, null, 2))
  }

  const updateCell = (ref: string, value: string) => {
    const nextCells = { ...data.cells }
    if (value === '') delete nextCells[ref]
    else nextCells[ref] = value
    commit({ ...data, cells: nextCells })
  }

  const exportCsv = () => {
    const lines: string[] = []
    for (let r = 0; r < data.rows; r++) {
      const rowVals: string[] = []
      for (let c = 0; c < data.cols; c++) {
        const ref = `${colIndexToLetter(c)}${r + 1}`
        const val = evaluateCell(ref, data.cells).replace(/"/g, '""')
        rowVals.push(`"${val}"`)
      }
      lines.push(rowVals.join(','))
    }
    void navigator.clipboard?.writeText(lines.join('\n')).catch(() => {})
  }

  return (
    <div className="studio-block" contentEditable={false} aria-label="Spreadsheet">
      <div className="studio-header">
        <input
          className="studio-title-input"
          value={data.title}
          readOnly={readOnly}
          aria-label="Título da planilha"
          onChange={(e) => commit({ ...data, title: e.target.value })}
        />
        <div className="studio-toolbar">
          {!readOnly && (
            <>
              <button
                type="button"
                className="studio-btn"
                onClick={() => commit({ ...data, rows: Math.min(30, data.rows + 1) })}
              >
                + Linha
              </button>
              <button
                type="button"
                className="studio-btn"
                onClick={() => commit({ ...data, cols: Math.min(12, data.cols + 1) })}
              >
                + Coluna
              </button>
            </>
          )}
          <button type="button" className="studio-btn" onClick={exportCsv}>
            Copiar CSV
          </button>
        </div>
      </div>

      <div className="studio-formula-bar">
        <span className="studio-formula-ref">{selected}</span>
        <input
          className="studio-input"
          style={{ flex: 1 }}
          placeholder="Valor ou fórmula (=SUM(B2:B4), =AVG(...), =C2*D2)"
          value={data.cells[selected] ?? ''}
          readOnly={readOnly}
          aria-label="Barra de fórmulas"
          onChange={(e) => updateCell(selected, e.target.value)}
        />
      </div>

      <div className="studio-sheet-wrap">
        <table className="studio-sheet">
          <thead>
            <tr>
              <th>#</th>
              {Array.from({ length: data.cols }, (_, c) => (
                <th key={c}>{colIndexToLetter(c)}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {Array.from({ length: data.rows }, (_, r) => (
              <tr key={r}>
                <th>{r + 1}</th>
                {Array.from({ length: data.cols }, (_, c) => {
                  const ref = `${colIndexToLetter(c)}${r + 1}`
                  const isSel = selected === ref
                  const raw = data.cells[ref] ?? ''
                  const display = isSel && !readOnly ? raw : evaluateCell(ref, data.cells)
                  return (
                    <td
                      key={ref}
                      className={isSel ? 'selected' : ''}
                      onClick={() => setSelected(ref)}
                    >
                      <input
                        className="studio-cell-input"
                        value={display}
                        readOnly={readOnly}
                        aria-label={`Célula ${ref}`}
                        onFocus={() => setSelected(ref)}
                        onChange={(e) => updateCell(ref, e.target.value)}
                      />
                    </td>
                  )
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}
