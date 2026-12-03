import { useEffect, useId, useRef, useState, useSyncExternalStore } from 'react'
import type { ReactNode } from 'react'
import { MoreHorizontal } from 'lucide-react'

export function ActionMenu({ label, children, className = '', active = false, closeOnAction = true, icon }: {
  label: string; children: ReactNode; className?: string; active?: boolean; closeOnAction?: boolean; icon?: ReactNode
}) {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const id = useId()
  useEffect(() => {
    if (!open) return
    const outside = (event: PointerEvent) => {
      if (!ref.current?.contains(event.target as Node)) setOpen(false)
    }
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      if (event.target instanceof Element && event.target.closest('dialog[open]')) return
      event.stopPropagation()
      setOpen(false)
      trigger.current?.focus()
    }
    document.addEventListener('pointerdown', outside)
    ref.current?.addEventListener('keydown', escape)
    const element = ref.current
    return () => {
      document.removeEventListener('pointerdown', outside)
      element?.removeEventListener('keydown', escape)
    }
  }, [open])
  return (
    <div ref={ref} className={`action-menu ${className}`} onBlur={(event) => {
      if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setOpen(false)
    }}>
      <button ref={trigger} type="button" className={`action-menu-trigger ${active ? 'active' : ''}`}
        aria-expanded={open} aria-controls={id} onClick={() => setOpen(value => !value)}>
        {icon ?? <MoreHorizontal size={18} aria-hidden="true" />}<span>{label}</span>
      </button>
      <div id={id} className="action-menu-panel" hidden={!open} onClick={(event) => {
        if (closeOnAction && (event.target as Element).closest('button')) setOpen(false)
      }}>{children}</div>
    </div>
  )
}

const subscribe = (callback: () => void) => {
  const query = window.matchMedia('(max-width: 840px)')
  query.addEventListener('change', callback)
  return () => query.removeEventListener('change', callback)
}
const compact = () => window.matchMedia('(max-width: 840px)').matches
export const useCompactHeader = () => useSyncExternalStore(subscribe, compact, () => false)

export function ResponsiveActions({ children, className = 'topbar-actions' }: { children: ReactNode; className?: string }) {
  const mobile = useCompactHeader()
  return <div className={className}>{mobile
    ? <ActionMenu label="Ações" className="mobile-header-actions" closeOnAction={false}>{children}</ActionMenu>
    : children}</div>
}
