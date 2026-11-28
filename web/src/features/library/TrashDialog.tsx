import { useCallback, useEffect, useState } from 'react'
import { Folder, FileText, RotateCcw, Trash2, X } from 'lucide-react'
import { api } from '../../api'
import { Dialog } from '../../components/Dialog'

type TrashItem = {
  id: string
  title: string
  preview: string
  metaKind: string | null
  deletedAt: string
}

const fmtDate = (iso: string) => {
  try {
    return new Intl.DateTimeFormat('pt-BR', {
      dateStyle: 'short',
      timeStyle: 'short'
    }).format(new Date(iso))
  } catch {
    return iso
  }
}

export function TrashDialog({
  open,
  onClose,
  onRestored,
  onMessage
}: {
  open: boolean
  onClose: () => void
  onRestored: () => Promise<void>
  onMessage: (text: string) => void
}) {
  const [items, setItems] = useState<TrashItem[]>([])
  const [loading, setLoading] = useState(false)
  const [busyId, setBusyId] = useState<string | null>(null)
  const [search, setSearch] = useState('')

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const res = await api<{ items: TrashItem[] }>('/trash')
      setItems(res.items || [])
    } catch (e) {
      onMessage(e instanceof Error ? e.message : 'Falha ao carregar lixeira')
    } finally {
      setLoading(false)
    }
  }, [onMessage])

  useEffect(() => {
    if (open) {
      setSearch('')
      void load()
    }
  }, [open, load])

  if (!open) return null

  const filtered = search.trim()
    ? items.filter((i) => i.title.toLocaleLowerCase('pt-BR').includes(search.trim().toLocaleLowerCase('pt-BR')))
    : items

  const restore = async (item: TrashItem) => {
    setBusyId(item.id)
    try {
      await api(`/trash/${item.id}/restore`, { method: 'POST' })
      setItems((prev) => prev.filter((x) => x.id !== item.id))
      await onRestored()
      onMessage(`"${item.title}" restaurado para a biblioteca.`)
    } catch (e) {
      onMessage(e instanceof Error ? e.message : 'Falha ao restaurar item')
    } finally {
      setBusyId(null)
    }
  }

  const purge = async (item: TrashItem) => {
    if (!confirm(`Excluir "${item.title}" permanentemente? Esta ação não pode ser desfeita.`)) return
    setBusyId(item.id)
    try {
      await api(`/trash/${item.id}`, { method: 'DELETE' })
      setItems((prev) => prev.filter((x) => x.id !== item.id))
      onMessage(`"${item.title}" excluído permanentemente.`)
    } catch (e) {
      onMessage(e instanceof Error ? e.message : 'Falha ao excluir permanentemente')
    } finally {
      setBusyId(null)
    }
  }

  const emptyAll = async () => {
    if (!items.length || !confirm(`Esvaziar toda a lixeira (${items.length} item(ns)) permanentemente?`))
      return
    setBusyId('__all__')
    try {
      await api('/trash', { method: 'DELETE' })
      setItems([])
      onMessage('Lixeira esvaziada.')
    } catch (e) {
      onMessage(e instanceof Error ? e.message : 'Falha ao esvaziar lixeira')
    } finally {
      setBusyId(null)
    }
  }

  return (
    <Dialog
      className="trash-dialog"
      labelledBy="trash-dialog-title"
      busy={busyId !== null}
      onClose={onClose}
    >
      <div className="modal-heading">
        <span className="modal-icon">
          <Trash2 size={20} />
        </span>
        <div>
          <h2 id="trash-dialog-title">Lixeira ({items.length})</h2>
        </div>
        <button
          type="button"
          className="icon-btn"
          aria-label="Fechar lixeira"
          disabled={busyId !== null}
          onClick={onClose}
        >
          <X size={18} />
        </button>
      </div>
      <div className="trash-toolbar">
        <input
          type="text"
          aria-label="Filtrar itens na lixeira"
          placeholder="Buscar na lixeira…"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        {items.length > 0 && (
          <button
            type="button"
            className="btn danger sm"
            disabled={busyId !== null}
            onClick={() => void emptyAll()}
          >
            Esvaziar lixeira
          </button>
        )}
      </div>
      <div className="trash-list">
        {loading ? (
          <p role="status">Carregando lixeira…</p>
        ) : !filtered.length ? (
          <p className="empty-mini">
            {items.length ? 'Nenhum item corresponde à busca.' : 'A lixeira está vazia.'}
          </p>
        ) : (
          filtered.map((item) => (
            <div key={item.id} className="trash-item">
              <div className="trash-item-info">
                <div className="trash-item-title">
                  {item.metaKind === 'folder' ? <Folder size={15} /> : <FileText size={15} />}
                  <strong>{item.title}</strong>
                </div>
                {item.preview && <p className="trash-item-preview">{item.preview}</p>}
                <small>Excluído em {fmtDate(item.deletedAt)}</small>
              </div>
              <div className="trash-item-actions">
                <button
                  type="button"
                  className="btn secondary sm"
                  disabled={busyId !== null}
                  onClick={() => void restore(item)}
                >
                  <RotateCcw size={14} /> Restaurar
                </button>
                <button
                  type="button"
                  className="btn quiet sm danger-text"
                  disabled={busyId !== null}
                  onClick={() => void purge(item)}
                >
                  Apagar
                </button>
              </div>
            </div>
          ))
        )}
      </div>
    </Dialog>
  )
}
