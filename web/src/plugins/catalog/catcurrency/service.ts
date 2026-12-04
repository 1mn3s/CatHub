export type CurrencyRatesSnapshot = {
  base: string
  date: string
  rates: Record<string, number>
}

export const COMMON_CURRENCIES = ['BRL', 'USD', 'EUR', 'GBP', 'JPY', 'CAD', 'CHF', 'AUD', 'MXN', 'CNY'] as const

export function parseFrankfurterLatest(jsonText: string): CurrencyRatesSnapshot {
  const data = JSON.parse(jsonText) as { base?: string; date?: string; rates?: Record<string, number> }
  if (!data.rates || typeof data.rates !== 'object') {
    throw new Error('Resposta inválida da API Frankfurter.')
  }
  return {
    base: data.base || 'EUR',
    date: data.date || '',
    rates: data.rates
  }
}

export function convertCurrency(
  amount: number,
  from: string,
  to: string,
  snapshot: CurrencyRatesSnapshot
): number {
  if (from === to) return amount
  const fromRate = from === snapshot.base ? 1 : snapshot.rates[from]
  const toRate = to === snapshot.base ? 1 : snapshot.rates[to]
  if (!fromRate || !toRate) throw new Error(`Moeda não encontrada na tabela (${from} → ${to}).`)
  return (amount / fromRate) * toRate
}
