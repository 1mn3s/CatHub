import { useState } from 'react'
import { Code2, ExternalLink, FilePlus2, Search, Terminal } from 'lucide-react'
import type { PluginViewProps } from '../../sdk/types'
import { OFFLINE_DEV_CHEATS, parseMdnSearchResponse, stripAnsiCodes } from './service'
import type { MdnSearchResult } from './service'

export default function CatDevView({ config, host }: PluginViewProps) {
  const [mode, setMode] = useState<'mdn' | 'cheatsh' | 'offline'>('mdn')
  const [query, setQuery] = useState('')
  const [topic, setTopic] = useState(String(config.defaultTopic || 'javascript'))
  const [mdnResults, setMdnResults] = useState<MdnSearchResult[]>([])
  const [cheatText, setCheatText] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  const runLookup = async () => {
    if (!query.trim()) return
    setLoading(true)
    setError('')
    try {
      if (mode === 'mdn') {
        const res = await host.proxyFetch({
          url: `https://developer.mozilla.org/api/v1/search?q=${encodeURIComponent(query.trim())}&locale=en-US`
        })
        if (!res.ok) throw new Error(`MDN HTTP ${res.status}`)
        setMdnResults(parseMdnSearchResponse(res.body))
      } else if (mode === 'cheatsh') {
        const path = query.includes('/') ? query.trim() : `${topic.trim()}/${query.trim().replace(/\s+/g, '+')}`
        const res = await host.proxyFetch({
          url: `https://cheat.sh/${path}?T`,
          headers: { 'user-agent': 'curl/8.0' }
        })
        if (!res.ok) throw new Error(`Cheat.sh HTTP ${res.status}`)
        setCheatText(stripAnsiCodes(res.body))
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao consultar documentação.')
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="eco-stack">
      <div className="hub-tabs">
        <button type="button" className={`hub-tab ${mode === 'mdn' ? 'active' : ''}`} onClick={() => setMode('mdn')}>
          <Code2 size={14} /> MDN Web Docs
        </button>
        <button type="button" className={`hub-tab ${mode === 'cheatsh' ? 'active' : ''}`} onClick={() => setMode('cheatsh')}>
          <Terminal size={14} /> Cheat.sh
        </button>
        <button type="button" className={`hub-tab ${mode === 'offline' ? 'active' : ''}`} onClick={() => setMode('offline')}>
          Referência Offline (DevDocs/Zeal)
        </button>
      </div>

      {mode !== 'offline' && (
        <section className="hub-card">
          <div className="fin-filters">
            {mode === 'cheatsh' && (
              <input
                type="text"
                className="fin-input"
                style={{ width: 140 }}
                value={topic}
                onChange={(e) => setTopic(e.target.value)}
                placeholder="Linguagem"
              />
            )}
            <input
              type="search"
              className="fin-input"
              style={{ flex: '1 1 260px' }}
              placeholder={
                mode === 'mdn'
                  ? 'Buscar na MDN (ex.: Array.prototype.reduce, fetch, CSS grid)…'
                  : 'Consultar Cheat.sh (ex.: list comprehension, rebase, tar)…'
              }
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && void runLookup()}
            />
            <button type="button" className="hub-btn primary" disabled={loading} onClick={() => void runLookup()}>
              <Search size={15} /> {loading ? 'Consultando…' : 'Buscar'}
            </button>
          </div>
          {error && <div className="hub-alert" style={{ marginTop: 10 }}>{error}</div>}
        </section>
      )}

      {mode === 'mdn' && mdnResults.length > 0 && (
        <section className="eco-stack">
          {mdnResults.map((item) => (
            <article key={item.slug} className="hub-card">
              <div className="hub-card-head">
                <h3>{item.title}</h3>
                <div className="hub-actions">
                  <button
                    type="button"
                    className="hub-btn sm"
                    onClick={() =>
                      void host.createNote(
                        `MDN: ${item.title}`,
                        `# ${item.title}\n\n${item.summary}\n\nFonte: ${item.url}`
                      )
                    }
                  >
                    <FilePlus2 size={13} /> Nota
                  </button>
                  <a href={item.url} target="_blank" rel="noreferrer" className="hub-btn primary sm" style={{ textDecoration: 'none' }}>
                    MDN <ExternalLink size={13} />
                  </a>
                </div>
              </div>
              <p className="plugin-desc">{item.summary}</p>
            </article>
          ))}
        </section>
      )}

      {mode === 'cheatsh' && cheatText && (
        <section className="hub-card eco-stack">
          <div className="hub-card-head">
            <h3>Cheat.sh — {topic}/{query}</h3>
            <button
              type="button"
              className="hub-btn sm"
              onClick={() =>
                void host.createNote(
                  `Cheat.sh: ${topic} ${query}`,
                  `# Cheat.sh: ${topic}/${query}\n\n\`\`\`\n${cheatText}\n\`\`\``
                )
              }
            >
              <FilePlus2 size={13} /> Salvar em Nota
            </button>
          </div>
          <pre className="eco-pre">{cheatText}</pre>
        </section>
      )}

      {mode === 'offline' && (
        <section className="plugins-grid">
          {OFFLINE_DEV_CHEATS.map((card) => (
            <article key={card.id} className="hub-card eco-stack">
              <div className="hub-card-head">
                <h3>{card.title}</h3>
                <button
                  type="button"
                  className="hub-btn sm"
                  onClick={() => void host.createNote(card.title, `# ${card.title}\n\n\`\`\`${card.topic}\n${card.content}\n\`\`\``)}
                >
                  <FilePlus2 size={13} /> Nota
                </button>
              </div>
              <pre className="eco-pre">{card.content}</pre>
            </article>
          ))}
        </section>
      )}
    </div>
  )
}
