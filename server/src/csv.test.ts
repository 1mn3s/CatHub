import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  headers,
  parseCSV,
  csvFile,
  dateValue,
  numberValue
} from './modules/curriculum-import/csv.js'
import { validateSource } from './modules/curriculum-import/validation.js'
const source = () =>
  Object.fromEntries(
    headers.map((h) => [
      h,
      (
        {
          ID: '0001',
          Pilar: 'Tecnologia para o Senac',
          Área: 'Programação',
          Módulo: 'Lógica',
          'Tópico / objetivo específico': 'Funções e condições',
          'Nível do módulo': 'Básico',
          Frequência: '2x/semana',
          Prioridade: 'Alta',
          'Carga sugerida (h)': '1,5',
          Status: 'Estudando',
          'Domínio (0-100)': '25',
          'Evidência de aprendizagem': 'Código e testes',
          'Recurso base': 'https://example.com',
          'Revisão prevista': '29/02/2028',
          Observações: 'Texto com vírgula, aspas "duplas"\ne linha nova'
        } as any
      )[h] || ''
    ])
  ) as any
export const fixture = source
export const csv = (values: any[]) =>
  csvFile(
    headers,
    values.map((v) => headers.map((h) => v[h]))
  )
test('CSV UTF-8: BOM, acentos, aspas, vírgula decimal e multiline', () => {
  const value = source(),
    parsed = parseCSV(csv([value, value]))
  assert.equal(parsed.rows.length, 2)
  assert.deepEqual(parsed.rows[0].values, value)
  assert.equal(parsed.rows[0].line, 2)
  assert.equal(parsed.rows[1].line, 4)
  const safe = validateSource(parsed.rows[0].values)
  assert.equal(safe.externalId, '0001')
  assert.equal(safe.estimatedMinutes, 90)
  assert.equal(safe.review, '2028-02-29')
  assert.equal(safe.mastery, 25)
})
test('CSV aceita ponto e vírgula, cabeçalhos sem acento e CRLF', () => {
  const value = source()
  const text = [
    headers.map((h) => '"' + h.replaceAll('Área', 'Area') + '"').join(';'),
    headers.map((h) => '"' + value[h].replaceAll('"', '""') + '"').join(';')
  ].join('\r\n')
  assert.equal(parseCSV(text).delimiter, ';')
  assert.equal(parseCSV(text).rows[0].values.Área, 'Programação')
})
test('CSV rejeita sintaxe, cabeçalhos e valores ambíguos', () => {
  assert.throws(() => parseCSV('ID,Pilar\n1,x'))
  assert.throws(() => parseCSV(headers.join(',') + ',ID'))
  assert.throws(() => parseCSV(csv([source()]) + '"aberto'))
  assert.throws(() => dateValue('29/02/2027'))
  assert.throws(() => dateValue('31/04/2026'))
  assert.throws(() => numberValue('1.000,50', 0, 10000))
  assert.throws(() => numberValue('-2', 0, 100))
  assert.throws(() => validateSource({ ...source(), Status: 'Inventado' }))
  assert.throws(() => validateSource({ ...source(), 'Domínio (0-100)': '101' }))
  assert.throws(() => validateSource({ ...source(), Pilar: 'Outro pilar' }))
  assert.equal(dateValue(''), null)
  assert.equal(dateValue('9/2/2028'), '2028-02-09')
  assert.throws(() =>
    parseCSV(csvFile([...headers, ''], [[...headers.map((h) => source()[h]), 'sem cabeçalho']]))
  )
})

test('CSV portátil protege fórmulas sem modificar a origem', () => {
  const value = source()
  value['Tópico / objetivo específico'] = '=HYPERLINK("https://example.com")'
  const exported = csvFile(headers, [headers.map((h) => value[h])], true)
  assert.ok(parseCSV(exported).rows[0].values['Tópico / objetivo específico'].startsWith("'="))
  assert.ok(value['Tópico / objetivo específico'].startsWith('='))
  assert.equal(
    parseCSV(csv([source()]).replace('Domínio (0-100)', 'Domínio (0–100)')).rows.length,
    1
  )
})

test('Colunas adicionais e Unicode são preservados como texto', () => {
  const value = source()
  const parsed = parseCSV(
    csvFile(
      [...headers, 'Campo adicional'],
      [[...headers.map((h) => value[h]), '日本語 🔧 ä ação']]
    )
  )
  const validated = validateSource(parsed.rows[0].values)
  assert.equal((validated.source as any)['Campo adicional'], '日本語 🔧 ä ação')
})
