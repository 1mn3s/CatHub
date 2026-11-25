import { useEffect, useRef, useState } from 'react'
import type { CSSProperties, ReactNode } from 'react'
import { Library, LayoutDashboard, ListTree, PanelLeftClose, PanelLeftOpen, X } from 'lucide-react'
import { Logo } from './Logo'
import { SidebarTools } from './SidebarTools'
import { useMobileDrawer } from './useMobileDrawer'
import { PanelResize, usePanelWidth } from './PanelResize'

type Props = {
  active: 'library' | 'curriculum' | 'dashboard'
  open: boolean
  onClose: () => void
  onOpen: () => void
  onLibrary: () => void
  onCurriculum: () => void
  onDashboard: () => void
  children?: ReactNode
  footer?: ReactNode
}

export function AppSidebar({
  active,
  open,
  onClose,
  onOpen,
  onLibrary,
  onCurriculum,
  onDashboard,
  children,
  footer
}: Props) {
  const { ref, mobile } = useMobileDrawer(open, onClose)
  const [width, setWidth] = usePanelWidth('cathub.sidebar.width.v1', 274, 220, 420)
  const [collapsed, setCollapsed] = useState(() => {
    try {
      return localStorage.getItem('cathub.sidebar.collapsed.v1') === 'true'
    } catch {
      return false
    }
  })
  useEffect(() => {
    try {
      localStorage.setItem('cathub.sidebar.collapsed.v1', String(collapsed))
    } catch {
      /* Optional visual preference. */
    }
  }, [collapsed])
  const actions = useRef({ onLibrary, onCurriculum, onDashboard, onOpen })
  actions.current = { onLibrary, onCurriculum, onDashboard, onOpen }
  useEffect(() => {
    let frame = 0
    const keyboard = (event: KeyboardEvent) => {
      if (event.repeat || document.querySelector('dialog[open], .right-panel[aria-modal="true"]'))
        return
      const callbacks = actions.current
      if (event.altKey && event.shiftKey && !event.ctrlKey && !event.metaKey) {
        const callback = {
          Digit1: callbacks.onLibrary,
          Digit2: callbacks.onCurriculum,
          Digit3: callbacks.onDashboard
        }[event.code]
        if (callback) {
          event.preventDefault()
          callback()
        }
      }
      if (
        (event.ctrlKey || event.metaKey) &&
        !event.altKey &&
        !event.shiftKey &&
        ['k', 'p'].includes(event.key.toLowerCase())
      ) {
        const search = document.querySelector<HTMLInputElement>('[data-global-search]')
        if (!search) return
        event.preventDefault()
        setCollapsed(false)
        const focusSearch = () => {
          search.focus()
          search.select()
        }
        if (window.matchMedia('(max-width: 840px)').matches) {
          callbacks.onOpen()
          frame = requestAnimationFrame(() => {
            frame = requestAnimationFrame(focusSearch)
          })
        } else {
          focusSearch()
          if (document.activeElement !== search) frame = requestAnimationFrame(focusSearch)
        }
      }
    }
    window.addEventListener('keydown', keyboard)
    return () => {
      window.removeEventListener('keydown', keyboard)
      cancelAnimationFrame(frame)
    }
  }, [])
  const links = [
    { id: 'library', label: 'Biblioteca', Icon: Library, onClick: onLibrary },
    { id: 'curriculum', label: 'Planejamento de estudos', Icon: ListTree, onClick: onCurriculum },
    {
      id: 'dashboard',
      label: 'Painel de aprendizagem',
      Icon: LayoutDashboard,
      onClick: onDashboard
    }
  ] as const

  return (
    <>
      <a className="skip-link" href="#main-content">
        Pular para o conteúdo
      </a>
      <aside
        ref={ref}
        id="app-sidebar"
        className={`sidebar app-sidebar ${open ? 'sidebar-visible' : ''} ${collapsed && !mobile ? 'explorer-collapsed' : ''}`}
        style={{ '--sidebar-width': `${collapsed && !mobile ? 64 : width}px` } as CSSProperties}
        aria-label="Menu lateral"
        role={mobile && open ? 'dialog' : undefined}
        aria-modal={mobile && open ? true : undefined}
      >
        <div className="sidebar-top">
          <Logo compact={collapsed && !mobile} />
          <button
            type="button"
            className="icon-btn explorer-toggle"
            title={collapsed ? 'Mostrar explorador' : 'Ocultar explorador'}
            aria-label={collapsed ? 'Mostrar explorador' : 'Ocultar explorador'}
            aria-expanded={!collapsed}
            aria-controls="sidebar-context"
            onClick={() => setCollapsed((value) => !value)}
          >
            {collapsed ? <PanelLeftOpen size={18} /> : <PanelLeftClose size={18} />}
          </button>
          <button
            type="button"
            className="icon-btn mobile-only"
            aria-label="Fechar menu"
            onClick={onClose}
          >
            <X size={18} />
          </button>
        </div>
        <nav className="app-navigation" aria-label="Navegação principal">
          {links.map(({ id, label, Icon, onClick }) => (
            <button
              key={id}
              type="button"
              title={label}
              aria-label={label}
              className={`nav-item ${active === id ? 'active' : ''}`}
              aria-current={active === id ? 'page' : undefined}
              onClick={onClick}
            >
              <Icon size={18} strokeWidth={1.75} aria-hidden="true" />
              <span>{label}</span>
            </button>
          ))}
        </nav>
        <div id="sidebar-context" className="sidebar-context">
          {children}
        </div>
        <SidebarTools />
        {footer}
      </aside>
      {!collapsed && (
        <PanelResize
          label="Largura do explorador"
          controls="app-sidebar"
          width={width}
          onChange={setWidth}
          min={220}
          max={420}
        />
      )}
      {open && <div className="mobile-shade" onClick={onClose} />}
    </>
  )
}

export function SidebarProfile({ username, actions }: { username: string; actions?: ReactNode }) {
  return (
    <div className="sidebar-footer">
      <div className="avatar">{username.slice(0, 2).toUpperCase()}</div>
      <div className="footer-profile">
        <strong>{username}</strong>
        <small>Seu espaço de estudo</small>
      </div>
      {actions}
    </div>
  )
}
