import { useMemo, useState } from 'react'
import { Check, FileText, Search, X } from 'lucide-react'
import { Dialog } from '../../components/Dialog'
import type { PageMeta } from '../../types'
import type { AttachedNote } from '../ai/AIContext'

type Props = {
  pages: PageMeta[]
  selected: AttachedNote[]
  onToggle: (note: AttachedNote) => void
  onClear: () => void
  onClose: () => void
}

export function ChatSourcePicker({ pages, selected, onToggle, onClear, onClose }: Props) {
  const [query, setQuery] = useState('')
  const selectedIds = useMemo(() => new Set(selected.map((s) => s.id)), [selected])

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return pages.slice(0, 60)
    return pages
      .filter(
        (page) =>
          page.title.toLowerCase().includes(q) ||
          (page.preview || '').toLowerCase().includes(q)
      )
      .slice(0, 60)
  }, [pages, query])

  return (
    <Dialog labelledBy="chat-sources-title" className="chat-source-dialog" onClose={onClose}>
      <header className="modal-heading">
        <div>
          <h2 id="chat-sources-title">Fontes da Biblioteca</h2>
          <p className="chat-source-sub">
            Selecione até 5 notas locais para enviar como contexto nesta conversa ({selected.length}/5).
          </p>
        </div>
        <button type="button" className="icon-btn" aria-label="Fechar fontes" onClick={onClose}>
          <X size={18} />
        </button>
      </header>

      <div className="chat-source-search">
        <Search size={16} aria-hidden="true" />
        <input
          type="search"
          aria-label="Pesquisar notas da biblioteca"
          placeholder="Filtrar por título ou conteúdo…"
          value={query}
          autoFocus
          onChange={(e) => setQuery(e.target.value)}
        />
      </div>

      <div className="chat-source-list">
        {!filtered.length ? (
          <p className="empty-mini">Nenhuma nota encontrada na sua biblioteca.</p>
        ) : (
          filtered.map((page) => {
            const isSelected = selectedIds.has(page.id)
            const disabled = !isSelected && selected.length >= 5
            return (
              <button
                key={page.id}
                type="button"
                disabled={disabled}
                aria-pressed={isSelected}
                className={`chat-source-option ${isSelected ? 'is-selected' : ''}`}
                onClick={() => onToggle({ id: page.id, title: page.title })}
              >
                <span className="chat-source-check" aria-hidden="true">
                  {isSelected ? <Check size={14} /> : <FileText size={14} />}
                </span>
                <span className="chat-source-meta">
                  <strong>{page.title}</strong>
                  {page.preview && <small>{page.preview.slice(0, 110)}</small>}
                </span>
              </button>
            )
          })
        )}
      </div>

      <div className="chat-source-footer">
        {selected.length > 0 && (
          <button type="button" className="btn quiet" onClick={onClear}>
            Limpar seleção
          </button>
        )}
        <button type="button" className="btn primary" onClick={onClose}>
          Concluir
        </button>
      </div>
    </Dialog>
  )
}
