export type ChartRow = { label: string; value: number | null | undefined }

export const nonNegative = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value) && value >= 0

export function formatNumber(value: unknown, digits = 1) {
  return nonNegative(value) ? value.toLocaleString('pt-BR', { maximumFractionDigits: digits }) : '—'
}

export function percentage(part: unknown, total: unknown) {
  if (!nonNegative(part) || !nonNegative(total) || !total || part > total) return null
  return (part / total) * 100
}

export const summaryIndicators = [
  ['Horas realizadas registradas', 'performedHours'],
  ['Tópicos dominados', 'mastered'],
  ['Acertos entre avaliadas (%)', 'accuracy'],
  ['Revisões pendentes', 'reviewsPending'],
  ['Cursos', 'courses'],
  ['Tópicos', 'topics']
] as const
export const detailIndicators = [
  ['Disciplinas', 'subjects'],
  ['Módulos', 'modules'],
  ['Estudando', 'studying'],
  ['Pendentes (inclui revisar/pausa)', 'pending'],
  ['Horas planejadas', 'plannedHours'],
  ['Respostas registradas', 'answered'],
  ['Questões com erros no histórico', 'incorrectQuestions'],
  ['Revisões atrasadas', 'reviewsOverdue'],
  ['Projetos cadastrados', 'projects'],
  ['Certificações declaradas', 'certifications']
] as const

export function dashboardMetrics(counts: Record<string, unknown>, records: { kind: string }[]) {
  const values = {
    ...counts,
    projects: records.filter((row) => row.kind === 'project').length,
    certifications: records.filter((row) => row.kind === 'certification').length
  } as Record<string, unknown>
  if (!nonNegative(values.accuracy) || values.accuracy > 100) values.accuracy = null
  const map = (definitions: readonly (readonly [string, string])[]) =>
    definitions.map(([label, key]) => ({ label, value: values[key] }))
  return { summary: map(summaryIndicators), detail: map(detailIndicators) }
}

export function donutData(rows: ChartRow[]) {
  const positive = rows
    .filter((row): row is ChartRow & { value: number } => nonNegative(row.value) && row.value > 0)
    .sort((a, b) => b.value - a.value)
  const total = positive.reduce((sum, row) => sum + row.value, 0)
  if (!Number.isFinite(total)) return { total: null, segments: [] }
  const segments = positive.slice(0, 6)
  const other = positive.slice(6).reduce((sum, row) => sum + row.value, 0)
  if (other > 0) segments.push({ label: 'Outros', value: other })
  return { total, segments }
}
