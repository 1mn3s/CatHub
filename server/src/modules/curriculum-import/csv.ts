import { AppError } from '../../http/errors.js'
export const headers = [
  'ID',
  'Pilar',
  'Área',
  'Módulo',
  'Tópico / objetivo específico',
  'Nível do módulo',
  'Frequência',
  'Prioridade',
  'Carga sugerida (h)',
  'Status',
  'Domínio (0-100)',
  'Evidência de aprendizagem',
  'Recurso base',
  'Revisão prevista',
  'Observações'
] as const
export const normalize = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[–—]/g, '-')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .replace(/\s*\/\s*/g, '/')
const fail = (s: string): never => {
  throw new AppError(s, 400)
}
export function parseCSV(input: string) {
  if (Buffer.byteLength(input) > 5 * 1024 * 1024) fail('CSV excede 5 MB')
  const text = input.replace(/^\uFEFF/, '')
  let quoted = false,
    commas = 0,
    semicolons = 0
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (c === '"') {
      if (quoted && text[i + 1] === '"') i++
      else quoted = !quoted
    } else if (!quoted) {
      if (c === '\n' || c === '\r') break
      if (c === ',') commas++
      if (c === ';') semicolons++
    }
  }
  const delimiter = semicolons > commas ? ';' : ','
  const records: Array<{ line: number; cells: string[] }> = []
  let cells: string[] = [],
    value = '',
    state: 'start' | 'plain' | 'quoted' | 'after' = 'start',
    line = 1,
    start = 1
  const cell = () => {
    cells.push(value)
    value = ''
    state = 'start'
  }
  const record = () => {
    cell()
    if (cells.some((s) => s.trim())) records.push({ line: start, cells })
    cells = []
    if (records.length > 10001) fail('CSV excede 10 mil linhas')
  }
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (state === 'quoted') {
      if (c === '"') {
        if (text[i + 1] === '"') {
          value += '"'
          i++
        } else state = 'after'
      } else {
        value += c
        if (c === '\n') line++
      }
      continue
    }
    if (c === delimiter) {
      cell()
      continue
    }
    if (c === '\r' || c === '\n') {
      if (c === '\r' && text[i + 1] === '\n') i++
      record()
      line++
      start = line
      continue
    }
    if (state === 'after') {
      if (c === ' ' || c === '\t') continue
      fail('Caractere após aspas na linha ' + line)
    }
    if (c === '"') {
      if (state !== 'start') fail('Aspas inválidas na linha ' + line)
      state = 'quoted'
      continue
    }
    value += c
    state = 'plain'
    if (value.length > 30000) fail('Campo muito grande na linha ' + line)
  }
  if (state === 'quoted') fail('Aspas não fechadas na linha ' + start)
  if (value || cells.length || state === 'after') record()
  if (!records.length) fail('CSV vazio')
  const keys = records[0].cells.map(normalize)
  if (new Set(keys.filter(Boolean)).size !== keys.filter(Boolean).length)
    fail('Cabeçalhos duplicados')
  for (const h of headers) if (!keys.includes(normalize(h))) fail('Cabeçalho ausente: ' + h)
  if (records.slice(1).some((r) => keys.some((key, i) => !key && r.cells[i]?.trim())))
    fail('Há valores em colunas sem cabeçalho')
  return {
    delimiter,
    rows: records.slice(1).map((r) => ({
      line: r.line,
      widthValid: r.cells.length === keys.length,
      values: Object.fromEntries([
        ...headers.map((h) => [h, r.cells[keys.indexOf(normalize(h))] ?? '']),
        ...records[0].cells.flatMap((h, i) =>
          h.trim() && !headers.some((known) => normalize(known) === keys[i])
            ? [[h.trim(), r.cells[i] ?? '']]
            : []
        )
      ]) as Record<(typeof headers)[number], string>
    }))
  }
}
export function csvFile(columns: readonly string[], rows: unknown[][], spreadsheetSafe = false) {
  const escape = (value: unknown) => {
    let v = String(value ?? '')
    if (spreadsheetSafe && /^[\s]*[=+@-]/.test(v)) v = "'" + v
    return '"' + v.replaceAll('"', '""') + '"'
  }
  return '\uFEFF' + [columns, ...rows].map((row) => row.map(escape).join(',')).join('\r\n') + '\r\n'
}
export function numberValue(
  value: string,
  min: number,
  max: number,
  optional = true
): number | null {
  const v = value.trim()
  if (!v && optional) return null
  if (!/^\d+(?:[.,]\d+)?$/.test(v)) fail('Número inválido: ' + value)
  const n = Number(v.replace(',', '.'))
  if (!Number.isFinite(n) || n < min || n > max) fail('Número fora do intervalo: ' + value)
  return n
}
export function dateValue(value: string) {
  const v = value.trim()
  if (!v) return null
  let iso = v
  if (/^\d{1,2}\/\d{1,2}\/\d{4}$/.test(v)) {
    const [d, m, y] = v.split('/')
    iso = `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`
  }
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(iso) ||
    !Number.isFinite(Date.parse(iso + 'T12:00:00Z')) ||
    new Date(iso + 'T12:00:00Z').toISOString().slice(0, 10) !== iso
  )
    fail('Data inválida: ' + value)
  return iso
}
