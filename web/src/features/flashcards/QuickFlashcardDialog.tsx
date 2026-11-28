import { useEffect, useState } from 'react'
import { Layers, X } from 'lucide-react'
import { api } from '../../api'
import { Dialog } from '../../components/Dialog'

export function QuickFlashcardDialog({
  open,
  initialText,
  pageId,
  pageTitle,
  onClose,
  onCreated
}: {
  open: boolean
  initialText: string
  pageId: string | null
  pageTitle: string
  onClose: () => void
  onCreated: (message: string) => void
}) {
  const [deck, setDeck] = useState('')
  const [cardType, setCardType] = useState<'basic' | 'cloze'>('basic')
  const [front, setFront] = useState('')
  const [back, setBack] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    if (!open) return
    setDeck(pageTitle || 'Geral')
    setCardType('basic')
    setFront(initialText)
    setBack('')
    setError('')
  }, [open, initialText, pageTitle])

  if (!open) return null

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!front.trim()) {
      setError('Informe o conteúdo da frente do cartão.')
      return
    }
    if (cardType === 'basic' && !back.trim()) {
      setError('Informe a resposta no verso.')
      return
    }
    setBusy(true)
    setError('')
    try {
      await api('/flashcards', {
        method: 'POST',
        body: JSON.stringify({
          deck: deck.trim() || 'Geral',
          cardType,
          front: front.trim(),
          back: back.trim(),
          pageId
        })
      })
      onCreated('Flashcard criado e agendado para revisão ativa.')
      onClose()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Falha ao criar flashcard')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog
      className="quick-fc-dialog"
      labelledBy="quick-fc-title"
      busy={busy}
      onClose={onClose}
    >
      <div className="modal-heading">
        <span className="modal-icon">
          <Layers size={20} />
        </span>
        <div>
          <h2 id="quick-fc-title">Criar Flashcard da nota</h2>
        </div>
        <button
          type="button"
          className="icon-btn"
          aria-label="Fechar"
          disabled={busy}
          onClick={onClose}
        >
          <X size={18} />
        </button>
      </div>
      {error && (
        <p role="alert" className="error-banner">
          {error}
        </p>
      )}
      <form className="fc-form" onSubmit={(e) => void submit(e)}>
        <label>
          Baralho (Deck)
          <input value={deck} onChange={(e) => setDeck(e.target.value)} maxLength={80} />
        </label>
        <label>
          Tipo de cartão
          <select
            value={cardType}
            onChange={(e) => setCardType(e.target.value === 'cloze' ? 'cloze' : 'basic')}
          >
            <option value="basic">Frente e Verso</option>
            <option value="cloze">Omissão de palavras (Cloze: {'{{c1::termo}}'})</option>
          </select>
        </label>
        <label>
          {cardType === 'cloze' ? 'Texto com lacuna ({{c1::resposta}})' : 'Frente (Pergunta / Conceito)'}
          <textarea
            rows={3}
            value={front}
            onChange={(e) => setFront(e.target.value)}
            required
          />
        </label>
        <label>
          {cardType === 'cloze' ? 'Nota complementar (opcional)' : 'Verso (Resposta)'}
          <textarea
            rows={3}
            value={back}
            onChange={(e) => setBack(e.target.value)}
            required={cardType === 'basic'}
          />
        </label>
        <div className="modal-bottom">
          <button type="button" className="btn quiet" disabled={busy} onClick={onClose}>
            Cancelar
          </button>
          <button type="submit" className="btn primary" disabled={busy}>
            {busy ? 'Salvando…' : 'Salvar Flashcard'}
          </button>
        </div>
      </form>
    </Dialog>
  )
}
