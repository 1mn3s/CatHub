import './studio.css'
import { DataTableBlock } from './DataTableBlock'
import { KanbanBlock } from './KanbanBlock'
import { GeomapBlock } from './GeomapBlock'
import { DashboardBlock } from './DashboardBlock'
import { SpreadsheetBlock } from './SpreadsheetBlock'
import { CanvasBlock } from './CanvasBlock'
import { HandwritingBlock } from './HandwritingBlock'
import { MindmapBlock } from './MindmapBlock'
import type { StudioLanguage } from './types'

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
