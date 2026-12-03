import type { NoteDoc } from '../../types'
import { DOCUMENT_VIEWS, isDocumentView } from '../../../../server/src/document-views'
import type { DocumentView } from '../../../../server/src/document-views'
import { defaultSourceForStudio, isStudioLanguage } from './studio/types'

export { DOCUMENT_VIEWS, isDocumentView }
export type { DocumentView }
export const DOCUMENT_VIEW_LABELS: Record<DocumentView, string> = {
  note: 'Nota', mindmap: 'Mapa mental', mermaid: 'Fluxograma / diagrama', datatable: 'Tabela',
  kanban: 'Kanban', geomap: 'Geomapa', dashboard: 'Dashboard', spreadsheet: 'Planilha',
  canvas: 'Quadro livre', handwriting: 'Escrita à mão'
}
export const DOCUMENT_VIEW_ICONS: Record<DocumentView, string> = {
  note: 'file', mindmap: 'brain', mermaid: 'network', datatable: 'database', kanban: 'bookmark',
  geomap: 'globe', dashboard: 'compass', spreadsheet: 'sigma', canvas: 'palette', handwriting: 'file'
}

export function documentView(doc: NoteDoc): DocumentView {
  return isDocumentView(doc.attrs?.documentView) ? doc.attrs.documentView : 'note'
}

export function visualBlockIndex(doc: NoteDoc, view: DocumentView) {
  return (doc.content || []).findIndex(node => node.type === 'codeBlock' && node.attrs?.language === view)
}

export function visualSource(doc: NoteDoc, view: DocumentView) {
  return doc.content?.[visualBlockIndex(doc, view)]?.content?.map(node => node.text || '').join('') || ''
}

export function updateVisualSource(doc: NoteDoc, view: DocumentView, source: string): NoteDoc {
  const block: NoteDoc = { type: 'codeBlock', attrs: { language: view },
    content: source ? [{ type: 'text', text: source }] : [] }
  const content = [...(doc.content || [])]
  const index = visualBlockIndex(doc, view)
  if (index < 0) content.push(block)
  else content[index] = { ...content[index], ...block }
  return { ...doc, content }
}

export function changeDocumentView(doc: NoteDoc, view: DocumentView, title: string): NoteDoc {
  let next: NoteDoc = { ...doc, attrs: { ...doc.attrs, documentView: view } }
  if (view === 'note' || visualBlockIndex(doc, view) >= 0) return next
  let source = ''
  if (view === 'mindmap') {
    const text = (node: NoteDoc): string => node.text || (node.content || []).map(text).join('')
    const topics = (doc.content || []).filter(node => node.type === 'heading' || node.type === 'paragraph')
      .map(text).map(value => value.trim()).filter(Boolean).slice(0, 12)
    source = JSON.stringify({ title, root: { id: 'root', label: title, color: '#2563eb',
      children: topics.map((label, index) => ({ id: `topic-${index}`, label: label.slice(0, 80), color: '#16a34a', children: [] })) } }, null, 2)
  } else if (view === 'mermaid') {
    source = 'flowchart LR\n  A[Início] --> B[Próxima etapa]'
  } else if (isStudioLanguage(view)) {
    const data = JSON.parse(defaultSourceForStudio(view))
    data.title = title
    if (view === 'datatable') data.rows = []
    if (view === 'kanban') data.columns = data.columns.map((column: Record<string, unknown>) => ({ ...column, cards: [] }))
    if (view === 'geomap') data.pins = []
    if (view === 'dashboard') { data.kpis = []; data.bars = []; data.subtitle = '' }
    if (view === 'spreadsheet') data.cells = {}
    if (view === 'canvas') { data.nodes = []; data.edges = [] }
    if (view === 'handwriting') data.strokes = []
    source = JSON.stringify(data, null, 2)
  }
  next = updateVisualSource(next, view, source)
  return next
}
