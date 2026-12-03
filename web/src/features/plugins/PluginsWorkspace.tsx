import { ResponsiveActions } from '../../components/ActionMenu'
import { useState } from 'react'
import {
  ArrowRight,
  Blocks,
  CalendarDays,
  CheckCircle2,
  Eye,
  FolderLock,
  GraduationCap,
  Moon,
  Puzzle,
  Settings2,
  Sparkles,
  Sun,
  Wallet
} from 'lucide-react'
import { HeaderNav } from '../../components/AppSidebar'
import { SidebarTools } from '../../components/SidebarTools'
import { Logo } from '../../components/Logo'
import { usePlugins } from './PluginsContext'
import type { PluginRecord } from './PluginsContext'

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
}

function PluginIcon({ icon }: { icon: PluginRecord['icon'] }) {
  if (icon === 'graduation') return <GraduationCap size={24} strokeWidth={1.9} />
  if (icon === 'calendar') return <CalendarDays size={24} strokeWidth={1.9} />
  if (icon === 'cloud-lock') return <FolderLock size={24} strokeWidth={1.9} />
  return <Wallet size={24} strokeWidth={1.9} />
}

const CATEGORY_LABELS: Record<PluginRecord['category'], string> = {
  integrations: 'Integração externa',
  finance: 'Finanças pessoais',
  productivity: 'Produtividade'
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
  onStudies
}: Props) {
  const { plugins, togglePlugin } = usePlugins()
  const [busyId, setBusyId] = useState<string | null>(null)
  const [error, setError] = useState('')

  const activeCount = plugins.filter((p) => p.enabled).length

  const handleToggle = async (plugin: PluginRecord) => {
    setBusyId(plugin.id)
    setError('')
    try {
      await togglePlugin(plugin.id, !plugin.enabled)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível atualizar o plugin.')
    } finally {
      setBusyId(null)
    }
  }

  const openPlugin = (id: string) => {
    if (id === 'studies') (onStudies ?? onDashboard)()
    else if (id === 'calendar') onCalendar()
    else if (id === 'finance') onFinance()
    else if (id === 'drive-vault') onDriveVault()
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
          <section className="hub-hero">
            <div>
              <span className="hub-eyebrow">
                <Blocks size={14} /> Arquitetura Modular · CatHub
              </span>
              <h1>Central de Plugins do Hub</h1>
              <p>
                Ative apenas os módulos que fazem sentido para a sua rotina. Plugins ativos aparecem
                automaticamente na barra superior e salvam dados no seu SQLite local.
              </p>
            </div>
            <div className="hub-actions">
              <span className="hub-badge accent">
                <Puzzle size={13} /> {activeCount} de {plugins.length} ativos
              </span>
            </div>
          </section>

          {error && (
            <div className="hub-alert" role="alert">
              {error}
            </div>
          )}

          <section className="plugins-grid" aria-label="Plugins instalados">
            {plugins.map((plugin) => (
              <article
                key={plugin.id}
                className={`hub-card plugin-card ${plugin.enabled ? 'enabled' : ''}`}
              >
                <div className="plugin-card-top">
                  <div className="plugin-title-group">
                    <div className="plugin-icon-box">
                      <PluginIcon icon={plugin.icon} />
                    </div>
                    <div>
                      <h2>{plugin.name}</h2>
                      <p>{plugin.tagline}</p>
                    </div>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={plugin.enabled}
                    aria-label={`${plugin.enabled ? 'Desativar' : 'Ativar'} ${plugin.name}`}
                    disabled={busyId === plugin.id}
                    className={`hub-switch ${plugin.enabled ? 'on' : ''}`}
                    onClick={() => void handleToggle(plugin)}
                  />
                </div>

                <div className="hub-actions">
                  <span className="hub-badge">{CATEGORY_LABELS[plugin.category]}</span>
                  <span className="hub-badge">v{plugin.version}</span>
                  {plugin.readOnly && (
                    <span className="hub-badge accent">
                      <Eye size={12} /> Somente leitura
                    </span>
                  )}
                  <span className={`hub-badge ${plugin.enabled ? 'ok' : ''}`}>
                    {plugin.enabled ? 'Ativo no header' : 'Desativado'}
                  </span>
                </div>

                <p className="plugin-desc">{plugin.description}</p>

                {plugin.capabilities.length > 0 && (
                  <ul className="plugin-caps">
                    {plugin.capabilities.map((cap) => (
                      <li key={cap}>
                        <CheckCircle2 size={15} />
                        <span>{cap}</span>
                      </li>
                    ))}
                  </ul>
                )}

                <div className="plugin-card-footer">
                  <button
                    type="button"
                    className="hub-btn sm"
                    disabled={busyId === plugin.id}
                    onClick={() => void handleToggle(plugin)}
                  >
                    {plugin.enabled ? 'Desativar' : 'Ativar plugin'}
                  </button>
                  {plugin.enabled && (
                    <button
                      type="button"
                      className="hub-btn primary sm"
                      onClick={() => openPlugin(plugin.id)}
                    >
                      Abrir {plugin.shortName} <ArrowRight size={14} />
                    </button>
                  )}
                </div>
              </article>
            ))}
          </section>

          <section className="hub-card">
            <div className="hub-card-head">
              <h3>
                <Sparkles size={17} /> CatHub como plataforma extensível
              </h3>
              <span className="hub-badge">Self-hosted · Dados locais</span>
            </div>
            <p className="plugin-desc">
              Cada plugin possui tabelas próprias no banco SQLite, rotas REST isoladas em{' '}
              <code>/api</code> e carregamento sob demanda (<em>lazy loading</em>) no frontend —
              mantendo o CatHub leve mesmo conforme novos módulos (como rastreador de hábitos,
              projetos ou integrações RSS/GitHub) forem adicionados ao Hub.
            </p>
          </section>
        </div>
      </main>
    </div>
  )
}
