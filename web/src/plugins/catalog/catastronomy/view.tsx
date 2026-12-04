import { useMemo, useState } from 'react'
import { FilePlus2, Sparkles } from 'lucide-react'
import type { PluginViewProps } from '../../sdk/types'
import { computeAstronomySnapshot } from './service'

export default function CatAstronomyView({ config, host }: PluginViewProps) {
  const [lat, setLat] = useState(Number(config.latitude ?? -23.5505))
  const [lon, setLon] = useState(Number(config.longitude ?? -46.6333))
  const [dateStr, setDateStr] = useState(() => new Date().toISOString().slice(0, 16))

  const snapshot = useMemo(() => {
    const parsed = new Date(dateStr)
    const safeDate = Number.isNaN(parsed.getTime()) ? new Date() : parsed
    return computeAstronomySnapshot(safeDate, lat, lon)
  }, [dateStr, lat, lon])

  const saveObservation = async () => {
    const rows = snapshot.bodies
      .map((b) => `| ${b.name} | ${b.altitude}° | ${b.azimuth}° | ${b.distanceAu} UA | ${b.visible ? 'Acima do horizonte' : 'Abaixo'} |`)
      .join('\n')
    await host.createNote(
      `Observação Celeste (${dateStr.slice(0, 10)})`,
      `# Efemérides Astronômicas (CatAstronomy)\n\n- **Observador:** ${lat}, ${lon}\n- **Data UTC:** ${snapshot.dateIso}\n- **Lua:** ${snapshot.moonPhaseName} (${snapshot.moonIlluminationPct}% iluminada)\n- **Próximo Eclipse Lunar:** ${snapshot.nextLunarEclipseIso ?? 'N/A'}\n\n| Astro | Altitude | Azimute | Distância | Visibilidade |\n|---|---|---|---|---|\n${rows}`
    )
  }

  return (
    <div className="eco-stack">
      <section className="hub-card">
        <div className="fin-filters">
          <label className="hub-field">
            <span>Latitude</span>
            <input type="number" step="0.01" value={lat} onChange={(e) => setLat(Number(e.target.value))} />
          </label>
          <label className="hub-field">
            <span>Longitude</span>
            <input type="number" step="0.01" value={lon} onChange={(e) => setLon(Number(e.target.value))} />
          </label>
          <label className="hub-field">
            <span>Data e Hora</span>
            <input type="datetime-local" value={dateStr} onChange={(e) => setDateStr(e.target.value)} />
          </label>
          <button type="button" className="hub-btn primary sm" onClick={() => void saveObservation()}>
            <FilePlus2 size={14} /> Salvar Observação em Nota
          </button>
        </div>
      </section>

      <section className="hub-kpi-grid">
        <div className="hub-kpi">
          <div className="hub-kpi-label"><Sparkles size={14} /> Fase Lunar</div>
          <div className="hub-kpi-value">{snapshot.moonPhaseName}</div>
          <div className="hub-kpi-sub">{snapshot.moonIlluminationPct}% iluminada ({snapshot.moonPhaseAngle}°)</div>
        </div>
        <div className="hub-kpi">
          <div className="hub-kpi-label">Astros Acima do Horizonte</div>
          <div className="hub-kpi-value">{snapshot.bodies.filter((b) => b.visible).length} / {snapshot.bodies.length}</div>
          <div className="hub-kpi-sub">Cálculo VSOP87 100% offline</div>
        </div>
        <div className="hub-kpi">
          <div className="hub-kpi-label">Próximo Eclipse Lunar</div>
          <div className="hub-kpi-value" style={{ fontSize: '1.05rem' }}>
            {snapshot.nextLunarEclipseIso ? snapshot.nextLunarEclipseIso.slice(0, 10) : '—'}
          </div>
          <div className="hub-kpi-sub">Astronomy Engine</div>
        </div>
      </section>

      <div className="eco-split">
        <section className="hub-card">
          <h3 style={{ marginTop: 0 }}>Mapa Celeste Polar (Acima do Horizonte)</h3>
          <svg viewBox="-120 -120 240 240" style={{ width: '100%', maxWidth: 340, display: 'block', margin: '0 auto' }}>
            <circle cx="0" cy="0" r="100" fill="var(--surface2)" stroke="var(--border)" />
            <circle cx="0" cy="0" r="66" fill="none" stroke="var(--border)" strokeDasharray="3 3" />
            <circle cx="0" cy="0" r="33" fill="none" stroke="var(--border)" strokeDasharray="3 3" />
            <text x="0" y="-105" textAnchor="middle" fontSize="10" fill="var(--muted)">N</text>
            <text x="0" y="114" textAnchor="middle" fontSize="10" fill="var(--muted)">S</text>
            <text x="108" y="4" textAnchor="middle" fontSize="10" fill="var(--muted)">L</text>
            <text x="-108" y="4" textAnchor="middle" fontSize="10" fill="var(--muted)">O</text>
            {snapshot.bodies
              .filter((b) => b.visible)
              .map((b) => {
                const r = ((90 - b.altitude) / 90) * 100
                const rad = ((b.azimuth - 90) * Math.PI) / 180
                const x = r * Math.cos(rad)
                const y = r * Math.sin(rad)
                return (
                  <g key={b.name}>
                    <circle cx={x} cy={y} r={b.name === 'Sol' ? 6 : b.name === 'Lua' ? 5 : 3.5} fill={b.name === 'Sol' ? '#f59e0b' : 'var(--accent)'} />
                    <text x={x + 6} y={y + 3} fontSize="8.5" fill="var(--text)">{b.name}</text>
                  </g>
                )
              })}
          </svg>
        </section>

        <section className="hub-card">
          <h3 style={{ marginTop: 0 }}>Efemérides do Sistema Solar</h3>
          <div className="eco-table-wrap">
            <table className="eco-table">
              <thead><tr><th>Astro</th><th>Alt</th><th>Az</th><th>Dist (UA)</th><th>Status</th></tr></thead>
              <tbody>
                {snapshot.bodies.map((b) => (
                  <tr key={b.name}>
                    <td><strong>{b.name}</strong></td>
                    <td>{b.altitude}°</td>
                    <td>{b.azimuth}°</td>
                    <td>{b.distanceAu}</td>
                    <td><span className={`hub-badge ${b.visible ? 'ok' : ''}`}>{b.visible ? 'Visível' : 'Abaixo'}</span></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      </div>
    </div>
  )
}
