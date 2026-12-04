import initSqlJs from 'sql.js'
import type { Database, QueryExecResult, SqlJsStatic } from 'sql.js'

let sqlPromise: Promise<SqlJsStatic> | null = null

export async function getSqlJs(): Promise<SqlJsStatic> {
  if (!sqlPromise) {
    sqlPromise = (async () => {
      const wasmMod = await import('sql.js/dist/sql-wasm.wasm?url')
      return initSqlJs({
        locateFile: () => wasmMod.default
      })
    })()
  }
  return sqlPromise
}

export const STARTER_SQL_SCHEMA = `CREATE TABLE estudos (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  disciplina TEXT NOT NULL,
  horas REAL NOT NULL,
  nota REAL NOT NULL
);
INSERT INTO estudos (disciplina, horas, nota) VALUES
  ('Algoritmos', 14.5, 9.2),
  ('Cálculo I', 18.0, 8.5),
  ('Banco de Dados', 11.0, 9.6),
  ('Redes', 9.5, 8.9);`

export function formatQueryResultAsCsv(result: QueryExecResult): string {
  const esc = (v: unknown) => {
    const s = v === null || v === undefined ? '' : String(v)
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
  }
  return [result.columns.join(','), ...result.values.map((row) => row.map(esc).join(','))].join('\n')
}

export function listSqliteTables(db: Database): string[] {
  const res = db.exec("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name;")
  return (res[0]?.values ?? []).map((r) => String(r[0]))
}
