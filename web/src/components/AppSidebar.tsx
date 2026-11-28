import { useEffect, useRef, useState } from 'react'
import type { CSSProperties, ReactNode } from 'react'
import {
  Layers,
  Library,
  LayoutDashboard,
  ListTree,
  MessageSquare,
  Network,
  PanelLeftClose,
  PanelLeftOpen,
  X
} from 'lucide-react'
import { Logo } from './Logo'
import { useMobileDrawer } from './useMobileDrawer'
import { PanelResize, usePanelWidth } from './PanelResize'

type SectionId = 'library' | 'curriculum' | 'dashboard' | 'chat' | 'flashcards' | 'graph'

type NavProps = {
  active: SectionId
  onLibrary: () => void
  onCurriculum: () => void
  onDashboard: () => void
  onChat?: () => void
  onFlashcards?: () => void
  onGraph?: () => void
}

type Props = NavProps & {
  open: boolean
  onClose: () => void
  onOpen: () => void
  children?: ReactNode
  footer?: ReactNode
}

export function HeaderNav({
  active,
  onLibrary,
  onCurriculum,
  onDashboard,
  onChat,
  onFlashcards,
  onGraph
}: NavProps) {
  const links = [
    {
      id: 'library' as const,
      label: 'Biblioteca',
      tooltip: 'Biblioteca (Alt+Shift+1)',
      Icon: Library,
      onClick: onLibrary,
      secondary: false
    },
    {
      id: 'curriculum' as const,
      label: 'Planejamento de estudos',
      tooltip: 'Planejamento de estudos (Alt+Shift+2)',
      Icon: ListTree,
      onClick: onCurriculum,
      secondary: false
    },
    {
      id: 'dashboard' as const,
      label: 'Painel de aprendizagem',
      tooltip: 'Painel de aprendizagem (Alt+Shift+3)',
      Icon: LayoutDashboard,
      onClick: onDashboard,
      secondary: false
    },
    ...(onChat
      ? [
          {
            id: 'chat' as const,
            label: 'Chat de IA',
            tooltip: 'Chat de IA local (Alt+Shift+4)',
            Icon: MessageSquare,
            onClick: onChat,
            secondary: false
          }
        ]
      : []),
    ...(onFlashcards
      ? [
          {
            id: 'flashcards' as const,
            label: 'Flashcards',
            tooltip: 'Flashcards SM-2 (Alt+Shift+5)',
            Icon: Layers,
            onClick: onFlashcards,
            secondary: true
          }
        ]
      : []),
    ...(onGraph
      ? [
          {
            id: 'graph' as const,
            label: 'Grafo de conhecimento',
            tooltip: 'Grafo de conhecimento (Alt+Shift+6)',
            Icon: Network,
            onClick: onGraph,
            secondary: true
          }
        ]
      : [])
  ]

  return (
    <nav className="app-navigation header-nav" aria-label="Navegação principal">
      {links.map(({ id, label, tooltip, Icon, onClick, secondary }) => (
        <button
          key={id}
          type="button"
          title={tooltip}
          aria-label={label}
          className={`header-nav-btn ${active === id ? 'active' : ''} ${secondary ? 'header-nav-secondary' : ''}`}
          aria-current={active === id ? 'page' : undefined}
          onClick={onClick}
        >
          <Icon size={22} strokeWidth={1.85} aria-hidden="true" />
          <span className="sr-only">{label}</span>
        </button>
      ))}
    </nav>
  )
}

export function AppSidebar({
  open,
  onClose,
  onOpen,
  onLibrary,
  onCurriculum,
  onDashboard,
  onChat,
  onFlashcards,
  onGraph,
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
  const actions = useRef({ onLibrary, onCurriculum, onDashboard, onChat, onFlashcards, onGraph, onOpen })
  actions.current = { onLibrary, onCurriculum, onDashboard, onChat, onFlashcards, onGraph, onOpen }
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
          Digit3: callbacks.onDashboard,
          Digit4: callbacks.onChat,
          Digit5: callbacks.onFlashcards,
          Digit6: callbacks.onGraph
        }[event.code]
        if (callback) {
          event.preventDefault()
          callback()
        }
      }
      if (
        (event.ctrlKey || event.metaKey) &&
        !event.altKey &&
        event.shiftKey &&
        ['k', 'p'].includes(event.key.toLowerCase())
      ) {
        event.preventDefault()
        window.dispatchEvent(new CustomEvent('cathub:open-palette'))
        return
      }
      if (
        (event.ctrlKey || event.metaKey) &&
        !event.altKey &&
        !event.shiftKey &&
        ['k', 'p'].includes(event.key.toLowerCase())
      ) {
        const search = document.querySelector<HTMLInputElement>('[data-global-search]')
        if (!search) {
          event.preventDefault()
          window.dispatchEvent(new CustomEvent('cathub:open-palette'))
          return
        }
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
            {collapsed ? <PanelLeftOpen size={20} /> : <PanelLeftClose size={20} />}
          </button>
          <button
            type="button"
            className="icon-btn mobile-only"
            aria-label="Fechar menu"
            onClick={onClose}
          >
            <X size={20} />
          </button>
        </div>
        <div id="sidebar-context" className="sidebar-context">
          {children}
        </div>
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
      </div>
      {actions}
    </div>
  )
}
