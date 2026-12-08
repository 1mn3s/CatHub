import { ResponsiveActions } from '../../components/ActionMenu'
import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import {
  CheckCircle2,
  Download,
  Edit3,
  FileCode2,
  FileText,
  Layers,
  Menu,
  Moon,
  Play,
  Plus,
  Search,
  Settings2,
  Sparkles,
  Sun,
  Trash2,
  Upload,
  X
} from 'lucide-react'
import { api } from '../../api'
import type { PageMeta } from '../../types'
import { AppSidebar, HeaderNav } from '../../components/AppSidebar'
import { SidebarTools } from '../../components/SidebarTools'
import { Dialog } from '../../components/Dialog'
import { MarkdownMessage } from '../ai/MarkdownMessage'
import { LearningIndicator } from '../learning/LearningContext'
import {
  STANDARD_FLASHCARDS_TEMPLATE,
  exportFlashcardsToMarkdown,
  parseFlashcardsMarkdown
} from './markdownFormat'
import './flashcards.css'

type Flashcard = {
  id: string
  deck: string
  cardType: 'basic' | 'cloze'
  front: string
  back: string
  pageId: string | null
  easeFactor: number
  intervalDays: number
  repetitions: number
  lapses: number
  dueAt: string
  suspended: boolean
  previews: Record<1 | 2 | 3 | 4, string>
}

type FlashcardStats = {
  total: number
  due: number
  reviewedToday: number
  decks: Array<{ deck: string; total: number; due: number }>
}

