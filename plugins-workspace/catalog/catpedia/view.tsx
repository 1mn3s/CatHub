import { useState } from 'react'
import { BookOpen, Database, ExternalLink, FilePlus2, Search, Sparkles } from 'lucide-react'
import type { PluginViewProps } from '../../sdk/types'
import { formatBytesShort } from '../../sdk/host'
import {
  buildWikiSearchUrl,
  buildWikiSummaryUrl,
  parseWikiSearchResponse,
  parseWikiSummaryResponse,
  parseZimHeader
} from './service'
import type { WikiSearchHit, WikiSummary, ZimHeaderInfo } from './service'

export default function CatPediaView({ config, host }: PluginViewProps) {
  const [tab, setTab] = useState<'wiki' | 'zim'>('wiki')
  const [lang, setLang] = useState(String(config.defaultLanguage || 'pt'))
  const [query, setQuery] = useState(host.initialQuery || '')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [hits, setHits] = useState<WikiSearchHit[]>([])
  const [article, setArticle] = useState<WikiSummary | null>(null)
  const [zimInfo, setZimInfo] = useState<{ fileName: string; header: ZimHeaderInfo } | null>(null)
  const [zimError, setZimError] = useState('')

  const handleSearch = async () => {
    if (!query.trim()) return
    setLoading(true)
    setError('')
    try {
      const res = await host.proxyFetch({ url: buildWikiSearchUrl(lang, query.trim()) })
      if (!res.ok) throw new Error(`Wikipedia retornou HTTP ${res.status}`)
      const list = parseWikiSearchResponse(res.body)
      setHits(list)
      if (list.length > 0) {
        await openArticle(list[0].title)
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao consultar Wikipedia.')
    } finally {
      setLoading(false)
    }
  }

  const openArticle = async (title: string) => {
    setLoading(true)
    setError('')
    try {
      const res = await host.proxyFetch({ url: buildWikiSummaryUrl(lang, title) })
      if (!res.ok) throw new Error(`Falha ao carregar artigo (HTTP ${res.status})`)
      setArticle(parseWikiSummaryResponse(res.body))
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao abrir artigo.')
    } finally {
      setLoading(false)
    }
  }

  const handleZimFile = async (file: File | undefined) => {
    if (!file) return
    setZimError('')
    try {
      const slice = await file.slice(0, 128).arrayBuffer()
      const header = parseZimHeader(slice, file.size)
      setZimInfo({ fileName: file.name, header })
    } catch (err) {
      setZimInfo(null)
      setZimError(err instanceof Error ? err.message : 'Arquivo ZIM inválido.')
    }
  }

  const saveArticleAsNote = async () => {
    if (!article) return
    const md = `# ${article.title}\n\n${article.description ? `> ${article.description}\n\n` : ''}${article.extract}\n\n---\nFonte: Wikipedia (${lang.toUpperCase()}) · ${article.url}\nLicença: CC BY-SA 4.0`
    await host.createNote(`CatPedia: ${article.title}`, md)
  }

  const indexForAi = async () => {
    if (!article) return
    await host.indexKnowledgeForAI({
      title: `Wikipedia (${lang}): ${article.title}`,
      description: article.description || 'Artigo enciclopédico Wikimedia',
      extractedText: `${article.title}\n\n${article.description}\n\n${article.extract}\n\nURL: ${article.url}`,
      kind: 'book'
    })
  }

  return (
    <div className="eco-stack">
      <div className="hub-tabs">
        <button type="button" className={`hub-tab ${tab === 'wiki' ? 'active' : ''}`} onClick={() => setTab('wiki')}>
          <BookOpen size={14} /> Wikipedia / Wikimedia
        </button>
        <button type="button" className={`hub-tab ${tab === 'zim' ? 'active' : ''}`} onClick={() => setTab('zim')}>
          <Database size={14} /> Leitor Local ZIM (Kiwix)
        </button>
      </div>

      {tab === 'wiki' ? (
        <>
          <section className="hub-card">
            <div className="fin-filters">
              <select className="fin-select" value={lang} onChange={(e) => setLang(e.target.value)} aria-label="Idioma">
                <option value="pt">Português (pt)</option>
                <option value="en">English (en)</option>
                <option value="es">Español (es)</option>
              </select>
              <input
                type="search"
                className="fin-input"
                style={{ flex: '1 1 260px' }}
                placeholder="Pesquisar na Wikipedia (ex.: Teorema de Pitágoras, Fotossíntese)…"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && void handleSearch()}
              />
              <button type="button" className="hub-btn primary" disabled={loading} onClick={() => void handleSearch()}>
                <Search size={15} /> {loading ? 'Buscando…' : 'Pesquisar'}
              </button>
            </div>
            {error && <div className="hub-alert" style={{ marginTop: 12 }}>{error}</div>}
          </section>

          <div className="eco-split">
            <section className="hub-card">
              <div className="hub-card-head">
                <h3>Resultados ({hits.length})</h3>
              </div>
              {hits.length === 0 ? (
                <p className="plugin-desc">Faça uma pesquisa acima para consultar artigos reais da Wikimedia.</p>
              ) : (
                <div className="eco-stack">
                  {hits.map((hit) => (
                    <button
                      key={hit.pageId || hit.title}
                      type="button"
                      className="cal-list-item"
                      onClick={() => void openArticle(hit.title)}
                    >
                      <div>
                        <strong>{hit.title}</strong>
                        <p className="plugin-desc" style={{ fontSize: '0.82rem', marginTop: 3 }}>
                          {hit.snippet}
                        </p>
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </section>

            <section className="hub-card">
              <div className="hub-card-head">
                <h3>{article ? article.title : 'Artigo'}</h3>
                {article && (
                  <div className="hub-actions">
                    <button type="button" className="hub-btn sm" onClick={() => void saveArticleAsNote()}>
                      <FilePlus2 size={14} /> Nota
                    </button>
                    <button type="button" className="hub-btn sm" onClick={() => void indexForAi()}>
                      <Sparkles size={14} /> IA Local
                    </button>
                    {article.url && (
                      <a href={article.url} target="_blank" rel="noreferrer" className="hub-btn sm" style={{ textDecoration: 'none' }}>
                        <ExternalLink size={14} /> Abrir
                      </a>
                    )}
                  </div>
                )}
              </div>
              {article ? (
                <div className="eco-stack">
                  {article.description && <span className="hub-badge accent">{article.description}</span>}
                  {article.thumbnail && (
                    <img
                      src={article.thumbnail}
                      alt={article.title}
                      style={{ maxWidth: 220, borderRadius: 10, border: '1px solid var(--border)' }}
                    />
                  )}
                  <p style={{ margin: 0, lineHeight: 1.65 }}>{article.extract}</p>
                </div>
              ) : (
                <p className="plugin-desc">Selecione um resultado para ler o resumo completo e importar para suas notas.</p>
              )}
            </section>
          </div>
        </>
      ) : (
        <section className="hub-card eco-stack">
          <div className="hub-card-head">
            <h3>Inspetor Binário de Arquivos Kiwix (.zim) — 100% Offline</h3>
            <label className="hub-btn primary sm" style={{ cursor: 'pointer' }}>
              Selecionar arquivo .zim
              <input type="file" accept=".zim" hidden onChange={(e) => void handleZimFile(e.target.files?.[0])} />
            </label>
          </div>
          <p className="plugin-desc">
            Valide localmente qualquer pacote Kiwix/Wikipedia <code>.zim</code> lendo diretamente os bytes do cabeçalho ZIM
            (magic, versão, UUID, total de entradas e clusters) sem carregar o arquivo inteiro na memória.
          </p>
          {zimError && <div className="hub-alert">{zimError}</div>}
          {zimInfo && (
            <div className="eco-table-wrap">
              <table className="eco-table">
                <tbody>
                  <tr><th>Arquivo</th><td>{zimInfo.fileName} ({formatBytesShort(zimInfo.header.fileSizeBytes)})</td></tr>
                  <tr><th>Magic / Versão ZIM</th><td><code>{zimInfo.header.magicHex}</code> · v{zimInfo.header.majorVersion}.{zimInfo.header.minorVersion}</td></tr>
                  <tr><th>UUID do Pacote</th><td><code>{zimInfo.header.uuid}</code></td></tr>
                  <tr><th>Entradas / Artigos</th><td>{zimInfo.header.articleCount.toLocaleString('pt-BR')}</td></tr>
                  <tr><th>Clusters Comprimidos</th><td>{zimInfo.header.clusterCount.toLocaleString('pt-BR')}</td></tr>
                  <tr><th>Posição Lista MIME</th><td><code>{zimInfo.header.mimeListPos.toString()}</code></td></tr>
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}
    </div>
  )
}
