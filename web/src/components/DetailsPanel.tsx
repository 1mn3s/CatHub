import type { CSSProperties, ReactNode } from 'react'
import { useEffect, useState } from 'react'
import { useMobileDrawer } from './useMobileDrawer'
import { useAIActions } from '../features/ai/AIContext'
import { PanelResize, usePanelWidth } from './PanelResize'

export function DetailsPanel({
  open,
  onClose,
  children
}: {
  open: boolean
  onClose: () => void
  children: ReactNode
}) {
  const { ref, mobile } = useMobileDrawer(open, onClose, '.note-main,.topbar,#app-sidebar')
  const [width, setWidth] = usePanelWidth('cathub.details.width.v1', 286, 240, 400)
  return (
    <>
      <PanelResize label="Largura dos detalhes" controls="note-details" width={width}
        onChange={setWidth} min={240} max={400} direction={-1} />
      <aside
        ref={ref}
        id="note-details"
        className={`right-panel ${open ? 'mobile-details-visible' : ''}`}
        style={{ '--details-width': `${width}px` } as CSSProperties}
        aria-label="Detalhes da página"
        role={mobile && open ? 'dialog' : undefined}
        aria-modal={mobile && open ? true : undefined}
      >
        {children}
      </aside>
    </>
  )
}

export function NoteDetailsToggle({
  active,
  mobileOpen,
  onToggle,
  onOpen,
  children
}: {
  active: boolean
  mobileOpen: boolean
  onToggle: () => void
  onOpen: () => void
  children: ReactNode
}) {
  const ai = useAIActions()
  const [mobile, setMobile] = useState(() => matchMedia('(max-width:840px)').matches)
  useEffect(() => {
    const query = matchMedia('(max-width:840px)'),
      update = () => setMobile(query.matches)
    query.addEventListener('change', update)
    return () => query.removeEventListener('change', update)
  }, [])
  return (
    <button
      type="button"
      className={`icon-btn ${active && !ai.open ? 'active-action' : ''}`}
      title="Detalhes da página"
      aria-controls="note-details"
      aria-expanded={(mobile ? mobileOpen : active) && !ai.open}
      onClick={() => {
        if (ai.open) {
          ai.setOpen(false)
          onOpen()
        } else onToggle()
      }}
    >
      {children}
    </button>
  )
}
