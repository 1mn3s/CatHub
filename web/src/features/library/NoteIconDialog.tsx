import { useState } from 'react'
import { Dialog } from '../../components/Dialog'
import { api } from '../../api'
import type { PageMeta } from '../../api'
import { libraryIcons, type LibraryMetadata } from './LibraryHome'

export function NoteIconDialog({ page, metadata, onClose, onSaved }: {
  page: Pick<PageMeta, 'id' | 'title'>; metadata: LibraryMetadata; onClose: () => void; onSaved: () => Promise<void>
}) {
  const [icon, setIcon] = useState(metadata[page.id]?.icon || 'file')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  return <Dialog className="modal-card" labelledBy="note-icon-title" onClose={() => { if (!busy) onClose() }}>
    <div className="modal-head">
      <h2 id="note-icon-title">Ícone de {page.title}</h2>
      <button type="button" className="btn ghost" disabled={busy} onClick={onClose}>Fechar</button>
    </div>
    <form className="library-edit-form" onSubmit={async event => {
      event.preventDefault()
      setBusy(true)
      setError('')
      try {
        await api('/workspace/library', { method: 'PATCH', body: JSON.stringify({
          id: page.id, kind: metadata[page.id]?.kind || 'document', icon
        }) })
        await onSaved()
        onClose()
      } catch (error) {
        setError(error instanceof Error ? error.message : 'Não foi possível salvar o ícone.')
      } finally { setBusy(false) }
    }}>
      <div className="library-icon-grid" role="group" aria-label="Escolher ícone da nota">
        {Object.entries(libraryIcons).map(([name, Icon]) => <button key={name} type="button"
          aria-label={`Ícone ${name}`} aria-pressed={icon === name} disabled={busy}
          className={`library-icon-choice ${icon === name ? 'active' : ''}`} onClick={() => setIcon(name)}>
          <Icon size={20} aria-hidden="true" />
        </button>)}
      </div>
      {error && <p role="alert">{error}</p>}
      <button className="btn primary" disabled={busy}>{busy ? 'Salvando…' : 'Salvar ícone'}</button>
    </form>
  </Dialog>
}