function downloadTextFile(filename: string, content: string) {
  const blob = new Blob([content], { type: 'text/markdown;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  document.body.appendChild(link)
  link.click()
  link.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}

function renderCloze(text: string, revealed: boolean) {
  const regex = /\{\{c\d+::([^}]+)\}\}/g
  const parts: Array<{ type: 'text' | 'cloze'; value: string }> = []
  let last = 0
  let match: RegExpExecArray | null
  while ((match = regex.exec(text)) !== null) {
    if (match.index > last) parts.push({ type: 'text', value: text.slice(last, match.index) })
    parts.push({ type: 'cloze', value: match[1] })
    last = match.index + match[0].length
  }
  if (last < text.length) parts.push({ type: 'text', value: text.slice(last) })
  return parts.map((part, i) =>
    part.type === 'text' ? (
      <Fragment key={i}>{part.value}</Fragment>
    ) : revealed ? (
      <span key={i} className="fc-cloze-revealed">
        {part.value}
      </span>
    ) : (
      <span key={i} className="fc-cloze-blank">
        […]
      </span>
    )
  )
}

export function FlashcardsWorkspace({
  theme,
  pages,
  onTheme,
  onSettings,
  onLibrary,
  onCurriculum,
  onDashboard,
  onChat,
  onGraph,
  onOpenNote,
  studiesSubbar
}: {
  theme: 'dark' | 'light'
  pages: PageMeta[]
  onTheme: () => void
  onSettings?: () => void
  onLibrary: () => void
  onCurriculum: () => void
  onDashboard: () => void
  onChat: () => void
  onGraph?: () => void
  onOpenNote: (id: string) => void
  studiesSubbar?: ReactNode
}) {
  const [sidebarOpen, setSidebarOpen] = useState(false)
  const [mode, setMode] = useState<'review' | 'manage'>('review')
  const [stats, setStats] = useState<FlashcardStats | null>(null)
  const [dueQueue, setDueQueue] = useState<Flashcard[]>([])
  const [allCards, setAllCards] = useState<Flashcard[]>([])
  const [deckFilter, setDeckFilter] = useState('')
  const [query, setQuery] = useState('')
  const [revealed, setRevealed] = useState(false)
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [mdDragOver, setMdDragOver] = useState(false)
  const [importOpen, setImportOpen] = useState(false)
  const [mdSource, setMdSource] = useState('')
  const [mdDefaultDeck, setMdDefaultDeck] = useState('')
  const [mdSkipDuplicates, setMdSkipDuplicates] = useState(true)
  const [mdPageId, setMdPageId] = useState('')
  const mdFileInputRef = useRef<HTMLInputElement>(null)
  const [editor, setEditor] = useState<{
    id?: string
    deck: string
    cardType: 'basic' | 'cloze'
    front: string
    back: string
    pageId: string
  } | null>(null)

  const pageMap = useMemo(() => new Map(pages.map((p) => [p.id, p])), [pages])

  const parsedMd = useMemo(
    () =>
      parseFlashcardsMarkdown(mdSource, {
        defaultDeck: mdDefaultDeck.trim() || deckFilter || 'Geral'
      }),
    [mdSource, mdDefaultDeck, deckFilter]
  )

  const load = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const deckQs = deckFilter ? `&deck=${encodeURIComponent(deckFilter)}` : ''
      const [s, due, all] = await Promise.all([
        api<FlashcardStats>('/flashcards/stats'),
        api<{ cards: Flashcard[] }>(`/flashcards?dueOnly=true${deckQs}`),
        api<{ cards: Flashcard[] }>(
          `/flashcards?${deckFilter ? `deck=${encodeURIComponent(deckFilter)}` : ''}`
        )
      ])
      setStats(s)
      setDueQueue(due.cards)
      setAllCards(all.cards)
      setRevealed(false)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Falha ao carregar flashcards')
    } finally {
      setLoading(false)
    }
  }, [deckFilter])

  useEffect(() => {
    void load()
  }, [load])

  const currentCard = dueQueue[0] || null

  const submitRating = useCallback(
    async (rating: 1 | 2 | 3 | 4) => {
      if (!currentCard || busy) return
      setBusy(true)
      try {
        await api(`/flashcards/${currentCard.id}/review`, {
          method: 'POST',
          body: JSON.stringify({ rating })
        })
        await load()
      } catch (e) {
        setError(e instanceof Error ? e.message : 'Falha ao registrar revisão')
      } finally {
        setBusy(false)
      }
    },
    [currentCard, busy, load]
  )

  useEffect(() => {
    if (mode !== 'review' || !currentCard || editor || importOpen) return
    const onKey = (event: KeyboardEvent) => {
      if ((event.target as HTMLElement)?.closest('input, textarea, select, dialog')) return
      if (event.code === 'Space' && !revealed) {
        event.preventDefault()
        setRevealed(true)
      } else if (revealed && ['Digit1', 'Digit2', 'Digit3', 'Digit4'].includes(event.code)) {
        event.preventDefault()
        void submitRating(Number(event.code.slice(5)) as 1 | 2 | 3 | 4)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [mode, currentCard, revealed, editor, importOpen, submitRating])

  const openImportDialog = (initialText = '', initialDeck = '') => {
    setMdDefaultDeck(initialDeck || deckFilter || '')
    if (initialText) setMdSource(initialText)
    setMdPageId('')
    setError('')
    setImportOpen(true)
  }

  const loadMarkdownFiles = async (files: FileList | File[]) => {
    const mdFiles = Array.from(files).filter((f) => /\.(md|markdown|txt)$/i.test(f.name))
    if (!mdFiles.length) {
      setError('Selecione arquivos .md ou .txt.')
      return
    }
    const chunks: string[] = []
    let fallbackDeck = mdDefaultDeck || deckFilter || ''
    for (const file of mdFiles) {
      const text = (await file.text()).trim()
      if (!text) continue
      const fileDeck = file.name.replace(/\.(md|markdown|txt)$/i, '').trim()
      if (!fallbackDeck && fileDeck) fallbackDeck = fileDeck
      const hasH1 = /^#\s+/m.test(text)
      chunks.push(hasH1 || mdFiles.length === 1 ? text : `# ${fileDeck || 'Geral'}\n\n${text}`)
    }
    if (!chunks.length) {
      setError('Arquivo vazio.')
      return
    }
    setMdDefaultDeck(fallbackDeck)
    setMdSource((prev) => (prev.trim() ? `${prev.trim()}\n\n${chunks.join('\n\n')}` : chunks.join('\n\n')))
    setImportOpen(true)
    setError('')
  }

  const runMarkdownImport = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!parsedMd.cards.length || busy) return
    setBusy(true)
    setError('')
    try {
      const result = await api<{ created: number; skipped: number }>('/flashcards/batch', {
        method: 'POST',
        body: JSON.stringify({
          skipDuplicates: mdSkipDuplicates,
          cards: parsedMd.cards.map((c) => ({
            ...c,
            pageId: mdPageId || null
          }))
        })
      })
      setImportOpen(false)
      setMdSource('')
      setNotice(
        result.skipped
          ? `${result.created} cartão(ões) importado(s) · ${result.skipped} duplicado(s) ignorado(s).`
          : `${result.created} cartão(ões) importado(s) com sucesso.`
      )
      await load()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Falha ao importar flashcards')
    } finally {
      setBusy(false)
    }
  }

  const exportCurrentMarkdown = () => {
    if (!allCards.length) return
    const md = exportFlashcardsToMarkdown(allCards)
    const slug = (deckFilter || 'flashcards').replace(/[\\/*?:"<>|\r\n]+/g, '-').slice(0, 60)
    downloadTextFile(`${slug}.md`, md)
  }

  const saveCard = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!editor) return
    setBusy(true)
    setError('')
    try {
      const payload = {
        deck: editor.deck.trim() || 'Geral',
        cardType: editor.cardType,
        front: editor.front.trim(),
        back: editor.back.trim(),
        pageId: editor.pageId || null
      }
      if (editor.id) {
        await api(`/flashcards/${editor.id}`, { method: 'PATCH', body: JSON.stringify(payload) })
      } else {
        await api('/flashcards', { method: 'POST', body: JSON.stringify(payload) })
      }
      setEditor(null)
      await load()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Falha ao salvar flashcard')
    } finally {
      setBusy(false)
    }
  }

  const removeCard = async (id: string) => {
    if (!confirm('Excluir este flashcard permanentemente?')) return
    setBusy(true)
    try {
      await api(`/flashcards/${id}`, { method: 'DELETE' })
      await load()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Falha ao excluir flashcard')
    } finally {
      setBusy(false)
    }
  }

  const filteredCards = useMemo(() => {
    const q = query.trim().toLocaleLowerCase('pt-BR')
    if (!q) return allCards
    return allCards.filter(
      (c) =>
        c.front.toLocaleLowerCase('pt-BR').includes(q) ||
        c.back.toLocaleLowerCase('pt-BR').includes(q) ||
        c.deck.toLocaleLowerCase('pt-BR').includes(q)
    )
  }, [allCards, query])

  return (
    <div className="app-shell">
      <AppSidebar
        active="flashcards"
        open={sidebarOpen}
        onOpen={() => setSidebarOpen(true)}
        onClose={() => setSidebarOpen(false)}
        onLibrary={onLibrary}
        onCurriculum={onCurriculum}
        onDashboard={onDashboard}
        onChat={onChat}
        onFlashcards={() => setSidebarOpen(false)}
        onGraph={onGraph}
      >
        <div className="sidebar-section-title">
          <span>BARALHOS</span>
          <div className="sidebar-section-actions">
            <button
              type="button"
              className="icon-btn sm"
              title="Importar flashcards (.md)"
              aria-label="Importar flashcards (.md)"
              onClick={() => openImportDialog()}
            >
              <Upload size={16} />
            </button>
            <button
              type="button"
              className="icon-btn sm"
              title="Novo flashcard"
              aria-label="Novo flashcard"
              onClick={() =>
                setEditor({
                  deck: deckFilter || 'Geral',
                  cardType: 'basic',
                  front: '',
                  back: '',
                  pageId: ''
                })
              }
            >
              <Plus size={18} />
            </button>
          </div>
        </div>
        <div className="tree-list">
          <div className={`tree-item ${deckFilter === '' ? 'selected' : ''}`}>
            <button type="button" className="tree-select" onClick={() => setDeckFilter('')}>
              <Layers size={15} />
              <span>Todos ({stats?.due ?? 0})</span>
            </button>
          </div>
          {(stats?.decks || []).map((d) => (
            <div key={d.deck} className={`tree-item ${deckFilter === d.deck ? 'selected' : ''}`}>
              <button type="button" className="tree-select" onClick={() => setDeckFilter(d.deck)}>
                <Layers size={15} />
                <span>
                  {d.deck} ({d.due}/{d.total})
                </span>
              </button>
            </div>
          ))}
        </div>
      </AppSidebar>
      <div className="workspace">
        <header className="topbar">
          <div className="topbar-left">
            <button
              type="button"
              className="icon-btn mobile-only"
              aria-label="Abrir menu"
              onClick={() => setSidebarOpen(true)}
            >
              <Menu size={22} />
            </button>
            <HeaderNav
              active="flashcards"
              onLibrary={onLibrary}
              onCurriculum={onCurriculum}
              onDashboard={onDashboard}
              onChat={onChat}
              onFlashcards={() => {}}
              onGraph={onGraph}
            />
            {!studiesSubbar && (
              <span className="breadcrumb">
                <strong>Flashcards</strong>
              </span>
            )}
          </div>
          <ResponsiveActions>
            <LearningIndicator allowQuickStart />
            <SidebarTools />
            <button
              type="button"
              className="icon-btn header-icon-btn"
              title="Trocar tema"
              aria-label="Trocar tema"
              onClick={onTheme}
            >
              {theme === 'dark' ? <Sun size={21} /> : <Moon size={21} />}
            </button>
            {onSettings && (
              <button
                type="button"
                className="icon-btn header-icon-btn"
                title="Configurações"
                aria-label="Configurações"
                onClick={onSettings}
              >
                <Settings2 size={21} />
              </button>
            )}
          </ResponsiveActions>
        </header>
        {studiesSubbar}
        <main
          id="main-content"
          tabIndex={-1}
          className={`flashcards-main ${mdDragOver ? 'is-md-drop' : ''}`}
          onDragOver={(e) => {
            if (e.dataTransfer.types.includes('Files')) {
              e.preventDefault()
              e.dataTransfer.dropEffect = 'copy'
              setMdDragOver(true)
            }
          }}
          onDragLeave={(e) => {
            if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setMdDragOver(false)
          }}
          onDrop={(e) => {
            if (e.dataTransfer.files?.length) {
              e.preventDefault()
              setMdDragOver(false)
              void loadMarkdownFiles(e.dataTransfer.files)
            }
          }}
        >
          <div className="flashcards-shell">
            <header className="fc-header">
              <div>
                <h1>Flashcards {deckFilter ? `· ${deckFilter}` : ''}</h1>
              </div>
              <div className="fc-toolbar">
                <div className="fc-mode-tabs" role="tablist" aria-label="Modo de flashcards">
                  <button
                    type="button"
                    role="tab"
                    aria-selected={mode === 'review'}
                    className={`fc-mode-tab ${mode === 'review' ? 'active' : ''}`}
                    onClick={() => setMode('review')}
                  >
                    <Play size={14} /> Revisar ({dueQueue.length})
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={mode === 'manage'}
                    className={`fc-mode-tab ${mode === 'manage' ? 'active' : ''}`}
                    onClick={() => setMode('manage')}
                  >
                    <Layers size={14} /> Cartões ({allCards.length})
                  </button>
                </div>
                <button
                  type="button"
                  className="btn secondary"
                  onClick={() => openImportDialog()}
                >
                  <Upload size={15} /> Importar .md
                </button>
                {allCards.length > 0 && (
                  <button
                    type="button"
                    className="btn fc-ghost-btn"
                    title="Exportar baralho em Markdown"
                    onClick={exportCurrentMarkdown}
                  >
                    <Download size={15} /> Exportar .md
                  </button>
                )}
                <button
                  type="button"
                  className="btn primary"
                  onClick={() =>
                    setEditor({
                      deck: deckFilter || 'Geral',
                      cardType: 'basic',
                      front: '',
                      back: '',
                      pageId: ''
                    })
                  }
                >
                  <Plus size={16} /> Novo cartão
                </button>
              </div>
            </header>
            <section className="fc-stats-row" aria-label="Estatísticas de flashcards">
              <div className="fc-stat-card">
                <strong>{stats?.due ?? 0}</strong>
                <span>Pendentes</span>
              </div>
              <div className="fc-stat-card">
                <strong>{stats?.reviewedToday ?? 0}</strong>
                <span>Hoje</span>
              </div>
              <div className="fc-stat-card">
                <strong>{stats?.total ?? 0}</strong>
                <span>Total</span>
              </div>
              <div className="fc-stat-card">
                <strong>{stats?.decks.length ?? 0}</strong>
                <span>Baralhos</span>
              </div>
            </section>
            {notice && (
              <div className="fc-notice" role="status">
                <span>{notice}</span>
                <button type="button" className="icon-btn sm" aria-label="Fechar" onClick={() => setNotice('')}>
                  <X size={14} />
                </button>
              </div>
            )}
            {error && (
              <p role="alert" className="error-banner">
                {error}
              </p>
            )}
            {loading ? (
              <p role="status">Carregando…</p>
            ) : mode === 'review' ? (
              <section className="fc-review-stage" aria-label="Sessão de revisão">
                {currentCard ? (
                  <>
                    <div className="fc-review-meta">
                      <span>
                        <strong>{currentCard.deck}</strong> · {dueQueue.length} na fila
                      </span>
                      {currentCard.pageId && pageMap.get(currentCard.pageId) && (
                        <button
                          type="button"
                          className="btn quiet sm"
                          onClick={() => onOpenNote(currentCard.pageId!)}
                        >
                          <FileText size={14} /> {pageMap.get(currentCard.pageId)?.title}
                        </button>
                      )}
                    </div>
                    <div className="fc-card-face">
                      {currentCard.cardType === 'cloze'
                        ? renderCloze(currentCard.front, revealed)
                        : currentCard.front}
                    </div>
                    {!revealed ? (
                      <button
                        type="button"
                        className="btn primary"
                        onClick={() => setRevealed(true)}
                      >
                        Mostrar resposta
                      </button>
                    ) : (
                      <>
                        {currentCard.back && <div className="fc-card-back">{currentCard.back.includes('/api/notebooks/') ? <MarkdownMessage content={currentCard.back} /> : currentCard.back}</div>}
                        <div className="fc-rating-row" role="group" aria-label="Avaliar memorização">
                          {(
                            [
                              [1, '1 · Errei'],
                              [2, '2 · Difícil'],
                              [3, '3 · Bom'],
                              [4, '4 · Fácil']
                            ] as const
                          ).map(([rating, label]) => (
                            <button
                              key={rating}
                              type="button"
                              disabled={busy}
                              className={`fc-rating-btn r-${rating}`}
                              onClick={() => void submitRating(rating)}
                            >
                              <strong>{label}</strong>
                              <small>{currentCard.previews[rating]}</small>
                            </button>
                          ))}
                        </div>
                      </>
                    )}
                  </>
                ) : (
                  <div className="fc-empty-state">
                    <div className="fc-empty-icon" aria-hidden="true">
                      <CheckCircle2 size={30} />
                    </div>
                    <h2>{allCards.length ? 'Fila concluída por hoje' : 'Nenhum flashcard ainda'}</h2>
                    <p className="fc-empty-subtitle">
                      {allCards.length
                        ? 'Você revisou todos os cartões pendentes. Volte depois ou adicione novos cartões.'
                        : 'Crie seu primeiro cartão ou importe um arquivo Markdown (.md) para iniciar a revisão espaçada.'}
                    </p>
                    <div className="fc-empty-actions">
                      <button
                        type="button"
                        className="btn primary"
                        onClick={() => openImportDialog()}
                      >
                        <Upload size={15} /> Importar .md
                      </button>
                      <button
                        type="button"
                        className="btn secondary"
                        onClick={() =>
                          setEditor({
                            deck: deckFilter || 'Geral',
                            cardType: 'basic',
                            front: '',
                            back: '',
                            pageId: ''
                          })
                        }
                      >
                        <Plus size={15} /> Novo cartão
                      </button>
                      <button
                        type="button"
                        className="btn fc-ghost-btn"
                        onClick={() =>
                          downloadTextFile('modelo-flashcards.md', STANDARD_FLASHCARDS_TEMPLATE)
                        }
                      >
                        <Download size={15} /> Baixar modelo .md
                      </button>
                    </div>
                  </div>
                )}
              </section>
            ) : (
              <>
                <div className="fc-toolbar">
                  <label className="study-ux-search">
                    <Search size={15} />
                    <input
                      aria-label="Pesquisar flashcards"
                      placeholder="Buscar cartões…"
                      value={query}
                      onChange={(e) => setQuery(e.target.value)}
                    />
                  </label>
                </div>
                <div className="fc-deck-list">
                  {filteredCards.map((card) => (
                    <article key={card.id} className="fc-item-card">
                      <div className="fc-item-top">
                        <span>{card.deck}</span>
                        <span>
                          {card.cardType === 'cloze' ? 'Cloze' : 'Básico'} · {card.intervalDays}d
                        </span>
                      </div>
                      <div className="fc-item-front">{card.front}</div>
                      {card.back && <div className="fc-item-back">{card.back.includes('/api/notebooks/') ? <MarkdownMessage content={card.back} /> : card.back}</div>}
                      <div className="fc-item-actions">
                        <button
                          type="button"
                          className="btn secondary sm"
                          onClick={() =>
                            setEditor({
                              id: card.id,
                              deck: card.deck,
                              cardType: card.cardType,
                              front: card.front,
                              back: card.back,
                              pageId: card.pageId || ''
                            })
                          }
                        >
                          <Edit3 size={13} /> Editar
                        </button>
                        {card.pageId && pageMap.get(card.pageId) && (
                          <button
                            type="button"
                            className="btn quiet sm"
                            onClick={() => onOpenNote(card.pageId!)}
                          >
                            Nota
                          </button>
                        )}
                        <button
                          type="button"
                          className="btn quiet sm danger-text"
                          onClick={() => void removeCard(card.id)}
                        >
                          <Trash2 size={13} />
                        </button>
                      </div>
                    </article>
                  ))}
                </div>
              </>
            )}
          </div>
        </main>
      </div>

      {importOpen && (
        <Dialog
          className="fc-md-dialog"
          labelledBy="fc-md-import-title"
          busy={busy}
          onClose={() => setImportOpen(false)}
        >
          <div className="modal-heading">
            <span className="modal-icon">
              <FileCode2 size={20} />
            </span>
            <div>
              <h2 id="fc-md-import-title">Importar Flashcards (.md)</h2>
            </div>
            <button
              type="button"
              className="icon-btn"
              aria-label="Fechar"
              disabled={busy}
              onClick={() => setImportOpen(false)}
            >
              <X size={18} />
            </button>
          </div>
          <form className="fc-md-form" onSubmit={(e) => void runMarkdownImport(e)}>
            <input
              ref={mdFileInputRef}
              type="file"
              multiple
              hidden
              accept=".md,.markdown,.txt"
              onChange={(e) => {
                if (e.target.files?.length) void loadMarkdownFiles(e.target.files)
                e.target.value = ''
              }}
            />
            <div className="fc-md-top-actions">
              <button
                type="button"
                className="btn secondary sm"
                onClick={() => mdFileInputRef.current?.click()}
              >
                <Upload size={14} /> Escolher arquivo .md
              </button>
              <button
                type="button"
                className="btn quiet sm"
                onClick={() => setMdSource(STANDARD_FLASHCARDS_TEMPLATE)}
              >
                <Sparkles size={14} /> Carregar exemplo
              </button>
              <button
                type="button"
                className="btn quiet sm"
                onClick={() =>
                  downloadTextFile('modelo-flashcards.md', STANDARD_FLASHCARDS_TEMPLATE)
                }
              >
                <Download size={14} /> Baixar modelo .md
              </button>
            </div>

            <div className="fc-md-meta-row">
              <label>
                Baralho padrão
                <input
                  value={mdDefaultDeck}
                  onChange={(e) => setMdDefaultDeck(e.target.value)}
                  placeholder={deckFilter || 'Geral'}
                  maxLength={80}
                />
              </label>
              <label>
                Nota vinculada
                <select value={mdPageId} onChange={(e) => setMdPageId(e.target.value)}>
                  <option value="">Nenhuma</option>
                  {pages.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.title}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <div className="fc-md-grid">
              <label className="fc-md-editor-col">
                <span>Markdown</span>
                <textarea
                  rows={11}
                  spellCheck={false}
                  value={mdSource}
                  onChange={(e) => setMdSource(e.target.value)}
                  placeholder={`# Baralho\n\nQ: Pergunta\nA: Resposta\n\nTermo :: Definição\n\nTexto com {{c1::lacuna}}`}
                />
              </label>

              <div className="fc-md-preview-col">
                <div className="fc-md-preview-head">
                  <span>
                    Prévia ({parsedMd.cards.length} {parsedMd.cards.length === 1 ? 'cartão' : 'cartões'})
                  </span>
                  {parsedMd.decks.length > 0 && (
                    <small>{parsedMd.decks.join(' · ')}</small>
                  )}
                </div>
                <div className="fc-md-preview-list">
                  {parsedMd.cards.length === 0 ? (
                    <div className="fc-md-format-ref">
                      <code># Baralho</code>
                      <code>Q: Pergunta / A: Resposta</code>
                      <code>Frente :: Verso</code>
                      <code>## Pergunta + resposta</code>
                      <code>{'Texto com {{c1::lacuna}}'}</code>
                    </div>
                  ) : (
                    parsedMd.cards.slice(0, 30).map((c, idx) => (
                      <div key={idx} className="fc-md-preview-card">
                        <div className="fc-md-preview-meta">
                          <span>{c.deck}</span>
                          <span>{c.cardType === 'cloze' ? 'Cloze' : 'Básico'}</span>
                        </div>
                        <strong>{c.front}</strong>
                        {c.back && <p>{c.back}</p>}
                      </div>
                    ))
                  )}
                  {parsedMd.cards.length > 30 && (
                    <small className="fc-md-more">+{parsedMd.cards.length - 30} cartões…</small>
                  )}
                </div>
              </div>
            </div>

            <div className="fc-md-footer">
              <label className="fc-md-check">
                <input
                  type="checkbox"
                  checked={mdSkipDuplicates}
                  onChange={(e) => setMdSkipDuplicates(e.target.checked)}
                />
                <span>Ignorar duplicados</span>
              </label>
              <div className="modal-bottom">
                <button
                  type="button"
                  className="btn quiet"
                  disabled={busy}
                  onClick={() => setImportOpen(false)}
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="btn primary"
                  disabled={busy || parsedMd.cards.length === 0}
                >
                  {busy
                    ? 'Importando…'
                    : `Importar ${parsedMd.cards.length} ${parsedMd.cards.length === 1 ? 'cartão' : 'cartões'}`}
                </button>
              </div>
            </div>
          </form>
        </Dialog>
      )}

      {editor && (
        <Dialog
          className="quick-fc-dialog"
          labelledBy="fc-editor-title"
          busy={busy}
          onClose={() => setEditor(null)}
        >
          <div className="modal-heading">
            <span className="modal-icon">
              <Layers size={20} />
            </span>
            <div>
              <h2 id="fc-editor-title">{editor.id ? 'Editar flashcard' : 'Novo flashcard'}</h2>
            </div>
            <button
              type="button"
              className="icon-btn"
              aria-label="Fechar"
              disabled={busy}
              onClick={() => setEditor(null)}
            >
              <X size={18} />
            </button>
          </div>
          <form className="fc-form" onSubmit={(e) => void saveCard(e)}>
            <label>
              Baralho
              <input
                value={editor.deck}
                onChange={(e) => setEditor({ ...editor, deck: e.target.value })}
                maxLength={80}
              />
            </label>
            <label>
              Tipo
              <select
                value={editor.cardType}
                onChange={(e) =>
                  setEditor({
                    ...editor,
                    cardType: e.target.value === 'cloze' ? 'cloze' : 'basic'
                  })
                }
              >
                <option value="basic">Frente e Verso</option>
                <option value="cloze">Cloze ({'{{c1::termo}}'})</option>
              </select>
            </label>
            <label>
              {editor.cardType === 'cloze' ? 'Texto ({{c1::resposta}})' : 'Frente'}
              <textarea
                rows={3}
                value={editor.front}
                onChange={(e) => setEditor({ ...editor, front: e.target.value })}
                required
              />
            </label>
            <label>
              {editor.cardType === 'cloze' ? 'Nota (opcional)' : 'Verso'}
              <textarea
                rows={3}
                value={editor.back}
                onChange={(e) => setEditor({ ...editor, back: e.target.value })}
                required={editor.cardType === 'basic'}
              />
            </label>
            <label>
              Nota vinculada
              <select
                value={editor.pageId}
                onChange={(e) => setEditor({ ...editor, pageId: e.target.value })}
              >
                <option value="">Nenhuma</option>
                {pages.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.title}
                  </option>
                ))}
              </select>
            </label>
            <div className="modal-bottom">
              <button
                type="button"
                className="btn quiet"
                disabled={busy}
                onClick={() => setEditor(null)}
              >
                Cancelar
              </button>
              <button type="submit" className="btn primary" disabled={busy}>
                {busy ? 'Salvando…' : 'Salvar'}
              </button>
            </div>
          </form>
        </Dialog>
      )}
    </div>
  )
}
