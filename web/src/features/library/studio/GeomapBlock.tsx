import { fetchWithProfile } from '../../../api'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import L from 'leaflet'
import 'leaflet/dist/leaflet.css'
import { Crosshair, Globe, Layers, MapPin, Maximize2, Navigation, Search, X } from 'lucide-react'
import { defaultGeomap, makeId, safeParseJson, type GeomapData, type GeomapPin } from './types'
import countries from './worldMap.json'

type MapStyle = 'streets' | 'dark' | 'satellite' | 'offline'

type SearchResult = {
  place_id: number
  display_name: string
  lat: string
  lon: string
}

const REGION_VIEWBOX: Record<GeomapData['region'], string> = {
  world: '0 0 720 360',
  'south-america': '180 155 150 185',
  europe: '320 45 140 110',
  'north-america': '50 40 210 150',
  asia: '430 45 250 180'
}

const REGION_LEAFLET: Record<GeomapData['region'], { center: [number, number]; zoom: number }> = {
  world: { center: [18, 0], zoom: 2 },
  'south-america': { center: [-16, -58], zoom: 3 },
  'north-america': { center: [42, -98], zoom: 3 },
  europe: { center: [50, 12], zoom: 4 },
  asia: { center: [32, 95], zoom: 3 }
}

const TILE_LAYERS: Record<
  Exclude<MapStyle, 'offline'>,
  { url: string; attribution: string; maxZoom: number; subdomains?: string }
> = {
  streets: {
    url: 'https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png',
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap</a> &copy; <a href="https://carto.com/attributions" target="_blank" rel="noopener noreferrer">CARTO</a>',
    maxZoom: 19,
    subdomains: 'abcd'
  },
  dark: {
    url: 'https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png',
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap</a> &copy; <a href="https://carto.com/attributions" target="_blank" rel="noopener noreferrer">CARTO</a>',
    maxZoom: 19,
    subdomains: 'abcd'
  },
  satellite: {
    url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
    attribution: 'Tiles &copy; Esri &mdash; Source: Esri, Maxar, Earthstar Geographics',
    maxZoom: 18
  }
}

const PIN_COLORS = ['#2563eb', '#16a34a', '#d97706', '#dc2626', '#7c3aed', '#0891b2']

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

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

function createPinIcon(pin: GeomapPin, selected: boolean): L.DivIcon {
  const size = selected ? 26 : 20
  return L.divIcon({
    className: `studio-leaflet-pin-wrap ${selected ? 'is-selected' : ''}`,
    iconSize: [size, size],
    iconAnchor: [size / 2, size / 2],
    popupAnchor: [0, -size / 2 - 4],
    html: `<span class="studio-leaflet-pin" style="--pin-color:${escapeHtml(pin.color)}"></span>`
  })
}

