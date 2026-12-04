import { useMemo, useState } from 'react'
import { defaultSpreadsheet, safeParseJson, type SpreadsheetData } from './types'

import { colIndexToLetter, evaluateCell } from './spreadsheetModel'
export { colIndexToLetter, evaluateCell } from './spreadsheetModel'
import { downloadFile } from './download'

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
      rows: typeof parsed.rows === 'number' && parsed.rows >= 2 ? Math.min(parsed.rows, 200) : fallback.rows,
      cols: typeof parsed.cols === 'number' && parsed.cols >= 2 ? Math.min(parsed.cols, 26) : fallback.cols,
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
    downloadFile(`${data.title || 'planilha'}.csv`, '\uFEFF' + lines.join('\r\n'), 'text/csv;charset=utf-8')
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
                disabled={data.rows >= 200}
                onClick={() => commit({ ...data, rows: Math.min(200, data.rows + 1) })}
              >
                + Linha
              </button>
              <button
                type="button"
                className="studio-btn"
                disabled={data.cols >= 26}
                onClick={() => commit({ ...data, cols: Math.min(26, data.cols + 1) })}
              >
                + Coluna
              </button>
            </>
          )}
          <button type="button" className="studio-btn" onClick={exportCsv}>
            Exportar CSV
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
                        onPaste={e => {
                          if (readOnly) return
                          const text = e.clipboardData.getData('text/plain')
                          if (!/[\t\n]/.test(text)) return
                          e.preventDefault()
                          const rows = text.replace(/\r/g, '').replace(/\n$/, '').split('\n').map(row => row.split('\t'))
                          if (r + rows.length > 200 || c + Math.max(...rows.map(row => row.length)) > 26) return
                          const cells = { ...data.cells }
                          rows.forEach((row, rowIndex) => row.forEach((value, colIndex) => { cells[`${colIndexToLetter(c + colIndex)}${r + rowIndex + 1}`] = value }))
                          commit({ ...data, cells, rows: Math.max(data.rows, r + rows.length), cols: Math.max(data.cols, c + Math.max(...rows.map(row => row.length))) })
                        }}
                        onKeyDown={e => {
                          if (!['Enter', 'ArrowDown', 'ArrowUp', 'Tab'].includes(e.key)) return
                          const nextRow = Math.min(data.rows - 1, Math.max(0, r + (e.key === 'ArrowUp' || (e.key === 'Enter' && e.shiftKey) ? -1 : e.key === 'Tab' ? 0 : 1)))
                          const nextCol = Math.min(data.cols - 1, Math.max(0, c + (e.key === 'Tab' ? e.shiftKey ? -1 : 1 : 0)))
                          if (nextRow === r && nextCol === c) return
                          e.preventDefault()
                          const nextRef = `${colIndexToLetter(nextCol)}${nextRow + 1}`
                          e.currentTarget.closest('table')?.querySelector<HTMLInputElement>(`[data-cell="${nextRef}"]`)?.focus()
                        }}
                        data-cell={ref}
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
