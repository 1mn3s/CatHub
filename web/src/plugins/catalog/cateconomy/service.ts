export const BCB_SERIES_CATALOG = [
  { code: '432', name: 'Taxa Selic Meta (% a.a.)' },
  { code: '433', name: 'IPCA Mensal (%)' },
  { code: '12', name: 'CDI Diário (%)' },
  { code: '1', name: 'Dólar PTAX Venda (R$)' },
  { code: '189', name: 'IGP-M Mensal (%)' }
] as const

export type BcbDataPoint = {
  date: string
  value: number
}

export type IbgeState = {
  id: number
  sigla: string
  nome: string
  regiao: string
}

export function parseBcbSeriesResponse(jsonText: string): BcbDataPoint[] {
  const arr = JSON.parse(jsonText) as Array<{ data?: string; valor?: string }>
  if (!Array.isArray(arr)) return []
  return arr
    .map((r) => ({ date: r.data || '', value: Number(String(r.valor || '').replace(',', '.')) }))
    .filter((r) => r.date && Number.isFinite(r.value))
}

export function parseIbgeStatesResponse(jsonText: string): IbgeState[] {
  const arr = JSON.parse(jsonText) as Array<{
    id: number
    sigla: string
    nome: string
    regiao?: { nome?: string }
  }>
  if (!Array.isArray(arr)) return []
  return arr
    .map((s) => ({ id: s.id, sigla: s.sigla, nome: s.nome, regiao: s.regiao?.nome || '' }))
    .sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'))
}
