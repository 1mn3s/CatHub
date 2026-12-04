import { useState } from 'react'
import { Globe2, Layers, Search } from 'lucide-react'
import DOMPurify from 'dompurify'
import type { PluginViewProps } from '../../sdk/types'
import {
  kanjiToKanjiVgCode,
  parseJishoResponse,
  parseTatoebaResponse
} from './service'
import type { JmdictEntry, TatoebaSentence } from './service'

export default function CatLanguagesView({ config, host }: PluginViewProps) {
  const [tab, setTab] = useState<'tatoeba' | 'jmdict' | 'kanjivg'>('tatoeba')
  const [query, setQuery] = useState('')
  const [srcLang, setSrcLang] = useState(String(config.sourceLang || 'jpn'))
  const [nativeLang, setNativeLang] = useState(String(config.nativeLang || 'por'))
  const [sentences, setSentences] = useState<TatoebaSentence[]>([])
  const [jmdict, setJmdict] = useState<JmdictEntry[]>([])
  const [kanjiChar, setKanjiChar] = useState('学')
  const [kanjiSvg, setKanjiSvg] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  const searchTatoeba = async () => {
    if (!query.trim()) return
    setLoading(true)
    setError('')
    try {
      const res = await host.proxyFetch({
        url: `https://tatoeba.org/en/api_v0/search?from=${encodeURIComponent(srcLang)}&to=${encodeURIComponent(nativeLang)}&query=${encodeURIComponent(query.trim())}`
      })
      if (!res.ok) throw new Error(`Tatoeba HTTP ${res.status}`)
      setSentences(parseTatoebaResponse(res.body))
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao consultar Tatoeba.')
    } finally {
      setLoading(false)
    }
  }

  const searchJmdict = async () => {
    if (!query.trim()) return
    setLoading(true)
    setError('')
    try {
      const res = await host.proxyFetch({
        url: `https://jisho.org/api/v1/search/words?keyword=${encodeURIComponent(query.trim())}`
      })
      if (!res.ok) throw new Error(`JMdict/Jisho HTTP ${res.status}`)
      setJmdict(parseJishoResponse(res.body))
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao consultar JMdict.')
    } finally {
      setLoading(false)
    }
  }

  const loadKanjiSvg = async () => {
    setLoading(true)
    setError('')
    try {
      const code = kanjiToKanjiVgCode(kanjiChar)
      const res = await host.proxyFetch({
        url: `https://raw.githubusercontent.com/KanjiVG/kanjivg/master/kanji/${code}.svg`
      })
      if (!res.ok) throw new Error(`KanjiVG não encontrou o código U+${code.toUpperCase()} (HTTP ${res.status})`)
      const svgMatch = res.body.match(/<svg[\s\S]*<\/svg>/i)
      if (!svgMatch) throw new Error('SVG inválido retornado pelo KanjiVG.')
      setKanjiSvg(DOMPurify.sanitize(svgMatch[0], { USE_PROFILES: { svg: true } }))
    } catch (err) {
      setKanjiSvg('')
      setError(err instanceof Error ? err.message : 'Erro ao carregar traços KanjiVG.')
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="eco-stack">
      <div className="hub-tabs">
        <button type="button" className={`hub-tab ${tab === 'tatoeba' ? 'active' : ''}`} onClick={() => setTab('tatoeba')}>
          <Globe2 size={14} /> Tatoeba (Frases)
        </button>
        <button type="button" className={`hub-tab ${tab === 'jmdict' ? 'active' : ''}`} onClick={() => setTab('jmdict')}>
          JMdict (Japonês)
        </button>
        <button type="button" className={`hub-tab ${tab === 'kanjivg' ? 'active' : ''}`} onClick={() => setTab('kanjivg')}>
          KanjiVG (Ordem de Traços)
        </button>
      </div>

      {tab === 'tatoeba' && (
        <section className="hub-card eco-stack">
          <div className="fin-filters">
            <input type="text" className="fin-input" style={{ width: 90 }} value={srcLang} onChange={(e) => setSrcLang(e.target.value)} placeholder="jpn" />
            <input type="text" className="fin-input" style={{ width: 90 }} value={nativeLang} onChange={(e) => setNativeLang(e.target.value)} placeholder="por" />
            <input
              type="search"
              className="fin-input"
              style={{ flex: '1 1 240px' }}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && void searchTatoeba()}
              placeholder="Buscar frases de exemplo (ex.: 猫, study, água)…"
            />
            <button type="button" className="hub-btn primary" disabled={loading} onClick={() => void searchTatoeba()}>
              <Search size={14} /> Buscar
            </button>
          </div>
          {error && <div className="hub-alert">{error}</div>}
          {sentences.map((s) => (
            <div key={s.id} style={{ border: '1px solid var(--border)', borderRadius: 10, padding: 12, display: 'flex', justifyContent: 'space-between', gap: 10, alignItems: 'center' }}>
              <div>
                <div style={{ fontWeight: 650 }}>{s.text}</div>
                <div className="plugin-desc">{s.translations.join(' · ') || 'Sem tradução vinculada'}</div>
              </div>
              <button
                type="button"
                className="hub-btn sm"
                onClick={() => void host.createFlashcard(s.text, s.translations[0] || s.text, 'Idiomas')}
              >
                <Layers size={13} /> Flashcard
              </button>
            </div>
          ))}
        </section>
      )}

      {tab === 'jmdict' && (
        <section className="hub-card eco-stack">
          <div className="fin-filters">
            <input
              type="search"
              className="fin-input"
              style={{ flex: '1 1 260px' }}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && void searchJmdict()}
              placeholder="Buscar palavra em japonês, romaji ou inglês (ex.: neko, 勉強, water)…"
            />
            <button type="button" className="hub-btn primary" disabled={loading} onClick={() => void searchJmdict()}>
              <Search size={14} /> Consultar JMdict
            </button>
          </div>
          {error && <div className="hub-alert">{error}</div>}
          <div className="plugins-grid">
            {jmdict.map((item) => (
              <article key={item.slug} className="hub-card eco-stack">
                <div className="hub-card-head">
                  <h3>{item.word} {item.reading && <span className="hub-badge">{item.reading}</span>}</h3>
                  <button
                    type="button"
                    className="hub-btn sm"
                    onClick={() =>
                      void host.createFlashcard(
                        `${item.word} (${item.reading})`,
                        item.meanings.join('; '),
                        'Japonês (JMdict)'
                      )
                    }
                  >
                    <Layers size={13} /> Card
                  </button>
                </div>
                <p className="plugin-desc">{item.meanings.join('; ')}</p>
                {item.jlpt.length > 0 && (
                  <div className="hub-actions">
                    {item.jlpt.map((lvl) => (
                      <span key={lvl} className="hub-badge accent">{lvl.toUpperCase()}</span>
                    ))}
                  </div>
                )}
              </article>
            ))}
          </div>
        </section>
      )}

      {tab === 'kanjivg' && (
        <section className="hub-card eco-stack">
          <div className="fin-filters">
            <input
              type="text"
              className="fin-input"
              style={{ width: 100, textAlign: 'center', fontSize: '1.2rem' }}
              maxLength={2}
              value={kanjiChar}
              onChange={(e) => setKanjiChar(e.target.value)}
            />
            <button type="button" className="hub-btn primary" disabled={loading} onClick={() => void loadKanjiSvg()}>
              Carregar Traços KanjiVG
            </button>
            <span className="hub-badge">
              Unicode: U+{kanjiChar.trim() ? kanjiToKanjiVgCode(kanjiChar).toUpperCase() : '----'}
            </span>
          </div>
          {error && <div className="hub-alert">{error}</div>}
          {kanjiSvg && (
            <div
              style={{
                width: 220,
                height: 220,
                padding: 16,
                borderRadius: 12,
                border: '1px solid var(--border)',
                background: '#ffffff',
                display: 'grid',
                placeItems: 'center'
              }}
              dangerouslySetInnerHTML={{ __html: kanjiSvg }}
            />
          )}
        </section>
      )}
    </div>
  )
}
