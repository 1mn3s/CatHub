import { useState } from 'react'
import { BarChart3, FilePlus2, Play, Table2, Upload } from 'lucide-react'
import type { PluginViewProps } from '../../sdk/types'
import { getSqlJs } from '../catdatabase/service'
import { inspectColumnarBinaryHeader, parseCsvTable, tableToMarkdown } from './service'

const SAMPLE_CSV = `disciplina,area,horas,nota
Algoritmos,Computacao,18,9.4
Estruturas de Dados,Computacao,22,9.1
Calculo I,Matematica,25,8.3
Algebra Linear,Matematica,16,8.8
Termodinamica,Fisica,14,8.6
Mecanica,Fisica,19,9.0`

export default function CatDataView({ config, host }: PluginViewProps) {
  const [csvText, setCsvText] = useState(SAMPLE_CSV)
  const [sql, setSql] = useState('SELECT area, COUNT(*) AS materias, SUM(horas) AS total_horas, ROUND(AVG(nota), 2) AS media_nota FROM dataset GROUP BY area ORDER BY media_nota DESC;')
  const [columns, setColumns] = useState<string[]>([])
  const [rows, setRows] = useState<unknown[][]>([])
  const [binaryMeta, setBinaryMeta] = useState<string>('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const previewLimit = Number(config.previewLimit || 100)

  const runAnalyticalSql = async () => {
    setBusy(true)
    setError('')
    try {
      const parsed = parseCsvTable(csvText)
      const SQL = await getSqlJs()
      const db = new SQL.Database()
      try {
        const colDefs = parsed.columns.map((c) => `"${c}" ${parsed.types[c]}`).join(', ')
        db.run(`CREATE TABLE dataset (${colDefs});`)
        const placeholders = parsed.columns.map(() => '?').join(', ')
        const stmt = db.prepare(`INSERT INTO dataset VALUES (${placeholders});`)
        for (const row of parsed.rows) {
          stmt.run(parsed.columns.map((c) => row[c]))
        }
        stmt.free()
        const out = db.exec(sql)
        if (out[0]) {
          setColumns(out[0].columns)
          setRows(out[0].values.slice(0, previewLimit))
        } else {
          setColumns([])
          setRows([])
        }
      } finally {
        db.close()
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao executar SQL analítico.')
    } finally {
      setBusy(false)
    }
  }

  const handleFile = async (file: File | undefined) => {
    if (!file) return
    setError('')
    setBinaryMeta('')
    if (/\.(arrow|feather|parquet)$/i.test(file.name)) {
      const buf = await file.slice(0, 16).arrayBuffer()
      const info = inspectColumnarBinaryHeader(buf)
      setBinaryMeta(`${file.name}: formato detectado = ${info.format} (magic: ${info.magic}, ${file.size.toLocaleString('pt-BR')} bytes)`)
      return
    }
    setCsvText(await file.text())
  }

  return (
    <div className="eco-stack">
      <section className="hub-card eco-stack">
        <div className="hub-card-head">
          <h3><Table2 size={16} /> CatData — SQL Analítico Local (WASM / Arrow / DuckDB-ready)</h3>
          <label className="hub-btn sm" style={{ cursor: 'pointer' }}>
            <Upload size={14} /> Importar CSV / Arrow / Parquet
            <input type="file" accept=".csv,.tsv,.txt,.arrow,.feather,.parquet" hidden onChange={(e) => void handleFile(e.target.files?.[0])} />
          </label>
        </div>
        {binaryMeta && <div className="hub-badge accent">{binaryMeta}</div>}
        <div className="eco-split">
          <label className="hub-field">
            <span>Tabela CSV de entrada (carregada como tabela <code>dataset</code>)</span>
            <textarea rows={7} className="eco-mono" value={csvText} onChange={(e) => setCsvText(e.target.value)} />
          </label>
          <label className="hub-field">
            <span>Consulta SQL analítica</span>
            <textarea rows={7} className="eco-mono" value={sql} onChange={(e) => setSql(e.target.value)} />
          </label>
        </div>
        <div className="hub-actions">
          <button type="button" className="hub-btn primary sm" disabled={busy} onClick={() => void runAnalyticalSql()}>
            <Play size={14} /> {busy ? 'Executando…' : 'Executar Consulta Analítica'}
          </button>
          {columns.length >= 2 && rows.length > 0 && (
            <button
              type="button"
              className="hub-btn sm"
              onClick={() => {
                const csvForChart = [
                  `${columns[0]},${columns[columns.length - 1]}`,
                  ...rows.slice(0, 30).map((r) => `${String(r[0] ?? '').replace(/,/g, ' ')},${Number(r[r.length - 1]) || 0}`)
                ].join('\n')
                host.openPlugin('catdatastudio', csvForChart, 'catcharts')
              }}
            >
              <BarChart3 size={14} /> Plotar no CatCharts
            </button>
          )}
          {columns.length > 0 && (
            <button
              type="button"
              className="hub-btn sm"
              onClick={() =>
                void host.createNote(
                  'Análise Tabular (CatData)',
                  `# Análise SQL (CatData)\n\n\`\`\`sql\n${sql}\n\`\`\`\n\n${tableToMarkdown(columns, rows)}`
                )
              }
            >
              <FilePlus2 size={14} /> Exportar Tabela Markdown para Nota
            </button>
          )}
        </div>
        {error && <div className="hub-alert">{error}</div>}
      </section>

      {columns.length > 0 && (
        <section className="hub-card">
          <div className="eco-table-wrap">
            <table className="eco-table">
              <thead><tr>{columns.map((c) => <th key={c}>{c}</th>)}</tr></thead>
              <tbody>
                {rows.map((r, i) => (
                  <tr key={i}>{r.map((cell, ci) => <td key={ci} className="eco-mono">{String(cell ?? '')}</td>)}</tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  )
}
