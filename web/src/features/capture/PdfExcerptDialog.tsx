import { useEffect, useRef, useState } from 'react'
import { BookOpen, FilePlus2, Layers, Sparkles } from 'lucide-react'
import { api } from '../../api'
import { Dialog } from '../../components/Dialog'
import type { PdfSession } from '../ocr/ocrEngine'

export type PdfExcerptDialogProps = {
  fileName: string
  href: string
  currentPageId?: string | null
  onCreatedNote?: (pageId: string) => void
  onFeedback?: (msg: string) => void
  onClose: () => void
}

export function PdfExcerptDialog({
  fileName,
  href,
  currentPageId,
  onCreatedNote,
  onFeedback,
  onClose
}: PdfExcerptDialogProps) {
  const [excerpt, setExcerpt] = useState('')
  const [pageNumber, setPageNumber] = useState('1')
  const [title, setTitle] = useState('')
  const [front, setFront] = useState('')
  const [deck, setDeck] = useState('PDFs')
  const [decks, setDecks] = useState<string[]>([])
  const [totalPages, setTotalPages] = useState<number | null>(null)
  const [extracting, setExtracting] = useState(false)
  const pdfSessionRef = useRef<PdfSession | null>(null)
  const aliveRef = useRef(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    aliveRef.current = true
    void api<{ cards: Array<{ deck: string }> }>('/flashcards')
      .then((res) => {
        if (!aliveRef.current) return
        const unique = [...new Set((res.cards || []).map((c) => c.deck).filter(Boolean))]
        setDecks(unique)
      })
      .catch(() => {})
    return () => {
      aliveRef.current = false
      pdfSessionRef.current?.destroy()
      pdfSessionRef.current = null
    }
  }, [])

  const extractCurrentPdfPage = async () => {
    setExtracting(true)
    setError('')
    try {
      let session = pdfSessionRef.current
      if (!session) {
        const { loadPdfDocument } = await import('../ocr/ocrEngine')
        const loaded = await loadPdfDocument(`${href}?inline=1`)
        if (!aliveRef.current) {
          loaded.destroy()
          return
        }
        session = loaded
        pdfSessionRef.current = session
        setTotalPages(session.numPages)
      }
      const parsed = Math.max(1, Math.min(session.numPages, Math.floor(Number(pageNumber) || 1)))
      if (!aliveRef.current) return
      setPageNumber(String(parsed))
      const pageText = (await session.extractPageText(parsed)).trim()
      if (!aliveRef.current) return
      if (!pageText) {
        setError(
          `A página ${parsed} não possui texto selecionável (pode ser imagem escaneada — use OCR / Extrair).`
        )
      } else {
        setExcerpt(pageText.slice(0, 4000))
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Não foi possível extrair o texto da página do PDF.')
    } finally {
      setExtracting(false)
    }
  }

  const cleanPage = pageNumber.trim() || '1'
  const refLabel = `${fileName} — p. ${cleanPage}`

  const createNote = async () => {
    const text = excerpt.trim()
    if (!text) {
      setError('Cole ou digite o trecho selecionado do PDF.')
      return null
    }
    const noteTitle =
      title.trim() || `Trecho: ${fileName.replace(/\.pdf$/i, '')} (p. ${cleanPage})`
    const doc = {
      type: 'doc',
      content: [
        {
          type: 'blockquote',
          content: [{ type: 'paragraph', content: [{ type: 'text', text }] }]
        },
        {
          type: 'paragraph',
          content: [
            { type: 'text', text: `Fonte: ${refLabel} · ` },
            {
              type: 'text',
              text: fileName,
              marks: [{ type: 'link', attrs: { href } }]
            }
          ]
        }
      ]
    }
    const res = await api<{ page: { id: string } }>('/pages', {
      method: 'POST',
      body: JSON.stringify({
        title: noteTitle,
        content: doc,
        tags: ['pdf-trecho']
      })
    })
    return res.page.id
  }

  const createFlashcard = async (linkedPageId?: string | null) => {
    const text = excerpt.trim()
    if (!text) {
      setError('Cole ou digite o trecho selecionado do PDF.')
      return
    }
    const question =
      front.trim() || `O que afirma ${fileName.replace(/\.pdf$/i, '')} (p. ${cleanPage})?`
    await api('/flashcards', {
      method: 'POST',
      body: JSON.stringify({
        deck: deck.trim() || 'PDFs',
        front: question,
        back: `${text}\n\nFonte: ${refLabel}`,
        pageId: linkedPageId || currentPageId || undefined
      })
    })
  }

  const run = async (mode: 'note' | 'card' | 'both') => {
    setBusy(true)
    setError('')
    try {
      let createdId: string | null = null
      if (mode === 'note' || mode === 'both') {
        createdId = await createNote()
        if (!createdId) return
      }
      if (mode === 'card' || mode === 'both') {
        await createFlashcard(createdId)
      }
      if (createdId && onCreatedNote) onCreatedNote(createdId)
      onFeedback?.(
        mode === 'both'
          ? `Nota e flashcard criados com referência a ${refLabel}.`
          : mode === 'note'
            ? `Nota criada com referência a ${refLabel}.`
            : `Flashcard criado no baralho "${deck.trim() || 'PDFs'}" (${refLabel}).`
      )
      onClose()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Não foi possível salvar o trecho.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog
      className="modal-card"
      labelledBy="pdf-excerpt-title"
      busy={busy}
      onClose={onClose}
    >
      <h2 id="pdf-excerpt-title" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        <BookOpen size={18} /> Trecho do PDF → Nota / Flashcard
      </h2>
      <p className="modal-lead">
        Arquivo: <strong>{fileName}</strong>
      </p>
      <div className="dialog-form">
        <label>
          Trecho selecionado do PDF
          <textarea
            rows={4}
            placeholder="Cole aqui o trecho copiado do PDF…"
            value={excerpt}
            onChange={(e) => setExcerpt(e.target.value)}
            disabled={busy}
          />
        </label>
        <div style={{ display: 'grid', gridTemplateColumns: '130px 1fr', gap: 10 }}>
          <label>
            Página {totalPages ? `(de ${totalPages})` : ''}
            <input
              type="number"
              min={1}
              max={totalPages ?? 9999}
              value={pageNumber}
              onChange={(e) => setPageNumber(e.target.value)}
              disabled={busy || extracting}
            />
          </label>
          <div style={{ display: 'flex', alignItems: 'flex-end', gap: 8 }}>
            <button
              type="button"
              className="btn secondary sm"
              disabled={busy || extracting}
              onClick={() => void extractCurrentPdfPage()}
            >
              <Sparkles size={14} />{' '}
              {extracting ? 'Extraindo texto…' : 'Carregar texto da página'}
            </button>
          </div>
        </div>
        <label>
          Título da nota (opcional)
          <input
            type="text"
            maxLength={120}
            placeholder={`Trecho: ${fileName.replace(/\.pdf$/i, '')} (p. ${cleanPage})`}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            disabled={busy}
          />
        </label>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 140px', gap: 10 }}>
          <label>
            Frente do flashcard / pergunta (opcional)
            <input
              type="text"
              maxLength={200}
              placeholder="Pergunta para revisão ativa…"
              value={front}
              onChange={(e) => setFront(e.target.value)}
              disabled={busy}
            />
          </label>
          <label>
            Baralho
            <input
              type="text"
              list="pdf-excerpt-decks"
              maxLength={60}
              value={deck}
              onChange={(e) => setDeck(e.target.value)}
              disabled={busy}
            />
            <datalist id="pdf-excerpt-decks">
              <option value="PDFs" />
              {decks.map((d) => (
                <option key={d} value={d} />
              ))}
            </datalist>
          </label>
        </div>
        {error && (
          <p role="alert" style={{ color: 'var(--danger, #dc5252)', margin: 0 }}>
            {error}
          </p>
        )}
        <div className="modal-actions" style={{ flexWrap: 'wrap' }}>
          <button type="button" className="btn quiet" disabled={busy} onClick={onClose}>
            Cancelar
          </button>
          <button
            type="button"
            className="btn secondary"
            disabled={busy}
            onClick={() => void run('card')}
          >
            <Layers size={15} /> Criar flashcard
          </button>
          <button
            type="button"
            className="btn secondary"
            disabled={busy}
            onClick={() => void run('note')}
          >
            <FilePlus2 size={15} /> Criar nota
          </button>
          <button
            type="button"
            className="btn primary"
            disabled={busy}
            onClick={() => void run('both')}
          >
            Criar nota + flashcard
          </button>
        </div>
      </div>
    </Dialog>
  )
}
