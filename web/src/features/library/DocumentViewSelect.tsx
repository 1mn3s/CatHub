import { DOCUMENT_VIEWS, DOCUMENT_VIEW_LABELS } from './documentViews'
import type { DocumentView } from './documentViews'

export function DocumentViewSelect({ value, onChange, disabled = false }: {
  value: DocumentView; onChange: (view: DocumentView) => void; disabled?: boolean
}) {
  return <label className="document-type-control">Tipo do documento
    <select aria-label="Tipo do documento" value={value} disabled={disabled}
      onChange={event => onChange(event.target.value as DocumentView)}>
      {DOCUMENT_VIEWS.map(view => <option key={view} value={view}>{DOCUMENT_VIEW_LABELS[view]}</option>)}
    </select>
  </label>
}
