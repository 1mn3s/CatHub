import { useState } from 'react'
import { ExternalLink, FilePlus2, Library, Search } from 'lucide-react'
import type { PluginViewProps } from '../../sdk/types'
import { OPENSTAX_CATALOG, parseGutendexResponse, parseOpenLibraryResponse } from './service'
import type { BookItem } from './service'

export default function CatBooksView({ host }: PluginViewProps) {
  const [source, setSource] = useState<'gutendex' | 'openlibrary' | 'openstax'>('gutendex')
  const [query, setQuery] = useState('')
  const [books, setBooks] = useState<BookItem[]>([...OPENSTAX_CATALOG])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  const runSearch = async () => {
    setError('')
    if (source === 'openstax') {
      const q = query.trim().toLowerCase()
      setBooks(
        OPENSTAX_CATALOG.filter(
          (b) =>
            !q ||
            b.title.toLowerCase().includes(q) ||
            b.subjects.some((s) => s.toLowerCase().includes(q)) ||
            b.authors.some((a) => a.toLowerCase().includes(q))
        )
      )
      return
    }
    if (!query.trim()) return
    setLoading(true)
    try {
      if (source === 'gutendex') {
        const res = await host.proxyFetch({
          url: `https://gutendex.com/books/?search=${encodeURIComponent(query.trim())}`
        })
        if (!res.ok) throw new Error(`Gutendex retornou HTTP ${res.status}`)
        setBooks(parseGutendexResponse(res.body))
      } else {
        const res = await host.proxyFetch({
          url: `https://openlibrary.org/search.json?limit=15&q=${encodeURIComponent(query.trim())}`
        })
        if (!res.ok) throw new Error(`Open Library retornou HTTP ${res.status}`)
        setBooks(parseOpenLibraryResponse(res.body))
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao consultar catálogo de livros.')
    } finally {
      setLoading(false)
    }
  }

  const createReadingNote = async (book: BookItem) => {
    const md = `# Ficha de Leitura: ${book.title}\n\n- **Autores:** ${book.authors.join(', ') || 'Não informado'}\n- **Fonte:** ${book.source}\n- **Idiomas:** ${book.languages.join(', ') || 'N/A'}\n${book.year ? `- **Ano:** ${book.year}\n` : ''}${book.readUrl ? `- **Link:** ${book.readUrl}\n` : ''}\n## Anotações e Resumo\n\n- `
    await host.createNote(`Livro: ${book.title}`, md)
  }

  return (
    <div className="eco-stack">
      <section className="hub-card eco-stack">
        <div className="hub-tabs">
          <button type="button" className={`hub-tab ${source === 'gutendex' ? 'active' : ''}`} onClick={() => setSource('gutendex')}>
            Project Gutenberg (Gutendex)
          </button>
          <button type="button" className={`hub-tab ${source === 'openlibrary' ? 'active' : ''}`} onClick={() => setSource('openlibrary')}>
            Open Library
          </button>
          <button type="button" className={`hub-tab ${source === 'openstax' ? 'active' : ''}`} onClick={() => { setSource('openstax'); setBooks([...OPENSTAX_CATALOG]) }}>
            OpenStax (Offline Catalog)
          </button>
        </div>

        <div className="fin-filters">
          <input
            type="search"
            className="fin-input"
            style={{ flex: '1 1 260px' }}
            placeholder="Buscar livro ou autor (ex.: Machado de Assis, Darwin, Calculus)…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && void runSearch()}
          />
          <button type="button" className="hub-btn primary" disabled={loading} onClick={() => void runSearch()}>
            <Search size={15} /> {loading ? 'Buscando…' : 'Buscar'}
          </button>
        </div>
        {error && <div className="hub-alert">{error}</div>}
      </section>

      <section className="plugins-grid">
        {books.map((book) => (
          <article key={book.id} className="hub-card eco-stack">
            <div>
              <span className="hub-badge accent">{book.source}</span>{' '}
              {book.year && <span className="hub-badge">{book.year}</span>}
              <h3 style={{ margin: '8px 0 4px', display: 'flex', alignItems: 'center', gap: 6 }}>
                <Library size={16} /> {book.title}
              </h3>
              <p className="plugin-desc">{book.authors.join(', ') || 'Autor desconhecido'}</p>
            </div>
            {book.subjects.length > 0 && (
              <div className="hub-actions">
                {book.subjects.map((s) => (
                  <span key={s} className="hub-badge">{s}</span>
                ))}
              </div>
            )}
            <div className="plugin-card-footer">
              <button type="button" className="hub-btn sm" onClick={() => void createReadingNote(book)}>
                <FilePlus2 size={14} /> Ficha (Nota)
              </button>
              <div className="hub-actions">
                {book.epubUrl && (
                  <a href={book.epubUrl} target="_blank" rel="noreferrer" className="hub-btn sm" style={{ textDecoration: 'none' }}>
                    EPUB
                  </a>
                )}
                {book.readUrl && (
                  <a href={book.readUrl} target="_blank" rel="noreferrer" className="hub-btn primary sm" style={{ textDecoration: 'none' }}>
                    Ler <ExternalLink size={13} />
                  </a>
                )}
              </div>
            </div>
          </article>
        ))}
      </section>
    </div>
  )
}
