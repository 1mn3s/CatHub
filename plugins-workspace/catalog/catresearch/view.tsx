import { useState } from 'react'
import { Copy, ExternalLink, FilePlus2, Search, Sparkles } from 'lucide-react'
import type { PluginViewProps } from '../../sdk/types'
import {
  formatCitation,
  parseArxivAtomXml,
  parseCrossrefResponse,
  parseOpenAlexResponse
} from './service'
import type { ResearchPaper } from './service'

export default function CatResearchView({ config, host }: PluginViewProps) {
  const [source, setSource] = useState<'openalex' | 'arxiv' | 'crossref'>(
    (config.defaultSource as 'openalex' | 'arxiv' | 'crossref') || 'openalex'
  )
  const [citationStyle, setCitationStyle] = useState<'abnt' | 'apa' | 'bibtex'>(
    (config.citationStyle as 'abnt' | 'apa' | 'bibtex') || 'abnt'
  )
  const [query, setQuery] = useState('')
  const [papers, setPapers] = useState<ResearchPaper[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  const search = async () => {
    if (!query.trim()) return
    setLoading(true)
    setError('')
    try {
      if (source === 'openalex') {
        const res = await host.proxyFetch({
          url: `https://api.openalex.org/works?per-page=10&search=${encodeURIComponent(query.trim())}`
        })
        if (!res.ok) throw new Error(`OpenAlex HTTP ${res.status}`)
        setPapers(parseOpenAlexResponse(res.body))
      } else if (source === 'arxiv') {
        const res = await host.proxyFetch({
          url: `https://export.arxiv.org/api/query?search_query=all:${encodeURIComponent(query.trim())}&start=0&max_results=10`
        })
        if (!res.ok) throw new Error(`arXiv HTTP ${res.status}`)
        setPapers(parseArxivAtomXml(res.body))
      } else {
        const res = await host.proxyFetch({
          url: `https://api.crossref.org/works?rows=10&query=${encodeURIComponent(query.trim())}`
        })
        if (!res.ok) throw new Error(`Crossref HTTP ${res.status}`)
        setPapers(parseCrossrefResponse(res.body))
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao buscar artigos científicos.')
    } finally {
      setLoading(false)
    }
  }

  const copyCitation = async (paper: ResearchPaper) => {
    const cit = formatCitation(paper, citationStyle)
    await navigator.clipboard.writeText(cit)
    host.notify(`Citação ${citationStyle.toUpperCase()} copiada!`, 'ok')
  }

  const savePaperNote = async (paper: ResearchPaper) => {
    const md = `# ${paper.title}\n\n- **Autores:** ${paper.authors.join(', ')}\n- **Ano:** ${paper.year ?? 'N/A'}\n- **Publicação:** ${paper.venue}\n${paper.doi ? `- **DOI:** ${paper.doi}\n` : ''}\n## Resumo\n\n${paper.abstract || '_Resumo não fornecido pela API._'}\n\n## Citação (${citationStyle.toUpperCase()})\n\n\`\`\`\n${formatCitation(paper, citationStyle)}\n\`\`\``
    await host.createNote(`Artigo: ${paper.title.slice(0, 70)}`, md)
  }

  const indexForAi = async (paper: ResearchPaper) => {
    await host.indexKnowledgeForAI({
      title: paper.title,
      description: `${paper.authors.slice(0, 3).join(', ')} (${paper.year ?? 's.d.'})`,
      extractedText: `${paper.title}\nAutores: ${paper.authors.join(', ')}\nResumo:\n${paper.abstract || paper.venue}`,
      kind: 'pdf'
    })
  }

  return (
    <div className="eco-stack">
      <section className="hub-card eco-stack">
        <div className="fin-filters">
          <select className="fin-select" value={source} onChange={(e) => setSource(e.target.value as 'openalex' | 'arxiv' | 'crossref')}>
            <option value="openalex">OpenAlex</option>
            <option value="arxiv">arXiv</option>
            <option value="crossref">Crossref (DOI)</option>
          </select>
          <select className="fin-select" value={citationStyle} onChange={(e) => setCitationStyle(e.target.value as 'abnt' | 'apa' | 'bibtex')}>
            <option value="abnt">Citação: ABNT</option>
            <option value="apa">Citação: APA</option>
            <option value="bibtex">Citação: BibTeX</option>
          </select>
          <input
            type="search"
            className="fin-input"
            style={{ flex: '1 1 260px' }}
            placeholder="Pesquisar artigo, autor ou DOI (ex.: attention is all you need, spaced repetition)…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && void search()}
          />
          <button type="button" className="hub-btn primary" disabled={loading} onClick={() => void search()}>
            <Search size={15} /> {loading ? 'Pesquisando…' : 'Pesquisar'}
          </button>
        </div>
        {error && <div className="hub-alert">{error}</div>}
      </section>

      {papers.map((p) => (
        <article key={p.id} className="hub-card eco-stack">
          <div className="hub-card-head">
            <div>
              <h3 style={{ marginBottom: 4 }}>{p.title}</h3>
              <p className="plugin-desc" style={{ fontSize: '0.84rem' }}>
                {p.authors.slice(0, 5).join(', ')} · {p.venue} {p.year ? `(${p.year})` : ''}
                {typeof p.citations === 'number' ? ` · ${p.citations} citações` : ''}
              </p>
            </div>
            <div className="hub-actions">
              <button type="button" className="hub-btn sm" onClick={() => void copyCitation(p)}>
                <Copy size={13} /> {citationStyle.toUpperCase()}
              </button>
              <button type="button" className="hub-btn sm" onClick={() => void savePaperNote(p)}>
                <FilePlus2 size={13} /> Nota
              </button>
              <button type="button" className="hub-btn sm" onClick={() => void indexForAi(p)}>
                <Sparkles size={13} /> IA
              </button>
              {p.url && (
                <a href={p.url} target="_blank" rel="noreferrer" className="hub-btn primary sm" style={{ textDecoration: 'none' }}>
                  <ExternalLink size={13} /> Abrir
                </a>
              )}
            </div>
          </div>
          {p.abstract && <p style={{ margin: 0, fontSize: '0.88rem', lineHeight: 1.55 }}>{p.abstract.slice(0, 650)}{p.abstract.length > 650 ? '…' : ''}</p>}
          <pre className="eco-pre">{formatCitation(p, citationStyle)}</pre>
        </article>
      ))}
    </div>
  )
}
