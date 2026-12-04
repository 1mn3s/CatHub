import './studio.css'
import { lazy } from 'react'
import type { StudioLanguage } from './types'
import { validateStudioSource } from './validation'

const DataTableBlock = lazy(() => import('./DataTableBlock').then(m => ({ default: m.DataTableBlock })))
const KanbanBlock = lazy(() => import('./KanbanBlock').then(m => ({ default: m.KanbanBlock })))
const GeomapBlock = lazy(() => import('./GeomapBlock').then(m => ({ default: m.GeomapBlock })))
const DashboardBlock = lazy(() => import('./DashboardBlock').then(m => ({ default: m.DashboardBlock })))
const SpreadsheetBlock = lazy(() => import('./SpreadsheetBlock').then(m => ({ default: m.SpreadsheetBlock })))
const CanvasBlock = lazy(() => import('./CanvasBlock').then(m => ({ default: m.CanvasBlock })))
const HandwritingBlock = lazy(() => import('./HandwritingBlock').then(m => ({ default: m.HandwritingBlock })))
const MindmapBlock = lazy(() => import('./MindmapBlock').then(m => ({ default: m.MindmapBlock })))

export default function StudioBlockRenderer({
  language,
  source,
  onChange,
  readOnly = false
}: {
  language: StudioLanguage
  source: string
  onChange?: (next: string) => void
  readOnly?: boolean
}) {
  const error = validateStudioSource(language, source)
  if (error) return <p role="alert">{error}</p>
  switch (language) {
    case 'datatable':
      return <DataTableBlock source={source} onChange={onChange} readOnly={readOnly} />
    case 'kanban':
      return <KanbanBlock source={source} onChange={onChange} readOnly={readOnly} />
    case 'geomap':
      return <GeomapBlock source={source} onChange={onChange} readOnly={readOnly} />
    case 'dashboard':
      return <DashboardBlock source={source} onChange={onChange} readOnly={readOnly} />
    case 'spreadsheet':
      return <SpreadsheetBlock source={source} onChange={onChange} readOnly={readOnly} />
    case 'canvas':
      return <CanvasBlock source={source} onChange={onChange} readOnly={readOnly} />
    case 'handwriting':
      return <HandwritingBlock source={source} onChange={onChange} readOnly={readOnly} />
    case 'mindmap':
      return <MindmapBlock source={source} onChange={onChange} readOnly={readOnly} />
  }
}
