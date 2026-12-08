import { useEffect, useMemo, useRef, useState } from 'react'
import {
  FileText,
  FolderTree,
  LayoutGrid,
  Maximize2,
  Minimize2,
  Presentation,
  Printer,
  X
} from 'lucide-react'
import { api } from '../../api'
import type { Page } from '../../types'
import { buildPresentationDeck, type SourceNote, type TipTapNode } from './slideBuilder'
import './presentation.css'

export type PresentationModalProps = {
  rootNote: SourceNote
  childIds?: string[]
  initialIncludeChildren?: boolean
  onClose: () => void
}

type TransitionMode = 'slide' | 'fade' | 'convex' | 'none'
type PresTheme = 'cathub' | 'cinema' | 'paper'

export function PresentationModal({
  rootNote,
  childIds = [],
  initialIncludeChildren = false,
  onClose
}: PresentationModalProps) {
  const overlayRef = useRef<HTMLDivElement>(null)
  const revealRootRef = useRef<HTMLDivElement>(null)
  const deckApiRef = useRef<{
    destroy?: () => void
    toggleOverview?: () => void
    layout?: () => void
  } | null>(null)

  const [includeChildren, setIncludeChildren] = useState(
    initialIncludeChildren && childIds.length > 0
  )
  const [childNotes, setChildNotes] = useState<SourceNote[]>([])
  const [loadingChildren, setLoadingChildren] = useState(false)
  const [transition, setTransition] = useState<TransitionMode>('slide')
  const [presTheme, setPresTheme] = useState<PresTheme>('cathub')
  const [showNotes, setShowNotes] = useState(false)
  const [currentSpeakerNotes, setCurrentSpeakerNotes] = useState('')
  const [isFullscreen, setIsFullscreen] = useState(false)

  useEffect(() => {
    if (!includeChildren || childIds.length === 0) {
      setChildNotes([])
      return
    }
    let alive = true
    setLoadingChildren(true)
    void Promise.all(
      childIds.slice(0, 40).map((id) =>
        api<{ page: Page }>(`/pages/${id}`)
          .then((res) => ({
            id: res.page.id,
            title: res.page.title,
            tags: res.page.tags,
            content: res.page.content as TipTapNode
          }))
          .catch(() => null)
      )
    ).then((loaded) => {
      if (!alive) return
      setChildNotes(loaded.filter((item): item is NonNullable<typeof item> => item !== null))
      setLoadingChildren(false)
    })
    return () => {
      alive = false
    }
  }, [includeChildren, childIds])

  const columns = useMemo(
    () => buildPresentationDeck(rootNote, includeChildren ? childNotes : []),
    [rootNote, includeChildren, childNotes]
  )

  const totalSlides = useMemo(
    () => columns.reduce((sum, col) => sum + col.slides.length, 0),
    [columns]
  )

  // Initialize / re-initialize Reveal.js whenever deck structure or transition changes
  useEffect(() => {
    const el = revealRootRef.current
    if (!el || loadingChildren) return
    let cancelled = false

    const init = async () => {
      await import('reveal.js/reveal.css')
      const { default: Reveal } = await import('reveal.js')
      if (cancelled || !revealRootRef.current) return

      // Hydrate KaTeX math if present
      const mathEls = revealRootRef.current.querySelectorAll<HTMLElement>('.cathub-slide-math')
      if (mathEls.length > 0) {
        try {
          const katex = (await import('katex')).default
          mathEls.forEach((node) => {
            const latex = node.dataset.latex || ''
            if (!latex) return
            try {
              katex.render(latex, node, { throwOnError: false, displayMode: false })
            } catch {
              /* keep fallback text */
            }
          })
        } catch {
          /* ignore */
        }
      }

      // Hydrate Mermaid diagrams if present
      const mermaidEls =
        revealRootRef.current.querySelectorAll<HTMLElement>('.cathub-slide-mermaid')
      if (mermaidEls.length > 0) {
        try {
          const mermaid = (await import('mermaid')).default
          mermaid.initialize({
            startOnLoad: false,
            theme: presTheme === 'paper' ? 'default' : 'dark',
            securityLevel: 'strict'
          })
          let idx = 0
          for (const node of mermaidEls) {
            const code = node.dataset.mermaid || ''
            if (!code) continue
            try {
              const { svg } = await mermaid.render(`cathub-pres-mmd-${Date.now()}-${idx++}`, code)
              node.innerHTML = svg
            } catch {
              /* keep code block fallback */
            }
          }
        } catch {
          /* ignore */
        }
      }

      if (cancelled || !revealRootRef.current) return

      const deck = new Reveal(revealRootRef.current, {
        embedded: true,
        hash: false,
        controls: true,
        progress: true,
        slideNumber: 'c/t',
        center: true,
        overview: true,
        keyboard: true,
        touch: true,
        transition,
        width: 1120,
        height: 680,
        margin: 0.06
      })
      deckApiRef.current = deck
      await deck.initialize()
      if (cancelled) {
        deck.destroy()
        return
      }

      const syncSpeakerNotes = () => {
        const currentSlide = deck.getCurrentSlide?.()
        const aside = currentSlide?.querySelector('aside.notes')
        setCurrentSpeakerNotes(aside?.textContent?.trim() || '')
      }
      deck.on('slidechanged', syncSpeakerNotes)
      syncSpeakerNotes()
    }

    void init()
    return () => {
      cancelled = true
      try {
        deckApiRef.current?.destroy?.()
      } catch {
        /* ignore cleanup errors */
      }
      deckApiRef.current = null
    }
  }, [columns, transition, loadingChildren, presTheme])

  // Keyboard shortcuts for fullscreen (F) and Escape when not in overview
  useEffect(() => {
    const onFsChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement))
      setTimeout(() => deckApiRef.current?.layout?.(), 60)
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'f' || event.key === 'F') {
        if (event.target instanceof HTMLInputElement || event.target instanceof HTMLSelectElement)
          return
        event.preventDefault()
        if (!document.fullscreenElement) {
          void overlayRef.current?.requestFullscreen?.().catch(() => {})
        } else {
          void document.exitFullscreen?.().catch(() => {})
        }
      }
    }
    document.addEventListener('fullscreenchange', onFsChange)
    window.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('fullscreenchange', onFsChange)
      window.removeEventListener('keydown', onKeyDown)
      if (document.fullscreenElement === overlayRef.current) {
        void document.exitFullscreen?.().catch(() => {})
      }
    }
  }, [])

  const toggleFullscreen = () => {
    if (!document.fullscreenElement) {
      void overlayRef.current?.requestFullscreen?.().catch(() => {})
    } else {
      void document.exitFullscreen?.().catch(() => {})
    }
  }

  const printSlides = () => {
    const allSlides = columns.flatMap((col) => col.slides)
    const win = window.open('', '_blank', 'width=1100,height=740')
    if (!win) return
    win.document.write(`<!doctype html>
<html lang="pt-BR">
<head>
  <meta charset="UTF-8" />
  <title>${rootNote.title.replace(/</g, '&lt;')} · Apresentação</title>
  <style>
    @page { size: landscape; margin: 12mm; }
    body { margin: 0; font-family: system-ui, -apple-system, sans-serif; color: #1c1917; background: #fff; }
    .slide-page {
      page-break-after: always;
      min-height: 92vh;
      display: flex;
      flex-direction: column;
      justify-content: center;
      padding: 36px 48px;
      box-sizing: border-box;
      border-bottom: 1px dashed #e5e7eb;
    }
    .slide-page:last-child { page-break-after: auto; border-bottom: 0; }
    h1 { font-size: 34px; margin: 0 0 16px; }
    h2 { font-size: 26px; margin: 0 0 12px; }
    p, li { font-size: 18px; line-height: 1.55; }
    pre { background: #f5f5f4; padding: 14px; border-radius: 8px; overflow: auto; }
    img { max-width: 100%; max-height: 420px; object-fit: contain; }
    blockquote { border-left: 4px solid #4f46e5; padding: 8px 16px; margin: 12px 0; background: #f8fafc; }
    table { width: 100%; border-collapse: collapse; }
    th, td { border: 1px solid #d6d3d1; padding: 8px 10px; text-align: left; }
    @media print { .slide-page { border-bottom: 0; } }
  </style>
</head>
<body>
  ${allSlides.map((s) => `<section class="slide-page">${s.html}</section>`).join('\n')}
</body>
</html>`)
    win.document.close()
    win.focus()
    setTimeout(() => win.print(), 250)
  }

  return (
    <div
      ref={overlayRef}
      className="cathub-pres-overlay"
      data-pres-theme={presTheme}
      role="dialog"
      aria-modal="true"
      aria-label={`Apresentação: ${rootNote.title}`}
    >
      <header className="cathub-pres-topbar">
        <div className="cathub-pres-title">
          <Presentation size={16} aria-hidden="true" />
          <span>{rootNote.title}</span>
          <small style={{ color: 'var(--pres-muted)', fontWeight: 500 }}>
            ({totalSlides} {totalSlides === 1 ? 'slide' : 'slides'})
          </small>
        </div>

        <div className="cathub-pres-controls">
          {childIds.length > 0 && (
            <button
              type="button"
              className={`btn sm ${includeChildren ? 'primary' : 'secondary'}`}
              aria-pressed={includeChildren}
              title="Incluir subnotas em colunas horizontais (estilo Trilium)"
              onClick={() => setIncludeChildren((v) => !v)}
            >
              <FolderTree size={14} /> Subnotas ({childIds.length})
            </button>
          )}

          <select
            aria-label="Transição dos slides"
            value={transition}
            onChange={(e) => setTransition(e.target.value as TransitionMode)}
          >
            <option value="slide">Transição: Deslizar</option>
            <option value="fade">Transição: Suave</option>
            <option value="convex">Transição: 3D</option>
            <option value="none">Sem transição</option>
          </select>

          <select
            aria-label="Tema da apresentação"
            value={presTheme}
            onChange={(e) => setPresTheme(e.target.value as PresTheme)}
          >
            <option value="cathub">Tema do CatHub</option>
            <option value="cinema">Escuro cinema</option>
            <option value="paper">Claro papel</option>
          </select>

          <button
            type="button"
            className={`btn sm ${showNotes ? 'primary' : 'secondary'}`}
            aria-pressed={showNotes}
            title="Mostrar notas do apresentador (blocos 'Fala:' ou 'Nota:')"
            onClick={() => setShowNotes((v) => !v)}
          >
            <FileText size={14} /> Notas
          </button>

          <button
            type="button"
            className="btn secondary sm"
            title="Visão geral dos slides (tecla O)"
            onClick={() => deckApiRef.current?.toggleOverview?.()}
          >
            <LayoutGrid size={14} /> Grade
          </button>

          <button
            type="button"
            className="btn secondary sm"
            title="Imprimir ou salvar slides em PDF"
            onClick={printSlides}
          >
            <Printer size={14} /> PDF
          </button>

          <button
            type="button"
            className="btn secondary sm"
            title="Tela cheia (tecla F)"
            onClick={toggleFullscreen}
          >
            {isFullscreen ? <Minimize2 size={14} /> : <Maximize2 size={14} />}
          </button>

          <button
            type="button"
            className="btn secondary sm"
            aria-label="Fechar apresentação"
            onClick={onClose}
          >
            <X size={15} /> Sair
          </button>
        </div>
      </header>

      <div className="cathub-pres-stage">
        {loadingChildren ? (
          <div style={{ display: 'grid', placeItems: 'center', height: '100%' }}>
            Carregando subnotas da apresentação…
          </div>
        ) : (
          <div ref={revealRootRef} className="reveal">
            <div className="slides">
              {columns.map((col, colIdx) =>
                col.slides.length === 1 ? (
                  <section key={`${col.sourceId}-${colIdx}`}>
                    <div dangerouslySetInnerHTML={{ __html: col.slides[0].html }} />
                    {col.slides[0].speakerNotes && (
                      <aside className="notes">{col.slides[0].speakerNotes}</aside>
                    )}
                  </section>
                ) : (
                  <section key={`${col.sourceId}-${colIdx}`}>
                    {col.slides.map((slide) => (
                      <section key={slide.id}>
                        <div dangerouslySetInnerHTML={{ __html: slide.html }} />
                        {slide.speakerNotes && (
                          <aside className="notes">{slide.speakerNotes}</aside>
                        )}
                      </section>
                    ))}
                  </section>
                )
              )}
            </div>
          </div>
        )}
      </div>

      {showNotes && (
        <aside className="cathub-pres-notes-bar" aria-label="Notas do apresentador">
          <small>Notas do apresentador</small>
          {currentSpeakerNotes || (
            <span style={{ color: 'var(--pres-muted)' }}>
              Sem notas neste slide. Use uma citação começando com <code>Fala:</code> ou{' '}
              <code>Nota:</code> no documento para adicionar anotações ocultas na projeção.
            </span>
          )}
        </aside>
      )}
    </div>
  )
}
