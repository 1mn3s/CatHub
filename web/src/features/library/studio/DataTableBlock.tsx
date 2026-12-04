import { useMemo, useState } from 'react'
import { downloadFile } from './download'
import {
  defaultDataTable,
  makeId,
  safeParseJson,
  type DataTableColumnType,
  type DataTableData
} from './types'

const STATUS_OPTIONS = ['Pendente', 'Em progresso', 'Concluído', 'Bloqueado']

export function DataTableBlock({
  source,
  onChange,
  readOnly = false
}: {
  source: string
  onChange?: (next: string) => void
  readOnly?: boolean
}) {
  const data = useMemo<DataTableData>(() => {
    const parsed = safeParseJson<Partial<DataTableData>>(source, {})
    const fallback = defaultDataTable()
    return {
      title: typeof parsed.title === 'string' ? parsed.title : fallback.title,
      columns: Array.isArray(parsed.columns) && parsed.columns.length ? parsed.columns : fallback.columns,
      rows: Array.isArray(parsed.rows) ? parsed.rows : fallback.rows
    }
  }, [source])

  const [query, setQuery] = useState('')
  const [sortBy, setSortBy] = useState<{ colId: string; dir: 'asc' | 'desc' } | null>(null)
  const [newColName, setNewColName] = useState('')
  const [newColType, setNewColType] = useState<DataTableColumnType>('text')

  const commit = (next: DataTableData) => {
    if (readOnly) return
    onChange?.(JSON.stringify(next, null, 2))
  }

  const visibleRows = useMemo(() => {
    const q = query.trim().toLowerCase()
    let list = data.rows
    if (q) {
      list = list.filter((row) =>
        Object.values(row.cells).some((v) => String(v).toLowerCase().includes(q))
      )
    }
    if (sortBy) {
      const col = data.columns.find((c) => c.id === sortBy.colId)
      list = [...list].sort((a, b) => {
        const av = a.cells[sortBy.colId] ?? ''
        const bv = b.cells[sortBy.colId] ?? ''
        let cmp = 0
        if (col?.type === 'number') {
          cmp = (Number(av) || 0) - (Number(bv) || 0)
        } else if (col?.type === 'check') {
          cmp = Number(Boolean(av)) - Number(Boolean(bv))
        } else {
          cmp = String(av).localeCompare(String(bv), 'pt-BR')
        }
        return sortBy.dir === 'asc' ? cmp : -cmp
      })
    }
    return list
  }, [data.columns, data.rows, query, sortBy])

  const toggleSort = (colId: string) => {
    setSortBy((prev) => {
      if (!prev || prev.colId !== colId) return { colId, dir: 'asc' }
      if (prev.dir === 'asc') return { colId, dir: 'desc' }
      return null
    })
  }

  const addRow = () => {
    const cells: Record<string, string | boolean> = {}
    for (const col of data.columns) {
      cells[col.id] = col.type === 'check' ? false : col.type === 'status' ? 'Pendente' : ''
    }
    commit({ ...data, rows: [...data.rows, { id: makeId('r'), cells }] })
  }

  const addColumn = () => {
    const name = newColName.trim() || `Coluna ${data.columns.length + 1}`
    const id = makeId('c')
    commit({
      ...data,
      columns: [...data.columns, { id, name, type: newColType }],
      rows: data.rows.map((r) => ({
        ...r,
        cells: { ...r.cells, [id]: newColType === 'check' ? false : newColType === 'status' ? 'Pendente' : '' }
      }))
    })
    setNewColName('')
  }

  const updateCell = (rowId: string, colId: string, value: string | boolean) => {
    commit({
      ...data,
      rows: data.rows.map((r) => (r.id === rowId ? { ...r, cells: { ...r.cells, [colId]: value } } : r))
    })
  }

  const deleteRow = (rowId: string) => {
    commit({ ...data, rows: data.rows.filter((r) => r.id !== rowId) })
  }

  const deleteColumn = (colId: string) => {
    if (data.columns.length <= 1) return
    commit({
      ...data,
      columns: data.columns.filter((c) => c.id !== colId),
      rows: data.rows.map((r) => {
        const nextCells = { ...r.cells }
        delete nextCells[colId]
        return { ...r, cells: nextCells }
      })
    })
  }

  return (
    <div className="studio-block" contentEditable={false} aria-label="Tabela estruturada">
      <div className="studio-header">
        <input
          className="studio-title-input"
          value={data.title}
          readOnly={readOnly}
          aria-label="Título da tabela"
          onChange={(e) => commit({ ...data, title: e.target.value })}
        />
        <div className="studio-toolbar">
          <button type="button" className="studio-btn" onClick={() => {
            const quote = (value: unknown) => `"${String(value ?? '').replaceAll('"', '""')}"`
            downloadFile(`${data.title || 'tabela'}.csv`, '\uFEFF' + [data.columns.map(c => quote(c.name)).join(','), ...visibleRows.map(row => data.columns.map(c => quote(row.cells[c.id])).join(','))].join('\r\n'), 'text/csv;charset=utf-8')
          }}>Exportar CSV</button>
          <input
            className="studio-input"
            type="search"
            placeholder="Filtrar linhas…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          {!readOnly && (
            <>
              <button type="button" className="studio-btn primary" onClick={addRow}>
                + Linha
              </button>
              <input
                className="studio-input"
                placeholder="Nova coluna"
                value={newColName}
                onChange={(e) => setNewColName(e.target.value)}
                style={{ width: 110 }}
              />
              <select
                className="studio-select"
                value={newColType}
                aria-label="Tipo da nova coluna"
                onChange={(e) => setNewColType(e.target.value as DataTableColumnType)}
              >
                <option value="text">Texto</option>
                <option value="number">Número</option>
                <option value="status">Status</option>
                <option value="check">Check</option>
              </select>
              <button type="button" className="studio-btn" onClick={addColumn}>
                + Coluna
              </button>
            </>
          )}
        </div>
      </div>

      <div className="studio-datatable-wrap">
        <table className="studio-datatable">
          <thead>
            <tr>
              {data.columns.map((col) => (
                <th key={col.id}>
                  {!readOnly && <input className="studio-input studio-column-name" aria-label={`Nome da coluna ${col.name}`} value={col.name} onChange={e => commit({ ...data, columns: data.columns.map(c => c.id === col.id ? { ...c, name: e.target.value } : c) })} />}
                  <button type="button" className="sort-btn" onClick={() => toggleSort(col.id)}>
                    <span>{readOnly ? col.name : 'Ordenar'}</span>
                    {sortBy?.colId === col.id && <span>{sortBy.dir === 'asc' ? '↑' : '↓'}</span>}
                  </button>
                  {!readOnly && data.columns.length > 1 && (
                    <button
                      type="button"
                      className="studio-btn danger"
                      style={{ marginLeft: 6, padding: '1px 5px' }}
                      aria-label={`Remover coluna ${col.name}`}
                      onClick={() => deleteColumn(col.id)}
                    >
                      ×
                    </button>
                  )}
                </th>
              ))}
              {!readOnly && <th style={{ width: 42 }}>Ações</th>}
            </tr>
          </thead>
          <tbody>
            {visibleRows.map((row) => (
              <tr key={row.id}>
                {data.columns.map((col) => {
                  const val = row.cells[col.id]
                  if (col.type === 'check') {
                    return (
                      <td key={col.id} style={{ textAlign: 'center' }}>
                        <input
                          type="checkbox"
                          checked={Boolean(val)}
                          disabled={readOnly}
                          onChange={(e) => updateCell(row.id, col.id, e.target.checked)}
                        />
                      </td>
                    )
                  }
                  if (col.type === 'status') {
                    return (
                      <td key={col.id}>
                        <select
                          className="studio-status-pill"
                          value={String(val || 'Pendente')}
                          disabled={readOnly}
                          onChange={(e) => updateCell(row.id, col.id, e.target.value)}
                        >
                          {STATUS_OPTIONS.map((opt) => (
                            <option key={opt} value={opt}>
                              {opt}
                            </option>
                          ))}
                        </select>
                      </td>
                    )
                  }
                  return (
                    <td key={col.id}>
                      <input
                        className="studio-cell-input"
                        type={col.type === 'number' ? 'number' : 'text'}
                        step={col.type === 'number' ? 'any' : undefined}
                        aria-label={`${col.name}, linha ${data.rows.indexOf(row) + 1}`}
                        value={String(val ?? '')}
                        readOnly={readOnly}
                        onChange={(e) => updateCell(row.id, col.id, e.target.value)}
                      />
                    </td>
                  )
                })}
                {!readOnly && (
                  <td style={{ textAlign: 'center' }}>
                    <button
                      type="button"
                      className="studio-btn danger"
                      aria-label="Remover linha"
                      onClick={() => deleteRow(row.id)}
                    >
                      ×
                    </button>
                  </td>
                )}
              </tr>
            ))}
            {visibleRows.length === 0 && (
              <tr>
                <td colSpan={data.columns.length + (readOnly ? 0 : 1)} style={{ opacity: 0.65 }}>
                  Nenhuma linha encontrada.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  )
}
