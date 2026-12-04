export type ParsedTable = {
  columns: string[]
  types: Record<string, 'INTEGER' | 'REAL' | 'TEXT'>
  rows: Array<Record<string, string | number>>
}

export function parseCsvTable(csvText: string): ParsedTable {
  const lines = csvText
    .trim()
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)
  if (lines.length < 2) throw new Error('CSV deve conter cabeçalho e ao menos uma linha de dados.')
  const delim = lines[0].includes(';') && !lines[0].includes(',') ? ';' : ','
  const splitRow = (line: string) => line.split(delim).map((c) => c.trim().replace(/^"|"$/g, ''))
  const columns = splitRow(lines[0]).map((c, idx) => c.replace(/[^a-zA-Z0-9_]/g, '_') || `col_${idx + 1}`)
  const rows: Array<Record<string, string | number>> = []

  for (let i = 1; i < lines.length; i++) {
    const vals = splitRow(lines[i])
    const obj: Record<string, string | number> = {}
    columns.forEach((col, cIdx) => {
      const raw = vals[cIdx] ?? ''
      const num = Number(raw)
      obj[col] = raw !== '' && Number.isFinite(num) ? num : raw
    })
    rows.push(obj)
  }

  const types: Record<string, 'INTEGER' | 'REAL' | 'TEXT'> = {}
  for (const col of columns) {
    const sample = rows.map((r) => r[col]).filter((v) => v !== '')
    if (sample.length > 0 && sample.every((v) => typeof v === 'number' && Number.isInteger(v))) {
      types[col] = 'INTEGER'
    } else if (sample.length > 0 && sample.every((v) => typeof v === 'number')) {
      types[col] = 'REAL'
    } else {
      types[col] = 'TEXT'
    }
  }
  return { columns, types, rows }
}

export function inspectColumnarBinaryHeader(buffer: ArrayBuffer): {
  format: 'Apache Arrow IPC' | 'Apache Parquet' | 'Desconhecido'
  magic: string
  byteLength: number
} {
  const bytes = new Uint8Array(buffer)
  const head6 = new TextDecoder().decode(bytes.slice(0, 6))
  const head4 = new TextDecoder().decode(bytes.slice(0, 4))
  if (head6 === 'ARROW1') return { format: 'Apache Arrow IPC', magic: 'ARROW1', byteLength: buffer.byteLength }
  if (head4 === 'PAR1') return { format: 'Apache Parquet', magic: 'PAR1', byteLength: buffer.byteLength }
  return { format: 'Desconhecido', magic: head4, byteLength: buffer.byteLength }
}

export function tableToMarkdown(columns: string[], rows: unknown[][]): string {
  const header = `| ${columns.join(' | ')} |`
  const sep = `| ${columns.map(() => '---').join(' | ')} |`
  const body = rows.map((r) => `| ${r.map((v) => String(v ?? '')).join(' | ')} |`).join('\n')
  return `${header}\n${sep}\n${body}`
}
