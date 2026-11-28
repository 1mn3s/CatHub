import { FileText, Sparkles, X } from 'lucide-react'
import { Dialog } from '../../components/Dialog'
import { NOTE_TEMPLATES } from './templates'
import type { NoteTemplate } from './templates'

export function TemplatePickerDialog({
  open,
  busy,
  onClose,
  onPick
}: {
  open: boolean
  busy?: boolean
  onClose: () => void
  onPick: (template: NoteTemplate) => void
}) {
  if (!open) return null
  return (
    <Dialog
      className="template-picker-dialog"
      labelledBy="template-picker-title"
      busy={busy}
      onClose={onClose}
    >
      <div className="modal-heading">
        <span className="modal-icon">
          <Sparkles size={20} />
        </span>
        <div>
          <h2 id="template-picker-title">Criar página a partir de template</h2>
        </div>
        <button
          type="button"
          className="icon-btn"
          aria-label="Fechar templates"
          disabled={busy}
          onClick={onClose}
        >
          <X size={18} />
        </button>
      </div>
      <div className="template-grid">
        {NOTE_TEMPLATES.map((tpl) => (
          <button
            key={tpl.id}
            type="button"
            className="template-card"
            disabled={busy}
            onClick={() => onPick(tpl)}
          >
            <div className="template-card-top">
              <FileText size={16} />
              <strong>{tpl.name}</strong>
              <span className="template-cat">{tpl.category}</span>
            </div>
            <p>{tpl.description}</p>
          </button>
        ))}
      </div>
    </Dialog>
  )
}
