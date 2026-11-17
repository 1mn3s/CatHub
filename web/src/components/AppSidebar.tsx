import { useEffect, useRef } from 'react'
import type { ReactNode } from 'react'
import { Library, LayoutDashboard, ListTree, MessageSquare, X } from 'lucide-react'
import { Logo } from './Logo'
import { useMobileDrawer } from './useMobileDrawer'
import { PanelResizer, useWorkspaceLayout } from './WorkspaceLayout'
import { useAI } from '../features/ai/AIContext'
import { useCatChat } from '../features/chat/ChatContext'

type Props = {
  active: 'library' | 'curriculum' | 'dashboard' | 'chat'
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
  const { leftCollapsed, setLeftCollapsed, toggleLeft } = useWorkspaceLayout()
  const ai = useAI()
  const chat = useCatChat()
  const { ref, mobile } = useMobileDrawer(
    open,
    onClose,
    '.workspace,.dash-workspace',
    leftCollapsed
  )
  const actions = useRef({
    onLibrary,
    onCurriculum,
    onDashboard,
    onOpen,
    leftCollapsed,
    setLeftCollapsed,
    toggleLeft,
    toggleAI: () => ai.setOpen(!ai.open),
    openChatExpanded: () => {
      onClose()
      chat.openExpanded()
    },
    toggleChatLateral: () => chat.toggleLateral()
  })
  actions.current = {
    onLibrary,
    onCurriculum,
    onDashboard,
    onOpen,
    leftCollapsed,
    setLeftCollapsed,
    toggleLeft,
    toggleAI: () => ai.setOpen(!ai.open),
    openChatExpanded: () => {
      onClose()
      chat.openExpanded()
    },
    toggleChatLateral: () => chat.toggleLateral()
  }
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
          Digit4: callbacks.openChatExpanded,
          KeyB: callbacks.toggleLeft,
          KeyC: callbacks.toggleChatLateral,
          KeyI: callbacks.toggleAI
        }[event.code]
        if (callback) {
          event.preventDefault()
          callback()
        }
      }
      if ((event.ctrlKey || event.metaKey) && !event.altKey && event.key.toLowerCase() === 'k') {
        const search = document.querySelector<HTMLInputElement>('[data-global-search]')
        if (!search) return
        event.preventDefault()
        const focusSearch = () => {
          search.focus()
          search.select()
        }
        if (window.matchMedia('(max-width: 840px)').matches) {
          callbacks.onOpen()
          frame = requestAnimationFrame(() => {
            frame = requestAnimationFrame(focusSearch)
          })
        } else if (callbacks.leftCollapsed) {
          callbacks.setLeftCollapsed(false)
          frame = requestAnimationFrame(() => {
            frame = requestAnimationFrame(focusSearch)
          })
        } else focusSearch()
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
    { id: 'curriculum', label: 'Plano de ensino', Icon: ListTree, onClick: onCurriculum },
    {
      id: 'dashboard',
      label: 'Painel de aprendizagem',
      Icon: LayoutDashboard,
      onClick: onDashboard
    },
    {
      id: 'chat',
      label: 'Cat Chat',
      Icon: MessageSquare,
      onClick: () => {
        onClose()
        chat.openExpanded()
      }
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
        className={`sidebar app-sidebar primary-sidebar ${open ? 'sidebar-visible' : ''} ${!mobile && leftCollapsed ? 'sidebar-collapsed' : ''}`}
        aria-label="Menu lateral"
        aria-hidden={!mobile && leftCollapsed ? true : undefined}
        role={mobile && open ? 'dialog' : undefined}
        aria-modal={mobile && open ? true : undefined}
      >
        <div className="sidebar-top">
          <Logo />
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
              className={`nav-item ${active === id ? 'active' : ''}`}
              aria-current={active === id ? 'page' : undefined}
              title={label}
              onClick={onClick}
            >
              <Icon size={18} strokeWidth={1.75} aria-hidden="true" />
              <span>{label}</span>
            </button>
          ))}
        </nav>
        <div className="sidebar-context">{children}</div>
        {footer}
      </aside>
      {!mobile && <PanelResizer side="left" />}
      {open && <div className="mobile-shade" onClick={onClose} />}
    </>
  )
}

export { AppSidebar as PrimarySidebar }

export function SidebarProfile({ username, actions }: { username: string; actions?: ReactNode }) {
  return (
    <div className="sidebar-footer">
      <div className="avatar">{username.slice(0, 2).toUpperCase()}</div>
      <div className="footer-profile">
        <strong>{username}</strong>
        <small>Cat Hub</small>
      </div>
      {actions}
    </div>
  )
}
