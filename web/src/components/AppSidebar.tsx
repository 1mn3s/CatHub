import type { ReactNode } from 'react'
import { Library, LayoutDashboard, ListTree, X } from 'lucide-react'
import { Logo } from './Logo'

type Props = {
  active: 'library' | 'curriculum' | 'dashboard'
  open: boolean
  onClose: () => void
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
  onLibrary,
  onCurriculum,
  onDashboard,
  children,
  footer
}: Props) {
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
      <aside
        className={`sidebar app-sidebar ${open ? 'sidebar-visible' : ''}`}
        aria-label="Menu lateral"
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