function initialMapStyle(): MapStyle {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return 'offline'
  if (typeof document !== 'undefined' && document.documentElement.dataset.theme === 'dark') {
    return 'dark'
  }
  return 'streets'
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
  const [mapStyle, setMapStyle] = useState<MapStyle>(initialMapStyle)
  const [hoverCoords, setHoverCoords] = useState<{ lat: number; lon: number } | null>(null)
  const [searchQuery, setSearchQuery] = useState('')
  const [searchResults, setSearchResults] = useState<SearchResult[]>([])
  const [searching, setSearching] = useState(false)
  const [searchError, setSearchError] = useState('')

  const visibleRegion = region || data.region
  const mapContainerRef = useRef<HTMLDivElement | null>(null)
  const mapRef = useRef<L.Map | null>(null)
  const tileLayerRef = useRef<L.TileLayer | null>(null)
  const markersRef = useRef<Map<string, L.Marker>>(new Map())

  const latestDataRef = useRef(data)
  latestDataRef.current = data
  const addingRef = useRef(adding)
  addingRef.current = adding
  const readOnlyRef = useRef(readOnly)
  readOnlyRef.current = readOnly

  const commit = useCallback(
    (next: GeomapData) => {
      if (readOnlyRef.current) return
      onChange?.(JSON.stringify(next, null, 2))
    },
    [onChange]
  )

  const addPinAt = useCallback(
    (lat: number, lon: number, label?: string, note?: string) => {
      if (readOnlyRef.current) return
      const curr = latestDataRef.current
      const pin: GeomapPin = {
        id: makeId('pin'),
        label: label || `Ponto ${curr.pins.length + 1}`,
        lat: Number(lat.toFixed(4)),
        lon: Number(lon.toFixed(4)),
        color: PIN_COLORS[curr.pins.length % PIN_COLORS.length],
        note: note || ''
      }
      commit({ ...curr, pins: [...curr.pins, pin] })
      setSelectedId(pin.id)
      setAdding(false)
    },
    [commit]
  )

  const updatePin = useCallback(
    (id: string, patch: Partial<GeomapPin>) => {
      const curr = latestDataRef.current
      commit({
        ...curr,
        pins: curr.pins.map((p) => (p.id === id ? { ...p, ...patch } : p))
      })
    },
    [commit]
  )

  const deletePin = useCallback(
    (id: string) => {
      const curr = latestDataRef.current
      commit({ ...curr, pins: curr.pins.filter((p) => p.id !== id) })
      setSelectedId((prev) => (prev === id ? null : prev))
    },
    [commit]
  )

  // Initialize Leaflet map when not in offline SVG mode
  useEffect(() => {
    if (mapStyle === 'offline') {
      if (mapRef.current) {
        mapRef.current.remove()
        mapRef.current = null
        tileLayerRef.current = null
        markersRef.current.clear()
      }
      return
    }
    const container = mapContainerRef.current
    if (!container || mapRef.current) return

    const view = REGION_LEAFLET[visibleRegion]
    const map = L.map(container, {
      center: view.center,
      zoom: view.zoom,
      minZoom: 2,
      maxZoom: 19,
      worldCopyJump: true,
      zoomControl: true
    })

    map.on('click', (e: L.LeafletMouseEvent) => {
      if (!addingRef.current || readOnlyRef.current) return
      addPinAt(e.latlng.lat, e.latlng.lng)
    })

    map.on('mousemove', (e: L.LeafletMouseEvent) => {
      setHoverCoords({
        lat: Number(e.latlng.lat.toFixed(3)),
        lon: Number(e.latlng.lng.toFixed(3))
      })
    })

    map.on('mouseout', () => setHoverCoords(null))

    const ro = new ResizeObserver(() => {
      map.invalidateSize()
    })
    ro.observe(container)

    mapRef.current = map

    return () => {
      ro.disconnect()
      map.remove()
      mapRef.current = null
      tileLayerRef.current = null
      markersRef.current.clear()
    }
  }, [mapStyle, addPinAt])

  // Update tile layer when mapStyle changes
  useEffect(() => {
    const map = mapRef.current
    if (!map || mapStyle === 'offline') return
    if (tileLayerRef.current) {
      map.removeLayer(tileLayerRef.current)
      tileLayerRef.current = null
    }
    const cfg = TILE_LAYERS[mapStyle]
    const layer = L.tileLayer(cfg.url, {
      attribution: cfg.attribution,
      maxZoom: cfg.maxZoom,
      ...(cfg.subdomains ? { subdomains: cfg.subdomains } : {})
    })
    layer.addTo(map)
    tileLayerRef.current = layer
  }, [mapStyle])

  // Sync markers on Leaflet map
  useEffect(() => {
    const map = mapRef.current
    if (!map || mapStyle === 'offline') return

    const currentIds = new Set(data.pins.map((p) => p.id))
    for (const [id, marker] of markersRef.current.entries()) {
      if (!currentIds.has(id)) {
        marker.remove()
        markersRef.current.delete(id)
      }
    }

    for (const pin of data.pins) {
      const isSelected = pin.id === selectedId
      const existing = markersRef.current.get(pin.id)
      const popupHtml = `
        <div class="studio-leaflet-popup">
          <strong>${escapeHtml(pin.label)}</strong>
          ${pin.note ? `<p>${escapeHtml(pin.note)}</p>` : ''}
          <small>${pin.lat.toFixed(3)}, ${pin.lon.toFixed(3)}</small>
        </div>
      `
      if (existing) {
        existing.setLatLng([pin.lat, pin.lon])
        existing.setIcon(createPinIcon(pin, isSelected))
        existing.setPopupContent(popupHtml)
        existing.setTooltipContent(pin.label)
      } else {
        const marker = L.marker([pin.lat, pin.lon], {
          icon: createPinIcon(pin, isSelected),
          draggable: !readOnly
        }).addTo(map)

        marker.bindTooltip(pin.label, {
          direction: 'top',
          offset: [0, -12],
          className: 'studio-leaflet-tooltip'
        })
        marker.bindPopup(popupHtml, { closeButton: true, className: 'studio-leaflet-popup-shell' })

        marker.on('click', () => {
          setSelectedId(pin.id)
        })

        if (!readOnly) {
          marker.on('dragend', () => {
            const pos = marker.getLatLng()
            updatePin(pin.id, {
              lat: Number(pos.lat.toFixed(4)),
              lon: Number(pos.lng.toFixed(4))
            })
          })
        }

        markersRef.current.set(pin.id, marker)
      }
    }
  }, [data.pins, selectedId, mapStyle, readOnly, updatePin])

  const flyToRegion = (nextRegion: GeomapData['region']) => {
    if (readOnly) setRegion(nextRegion)
    else commit({ ...data, region: nextRegion })
    const map = mapRef.current
    if (map) {
      const v = REGION_LEAFLET[nextRegion]
      map.flyTo(v.center, v.zoom, { duration: 0.7 })
    }
  }

  const fitAllPins = () => {
    const map = mapRef.current
    if (!map || data.pins.length === 0) return
    if (data.pins.length === 1) {
      map.flyTo([data.pins[0].lat, data.pins[0].lon], 7, { duration: 0.65 })
      return
    }
    const bounds = L.latLngBounds(data.pins.map((p) => [p.lat, p.lon] as [number, number]))
    map.fitBounds(bounds, { padding: [44, 44], maxZoom: 12 })
  }

  const focusPin = (pin: GeomapPin) => {
    setSelectedId(pin.id)
    const map = mapRef.current
    if (map) {
      map.flyTo([pin.lat, pin.lon], Math.max(map.getZoom(), 6), { duration: 0.6 })
      const marker = markersRef.current.get(pin.id)
      marker?.openPopup()
    }
  }

  const handleSearch = async (e: React.FormEvent) => {
    e.preventDefault()
    const q = searchQuery.trim()
    if (!q) return
    setSearching(true)
    setSearchError('')
    try {
      const res = await fetchWithProfile(
        `https://nominatim.openstreetmap.org/search?format=json&limit=5&q=${encodeURIComponent(q)}`,
        { headers: { Accept: 'application/json' } }
      )
      if (!res.ok) throw new Error('Falha na busca')
      const items = (await res.json()) as SearchResult[]
      setSearchResults(items)
      if (items.length === 0) setSearchError('Nenhum local encontrado.')
    } catch {
      setSearchError('Busca indisponível offline.')
      setSearchResults([])
    } finally {
      setSearching(false)
    }
  }

  const selectSearchResult = (item: SearchResult, dropPin: boolean) => {
    const lat = Number(item.lat)
    const lon = Number(item.lon)
    const shortName = item.display_name.split(',')[0]?.trim() || item.display_name
    setSearchResults([])
    setSearchQuery('')
    if (mapStyle === 'offline') setMapStyle('streets')
    window.setTimeout(() => {
      mapRef.current?.flyTo([lat, lon], 11, { duration: 0.8 })
    }, 60)
    if (dropPin && !readOnly) {
      addPinAt(lat, lon, shortName, item.display_name)
    }
  }

  const handleOfflineMapClick = (e: React.MouseEvent<SVGSVGElement>) => {
    if (readOnly || !adding) return
    const svg = e.currentTarget
    const matrix = svg.getScreenCTM()
    if (!matrix) return
    const point = new DOMPoint(e.clientX, e.clientY).matrixTransform(matrix.inverse())
    const x = point.x
    const y = point.y
    if (x < 0 || x > 720 || y < 0 || y > 360) return
    const [lon, lat] = xyToLonLat(x, y)
    addPinAt(lat, lon)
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
            onChange={(e) => flyToRegion(e.target.value as GeomapData['region'])}
          >
            <option value="world">Mundo</option>
            <option value="south-america">América do Sul</option>
            <option value="north-america">América do Norte</option>
            <option value="europe">Europa</option>
            <option value="asia">Ásia</option>
          </select>

          {mapStyle !== 'offline' && data.pins.length > 0 && (
            <button
              type="button"
              className="studio-btn"
              title="Enquadrar todos os marcadores"
              onClick={fitAllPins}
            >
              <Maximize2 size={13} /> Enquadrar
            </button>
          )}

          {!readOnly && (
            <button
              type="button"
              className={`studio-btn ${adding ? 'primary' : ''}`}
              aria-pressed={adding}
              onClick={() => setAdding((v) => !v)}
            >
              {adding ? 'Clique no local · Cancelar' : '+ Marcador no mapa'}
            </button>
          )}
        </div>
      </div>

      {/* Search & Layer Switcher Bar */}
      <div className="studio-geomap-controls">
        <form className="studio-geomap-search" onSubmit={(e) => void handleSearch(e)}>
          <Search size={14} className="studio-geomap-search-ico" aria-hidden="true" />
          <input
            type="search"
            className="studio-input studio-geomap-search-input"
            placeholder="Buscar cidade, país ou endereço (OpenStreetMap)…"
            aria-label="Buscar local no mapa"
            value={searchQuery}
            onChange={(e) => {
              setSearchQuery(e.target.value)
              if (!e.target.value.trim()) {
                setSearchResults([])
                setSearchError('')
              }
            }}
          />
          {searchQuery && (
            <button
              type="button"
              className="studio-geomap-clear"
              aria-label="Limpar busca"
              onClick={() => {
                setSearchQuery('')
                setSearchResults([])
                setSearchError('')
              }}
            >
              <X size={13} />
            </button>
          )}
          <button type="submit" className="studio-btn" disabled={searching || !searchQuery.trim()}>
            {searching ? 'Buscando…' : 'Buscar'}
          </button>

          {(searchResults.length > 0 || searchError) && (
            <div className="studio-geomap-results" role="listbox" aria-label="Resultados da busca">
              {searchError && <div className="studio-geomap-result-empty">{searchError}</div>}
              {searchResults.map((item) => (
                <div key={item.place_id} className="studio-geomap-result-row">
                  <button
                    type="button"
                    className="studio-geomap-result-go"
                    onClick={() => selectSearchResult(item, false)}
                  >
                    <Navigation size={13} />
                    <span>{item.display_name}</span>
                  </button>
                  {!readOnly && (
                    <button
                      type="button"
                      className="studio-btn primary"
                      style={{ flexShrink: 0, padding: '3px 8px', fontSize: '0.74rem' }}
                      onClick={() => selectSearchResult(item, true)}
                    >
                      <MapPin size={12} /> Fixar
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
        </form>

        <div className="studio-geomap-layers" role="group" aria-label="Estilo do mapa">
          {(
            [
              ['streets', 'Mapa'],
              ['dark', 'Escuro'],
              ['satellite', 'Satélite'],
              ['offline', 'Offline']
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              className={`studio-geomap-layer-btn ${mapStyle === id ? 'active' : ''}`}
              aria-pressed={mapStyle === id}
              onClick={() => setMapStyle(id)}
            >
              {id === 'offline' ? <Globe size={12} /> : <Layers size={12} />}
              {label}
            </button>
          ))}
        </div>
      </div>

      <div className="studio-geomap-layout">
        <div className={`studio-geomap-stage ${adding ? 'is-adding' : ''}`}>
          {adding && (
            <div className="studio-geomap-banner" role="status">
              <Crosshair size={14} /> Clique em qualquer ponto do mapa para fixar o marcador
            </div>
          )}

          {mapStyle !== 'offline' ? (
            <>
              <div
                ref={mapContainerRef}
                className="studio-leaflet-canvas"
                aria-label="Mapa geográfico interativo"
              />
              {hoverCoords && (
                <div className="studio-geomap-coords" aria-hidden="true">
                  {hoverCoords.lat.toFixed(3)}, {hoverCoords.lon.toFixed(3)}
                </div>
              )}
            </>
          ) : (
            <svg
              className="studio-geomap-svg"
              viewBox={REGION_VIEWBOX[visibleRegion]}
              role="img"
              aria-label="Mapa geográfico offline com marcadores"
              onClick={handleOfflineMapClick}
            >
              <rect x="0" y="0" width="720" height="360" fill="#dbeafe" />
              {[60, 120, 180, 240, 300].map((y) => (
                <line
                  key={`lat-${y}`}
                  x1="0"
                  y1={y}
                  x2="720"
                  y2={y}
                  stroke="#93c5fd"
                  strokeWidth="0.6"
                  strokeDasharray="3 3"
                />
              ))}
              {[120, 240, 360, 480, 600].map((x) => (
                <line
                  key={`lon-${x}`}
                  x1={x}
                  y1="0"
                  x2={x}
                  y2="360"
                  stroke="#93c5fd"
                  strokeWidth="0.6"
                  strokeDasharray="3 3"
                />
              ))}
              <g fill="#dcfce7" stroke="#86a79b" strokeWidth="0.5">
                {countries.map((country) => (
                  <path key={country.name} d={country.path}>
                    <title>{country.name}</title>
                  </path>
                ))}
              </g>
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
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault()
                        setSelectedId(pin.id)
                      }
                    }}
                  >
                    <circle
                      cx={cx}
                      cy={cy}
                      r={selected ? 7 : 5}
                      fill={pin.color}
                      stroke="#ffffff"
                      strokeWidth="2"
                    />
                    <text x={cx + 8} y={cy + 3} fontSize="10" fontWeight="600" fill="#0f172a">
                      {pin.label}
                    </text>
                  </g>
                )
              })}
            </svg>
          )}
        </div>

        <div className="studio-geomap-sidebar">
          {data.pins.map((pin) => (
            <div
              key={pin.id}
              className={`studio-pin-item ${pin.id === selectedId ? 'selected' : ''}`}
              onClick={() => focusPin(pin)}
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
                  onClick={(e) => e.stopPropagation()}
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
              <div className="studio-pin-coordinates" onClick={(e) => e.stopPropagation()}>
                <label>
                  Latitude
                  <input
                    className="studio-input"
                    type="number"
                    min="-90"
                    max="90"
                    step="any"
                    aria-label={`Latitude de ${pin.label}`}
                    value={pin.lat}
                    readOnly={readOnly}
                    onChange={(e) => {
                      const value = Number(e.target.value)
                      if (Number.isFinite(value) && Math.abs(value) <= 90)
                        updatePin(pin.id, { lat: value })
                    }}
                  />
                </label>
                <label>
                  Longitude
                  <input
                    className="studio-input"
                    type="number"
                    min="-180"
                    max="180"
                    step="any"
                    aria-label={`Longitude de ${pin.label}`}
                    value={pin.lon}
                    readOnly={readOnly}
                    onChange={(e) => {
                      const value = Number(e.target.value)
                      if (Number.isFinite(value) && Math.abs(value) <= 180)
                        updatePin(pin.id, { lon: value })
                    }}
                  />
                </label>
                {!readOnly && (
                  <input
                    type="color"
                    aria-label={`Cor de ${pin.label}`}
                    value={pin.color}
                    onChange={(e) => updatePin(pin.id, { color: e.target.value })}
                  />
                )}
              </div>
              <input
                className="studio-cell-input"
                aria-label={`Anotação de ${pin.label}`}
                placeholder="Nota do local…"
                value={pin.note}
                readOnly={readOnly}
                onClick={(e) => e.stopPropagation()}
                onChange={(e) => updatePin(pin.id, { note: e.target.value })}
              />
            </div>
          ))}
          {data.pins.length === 0 && (
            <div style={{ fontSize: '0.8rem', opacity: 0.65, padding: 8 }}>
              Nenhum marcador no mapa ainda. Use a busca acima ou clique em &ldquo;+ Marcador no mapa&rdquo;.
            </div>
          )}
        </div>
      </div>

      <p className="studio-help">
        {mapStyle === 'offline' ? (
          <>
            Modo offline ·{' '}
            <a
              href="https://www.naturalearthdata.com/about/terms-of-use/"
              target="_blank"
              rel="noopener noreferrer"
            >
              Natural Earth
            </a>
          </>
        ) : (
          <>
            Mapa interativo gratuito (Leaflet + OpenStreetMap) · Arraste para navegar, use o scroll
            para zoom ou arraste os marcadores
          </>
        )}{' '}
        · {data.pins.length} marcadores
      </p>
    </div>
  )
}
