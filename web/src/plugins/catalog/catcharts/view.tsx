import { useEffect, useMemo, useRef, useState } from 'react'
import { Download, FilePlus2, PieChart } from 'lucide-react'
import * as echarts from 'echarts'
import type { PluginViewProps } from '../../sdk/types'
import { buildEChartsOption, parseChartCsv } from './service'
import type { ChartKind } from './service'

const DEFAULT_CHART_CSV = `Materia,Horas
Algoritmos,18
Calculo,24
Fisica,15
Quimica,12
Idiomas,20`

export default function CatChartsView({ config, host }: PluginViewProps) {
  const chartBoxRef = useRef<HTMLDivElement | null>(null)
  const chartInstanceRef = useRef<echarts.ECharts | null>(null)
  const [title, setTitle] = useState('Horas de Estudo por Matéria')
  const [kind, setKind] = useState<ChartKind>((config.defaultChartType as ChartKind) || 'bar')
  const [csv, setCsv] = useState(host.initialQuery && host.initialQuery.includes(',') ? host.initialQuery : DEFAULT_CHART_CSV)

  useEffect(() => {
    if (host.initialQuery && host.initialQuery.includes(',')) {
      setCsv(host.initialQuery)
    }
  }, [host.initialQuery])

  const parsed = useMemo(() => {
    try {
      return { data: parseChartCsv(csv), error: '' }
    } catch (err) {
      return { data: null, error: err instanceof Error ? err.message : 'Dados inválidos' }
    }
  }, [csv])

  useEffect(() => {
    if (!chartBoxRef.current) return
    const inst = echarts.init(chartBoxRef.current)
    chartInstanceRef.current = inst
    const onResize = () => inst.resize()
    window.addEventListener('resize', onResize)
    return () => {
      window.removeEventListener('resize', onResize)
      inst.dispose()
      chartInstanceRef.current = null
    }
  }, [])

  useEffect(() => {
    if (!chartInstanceRef.current || !parsed.data) return
    chartInstanceRef.current.clear()
    chartInstanceRef.current.setOption(buildEChartsOption(title, kind, parsed.data, host.theme === 'dark'))
  }, [title, kind, parsed.data, host.theme])

  const exportPng = () => {
    const inst = chartInstanceRef.current
    if (!inst) return
    const url = inst.getDataURL({ type: 'png', pixelRatio: 2, backgroundColor: host.theme === 'dark' ? '#0f172a' : '#ffffff' })
    const a = document.createElement('a')
    a.href = url
    a.download = 'catcharts-grafico.png'
    a.click()
  }

  return (
    <div className="eco-stack">
      <section className="hub-card eco-stack">
        <div className="hub-card-head">
          <h3><PieChart size={16} /> Estúdio de Gráficos (Apache ECharts · Offline)</h3>
          <div className="hub-actions">
            <button type="button" className="hub-btn primary sm" onClick={exportPng}>
              <Download size={14} /> Exportar PNG
            </button>
            <button
              type="button"
              className="hub-btn sm"
              disabled={!parsed.data}
              onClick={() =>
                void host.createNote(
                  `Gráfico: ${title}`,
                  `# ${title} (${kind})\n\n\`\`\`csv\n${csv}\n\`\`\``
                )
              }
            >
              <FilePlus2 size={14} /> Salvar Dados em Nota
            </button>
          </div>
        </div>

        <div className="fin-filters">
          <input type="text" className="fin-input" style={{ flex: '1 1 220px' }} value={title} onChange={(e) => setTitle(e.target.value)} />
          <select className="fin-select" value={kind} onChange={(e) => setKind(e.target.value as ChartKind)}>
            <option value="bar">Barras</option>
            <option value="line">Linhas</option>
            <option value="area">Área</option>
            <option value="pie">Pizza / Rosca</option>
            <option value="scatter">Dispersão</option>
            <option value="radar">Radar</option>
          </select>
        </div>
        {parsed.error && <div className="hub-alert">{parsed.error}</div>}
      </section>

      <div className="eco-split">
        <section className="hub-card">
          <label className="hub-field">
            <span>Dados CSV (Rótulo,Valor)</span>
            <textarea rows={12} className="eco-mono" value={csv} onChange={(e) => setCsv(e.target.value)} />
          </label>
        </section>
        <section className="hub-card">
          <div ref={chartBoxRef} style={{ width: '100%', height: 340 }} />
        </section>
      </div>
    </div>
  )
}
