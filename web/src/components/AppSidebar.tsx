import { useEffect, useRef, useState } from 'react'
import type { CSSProperties, ReactNode } from 'react'
import {
  BotMessageSquare,
  CalendarDays,
  FolderLock,
  GraduationCap,
  Images,
  LayoutGrid,
  Library,
  PanelLeftClose,
  PanelLeftOpen,
  Wallet,
  Waypoints,
  X
} from 'lucide-react'
import { ActionMenu, useCompactHeader } from './ActionMenu'
import { Logo } from './Logo'
import { useMobileDrawer } from './useMobileDrawer'
import { PanelResize, usePanelWidth } from './PanelResize'
import { usePlugins } from '../features/plugins/PluginsContext'
import { PluginIconGlyph } from '../plugins/sdk/icons'
import { prefetchSection } from '../navigation/prefetch'

type SectionId =
  | 'library'
  | 'studies'
  | 'curriculum'
  | 'dashboard'
  | 'chat'
  | 'flashcards'
  | 'graph'
  | 'plugins'
  | 'calendar'
  | 'finance'
  | 'drive-vault'
  | 'studio'
  | 'gallery'

type NavProps = {
  active: SectionId
  onLibrary: () => void
  onCurriculum: () => void
  onDashboard: () => void
  onStudies?: () => void
  onChat?: () => void
  onFlashcards?: () => void
  onGraph?: () => void
  onPlugins?: () => void
  onCalendar?: () => void
  onFinance?: () => void
  onDriveVault?: () => void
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
  onCurriculum: _onCurriculum,
  onDashboard: _onDashboard,
  onStudies,
  onChat,
  onFlashcards: _onFlashcards,
  onGraph,
  onPlugins: _onPlugins,
  onCalendar,
  onFinance,
  onDriveVault
}: NavProps) {
  const { plugins, activePluginId, isEnabled, openHubSection, openPlugin } = usePlugins()
  const mobile = useCompactHeader()
  const normalizedActive =
    active === 'curriculum' || active === 'dashboard' || active === 'flashcards' ? 'studies' : active
  const installedExternal = plugins.filter(
    (p) => p.id !== 'studies' && p.installed && p.enabled && p.installKind === 'installed'
  )

  const coreLinks = [
    {
      id: 'library' as const,
      label: 'Biblioteca',
      shortLabel: 'Notas',
      tooltip: 'Notas e Biblioteca (Alt+Shift+1)',
      Icon: Library,
      onClick: onLibrary,
      secondary: false
    },
    ...(onChat
      ? [
          {
            id: 'chat' as const,
            label: 'Chat de IA',
            shortLabel: 'IA',
            tooltip: 'Chat de IA (Alt+Shift+4)',
            Icon: BotMessageSquare,
            onClick: onChat,
            secondary: false
          }
        ]
      : []),
    { id: 'gallery' as const, label: 'Galeria', shortLabel: 'Galeria', tooltip: 'Arquivos de todas as notas', Icon: Images, onClick: () => openHubSection('gallery'), secondary: false },
    ...(onGraph
      ? [
          {
            id: 'graph' as const,
            label: 'Grafo de conhecimento',
            shortLabel: 'Grafo',
            tooltip: 'Grafo de conhecimento (Alt+Shift+6)',
            Icon: Waypoints,
            onClick: onGraph,
            secondary: true
          }
        ]
      : []),
    {
      id: 'studio' as const,
      label: 'Estúdio Visual',
      shortLabel: 'Estúdio',
      tooltip: 'Estúdio Visual · Tabela, Kanban, Geomapa, Dashboard, Planilha, Tela, Handwriting, Mermaid e Mapa Mental',
      Icon: LayoutGrid,
      onClick: () => openHubSection('studio'),
      secondary: false
    }
  ]

  const pluginLinks = [
    ...(isEnabled('studies')
      ? [
          {
            id: 'studies' as const,
            label: 'Estudos',
            shortLabel: 'Estudos',
            tooltip: 'Estudos · Painel, Planejamento e Flashcards (Alt+Shift+2)',
            Icon: GraduationCap,
            onClick: onStudies ?? (() => openHubSection('studies')),
            isHub: false
          }
        ]
      : []),
    ...(isEnabled('calendar')
      ? [
          {
            id: 'calendar' as const,
            label: 'Agenda Conectada',
            shortLabel: 'Agenda',
            tooltip: 'Agenda Conectada · Somente leitura (Alt+Shift+7)',
            Icon: CalendarDays,
            onClick: onCalendar ?? (() => openHubSection('calendar')),
            isHub: false
          }
        ]
      : []),
    ...(isEnabled('finance')
      ? [
          {
            id: 'finance' as const,
            label: 'Gestão Financeira',
            shortLabel: 'Finanças',
            tooltip: 'Gestão Financeira (Alt+Shift+8)',
            Icon: Wallet,
            onClick: onFinance ?? (() => openHubSection('finance')),
            isHub: false
          }
        ]
      : []),
    ...(isEnabled('drive-vault')
      ? [
          {
            id: 'drive-vault' as const,
            label: 'Cofre Google Drive',
            shortLabel: 'Drive',
            tooltip: 'Cofre Google Drive · Criptografado AES-256-GCM',
            Icon: FolderLock,
            onClick: onDriveVault ?? (() => openHubSection('drive-vault')),
            isHub: false
          }
        ]
      : [])
  ]

  const links = [...coreLinks, ...pluginLinks]
  const primary = links.filter((link) =>
    mobile
      ? link.id === normalizedActive
      : ['library', 'chat', 'gallery'].includes(link.id)
  )
  const secondary = links.filter((link) => !primary.includes(link))
  const headerPlugins = mobile ? [] : installedExternal.slice(0, 6)
  const menuPlugins = mobile ? installedExternal : installedExternal.slice(6)
  const renderLink = ({ id, label, shortLabel, tooltip, Icon, onClick }: typeof links[number]) => (
    <button key={id} type="button" title={tooltip} aria-label={label}
      className={`header-nav-btn ${normalizedActive === id ? 'active' : ''}`}
      aria-current={normalizedActive === id ? 'page' : undefined}
      onMouseEnter={() => prefetchSection(id)} onFocus={() => prefetchSection(id)} onClick={onClick}>
      <Icon size={19} strokeWidth={1.9} aria-hidden="true" />
      <span className="header-nav-label">{shortLabel}</span>
    </button>
  )
  return (
    <nav className="app-navigation header-nav" aria-label="Navegação principal">
      {primary.map(renderLink)}
      <span className="header-nav-divider" aria-hidden="true" />
      <ActionMenu label="Mais seções" className="navigation-more"
        active={secondary.some(link => link.id === normalizedActive) || menuPlugins.some(ext => ext.id === activePluginId)}>
        {secondary.map(link => <div key={link.id}>{renderLink({ ...link, shortLabel: link.label })}</div>)}
        {menuPlugins.length > 0 && (
          <div className="header-nav-installed-group">
            <span className="header-nav-installed-title">Plugins instalados</span>
            {menuPlugins.map((ext) => (
              <button
                key={ext.id}
                type="button"
                className={`header-nav-btn ${activePluginId === ext.id ? 'active' : ''}`}
                title={ext.tagline || ext.description}
                aria-current={activePluginId === ext.id ? 'page' : undefined}
                onClick={() => openPlugin(ext.id)}
              >
                <PluginIconGlyph icon={ext.icon} size={17} />
                <span className="header-nav-label">{ext.shortName || ext.name}</span>
              </button>
            ))}
          </div>
        )}
      </ActionMenu>
      {headerPlugins.length > 0 && (
        <>
          <span className="header-nav-divider" aria-hidden="true" />
          <div className="header-nav-plugins" role="group" aria-label="Plugins instalados">
            {headerPlugins.map((ext) => {
              const isActive = activePluginId === ext.id
              return (
                <button
                  key={ext.id}
                  type="button"
                  className={`header-nav-btn ${isActive ? 'active' : ''}`}
                  title={ext.tagline ? `${ext.name} — ${ext.tagline}` : ext.name}
                  aria-label={ext.name}
                  aria-current={isActive ? 'page' : undefined}
                  onClick={() => openPlugin(ext.id)}
                >
                  <PluginIconGlyph icon={ext.icon} size={18} />
                  <span className="header-nav-label">{ext.shortName || ext.name}</span>
                </button>
              )
            })}
          </div>
        </>
      )}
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
  onPlugins,
  onCalendar,
  onFinance,
  children,
  footer
}: Props) {
  const { openHubSection, openPluginsSettings } = usePlugins()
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
  const actions = useRef({
    onLibrary,
    onCurriculum,
    onDashboard,
    onChat,
    onFlashcards,
    onGraph,
    onPlugins: onPlugins ?? openPluginsSettings,
    onCalendar: onCalendar ?? (() => openHubSection('calendar')),
    onFinance: onFinance ?? (() => openHubSection('finance')),
    onOpen
  })
  actions.current = {
    onLibrary,
    onCurriculum,
    onDashboard,
    onChat,
    onFlashcards,
    onGraph,
    onPlugins: onPlugins ?? openPluginsSettings,
    onCalendar: onCalendar ?? (() => openHubSection('calendar')),
    onFinance: onFinance ?? (() => openHubSection('finance')),
    onOpen
  }
  useEffect(() => {
    let frame = 0
    const keyboard = (event: KeyboardEvent) => {
      if (ref.current?.closest('[hidden]')) return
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
          Digit6: callbacks.onGraph,
          Digit7: callbacks.onCalendar,
          Digit8: callbacks.onFinance,
          Digit9: callbacks.onPlugins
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
