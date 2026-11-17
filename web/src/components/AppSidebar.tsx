import { useEffect, useRef } from 'react'
import type { ReactNode } from 'react'
import { Library, LayoutDashboard, ListTree, X } from 'lucide-react'
import { Logo } from './Logo'
import { SidebarTools } from './SidebarTools'
import { useMobileDrawer } from './useMobileDrawer'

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
        className={`sidebar app-sidebar ${open ? 'sidebar-visible' : ''}`}
        aria-label="Menu lateral"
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
              onClick={onClick}
            >
              <Icon size={18} strokeWidth={1.75} aria-hidden="true" />
              <span>{label}</span>
            </button>
          ))}
        </nav>
        <div className="sidebar-context">{children}</div>
        <SidebarTools />
        {footer}
      </aside>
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
