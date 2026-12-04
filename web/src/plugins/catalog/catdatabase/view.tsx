import { useEffect, useRef, useState } from 'react'
import { Database as DbIcon, Download, FilePlus2, Play, Upload } from 'lucide-react'
import type { Database, QueryExecResult } from 'sql.js'
import type { PluginViewProps } from '../../sdk/types'
import { STARTER_SQL_SCHEMA, formatQueryResultAsCsv, getSqlJs, listSqliteTables } from './service'

export default function CatDatabaseView({ config, host }: PluginViewProps) {
  const dbRef = useRef<Database | null>(null)
  const [ready, setReady] = useState(false)
  const [tables, setTables] = useState<string[]>([])
  const [sql, setSql] = useState('SELECT disciplina, horas, nota FROM estudos ORDER BY nota DESC;')
  const [results, setResults] = useState<QueryExecResult[]>([])
  const [error, setError] = useState('')

  const maxRows = Number(config.maxRows || 200)

  const refreshTables = () => {
    if (!dbRef.current) return
    setTables(listSqliteTables(dbRef.current))
  }

  useEffect(() => {
    let mounted = true
    void getSqlJs()
      .then((SQL) => {
        if (!mounted) return
        const db = new SQL.Database()
        db.run(STARTER_SQL_SCHEMA)
        dbRef.current = db
        setTables(listSqliteTables(db))
        setResults(db.exec('SELECT disciplina, horas, nota FROM estudos ORDER BY nota DESC;'))
        setReady(true)
      })
      .catch((err) => {
        if (!mounted) return
        setError(err instanceof Error ? err.message : 'Falha ao inicializar SQL.js (WASM).')
      })
    return () => {
      mounted = false
      dbRef.current?.close()
      dbRef.current = null
    }
  }, [])

  const runSql = () => {
    if (!dbRef.current) return
    setError('')
    try {
      const out = dbRef.current.exec(sql)
      setResults(out)
      refreshTables()
      if (out.length === 0) host.notify('Comando SQL executado com sucesso.', 'ok')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro SQL.')
    }
  }

  const openDbFile = async (file: File | undefined) => {
    if (!file) return
    setError('')
    try {
      const SQL = await getSqlJs()
      const bytes = new Uint8Array(await file.arrayBuffer())
      dbRef.current?.close()
      const db = new SQL.Database(bytes)
      dbRef.current = db
      const tbls = listSqliteTables(db)
      setTables(tbls)
      if (tbls[0]) {
        const q = `SELECT * FROM "${tbls[0].replace(/"/g, '""')}" LIMIT 50;`
        setSql(q)
        setResults(db.exec(q))
      } else {
        setResults([])
      }
      host.notify(`Banco "${file.name}" aberto no SQLite WASM (${tbls.length} tabelas).`, 'ok')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Arquivo SQLite inválido.')
    }
  }

  const exportSqlite = () => {
    if (!dbRef.current) return
    const bytes = dbRef.current.export()
    const blob = new Blob([new Uint8Array(bytes)], { type: 'application/x-sqlite3' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = 'catdatabase.sqlite'
    a.click()
    URL.revokeObjectURL(url)
  }

  return (
    <div className="eco-stack">
      <section className="hub-card eco-stack">
        <div className="hub-card-head">
          <h3><DbIcon size={16} /> SQLite Studio (SQL.js WebAssembly · 100% Offline)</h3>
          <div className="hub-actions">
            <label className="hub-btn sm" style={{ cursor: 'pointer' }}>
              <Upload size={14} /> Abrir .sqlite/.db
              <input type="file" accept=".sqlite,.db,.sqlite3" hidden onChange={(e) => void openDbFile(e.target.files?.[0])} />
            </label>
            <button type="button" className="hub-btn sm" disabled={!ready} onClick={exportSqlite}>
              <Download size={14} /> Exportar .sqlite
            </button>
          </div>
        </div>

        <div className="hub-actions">
          <span className="hub-badge accent">Tabelas ({tables.length}):</span>
          {tables.map((t) => (
            <button
              key={t}
              type="button"
              className="hub-btn sm eco-mono"
              onClick={() => setSql(`SELECT * FROM "${t.replace(/"/g, '""')}" LIMIT 50;`)}
            >
              {t}
            </button>
          ))}
        </div>

        <textarea rows={5} className="fin-input eco-mono" style={{ height: 'auto', padding: 10 }} value={sql} onChange={(e) => setSql(e.target.value)} />
        <div className="hub-actions">
          <button type="button" className="hub-btn primary sm" disabled={!ready} onClick={runSql}>
            <Play size={14} /> Executar SQL
          </button>
          {results[0] && (
            <button
              type="button"
              className="hub-btn sm"
              onClick={() =>
                void host.createNote(
                  'Consulta SQL (CatDatabase)',
                  `# Resultado SQL\n\n\`\`\`sql\n${sql}\n\`\`\`\n\n\`\`\`csv\n${formatQueryResultAsCsv(results[0])}\n\`\`\``
                )
              }
            >
              <FilePlus2 size={14} /> Salvar em Nota
            </button>
          )}
        </div>
        {error && <div className="hub-alert">{error}</div>}
      </section>

      {results.map((res, idx) => (
        <section key={idx} className="hub-card eco-stack">
          <div className="hub-card-head">
            <h3>Resultado #{idx + 1} ({res.values.length} linhas)</h3>
          </div>
          <div className="eco-table-wrap">
            <table className="eco-table">
              <thead>
                <tr>{res.columns.map((c) => <th key={c}>{c}</th>)}</tr>
              </thead>
              <tbody>
                {res.values.slice(0, maxRows).map((row, rIdx) => (
                  <tr key={rIdx}>
                    {row.map((cell, cIdx) => (
                      <td key={cIdx} className="eco-mono">{cell === null ? 'NULL' : String(cell)}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ))}
    </div>
  )
}
