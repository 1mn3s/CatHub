import { useState } from 'react'
import { Dialog } from '../../components/Dialog'
import type { FormEvent } from 'react'
import { X } from 'lucide-react'
import type { Item, Kind } from './types'
import { labels, kinds, sortItems } from './types'

type Props = {
  kind: Kind
  item?: Item
  parentId: string | null
  items: Item[]
  onClose: () => void
  onSubmit: (data: { title?: string; parentId: string | null; position?: number }) => Promise<void>
}
export function ItemDialog({ kind, item, parentId, items, onClose, onSubmit }: Props) {
  const [title, setTitle] = useState(''),
    [parent, setParent] = useState(parentId || ''),
    [position, setPosition] = useState(''),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('')
  const parents = items
    .filter((candidate) => candidate.kind === kinds[kinds.indexOf(kind) - 1])
    .sort((a, b) => a.title.localeCompare(b.title))
  const peers = items
    .filter((candidate) => candidate.parentId === (parent || null) && candidate.id !== item?.id)
    .sort(sortItems)
  const breadcrumbs = (node: Item) => {
    const names = [node.title]
    let p = node.parentId
    while (p) {
      const value = items.find((candidate) => candidate.id === p)
      if (!value) break
      names.unshift(value.title)
      p = value.parentId
    }
    return names.join(' / ')
  }
  async function submit(event: FormEvent) {
    event.preventDefault()
    setBusy(true)
    setError('')
    try {
      await onSubmit({
        ...(!item ? { title } : {}),
        parentId: parent || null,
        ...(position ? { position: Number(position) - 1 } : {})
      })
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Não foi possível concluir')
      setBusy(false)
    }
  }
  return (
    <Dialog
      className="settings-modal curr-dialog"
      labelledBy="curr-dialog-title"
      busy={busy}
      onClose={onClose}
    >
      <div className="modal-heading">
        <h2 id="curr-dialog-title">
          {item
            ? 'Mover conteúdo'
            : kind === 'area'
              ? 'Novo planejamento'
              : `Criar ${labels[kind].toLowerCase()}`}
        </h2>
        <button
          type="button"
          className="icon-btn"
          aria-label="Fechar"
          onClick={onClose}
          disabled={busy}
        >
          <X size={20} />
        </button>
      </div>
      <form className="curr-form" onSubmit={(event) => void submit(event)}>
        {!item && (
          <label>
            Título
            <input
              autoFocus
              value={title}
              onChange={(event) => setTitle(event.target.value)}
              minLength={1}
              maxLength={160}
              required
            />
          </label>
        )}
        {kind !== 'area' && (
          <label>
            Localização
            <select
              aria-label="Localização"
              value={parent}
              onChange={(event) => {
                setParent(event.target.value)
                setPosition('')
              }}
              required
            >
              <option value="">Selecione o destino</option>
              {parents.map((node) => (
                <option key={node.id} value={node.id}>
                  {breadcrumbs(node)}
                </option>
              ))}
            </select>
          </label>
        )}
        <details className="curr-options" open={item ? true : undefined}>
          <summary>Ordem de exibição (opcional)</summary>
          <label>
            Posição
            <select
              aria-label="Posição"
              value={position}
              onChange={(event) => setPosition(event.target.value)}
            >
              <option value="">No final</option>
              {peers.map((peer, index) => (
                <option key={peer.id} value={index + 1}>
                  Antes de {peer.title}
                </option>
              ))}
            </select>
          </label>
        </details>
        {error && (
          <p role="alert" className="error-banner">
            {error}
          </p>
        )}
        <div className="curr-actions">
          <button type="button" className="btn secondary" onClick={onClose} disabled={busy}>
            Cancelar
          </button>
          <button type="submit" className="btn primary" disabled={busy}>
            {busy ? 'Salvando…' : item ? 'Mover' : 'Criar'}
          </button>
        </div>
      </form>
    </Dialog>
  )
}
