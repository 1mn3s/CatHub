import { useState } from 'react'
import { FilePlus2, Rocket, Search } from 'lucide-react'
import type { PluginViewProps } from '../../sdk/types'
import { parseNasaApod, parseNasaLibraryResponse } from './service'
import type { NasaApod, NasaMediaItem } from './service'

export default function CatSpaceView({ config, host }: PluginViewProps) {
  const [tab, setTab] = useState<'apod' | 'images'>('apod')
  const [apod, setApod] = useState<NasaApod | null>(null)
  const [query, setQuery] = useState('James Webb Nebula')
  const [media, setMedia] = useState<NasaMediaItem[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  const apiKey = String(config.nasaApiKey || 'DEMO_KEY').trim() || 'DEMO_KEY'

  const loadApod = async () => {
    setLoading(true)
    setError('')
    try {
      const res = await host.proxyFetch({
        url: `https://api.nasa.gov/planetary/apod?api_key=${encodeURIComponent(apiKey)}`
      })
      if (!res.ok) throw new Error(`NASA APOD HTTP ${res.status}`)
      setApod(parseNasaApod(res.body))
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao consultar NASA APOD.')
    } finally {
      setLoading(false)
    }
  }

  const searchImages = async () => {
    if (!query.trim()) return
    setLoading(true)
    setError('')
    try {
      const res = await host.proxyFetch({
        url: `https://images-api.nasa.gov/search?media_type=image&q=${encodeURIComponent(query.trim())}`
      })
      if (!res.ok) throw new Error(`NASA Image Library HTTP ${res.status}`)
      setMedia(parseNasaLibraryResponse(res.body))
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao consultar biblioteca NASA.')
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="eco-stack">
      <div className="hub-tabs">
        <button type="button" className={`hub-tab ${tab === 'apod' ? 'active' : ''}`} onClick={() => setTab('apod')}>
          <Rocket size={14} /> Foto do Dia (NASA APOD)
        </button>
        <button type="button" className={`hub-tab ${tab === 'images' ? 'active' : ''}`} onClick={() => setTab('images')}>
          Acervo de Imagens NASA
        </button>
      </div>

      {error && <div className="hub-alert">{error}</div>}

      {tab === 'apod' ? (
        <section className="hub-card eco-stack">
          <div className="hub-card-head">
            <h3>{apod ? apod.title : 'Astronomy Picture of the Day (APOD)'}</h3>
            <div className="hub-actions">
              <button type="button" className="hub-btn primary sm" disabled={loading} onClick={() => void loadApod()}>
                {loading ? 'Carregando…' : 'Carregar APOD de Hoje'}
              </button>
              {apod && (
                <button
                  type="button"
                  className="hub-btn sm"
                  onClick={() =>
                    void host.createNote(
                      `NASA APOD: ${apod.title}`,
                      `# ${apod.title} (${apod.date})\n\n![](${apod.url})\n\n${apod.explanation}\n\nFonte: NASA APOD`
                    )
                  }
                >
                  <FilePlus2 size={14} /> Salvar em Nota
                </button>
              )}
            </div>
          </div>
          {apod ? (
            <>
              {apod.mediaType === 'image' && (
                <img src={apod.url} alt={apod.title} style={{ maxWidth: '100%', maxHeight: 420, objectFit: 'contain', borderRadius: 12 }} />
              )}
              <p style={{ margin: 0, lineHeight: 1.65 }}>{apod.explanation}</p>
            </>
          ) : (
            <p className="plugin-desc">Clique em “Carregar APOD de Hoje” para consultar a API oficial da NASA.</p>
          )}
        </section>
      ) : (
        <section className="hub-card eco-stack">
          <div className="fin-filters">
            <input
              type="search"
              className="fin-input"
              style={{ flex: '1 1 260px' }}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && void searchImages()}
              placeholder="Pesquisar no acervo NASA (ex.: Saturn, Apollo 11, Mars Rover)…"
            />
            <button type="button" className="hub-btn primary" disabled={loading} onClick={() => void searchImages()}>
              <Search size={15} /> Buscar
            </button>
          </div>
          <div className="plugins-grid">
            {media.map((m) => (
              <article key={m.nasaId} className="hub-card eco-stack">
                {m.previewUrl && (
                  <img src={m.previewUrl} alt={m.title} style={{ width: '100%', height: 170, objectFit: 'cover', borderRadius: 10 }} />
                )}
                <strong>{m.title}</strong>
                <p className="plugin-desc" style={{ fontSize: '0.82rem' }}>{m.description.slice(0, 180)}</p>
                <button
                  type="button"
                  className="hub-btn sm"
                  onClick={() =>
                    void host.createNote(
                      `NASA: ${m.title}`,
                      `# ${m.title}\n\n${m.previewUrl ? `![](${m.previewUrl})\n\n` : ''}${m.description}\n\nData: ${m.dateCreated}`
                    )
                  }
                >
                  <FilePlus2 size={13} /> Salvar em Nota
                </button>
              </article>
            ))}
          </div>
        </section>
      )}
    </div>
  )
}
