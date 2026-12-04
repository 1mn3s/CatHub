import { Moon, Settings2, Sun } from 'lucide-react'
import { ResponsiveActions } from '../../components/ActionMenu'
import { HeaderNav } from '../../components/AppSidebar'
import { SidebarTools } from '../../components/SidebarTools'
import { Logo } from '../../components/Logo'
import { usePlugins } from './PluginsContext'
import type { PluginRecord } from './PluginsContext'
import { PluginsCatalogView } from './PluginsCatalogView'

type Props = {
  theme: 'light' | 'dark'
  onTheme: () => void
  onSettings: () => void
  onLibrary: () => void
  onCurriculum: () => void
  onDashboard: () => void
  onChat: () => void
  onFlashcards: () => void
  onGraph: () => void
  onCalendar: () => void
  onFinance: () => void
  onDriveVault: () => void
  onStudies?: () => void
  onOpenPlugin?: (pluginId: string, query?: string, tab?: string) => void
}

export function PluginsWorkspace({
  theme,
  onTheme,
  onSettings,
  onLibrary,
  onCurriculum,
  onDashboard,
  onChat,
  onFlashcards,
  onGraph,
  onCalendar,
  onFinance,
  onDriveVault,
  onStudies,
  onOpenPlugin
}: Props) {
  const { openPlugin } = usePlugins()

  const handleLaunch = (plugin: PluginRecord, subTab?: string) => {
    if (plugin.id === 'studies') (onStudies ?? onDashboard)()
    else if (plugin.id === 'calendar') onCalendar()
    else if (plugin.id === 'finance') onFinance()
    else if (plugin.id === 'drive-vault') onDriveVault()
    else if (onOpenPlugin) onOpenPlugin(plugin.id, undefined, subTab)
    else openPlugin(plugin.id, undefined, subTab)
  }

  return (
    <div className="hub-shell">
      <header className="hub-topbar">
        <div className="hub-topbar-left">
          <Logo compact />
          <HeaderNav
            active="plugins"
            onLibrary={onLibrary}
            onCurriculum={onCurriculum}
            onDashboard={onDashboard}
            onChat={onChat}
            onFlashcards={onFlashcards}
            onGraph={onGraph}
            onCalendar={onCalendar}
            onFinance={onFinance}
            onPlugins={() => {}}
          />
        </div>
        <ResponsiveActions className="hub-topbar-right">
          <SidebarTools />
          <button
            type="button"
            className="icon-btn header-icon-btn"
            aria-label="Alternar tema"
            title="Alternar tema"
            onClick={onTheme}
          >
            {theme === 'dark' ? <Sun size={19} /> : <Moon size={19} />}
          </button>
          <button
            type="button"
            className="icon-btn header-icon-btn"
            aria-label="Configurações"
            title="Configurações"
            onClick={onSettings}
          >
            <Settings2 size={19} />
          </button>
        </ResponsiveActions>
      </header>

      <main className="hub-body" id="main-content">
        <div className="hub-container">
          <PluginsCatalogView onLaunchPlugin={handleLaunch} />
        </div>
      </main>
    </div>
  )
}
