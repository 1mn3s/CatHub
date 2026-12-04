import { useEffect, useRef, useState } from 'react'
import { BookOpenText, ChevronLeft, ChevronRight, FilePlus2, Layers, Upload } from 'lucide-react'
import ePub from 'epubjs'
import type { Book, Rendition } from 'epubjs'
import type { PluginViewProps } from '../../sdk/types'
import { flattenToc } from './service'
import type { EpubTocEntry } from './service'

export default function CatReaderView({ config, host }: PluginViewProps) {
  const viewerRef = useRef<HTMLDivElement | null>(null)
  const bookRef = useRef<Book | null>(null)
  const renditionRef = useRef<Rendition | null>(null)
  const [bookTitle, setBookTitle] = useState('')
  const [toc, setToc] = useState<EpubTocEntry[]>([])
  const [fontSize, setFontSize] = useState(Number(config.fontSizePct || 105))
  const [quote, setQuote] = useState('')
  const [error, setError] = useState('')

  useEffect(() => {
    return () => {
      renditionRef.current?.destroy()
      bookRef.current?.destroy()
    }
  }, [])

  useEffect(() => {
    renditionRef.current?.themes.fontSize(`${fontSize}%`)
  }, [fontSize])

  const openEpub = async (file: File | undefined) => {
    if (!file || !viewerRef.current) return
    setError('')
    try {
      renditionRef.current?.destroy()
      bookRef.current?.destroy()
      viewerRef.current.innerHTML = ''
      const buf = await file.arrayBuffer()
      const book = ePub(buf)
      bookRef.current = book
      const rendition = book.renderTo(viewerRef.current, {
        width: '100%',
        height: 460,
        spread: 'none'
      })
      renditionRef.current = rendition
      rendition.themes.fontSize(`${fontSize}%`)
      await rendition.display()
      const meta = await book.loaded.metadata
      setBookTitle(meta.title || file.name)
      const nav = await book.loaded.navigation
      setToc(flattenToc(nav.toc as unknown as Array<{ id?: string; label?: string; href?: string; subitems?: unknown[] }>))
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao abrir arquivo .epub.')
    }
  }

  return (
    <div className="eco-stack">
      <section className="hub-card">
        <div className="fin-filters">
          <label className="hub-btn primary sm" style={{ cursor: 'pointer' }}>
            <Upload size={14} /> Abrir Livro .epub
            <input type="file" accept=".epub" hidden onChange={(e) => void openEpub(e.target.files?.[0])} />
          </label>
          <button type="button" className="hub-btn sm" disabled={!bookTitle} onClick={() => void renditionRef.current?.prev()}>
            <ChevronLeft size={14} /> Anterior
          </button>
          <button type="button" className="hub-btn sm" disabled={!bookTitle} onClick={() => void renditionRef.current?.next()}>
            Próxima <ChevronRight size={14} />
          </button>
          <label className="hub-field" style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <span>Fonte: {fontSize}%</span>
            <input type="range" min="80" max="160" step="5" value={fontSize} onChange={(e) => setFontSize(Number(e.target.value))} />
          </label>
          {bookTitle && <span className="hub-badge accent"><BookOpenText size={13} /> {bookTitle}</span>}
        </div>
        {error && <div className="hub-alert" style={{ marginTop: 10 }}>{error}</div>}
      </section>

      <div className="cal-layout">
        <section className="hub-card eco-stack">
          <h3 style={{ marginTop: 0 }}>Sumário ({toc.length})</h3>
          <div style={{ maxHeight: 420, overflow: 'auto', display: 'flex', flexDirection: 'column', gap: 6 }}>
            {toc.length === 0 ? (
              <p className="plugin-desc" style={{ fontSize: '0.82rem' }}>Abra um arquivo .epub para navegar pelos capítulos.</p>
            ) : (
              toc.map((ch) => (
                <button
                  key={ch.id}
                  type="button"
                  className="hub-btn sm"
                  style={{ justifyContent: 'flex-start', textAlign: 'left', height: 'auto', padding: '6px 10px' }}
                  onClick={() => void renditionRef.current?.display(ch.href)}
                >
                  {ch.label}
                </button>
              ))
            )}
          </div>
        </section>

        <section className="hub-card eco-stack">
          <div
            ref={viewerRef}
            style={{
              minHeight: 460,
              background: '#ffffff',
              color: '#111827',
              borderRadius: 10,
              border: '1px solid var(--border)',
              overflow: 'hidden'
            }}
          />
          <div className="fin-filters">
            <input
              type="text"
              className="fin-input"
              style={{ flex: 1 }}
              value={quote}
              onChange={(e) => setQuote(e.target.value)}
              placeholder="Cole um trecho ou anotação do livro para salvar…"
            />
            <button
              type="button"
              className="hub-btn sm"
              disabled={!quote.trim()}
              onClick={() => void host.createNote(`Citação: ${bookTitle || 'EPUB'}`, `> ${quote.trim()}\n\n— *${bookTitle || 'Livro EPUB'}*`)}
            >
              <FilePlus2 size={14} /> Nota
            </button>
            <button
              type="button"
              className="hub-btn sm"
              disabled={!quote.trim()}
              onClick={() => void host.createFlashcard(bookTitle || 'Leitura EPUB', quote.trim(), 'Leituras')}
            >
              <Layers size={14} /> Card
            </button>
          </div>
        </section>
      </div>
    </div>
  )
}
