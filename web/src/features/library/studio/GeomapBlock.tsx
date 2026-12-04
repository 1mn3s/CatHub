import { useMemo, useState } from 'react'
import { defaultGeomap, makeId, safeParseJson, type GeomapData, type GeomapPin } from './types'
import countries from './worldMap.json'

const REGION_VIEWBOX: Record<GeomapData['region'], string> = {
  world: '0 0 720 360',
  'south-america': '180 155 150 185',
  europe: '320 45 140 110',
  'north-america': '50 40 210 150',
  asia: '430 45 250 180'
}

const PIN_COLORS = ['#2563eb', '#16a34a', '#d97706', '#dc2626', '#7c3aed']

function lonLatToXY(lon: number, lat: number): [number, number] {
  const x = ((lon + 180) / 360) * 720
  const y = ((90 - lat) / 180) * 360
  return [x, y]
}

function xyToLonLat(x: number, y: number): [number, number] {
  const lon = Number(((x / 720) * 360 - 180).toFixed(2))
  const lat = Number((90 - (y / 360) * 180).toFixed(2))
  return [lon, lat]
}

export function GeomapBlock({
  source,
  onChange,
  readOnly = false
}: {
  source: string
  onChange?: (next: string) => void
  readOnly?: boolean
}) {
  const data = useMemo<GeomapData>(() => {
    const parsed = safeParseJson<Partial<GeomapData>>(source, {})
    const fallback = defaultGeomap()
    return {
      title: typeof parsed.title === 'string' ? parsed.title : fallback.title,
      region:
        parsed.region && parsed.region in REGION_VIEWBOX ? parsed.region : fallback.region,
      pins: Array.isArray(parsed.pins) ? parsed.pins : fallback.pins
    }
  }, [source])

  const [selectedId, setSelectedId] = useState<string | null>(data.pins[0]?.id ?? null)
  const [adding, setAdding] = useState(false)
  const [region, setRegion] = useState<GeomapData['region'] | null>(null)
  const visibleRegion = region || data.region

  const commit = (next: GeomapData) => {
    if (readOnly) return
    onChange?.(JSON.stringify(next, null, 2))
  }

  const handleMapClick = (e: React.MouseEvent<SVGSVGElement>) => {
    if (readOnly || !adding) return
    const svg = e.currentTarget
    const matrix = svg.getScreenCTM()
    if (!matrix) return
    const point = new DOMPoint(e.clientX, e.clientY).matrixTransform(matrix.inverse())
    const x = point.x, y = point.y
    if (x < 0 || x > 720 || y < 0 || y > 360) return
    const [lon, lat] = xyToLonLat(x, y)
    const pin: GeomapPin = {
      id: makeId('pin'),
      label: `Ponto ${data.pins.length + 1}`,
      lat,
      lon,
      color: PIN_COLORS[data.pins.length % PIN_COLORS.length],
      note: ''
    }
    commit({ ...data, pins: [...data.pins, pin] })
    setSelectedId(pin.id)
    setAdding(false)
  }

  const updatePin = (id: string, patch: Partial<GeomapPin>) => {
    commit({
      ...data,
      pins: data.pins.map((p) => (p.id === id ? { ...p, ...patch } : p))
    })
  }

  const deletePin = (id: string) => {
    commit({ ...data, pins: data.pins.filter((p) => p.id !== id) })
    if (selectedId === id) setSelectedId(null)
  }

  return (
    <div className="studio-block" contentEditable={false} aria-label="Geomapa interativo">
      <div className="studio-header">
        <input
          className="studio-title-input"
          value={data.title}
          readOnly={readOnly}
          aria-label="Título do geomapa"
          onChange={(e) => commit({ ...data, title: e.target.value })}
        />
        <div className="studio-toolbar">
          <select
            className="studio-select"
            aria-label="Região do mapa"
            value={visibleRegion}
            onChange={(e) =>
              readOnly ? setRegion(e.target.value as GeomapData['region']) : commit({ ...data, region: e.target.value as GeomapData['region'] })
            }
          >
            <option value="world">Mundo</option>
            <option value="south-america">América do Sul</option>
            <option value="north-america">América do Norte</option>
            <option value="europe">Europa</option>
            <option value="asia">Ásia</option>
          </select>
          {!readOnly && (
            <button type="button" className={`studio-btn ${adding ? 'primary' : ''}`} aria-pressed={adding} onClick={() => setAdding(v => !v)}>{adding ? 'Clique no local · Cancelar' : '+ Marcador no mapa'}</button>
          )}
        </div>
      </div>

      <div className="studio-geomap-layout">
        <div className="studio-geomap-stage">
          <svg
            className="studio-geomap-svg"
            viewBox={REGION_VIEWBOX[visibleRegion]}
            role="img"
            aria-label="Mapa geográfico com marcadores"
            onClick={handleMapClick}
          >
            <rect x="0" y="0" width="720" height="360" fill="#dbeafe" />
            {/* Graticule grid */}
            {[60, 120, 180, 240, 300].map((y) => (
              <line key={`lat-${y}`} x1="0" y1={y} x2="720" y2={y} stroke="#93c5fd" strokeWidth="0.6" strokeDasharray="3 3" />
            ))}
            {[120, 240, 360, 480, 600].map((x) => (
              <line key={`lon-${x}`} x1={x} y1="0" x2={x} y2="360" stroke="#93c5fd" strokeWidth="0.6" strokeDasharray="3 3" />
            ))}
            <g fill="#dcfce7" stroke="#86a79b" strokeWidth="0.5">
              {countries.map(country => <path key={country.name} d={country.path}><title>{country.name}</title></path>)}
            </g>
            {/* Pins */}
            {data.pins.map((pin) => {
              const [cx, cy] = lonLatToXY(pin.lon, pin.lat)
              const selected = pin.id === selectedId
              return (
                <g
                  key={pin.id}
                  onClick={(e) => {
                    e.stopPropagation()
                    setSelectedId(pin.id)
                  }}
                  style={{ cursor: 'pointer' }}
                  role="button"
                  tabIndex={0}
                  aria-label={`Selecionar ${pin.label}`}
                  onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setSelectedId(pin.id) } }}
                >
                  <circle
                    cx={cx}
                    cy={cy}
                    r={selected ? 7 : 5}
                    fill={pin.color}
                    stroke="#ffffff"
                    strokeWidth="2"
                  />
                  <text
                    x={cx + 8}
                    y={cy + 3}
                    fontSize="10"
                    fontWeight="600"
                    fill="#0f172a"
                  >
                    {pin.label}
                  </text>
                </g>
              )
            })}
          </svg>
        </div>

        <div className="studio-geomap-sidebar">
          {data.pins.map((pin) => (
            <div
              key={pin.id}
              className={`studio-pin-item ${pin.id === selectedId ? 'selected' : ''}`}
              onClick={() => setSelectedId(pin.id)}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <span
                  style={{
                    width: 10,
                    height: 10,
                    borderRadius: '50%',
                    background: pin.color,
                    flexShrink: 0
                  }}
                />
                <input
                  className="studio-cell-input"
                  style={{ fontWeight: 600 }}
                  value={pin.label}
                  aria-label={`Nome do marcador ${pin.id}`}
                  readOnly={readOnly}
                  onChange={(e) => updatePin(pin.id, { label: e.target.value })}
                />
                {!readOnly && (
                  <button
                    type="button"
                    className="studio-btn danger"
                    style={{ padding: '1px 5px' }}
                    aria-label={`Remover marcador ${pin.label}`}
                    onClick={(e) => {
                      e.stopPropagation()
                      deletePin(pin.id)
                    }}
                  >
                    ×
                  </button>
                )}
              </div>
              <div className="studio-pin-coordinates">
                <label>Latitude<input className="studio-input" type="number" min="-90" max="90" step="any" aria-label={`Latitude de ${pin.label}`} value={pin.lat} readOnly={readOnly} onChange={e => { const value = Number(e.target.value); if (Number.isFinite(value) && Math.abs(value) <= 90) updatePin(pin.id, { lat: value }) }} /></label>
                <label>Longitude<input className="studio-input" type="number" min="-180" max="180" step="any" aria-label={`Longitude de ${pin.label}`} value={pin.lon} readOnly={readOnly} onChange={e => { const value = Number(e.target.value); if (Number.isFinite(value) && Math.abs(value) <= 180) updatePin(pin.id, { lon: value }) }} /></label>
                {!readOnly && <input type="color" aria-label={`Cor de ${pin.label}`} value={pin.color} onChange={e => updatePin(pin.id, { color: e.target.value })} />}
              </div>
              <input
                className="studio-cell-input"
                aria-label={`Anotação de ${pin.label}`}
                placeholder="Nota do local…"
                value={pin.note}
                readOnly={readOnly}
                onChange={(e) => updatePin(pin.id, { note: e.target.value })}
              />
            </div>
          ))}
          {data.pins.length === 0 && (
            <div style={{ fontSize: '0.8rem', opacity: 0.65 }}>
              Nenhum marcador no mapa ainda.
            </div>
          )}
        </div>
      </div>
      <p className="studio-help">Mapa offline · <a href="https://www.naturalearthdata.com/about/terms-of-use/" target="_blank" rel="noopener noreferrer">Natural Earth</a> · {data.pins.length} marcadores</p>
    </div>
  )
}
