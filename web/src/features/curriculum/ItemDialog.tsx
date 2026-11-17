import { useEffect, useRef, useState } from 'react'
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
  const dialogRef = useRef<HTMLElement>(null),
    closeRef = useRef(onClose),
    busyRef = useRef(busy)
  closeRef.current = onClose
  busyRef.current = busy
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null
    const element = dialogRef.current
    element?.querySelector<HTMLElement>('input,select,button')?.focus()
    const keyboard = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !busyRef.current) {
        event.preventDefault()
        closeRef.current()
      }
      if (event.key === 'Tab') {
        const nodes = [
          ...(element?.querySelectorAll<HTMLElement>(
            'button:not(:disabled),input:not(:disabled),select:not(:disabled)'
          ) || [])
        ]
        const first = nodes[0],
          last = nodes.at(-1)
        if (event.shiftKey && document.activeElement === first) {
          event.preventDefault()
          last?.focus()
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault()
          first?.focus()
        }
      }
    }
    document.addEventListener('keydown', keyboard)
    return () => {
      document.removeEventListener('keydown', keyboard)
      if (previous?.isConnected) previous.focus()
    }
  }, [])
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
    <div className="modal-backdrop">
      <section
        ref={dialogRef}
        className="settings-modal curr-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="curr-dialog-title"
      >
        <div className="modal-heading">
          <h2 id="curr-dialog-title">
            {item ? 'Mover conteúdo' : `Criar ${labels[kind].toLowerCase()}`}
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
      </section>
    </div>
  )
}
