import { useEffect, useState } from 'react'
import { CloudSun, FilePlus2, Search } from 'lucide-react'
import type { PluginViewProps } from '../../sdk/types'
import { describeWmoCode, parseOpenMeteoForecast } from './service'
import type { WeatherForecast } from './service'

const CACHE_KEY = 'cathub.plugin.catweather.last.v1'

export default function CatWeatherView({ config, host }: PluginViewProps) {
  const [city, setCity] = useState(String(config.defaultCity || 'São Paulo'))
  const [unit, setUnit] = useState<'celsius' | 'fahrenheit'>(
    config.unit === 'fahrenheit' ? 'fahrenheit' : 'celsius'
  )
  const [forecast, setForecast] = useState<WeatherForecast | null>(() => {
    try {
      const raw = localStorage.getItem(CACHE_KEY)
      return raw ? (JSON.parse(raw) as WeatherForecast) : null
    } catch {
      return null
    }
  })
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  const fetchCityWeather = async (targetCity = city) => {
    if (!targetCity.trim()) return
    setLoading(true)
    setError('')
    try {
      const geoRes = await host.proxyFetch({
        url: `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(targetCity.trim())}&count=1&language=pt&format=json`
      })
      if (!geoRes.ok) throw new Error(`Geocoding Open-Meteo HTTP ${geoRes.status}`)
      const geo = JSON.parse(geoRes.body) as {
        results?: Array<{ name: string; country?: string; latitude: number; longitude: number }>
      }
      const place = geo.results?.[0]
      if (!place) throw new Error(`Cidade "${targetCity}" não encontrada no Open-Meteo.`)

      const wRes = await host.proxyFetch({
        url: `https://api.open-meteo.com/v1/forecast?latitude=${place.latitude}&longitude=${place.longitude}&current=temperature_2m,wind_speed_10m,weather_code&daily=temperature_2m_max,temperature_2m_min,precipitation_sum,weather_code&temperature_unit=${unit}&timezone=auto`
      })
      if (!wRes.ok) throw new Error(`Open-Meteo HTTP ${wRes.status}`)
      const parsed = parseOpenMeteoForecast(
        place.name,
        place.country || '',
        place.latitude,
        place.longitude,
        unit,
        wRes.body
      )
      setForecast(parsed)
      try {
        localStorage.setItem(CACHE_KEY, JSON.stringify(parsed))
      } catch {}
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao consultar previsão do tempo.')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    if (!forecast) void fetchCityWeather()
  }, [])

  return (
    <div className="eco-stack">
      <section className="hub-card">
        <div className="fin-filters">
          <input
            type="search"
            className="fin-input"
            style={{ flex: '1 1 240px' }}
            value={city}
            onChange={(e) => setCity(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && void fetchCityWeather()}
            placeholder="Cidade (ex.: São Paulo, Lisboa, Tokyo)…"
          />
          <select className="fin-select" value={unit} onChange={(e) => setUnit(e.target.value as 'celsius' | 'fahrenheit')}>
            <option value="celsius">Celsius (°C)</option>
            <option value="fahrenheit">Fahrenheit (°F)</option>
          </select>
          <button type="button" className="hub-btn primary" disabled={loading} onClick={() => void fetchCityWeather()}>
            <Search size={15} /> {loading ? 'Atualizando…' : 'Consultar Open-Meteo'}
          </button>
          {forecast && (
            <button
              type="button"
              className="hub-btn sm"
              onClick={() =>
                void host.createNote(
                  `Clima: ${forecast.city}`,
                  `# Previsão do Tempo — ${forecast.city} (${forecast.country})\n\n- **Agora:** ${forecast.currentTemp}${forecast.unitSymbol} · ${describeWmoCode(forecast.weatherCode)} · Vento ${forecast.windSpeedKmh} km/h\n\n| Data | Mín | Máx | Chuva | Condição |\n|---|---|---|---|---|\n${forecast.daily.map((d) => `| ${d.date} | ${d.min}${forecast.unitSymbol} | ${d.max}${forecast.unitSymbol} | ${d.rainMm} mm | ${describeWmoCode(d.code)} |`).join('\n')}`
                )
              }
            >
              <FilePlus2 size={14} /> Nota
            </button>
          )}
        </div>
        {error && <div className="hub-alert" style={{ marginTop: 10 }}>{error}</div>}
      </section>

      {forecast && (
        <>
          <section className="hub-kpi-grid">
            <div className="hub-kpi">
              <div className="hub-kpi-label"><CloudSun size={15} /> Localidade</div>
              <div className="hub-kpi-value">{forecast.city}</div>
              <div className="hub-kpi-sub">{forecast.country} ({forecast.latitude.toFixed(2)}, {forecast.longitude.toFixed(2)})</div>
            </div>
            <div className="hub-kpi">
              <div className="hub-kpi-label">Temperatura Atual</div>
              <div className="hub-kpi-value">{forecast.currentTemp}{forecast.unitSymbol}</div>
              <div className="hub-kpi-sub">{describeWmoCode(forecast.weatherCode)}</div>
            </div>
            <div className="hub-kpi">
              <div className="hub-kpi-label">Vento</div>
              <div className="hub-kpi-value">{forecast.windSpeedKmh} km/h</div>
              <div className="hub-kpi-sub">Cache: {new Date(forecast.fetchedAt).toLocaleTimeString('pt-BR')}</div>
            </div>
          </section>

          <section className="hub-card">
            <h3 style={{ marginTop: 0 }}>Previsão de 7 Dias</h3>
            <div className="eco-table-wrap">
              <table className="eco-table">
                <thead><tr><th>Data</th><th>Condição</th><th>Mínima</th><th>Máxima</th><th>Precipitação</th></tr></thead>
                <tbody>
                  {forecast.daily.map((d) => (
                    <tr key={d.date}>
                      <td>{d.date}</td>
                      <td>{describeWmoCode(d.code)}</td>
                      <td>{d.min}{forecast.unitSymbol}</td>
                      <td>{d.max}{forecast.unitSymbol}</td>
                      <td>{d.rainMm} mm</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </>
      )}
    </div>
  )
}
