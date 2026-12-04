import { useState } from 'react'
import { FilePlus2, Layers, Search } from 'lucide-react'
import type { PluginViewProps } from '../../sdk/types'
import { OFFLINE_COUNTRIES, parseRestCountriesResponse } from './service'
import type { CountryRecord } from './service'

export default function CatCountriesView({ host }: PluginViewProps) {
  const [query, setQuery] = useState('')
  const [countries, setCountries] = useState<CountryRecord[]>([...OFFLINE_COUNTRIES])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  const searchOnline = async () => {
    const q = query.trim()
    if (!q) {
      setCountries([...OFFLINE_COUNTRIES])
      return
    }
    setLoading(true)
    setError('')
    try {
      const res = await host.proxyFetch({
        url: `https://restcountries.com/v3.1/name/${encodeURIComponent(q)}?fields=cca2,name,capital,region,population,area,currencies,languages,flag,latlng`
      })
      if (!res.ok) throw new Error(`REST Countries HTTP ${res.status}`)
      setCountries(parseRestCountriesResponse(res.body))
    } catch (err) {
      const local = OFFLINE_COUNTRIES.filter((c) =>
        `${c.name} ${c.capital} ${c.code} ${c.region}`.toLowerCase().includes(q.toLowerCase())
      )
      setCountries(local)
      setError(local.length ? 'Exibindo base offline (API indisponível).' : (err instanceof Error ? err.message : 'País não encontrado.'))
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="eco-stack">
      <section className="hub-card">
        <div className="fin-filters">
          <input
            type="search"
            className="fin-input"
            style={{ flex: '1 1 260px' }}
            placeholder="Buscar país por nome (ex.: Brazil, Japan, Norway)…"
            value={query}
            onChange={(e) => {
              const v = e.target.value
              setQuery(v)
              if (!v.trim()) setCountries([...OFFLINE_COUNTRIES])
              else {
                const l = OFFLINE_COUNTRIES.filter((c) => `${c.name} ${c.capital} ${c.code}`.toLowerCase().includes(v.toLowerCase()))
                if (l.length) setCountries(l)
              }
            }}
            onKeyDown={(e) => e.key === 'Enter' && void searchOnline()}
          />
          <button type="button" className="hub-btn primary" disabled={loading} onClick={() => void searchOnline()}>
            <Search size={15} /> {loading ? 'Consultando…' : 'Consultar REST Countries'}
          </button>
        </div>
        {error && <div className="hub-alert" style={{ marginTop: 10 }}>{error}</div>}
      </section>

      <section className="plugins-grid">
        {countries.map((c) => (
          <article key={`${c.code}-${c.name}`} className="hub-card eco-stack">
            <div className="hub-card-head">
              <h3>{c.flag} {c.name} <span className="hub-badge">{c.code}</span></h3>
              <span className="hub-badge accent">{c.region}</span>
            </div>
            <div style={{ fontSize: '0.86rem', display: 'grid', gap: 4 }}>
              <div><strong>Capital:</strong> {c.capital}</div>
              <div><strong>População:</strong> {c.population.toLocaleString('pt-BR')}</div>
              <div><strong>Área:</strong> {c.areaKm2.toLocaleString('pt-BR')} km²</div>
              <div><strong>Moedas:</strong> {c.currencies.join(', ') || 'N/A'}</div>
              <div><strong>Idiomas:</strong> {c.languages.join(', ') || 'N/A'}</div>
            </div>
            <div className="plugin-card-footer">
              <button
                type="button"
                className="hub-btn sm"
                onClick={() => void host.createFlashcard(`Qual é a capital de ${c.name}?`, `${c.capital} (${c.region})`, 'Geografia')}
              >
                <Layers size={13} /> Flashcard
              </button>
              <button
                type="button"
                className="hub-btn primary sm"
                onClick={() =>
                  void host.createNote(
                    `País: ${c.name}`,
                    `# ${c.flag} ${c.name} (${c.code})\n\n- **Capital:** ${c.capital}\n- **Região:** ${c.region}\n- **População:** ${c.population.toLocaleString('pt-BR')}\n- **Área:** ${c.areaKm2.toLocaleString('pt-BR')} km²\n- **Moedas:** ${c.currencies.join(', ')}\n- **Idiomas:** ${c.languages.join(', ')}\n`
                  )
                }
              >
                <FilePlus2 size={13} /> Nota
              </button>
            </div>
          </article>
        ))}
      </section>
    </div>
  )
}
