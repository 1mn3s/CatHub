import { useMemo, useState } from 'react'
import {
  defaultDashboard,
  makeId,
  safeParseJson,
  type DashboardData,
  type DashboardKpi
} from './types'

const ACCENTS: DashboardKpi['accent'][] = ['blue', 'green', 'purple', 'amber']

export function DashboardBlock({
  source,
  onChange,
  readOnly = false
}: {
  source: string
  onChange?: (next: string) => void
  readOnly?: boolean
}) {
  const data = useMemo<DashboardData>(() => {
    const parsed = safeParseJson<Partial<DashboardData>>(source, {})
    const fallback = defaultDashboard()
    return {
      title: typeof parsed.title === 'string' ? parsed.title : fallback.title,
      subtitle: typeof parsed.subtitle === 'string' ? parsed.subtitle : fallback.subtitle,
      kpis: Array.isArray(parsed.kpis) ? parsed.kpis : fallback.kpis,
      bars: Array.isArray(parsed.bars) ? parsed.bars : fallback.bars
    }
  }, [source])

  const [presenting, setPresenting] = useState(readOnly)

  const commit = (next: DashboardData) => {
    if (readOnly) return
    onChange?.(JSON.stringify(next, null, 2))
  }

  const addKpi = () => {
    commit({
      ...data,
      kpis: [
        ...data.kpis,
        {
          id: makeId('kpi'),
          label: 'Novo Indicador',
          value: '0',
          delta: '+0%',
          accent: ACCENTS[data.kpis.length % ACCENTS.length]
        }
      ]
    })
  }

  const addBar = () => {
    commit({
      ...data,
      bars: [
        ...data.bars,
        { id: makeId('bar'), label: 'Nova Meta', value: 50, target: 100 }
      ]
    })
  }

  return (
    <div className="studio-block" contentEditable={false} aria-label="Apresentação Dashboard">
      <div className="studio-header">
        <div>
          {presenting ? (
            <>
              <div style={{ fontWeight: 700, fontSize: '1.05rem' }}>{data.title}</div>
              <div style={{ fontSize: '0.78rem', opacity: 0.7 }}>{data.subtitle}</div>
            </>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
              <input
                className="studio-title-input"
                value={data.title}
                aria-label="Título do dashboard"
                onChange={(e) => commit({ ...data, title: e.target.value })}
              />
              <input
                className="studio-cell-input"
                style={{ fontSize: '0.78rem', opacity: 0.8 }}
                value={data.subtitle}
                placeholder="Subtítulo…"
                onChange={(e) => commit({ ...data, subtitle: e.target.value })}
              />
            </div>
          )}
        </div>
        {!readOnly && (
          <div className="studio-toolbar">
            <button
              type="button"
              className={`studio-btn ${presenting ? 'primary' : ''}`}
              onClick={() => setPresenting((p) => !p)}
            >
              {presenting ? 'Modo Edição' : 'Modo Apresentação'}
            </button>
            {!presenting && (
              <>
                <button type="button" className="studio-btn" onClick={addKpi}>
                  + KPI
                </button>
                <button type="button" className="studio-btn" onClick={addBar}>
                  + Barra
                </button>
              </>
            )}
          </div>
        )}
      </div>

      <div className="studio-dashboard-kpis">
        {data.kpis.map((kpi) => (
          <div key={kpi.id} className={`studio-kpi-card accent-${kpi.accent}`}>
            {presenting ? (
              <>
                <span className="studio-kpi-label">{kpi.label}</span>
                <span className="studio-kpi-value">{kpi.value}</span>
                <span className="studio-kpi-delta">{kpi.delta}</span>
              </>
            ) : (
              <>
                <div style={{ display: 'flex', justifyContent: 'space-between', gap: 4 }}>
                  <input
                    className="studio-cell-input"
                    style={{ fontSize: '0.76rem' }}
                    value={kpi.label}
                    onChange={(e) =>
                      commit({
                        ...data,
                        kpis: data.kpis.map((k) =>
                          k.id === kpi.id ? { ...k, label: e.target.value } : k
                        )
                      })
                    }
                  />
                  <button
                    type="button"
                    className="studio-btn danger"
                    style={{ padding: '0 4px' }}
                    aria-label="Remover KPI"
                    onClick={() =>
                      commit({ ...data, kpis: data.kpis.filter((k) => k.id !== kpi.id) })
                    }
                  >
                    ×
                  </button>
                </div>
                <input
                  className="studio-cell-input"
                  style={{ fontSize: '1.15rem', fontWeight: 700 }}
                  value={kpi.value}
                  onChange={(e) =>
                    commit({
                      ...data,
                      kpis: data.kpis.map((k) =>
                        k.id === kpi.id ? { ...k, value: e.target.value } : k
                      )
                    })
                  }
                />
                <input
                  className="studio-cell-input"
                  style={{ fontSize: '0.75rem', color: '#16a34a', fontWeight: 600 }}
                  value={kpi.delta}
                  onChange={(e) =>
                    commit({
                      ...data,
                      kpis: data.kpis.map((k) =>
                        k.id === kpi.id ? { ...k, delta: e.target.value } : k
                      )
                    })
                  }
                />
                <select className="studio-select" aria-label={`Cor do indicador ${kpi.label}`} value={kpi.accent} onChange={e => commit({ ...data, kpis: data.kpis.map(k => k.id === kpi.id ? { ...k, accent: e.target.value as DashboardKpi['accent'] } : k) })}>
                  <option value="blue">Azul</option><option value="green">Verde</option><option value="amber">Âmbar</option><option value="purple">Roxo</option>
                </select>
              </>
            )}
          </div>
        ))}
      </div>

      {data.bars.length > 0 && (
        <div className="studio-dashboard-bars">
          {data.bars.map((bar) => {
            const pct = Math.max(0, Math.min(100, Math.round((bar.value / (bar.target || 100)) * 100)))
            return (
              <div key={bar.id} style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                  {presenting ? (
                    <span style={{ fontWeight: 500 }}>{bar.label}</span>
                  ) : (
                    <input
                      className="studio-cell-input"
                      style={{ maxWidth: 200, fontWeight: 500 }}
                      value={bar.label}
                      onChange={(e) =>
                        commit({
                          ...data,
                          bars: data.bars.map((b) =>
                            b.id === bar.id ? { ...b, label: e.target.value } : b
                          )
                        })
                      }
                    />
                  )}
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                    {!presenting && <label className="studio-bar-target">Meta<input className="studio-input" type="number" min="0.01" step="any" aria-label={`Meta de ${bar.label}`} value={bar.target} onChange={e => { const target = Number(e.target.value); if (target > 0) commit({ ...data, bars: data.bars.map(b => b.id === bar.id ? { ...b, target } : b) }) }} /></label>}
                    {!presenting && (
                      <input
                        className="studio-input"
                        type="number"
                        style={{ width: 64 }}
                        value={bar.value}
                        aria-label={`Valor de ${bar.label}`}
                        onChange={(e) =>
                          commit({
                            ...data,
                            bars: data.bars.map((b) =>
                              b.id === bar.id ? { ...b, value: Number(e.target.value) || 0 } : b
                            )
                          })
                        }
                      />
                    )}
                    <span style={{ fontSize: '0.78rem', fontWeight: 600, minWidth: 36, textAlign: 'right' }}>
                      {pct}%
                    </span>
                    {!presenting && (
                      <button
                        type="button"
                        className="studio-btn danger"
                        style={{ padding: '0 5px' }}
                        aria-label="Remover barra"
                        onClick={() =>
                          commit({ ...data, bars: data.bars.filter((b) => b.id !== bar.id) })
                        }
                      >
                        ×
                      </button>
                    )}
                  </div>
                </div>
                <div className="studio-bar-track">
                  <div className="studio-bar-fill" style={{ width: `${pct}%` }} />
                </div>
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}
