export type ChartKind = 'bar' | 'line' | 'area' | 'pie' | 'scatter' | 'radar'

export type ChartSeriesData = {
  labels: string[]
  seriesName: string
  values: number[]
}

export function parseChartCsv(raw: string): ChartSeriesData {
  const lines = raw
    .trim()
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)
  if (lines.length < 2) throw new Error('Informe cabeçalho e ao menos 1 linha (ex.: Mes,Horas).')
  const head = lines[0].split(',').map((s) => s.trim())
  const seriesName = head[1] || 'Valor'
  const labels: string[] = []
  const values: number[] = []
  for (let i = 1; i < lines.length; i++) {
    const [label, rawVal] = lines[i].split(',').map((s) => s.trim())
    const val = Number(rawVal)
    if (label && Number.isFinite(val)) {
      labels.push(label)
      values.push(val)
    }
  }
  if (labels.length === 0) throw new Error('Nenhuma linha numérica válida encontrada.')
  return { labels, seriesName, values }
}

export function buildEChartsOption(
  title: string,
  kind: ChartKind,
  data: ChartSeriesData,
  dark: boolean
): Record<string, unknown> {
  const textColor = dark ? '#e2e8f0' : '#1e293b'
  const base = {
    backgroundColor: 'transparent',
    title: { text: title, left: 'center', textStyle: { color: textColor, fontSize: 15 } },
    tooltip: { trigger: kind === 'pie' ? 'item' : 'axis' },
    textStyle: { color: textColor }
  }

  if (kind === 'pie') {
    return {
      ...base,
      series: [
        {
          name: data.seriesName,
          type: 'pie',
          radius: ['36%', '68%'],
          data: data.labels.map((name, i) => ({ name, value: data.values[i] }))
        }
      ]
    }
  }

  if (kind === 'radar') {
    const max = Math.max(1, ...data.values) * 1.15
    return {
      ...base,
      radar: { indicator: data.labels.map((name) => ({ name, max })) },
      series: [{ type: 'radar', data: [{ value: data.values, name: data.seriesName }] }]
    }
  }

  return {
    ...base,
    xAxis: { type: 'category', data: data.labels },
    yAxis: { type: 'value' },
    series: [
      {
        name: data.seriesName,
        type: kind === 'area' ? 'line' : kind,
        areaStyle: kind === 'area' ? {} : undefined,
        smooth: kind === 'line' || kind === 'area',
        data: data.values
      }
    ]
  }
}
