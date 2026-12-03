import { useLayoutEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { createPortal } from 'react-dom'

export function ContextMenu({ x, y, label, onClose, children }: {
  x: number; y: number; label: string; onClose: () => void; children: ReactNode
}) {
  const ref = useRef<HTMLDivElement>(null)
  const close = useRef(onClose)
  close.current = onClose
  const anchorX = Number.isFinite(x) ? x : 8
  const anchorY = Number.isFinite(y) ? y : 8
  const [position, setPosition] = useState({ left: anchorX, top: anchorY })
  useLayoutEffect(() => {
    const menu = ref.current!
    const previous = document.activeElement as HTMLElement | null
    const update = () => {
      const viewport = window.visualViewport
      const left = viewport?.offsetLeft || 0, top = viewport?.offsetTop || 0
      const width = viewport?.width || innerWidth, height = viewport?.height || innerHeight
      menu.style.maxWidth = `${Math.max(0, width - 16)}px`
      menu.style.maxHeight = `${Math.max(0, height - 16)}px`
      const bounds = menu.getBoundingClientRect()
      setPosition({
        left: Math.max(left + 8, Math.min(anchorX, left + width - bounds.width - 8)),
        top: Math.max(top + 8, Math.min(anchorY, top + height - bounds.height - 8))
      })
    }
    const outside = (event: PointerEvent) => {
      if (!menu.contains(event.target as Node)) close.current()
    }
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      event.preventDefault()
      event.stopPropagation()
      close.current()
      if (previous?.isConnected) previous.focus({ preventScroll: true })
    }
    update()
    menu.focus({ preventScroll: true })
    const observer = new ResizeObserver(update)
    observer.observe(menu)
    window.addEventListener('resize', update)
    window.visualViewport?.addEventListener('resize', update)
    window.visualViewport?.addEventListener('scroll', update)
    document.addEventListener('pointerdown', outside)
    menu.addEventListener('keydown', escape)
    return () => {
      observer.disconnect()
      window.removeEventListener('resize', update)
      window.visualViewport?.removeEventListener('resize', update)
      window.visualViewport?.removeEventListener('scroll', update)
      document.removeEventListener('pointerdown', outside)
      menu.removeEventListener('keydown', escape)
    }
  }, [anchorX, anchorY])
  return createPortal(<div ref={ref} className="library-context-menu" role="menu" aria-label={label}
    tabIndex={-1} style={{ ...position, boxSizing: 'border-box', overscrollBehavior: 'contain' }}
    onClick={event => event.stopPropagation()}>{children}</div>, document.body)
}
