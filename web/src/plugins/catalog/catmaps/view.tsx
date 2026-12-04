import { useEffect, useRef, useState } from 'react'
import { FilePlus2, MapPin, Search, Trash2 } from 'lucide-react'
import * as maplibregl from 'maplibre-gl'
import 'maplibre-gl/dist/maplibre-gl.css'
import type { PluginViewProps } from '../../sdk/types'
import { haversineDistanceKm, parseNominatimResponse } from './service'
import type { GeoPoint } from './service'

export default function CatMapsView({ config, host }: PluginViewProps) {
  const mapRef = useRef<HTMLDivElement | null>(null)
  const mapInstanceRef = useRef<maplibregl.Map | null>(null)
  const markersRef = useRef<maplibregl.Marker[]>([])

  const [query, setQuery] = useState('')
  const [hits, setHits] = useState<GeoPoint[]>([])
  const [pins, setPins] = useState<GeoPoint[]>([
    {
      lat: Number(config.defaultLat ?? -23.5505),
      lon: Number(config.defaultLon ?? -46.6333),
      label: 'Ponto inicial'
    }
  ])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    if (!mapRef.current) return
    let map: maplibregl.Map | null = null
    try {
      map = new maplibregl.Map({
        container: mapRef.current,
        style: {
          version: 8,
          sources: {
            osm: {
              type: 'raster',
              tiles: ['https://tile.openstreetmap.org/{z}/{x}/{y}.png'],
              tileSize: 256,
              attribution: '© OpenStreetMap contributors'
            }
          },
          layers: [{ id: 'osm', type: 'raster', source: 'osm' }]
        },
        center: [Number(config.defaultLon ?? -46.6333), Number(config.defaultLat ?? -23.5505)],
        zoom: 11
      })
      map.addControl(new maplibregl.NavigationControl(), 'top-right')
      map.on('click', (ev) => {
        setPins((prev) => [
          ...prev,
          {
            lat: Number(ev.lngLat.lat.toFixed(5)),
            lon: Number(ev.lngLat.lng.toFixed(5)),
            label: `Marcador ${prev.length + 1}`
          }
        ])
      })
      mapInstanceRef.current = map
    } catch (err) {
      setError(err instanceof Error ? err.message : 'WebGL indisponível para renderizar MapLibre GL.')
    }
    return () => {
      markersRef.current.forEach((m) => m.remove())
      markersRef.current = []
      map?.remove()
      mapInstanceRef.current = null
    }
  }, [])

  useEffect(() => {
    const map = mapInstanceRef.current
    if (!map) return
    markersRef.current.forEach((m) => m.remove())
    markersRef.current = pins.map((p) => new maplibregl.Marker().setLngLat([p.lon, p.lat]).addTo(map))
  }, [pins])

  const searchPlace = async () => {
    if (!query.trim()) return
    setLoading(true)
    setError('')
    try {
      const res = await host.proxyFetch({
        url: `https://nominatim.openstreetmap.org/search?format=json&limit=6&q=${encodeURIComponent(query.trim())}`
      })
      if (!res.ok) throw new Error(`Nominatim HTTP ${res.status}`)
      const list = parseNominatimResponse(res.body)
      setHits(list)
      if (list[0]) focusPoint(list[0])
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Falha ao buscar lugar.')
    } finally {
      setLoading(false)
    }
  }

  const focusPoint = (p: GeoPoint) => {
    mapInstanceRef.current?.flyTo({ center: [p.lon, p.lat], zoom: 13 })
    setPins((prev) => [...prev, p])
  }

  let totalKm = 0
  for (let i = 1; i < pins.length; i++) {
    totalKm += haversineDistanceKm(pins[i - 1], pins[i])
  }

  const saveMapToNote = async () => {
    const lines = pins.map(
      (p, i) => `${i + 1}. **${p.label}** — \`${p.lat}, ${p.lon}\` ([OSM](https://www.openstreetmap.org/?mlat=${p.lat}&mlon=${p.lon}#map=14/${p.lat}/${p.lon}))`
    )
    await host.createNote(
      `Mapa CatMaps (${pins.length} pontos)`,
      `# Mapa e Coordenadas\n\n${lines.join('\n')}\n\n- **Distância geodésica acumulada:** ${totalKm.toFixed(2)} km\n`
    )
  }

  return (
    <div className="eco-stack">
      <section className="hub-card">
        <div className="fin-filters">
          <input
            type="search"
            className="fin-input"
            style={{ flex: '1 1 260px' }}
            placeholder="Buscar cidade, endereço ou ponto turístico (Nominatim / OSM)…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && void searchPlace()}
          />
          <button type="button" className="hub-btn primary" disabled={loading} onClick={() => void searchPlace()}>
            <Search size={15} /> {loading ? 'Buscando…' : 'Buscar'}
          </button>
          <button type="button" className="hub-btn sm" onClick={() => void saveMapToNote()}>
            <FilePlus2 size={14} /> Inserir em Nota
          </button>
        </div>
        {hits.length > 0 && (
          <div className="hub-actions" style={{ marginTop: 10 }}>
            {hits.map((h, i) => (
              <button key={i} type="button" className="hub-btn sm" onClick={() => focusPoint(h)}>
                <MapPin size={12} /> {h.label.slice(0, 42)}
              </button>
            ))}
          </div>
        )}
        {error && <div className="hub-alert" style={{ marginTop: 10 }}>{error}</div>}
      </section>

      <div className="eco-split">
        <section className="hub-card" style={{ padding: 0, overflow: 'hidden' }}>
          <div ref={mapRef} style={{ width: '100%', height: 420 }} />
        </section>

        <section className="hub-card eco-stack">
          <div className="hub-card-head">
            <h3>Marcadores ({pins.length}) · {totalKm.toFixed(2)} km</h3>
            <button type="button" className="hub-btn sm danger-ghost" onClick={() => setPins([])}>
              <Trash2 size={13} /> Limpar
            </button>
          </div>
          <p className="plugin-desc" style={{ fontSize: '0.82rem' }}>
            Clique no mapa para adicionar marcadores e calcular distâncias geodésicas offline (Haversine).
          </p>
          <div className="eco-table-wrap">
            <table className="eco-table">
              <thead>
                <tr><th>#</th><th>Local</th><th>Coordenadas</th></tr>
              </thead>
              <tbody>
                {pins.map((p, i) => (
                  <tr key={i}>
                    <td>{i + 1}</td>
                    <td>{p.label}</td>
                    <td className="eco-mono">{p.lat}, {p.lon}</td>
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
