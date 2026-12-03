export const DOCUMENT_VIEWS = ['note', 'mindmap', 'mermaid', 'datatable', 'kanban', 'geomap',
  'dashboard', 'spreadsheet', 'canvas', 'handwriting'] as const
export type DocumentView = (typeof DOCUMENT_VIEWS)[number]
export const isDocumentView = (value: unknown): value is DocumentView =>
  typeof value === 'string' && (DOCUMENT_VIEWS as readonly string[]).includes(value)
