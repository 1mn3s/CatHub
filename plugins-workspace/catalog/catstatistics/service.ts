import * as ss from 'simple-statistics'

export type DescriptiveStats = {
  count: number
  sum: number
  mean: number
  median: number
  mode: number
  min: number
  max: number
  variance: number
  stdDev: number
  q1: number
  q3: number
  iqr: number
  bins: Array<{ label: string; count: number }>
}

export function parseNumberSeries(raw: string): number[] {
  return raw
    .split(/[\s,;]+/)
    .map((s) => Number(s.trim()))
    .filter((n) => Number.isFinite(n))
}

export function computeDescriptiveStats(values: number[], binCount = 8): DescriptiveStats {
  if (values.length === 0) throw new Error('Informe ao menos um valor numérico.')
  const sorted = [...values].sort((a, b) => a - b)
  const min = sorted[0]
  const max = sorted[sorted.length - 1]
  const q1 = ss.quantileSorted(sorted, 0.25)
  const q3 = ss.quantileSorted(sorted, 0.75)

  const k = Math.max(2, Math.min(20, binCount))
  const span = max - min || 1
  const width = span / k
  const bins = Array.from({ length: k }, (_, i) => ({
    label: `${(min + i * width).toFixed(1)}–${(min + (i + 1) * width).toFixed(1)}`,
    count: 0
  }))
  for (const v of sorted) {
    const idx = Math.min(k - 1, Math.floor((v - min) / width))
    bins[idx].count++
  }

  return {
    count: values.length,
    sum: ss.sum(values),
    mean: ss.mean(values),
    median: ss.medianSorted(sorted),
    mode: ss.modeSorted(sorted),
    min,
    max,
    variance: ss.variance(values),
    stdDev: ss.standardDeviation(values),
    q1,
    q3,
    iqr: q3 - q1,
    bins
  }
}

export function computeLinearRegression(rawPairs: string): {
  pairs: Array<[number, number]>
  m: number
  b: number
  rSquared: number
  equation: string
} {
  const pairs: Array<[number, number]> = []
  for (const line of rawPairs.split(/\r?\n/)) {
    const parts = line.trim().split(/[\s,;]+/).map(Number)
    if (parts.length >= 2 && Number.isFinite(parts[0]) && Number.isFinite(parts[1])) {
      pairs.push([parts[0], parts[1]])
    }
  }
  if (pairs.length < 2) throw new Error('Informe ao menos 2 pares "x, y" (um por linha).')
  const reg = ss.linearRegression(pairs)
  const lineFn = ss.linearRegressionLine(reg)
  const rSquared = ss.rSquared(pairs, lineFn)
  return {
    pairs,
    m: reg.m,
    b: reg.b,
    rSquared,
    equation: `y = ${reg.m.toFixed(4)}x ${reg.b >= 0 ? '+' : '-'} ${Math.abs(reg.b).toFixed(4)}`
  }
}
