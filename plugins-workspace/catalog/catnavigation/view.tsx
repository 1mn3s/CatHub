import { useState } from 'react'
import { Download, FilePlus2, Navigation, Plus, Trash2 } from 'lucide-react'
import type { PluginViewProps } from '../../sdk/types'
import { buildGpxXml, computeOfflineRoute } from './service'
import type { Waypoint } from './service'

export default function CatNavigationView({ config, host }: PluginViewProps) {
  const [waypoints, setWaypoints] = useState<Waypoint[]>([
    { name: 'São Paulo', lat: -23.5505, lon: -46.6333 },
    { name: 'Campinas', lat: -22.9099, lon: -47.0626 }
  ])
  const [speedKmh, setSpeedKmh] = useState(Number(config.defaultSpeedKmh || 60))
  const [valhallaResult, setValhallaResult] = useState<{ engine: string; distanceKm: number; durationMin: number; steps: string[] } | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  const offline = computeOfflineRoute(waypoints, speedKmh)
  const valhallaBase = String(config.valhallaUrl || 'http://127.0.0.1:8002').replace(/\/$/, '')

  const computeRoadRoute = async () => {
    if (waypoints.length < 2) return
    setLoading(true)
    setError('')
    setValhallaResult(null)
    try {
      // 1. Tenta Valhalla local primeiro
      try {
        const res = await host.proxyFetch({
          url: `${valhallaBase}/route`,
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            locations: waypoints.map((w) => ({ lat: w.lat, lon: w.lon })),
            costing: 'auto',
            directions_options: { units: 'kilometers', language: 'pt-BR' }
          })
        })
        if (res.ok) {
          const data = JSON.parse(res.body) as {
            trip?: {
              summary?: { length?: number; time?: number }
              legs?: Array<{ maneuvers?: Array<{ instruction?: string }> }>
            }
          }
          if (data.trip?.summary) {
            setValhallaResult({
              engine: `Valhalla Local (${valhallaBase})`,
              distanceKm: data.trip.summary.length ?? 0,
              durationMin: (data.trip.summary.time ?? 0) / 60,
              steps: (data.trip.legs ?? []).flatMap((l) => (l.maneuvers ?? []).map((m) => m.instruction || '')).filter(Boolean)
            })
            return
          }
        }
      } catch {
        // Fallback OSRM public open-source router
      }

      const coords = waypoints.map((w) => `${w.lon},${w.lat}`).join(';')
      const osrmRes = await host.proxyFetch({
        url: `https://router.project-osrm.org/route/v1/driving/${coords}?overview=false&steps=true`
      })
      if (!osrmRes.ok) throw new Error(`OSRM HTTP ${osrmRes.status}`)
      const osrm = JSON.parse(osrmRes.body) as {
        routes?: Array<{
          distance: number
          duration: number
          legs?: Array<{ steps?: Array<{ name?: string; distance?: number }> }>
        }>
      }
      const route = osrm.routes?.[0]
      if (!route) throw new Error('Nenhuma rota viária encontrada.')
      setValhallaResult({
        engine: 'OSRM (Fallback aberto — Valhalla local offline)',
        distanceKm: route.distance / 1000,
        durationMin: route.duration / 60,
        steps: (route.legs ?? [])
          .flatMap((l) => (l.steps ?? []).map((s) => `${s.name || 'Via'} (${Math.round(s.distance || 0)} m)`))
          .slice(0, 25)
      })
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Falha no cálculo de rota viária; use o cálculo geodésico offline abaixo.')
    } finally {
      setLoading(false)
    }
  }

  const downloadGpx = () => {
    const blob = new Blob([buildGpxXml(waypoints)], { type: 'application/gpx+xml' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = 'cathub-rota.gpx'
    a.click()
    URL.revokeObjectURL(url)
  }

  return (
    <div className="eco-stack">
      <section className="hub-card eco-stack">
        <div className="hub-card-head">
          <h3>Pontos da Rota ({waypoints.length})</h3>
          <div className="hub-actions">
            <button
              type="button"
              className="hub-btn sm"
              onClick={() => setWaypoints((p) => [...p, { name: `Ponto ${p.length + 1}`, lat: -22.9, lon: -43.2 }])}
            >
              <Plus size={14} /> Ponto
            </button>
            <button type="button" className="hub-btn primary sm" disabled={loading} onClick={() => void computeRoadRoute()}>
              <Navigation size={14} /> {loading ? 'Calculando…' : 'Rota Viária (Valhalla / OSRM)'}
            </button>
            <button type="button" className="hub-btn sm" onClick={downloadGpx}>
              <Download size={14} /> GPX
            </button>
            <button
              type="button"
              className="hub-btn sm"
              onClick={() =>
                void host.createNote(
                  `Rota: ${waypoints[0]?.name || ''} → ${waypoints[waypoints.length - 1]?.name || ''}`,
                  `# Planejamento de Rota\n\n- **Distância geodésica offline:** ${offline.totalDistanceKm.toFixed(2)} km (~${Math.round(offline.totalMinutes)} min a ${speedKmh} km/h)\n${valhallaResult ? `- **Rota viária (${valhallaResult.engine}):** ${valhallaResult.distanceKm.toFixed(2)} km (~${Math.round(valhallaResult.durationMin)} min)\n` : ''}\n## Pontos\n${waypoints.map((w, i) => `${i + 1}. ${w.name} (${w.lat}, ${w.lon})`).join('\n')}`
                )
              }
            >
              <FilePlus2 size={14} /> Nota
            </button>
          </div>
        </div>

        <div className="eco-stack">
          {waypoints.map((w, i) => (
            <div key={i} className="fin-filters">
              <input
                type="text"
                className="fin-input"
                style={{ flex: '1 1 160px' }}
                value={w.name}
                onChange={(e) => setWaypoints((prev) => prev.map((x, idx) => (idx === i ? { ...x, name: e.target.value } : x)))}
              />
              <input
                type="number"
                step="0.0001"
                className="fin-input"
                style={{ width: 120 }}
                value={w.lat}
                onChange={(e) => setWaypoints((prev) => prev.map((x, idx) => (idx === i ? { ...x, lat: Number(e.target.value) } : x)))}
              />
              <input
                type="number"
                step="0.0001"
                className="fin-input"
                style={{ width: 120 }}
                value={w.lon}
                onChange={(e) => setWaypoints((prev) => prev.map((x, idx) => (idx === i ? { ...x, lon: Number(e.target.value) } : x)))}
              />
              <button type="button" className="hub-btn sm danger-ghost" onClick={() => setWaypoints((p) => p.filter((_, idx) => idx !== i))}>
                <Trash2 size={13} />
              </button>
            </div>
          ))}
        </div>
        <label className="hub-field" style={{ maxWidth: 220 }}>
          <span>Velocidade média offline (km/h)</span>
          <input type="number" min="1" value={speedKmh} onChange={(e) => setSpeedKmh(Number(e.target.value))} />
        </label>
        {error && <div className="hub-alert">{error}</div>}
      </section>

      <div className="eco-split">
        <section className="hub-card eco-stack">
          <h3>Rota Geodésica Local (100% Offline)</h3>
          <div className="hub-actions">
            <span className="hub-badge ok">{offline.totalDistanceKm.toFixed(2)} km</span>
            <span className="hub-badge accent">~{Math.round(offline.totalMinutes)} min</span>
          </div>
          <div className="eco-table-wrap">
            <table className="eco-table">
              <thead><tr><th>Trecho</th><th>Distância</th><th>Rumo</th><th>ETA</th></tr></thead>
              <tbody>
                {offline.legs.map((leg, idx) => (
                  <tr key={idx}>
                    <td>{leg.from} → {leg.to}</td>
                    <td>{leg.distanceKm.toFixed(2)} km</td>
                    <td>{Math.round(leg.bearingDeg)}° ({leg.compass})</td>
                    <td>{Math.round(leg.estimatedMinutes)} min</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <section className="hub-card eco-stack">
          <h3>Rota Viária (Valhalla / OSRM)</h3>
          {valhallaResult ? (
            <>
              <div className="hub-actions">
                <span className="hub-badge accent">{valhallaResult.engine}</span>
                <span className="hub-badge ok">{valhallaResult.distanceKm.toFixed(2)} km</span>
                <span className="hub-badge">{Math.round(valhallaResult.durationMin)} min</span>
              </div>
              <ol style={{ margin: 0, paddingLeft: 20, fontSize: '0.85rem', maxHeight: 260, overflow: 'auto' }}>
                {valhallaResult.steps.map((s, idx) => (
                  <li key={idx}>{s}</li>
                ))}
              </ol>
            </>
          ) : (
            <p className="plugin-desc">
              Clique em “Rota Viária” para consultar um motor Valhalla local (<code>{valhallaBase}</code>) ou o roteador aberto OSRM.
            </p>
          )}
        </section>
      </div>
    </div>
  )
}
