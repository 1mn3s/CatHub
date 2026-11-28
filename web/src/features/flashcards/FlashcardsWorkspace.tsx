import { Fragment, useCallback, useEffect, useMemo, useState } from 'react'
import {
  CheckCircle2,
  Edit3,
  FileText,
  Layers,
  Menu,
  Moon,
  Play,
  Plus,
  Search,
  Settings2,
  Sun,
  Trash2,
  X
} from 'lucide-react'
import { api } from '../../api'
import type { PageMeta } from '../../types'
import { AppSidebar, HeaderNav } from '../../components/AppSidebar'
import { SidebarTools } from '../../components/SidebarTools'
import { Dialog } from '../../components/Dialog'
import { LearningIndicator } from '../learning/LearningContext'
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
  onOpenNote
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
  const [editor, setEditor] = useState<{
    id?: string
    deck: string
    cardType: 'basic' | 'cloze'
    front: string
    back: string
    pageId: string
  } | null>(null)

  const pageMap = useMemo(() => new Map(pages.map((p) => [p.id, p])), [pages])

  const load = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const deckQs = deckFilter ? `&deck=${encodeURIComponent(deckFilter)}` : ''
      const [s, due, all] = await Promise.all([
        api<FlashcardStats>('/flashcards/stats'),
        api<{ cards: Flashcard[] }>(`/flashcards?dueOnly=true${deckQs}`),
        api<{ cards: Flashcard[] }>(`/flashcards?${deckFilter ? `deck=${encodeURIComponent(deckFilter)}` : ''}`)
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
    if (mode !== 'review' || !currentCard || editor) return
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
  }, [mode, currentCard, revealed, editor, submitRating])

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
        <div className="tree-list">
          <div className={`tree-item ${deckFilter === '' ? 'selected' : ''}`}>
            <button
              type="button"
              className="tree-select"
              onClick={() => setDeckFilter('')}
            >
              <Layers size={15} />
              <span>Todos os baralhos ({stats?.due ?? 0})</span>
            </button>
          </div>
          {(stats?.decks || []).map((d) => (
            <div key={d.deck} className={`tree-item ${deckFilter === d.deck ? 'selected' : ''}`}>
              <button
                type="button"
                className="tree-select"
                onClick={() => setDeckFilter(d.deck)}
              >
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
            <span className="breadcrumb">
              <strong>Flashcards · Revisão Ativa (SM-2)</strong>
            </span>
          </div>
          <div className="topbar-actions">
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
          </div>
        </header>
        <main id="main-content" tabIndex={-1} className="flashcards-main">
          <div className="flashcards-shell">
            <header className="fc-header">
              <div>
                <h1>Flashcards {deckFilter ? `· ${deckFilter}` : ''}</h1>
              </div>
              <div className="fc-toolbar">
                <button
                  type="button"
                  className={`btn ${mode === 'review' ? 'primary' : 'secondary'}`}
                  onClick={() => setMode('review')}
                >
                  <Play size={16} /> Revisar ({dueQueue.length})
                </button>
                <button
                  type="button"
                  className={`btn ${mode === 'manage' ? 'primary' : 'secondary'}`}
                  onClick={() => setMode('manage')}
                >
                  <Layers size={16} /> Gerenciar ({allCards.length})
                </button>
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
                <span>Pendentes agora</span>
              </div>
              <div className="fc-stat-card">
                <strong>{stats?.reviewedToday ?? 0}</strong>
                <span>Revisados hoje</span>
              </div>
              <div className="fc-stat-card">
                <strong>{stats?.total ?? 0}</strong>
                <span>Total de cartões</span>
              </div>
              <div className="fc-stat-card">
                <strong>{stats?.decks.length ?? 0}</strong>
                <span>Baralhos</span>
              </div>
            </section>
            {error && (
              <p role="alert" className="error-banner">
                {error}
              </p>
            )}
            {loading ? (
              <p role="status">Carregando flashcards…</p>
            ) : mode === 'review' ? (
              <section className="fc-review-stage" aria-label="Sessão de revisão">
                {currentCard ? (
                  <>
                    <div className="fc-review-meta">
                      <span>
                        Baralho: <strong>{currentCard.deck}</strong> · Restantes na fila:{' '}
                        {dueQueue.length}
                      </span>
                      {currentCard.pageId && pageMap.get(currentCard.pageId) && (
                        <button
                          type="button"
                          className="btn quiet sm"
                          onClick={() => onOpenNote(currentCard.pageId!)}
                        >
                          <FileText size={14} /> Abrir nota: {pageMap.get(currentCard.pageId)?.title}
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
                        Mostrar resposta (Espaço)
                      </button>
                    ) : (
                      <>
                        {currentCard.back && <div className="fc-card-back">{currentCard.back}</div>}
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
                  <div className="library-empty">
                    <CheckCircle2 size={32} />
                    <h2>Tudo revisado por enquanto!</h2>
                    <p>
                      {allCards.length
                        ? 'Você zerou a fila pendente deste baralho. Crie novos cartões ou selecione texto em qualquer nota para gerar flashcards.'
                        : 'Crie seu primeiro flashcard ou selecione um trecho em uma nota na Biblioteca e clique em "Card".'}
                    </p>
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
                      placeholder="Buscar por frente, verso ou baralho…"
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
                          {card.cardType === 'cloze' ? 'Cloze' : 'Básico'} · Int: {card.intervalDays}d
                        </span>
                      </div>
                      <div className="fc-item-front">{card.front}</div>
                      {card.back && <div className="fc-item-back">{card.back}</div>}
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
              Baralho (Deck)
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
                <option value="cloze">Omissão de palavras (Cloze: {'{{c1::termo}}'})</option>
              </select>
            </label>
            <label>
              {editor.cardType === 'cloze'
                ? 'Texto com lacunas ({{c1::resposta}})'
                : 'Frente (Pergunta)'}
              <textarea
                rows={3}
                value={editor.front}
                onChange={(e) => setEditor({ ...editor, front: e.target.value })}
                required
              />
            </label>
            <label>
              {editor.cardType === 'cloze' ? 'Explicação extra (opcional)' : 'Verso (Resposta)'}
              <textarea
                rows={3}
                value={editor.back}
                onChange={(e) => setEditor({ ...editor, back: e.target.value })}
                required={editor.cardType === 'basic'}
              />
            </label>
            <label>
              Nota vinculada (opcional)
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
              <button type="button" className="btn quiet" disabled={busy} onClick={() => setEditor(null)}>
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
