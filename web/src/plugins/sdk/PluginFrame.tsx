import { Component, useState } from 'react'
import type { ReactNode } from 'react'
import {
  ArrowLeft,
  CheckCircle2,
  CloudOff,
  Cpu,
  HardDrive,
  Info,
  Moon,
  Settings2,
  ShieldCheck,
  Sun,
  Wifi,
  WifiOff
} from 'lucide-react'
import { HeaderNav } from '../../components/AppSidebar'
import { SidebarTools } from '../../components/SidebarTools'
import { ResponsiveActions } from '../../components/ActionMenu'
import { Logo } from '../../components/Logo'
import { CATEGORY_META } from './types'
import type { PluginRecord, ResourceView } from './types'
import { PluginIconGlyph } from './icons'
import {
  cancelDownloadResourceApi,
  deleteResourceApi,
  formatBytesShort,
  importManualResourceApi,
  pauseDownloadResourceApi,
  startDownloadResourceApi
} from './host'

class PluginErrorBoundary extends Component<
  { pluginName: string; children: ReactNode },
  { error: string | null }
> {
  state = { error: null as string | null }

  static getDerivedStateFromError(err: Error) {
    return { error: err.message || 'Erro inesperado no módulo do plugin.' }
  }

  render() {
    if (this.state.error) {
      return (
        <div className="hub-card" role="alert">
          <h3>Falha isolada no plugin {this.props.pluginName}</h3>
          <p className="plugin-desc">{this.state.error}</p>
          <button
            type="button"
            className="hub-btn sm"
            onClick={() => this.setState({ error: null })}
          >
            Tentar recarregar módulo
          </button>
        </div>
      )
    }
    return this.props.children
  }
}

type PluginFrameProps = {
  plugin: PluginRecord
  config: Record<string, unknown>
  onSaveConfig: (patch: Record<string, unknown>) => Promise<void>
  resources: ResourceView[]
  onRefreshResources: () => Promise<void>
  toast: { text: string; tone: 'info' | 'ok' | 'error' } | null
  theme: 'light' | 'dark'
  onTheme: () => void
  onSettings: () => void
  onBackToHub: () => void
  onLibrary: () => void
  onCurriculum: () => void
  onDashboard: () => void
  onChat: () => void
  onFlashcards: () => void
  onGraph: () => void
  onCalendar: () => void
  onFinance: () => void
  children: ReactNode
}

export function PluginFrame({
  plugin,
  config,
  onSaveConfig,
  resources,
  onRefreshResources,
  toast,
  theme,
  onTheme,
  onSettings,
  onBackToHub,
  onLibrary,
  onCurriculum,
  onDashboard,
  onChat,
  onFlashcards,
  onGraph,
  onCalendar,
  onFinance,
  children
}: PluginFrameProps) {
  const [panel, setPanel] = useState<'none' | 'settings' | 'resources' | 'manifest'>('none')
  const [saving, setSaving] = useState(false)
  const [resBusy, setResBusy] = useState<string | null>(null)
  const [resErr, setResErr] = useState('')
  const [configError, setConfigError] = useState('')

  const connectivityLabel =
    plugin.connectivity === 'offline'
      ? '100% Offline'
      : plugin.connectivity === 'hybrid'
        ? 'Híbrido (Local + Web)'
        : 'Online (API Pública)'

  const handleFieldChange = async (key: string, value: unknown) => {
    setSaving(true)
    setConfigError('')
    try {
      await onSaveConfig({ [key]: value })
    } catch (error) {
      setConfigError(error instanceof Error ? error.message : 'Não foi possível salvar a configuração.')
    } finally {
      setSaving(false)
    }
  }

  const handleResourceAction = async (id: string, action: 'download' | 'pause' | 'cancel' | 'delete') => {
    setResBusy(id)
    setResErr('')
    try {
      if (action === 'download') await startDownloadResourceApi(id)
      else if (action === 'pause') await pauseDownloadResourceApi(id)
      else if (action === 'cancel') await cancelDownloadResourceApi(id)
      else if (action === 'delete') await deleteResourceApi(id)
      await onRefreshResources()
    } catch (err) {
      setResErr(err instanceof Error ? err.message : 'Erro ao operar recurso')
    } finally {
      setResBusy(null)
    }
  }

  const handleManualImport = async (file: File | undefined, resourceId?: string) => {
    if (!file) return
    setResBusy(resourceId || 'manual')
    setResErr('')
    try {
      await importManualResourceApi({ pluginId: plugin.id, resourceId, file })
      await onRefreshResources()
    } catch (err) {
      setResErr(err instanceof Error ? err.message : 'Erro ao importar arquivo')
    } finally {
      setResBusy(null)
    }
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
            onPlugins={onBackToHub}
          />
        </div>
        <ResponsiveActions className="hub-topbar-right">
          <button type="button" className="hub-btn sm" onClick={onBackToHub}>
            <ArrowLeft size={14} /> Central
          </button>
          <SidebarTools />
          <button
            type="button"
            className="icon-btn header-icon-btn"
            aria-label="Alternar tema"
            onClick={onTheme}
          >
            {theme === 'dark' ? <Sun size={19} /> : <Moon size={19} />}
          </button>
          <button
            type="button"
            className="icon-btn header-icon-btn"
            aria-label="Configurações"
            onClick={onSettings}
          >
            <Settings2 size={19} />
          </button>
        </ResponsiveActions>
      </header>

      <main className="hub-body" id="main-content">
        <div className="hub-container">
          <section className="hub-hero">
            <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
              <div className="plugin-icon-box">
                <PluginIconGlyph icon={plugin.icon} size={24} />
              </div>
              <div>
                <span className="hub-eyebrow">
                  {CATEGORY_META[plugin.category]?.label ?? plugin.category} · v{plugin.version}
                </span>
                <h1 style={{ margin: '2px 0' }}>{plugin.name}</h1>
                <p>{plugin.tagline}</p>
              </div>
            </div>
            <div className="hub-actions">
              <span className={`hub-badge ${plugin.connectivity === 'offline' ? 'ok' : 'accent'}`}>
                {plugin.connectivity === 'offline' ? <WifiOff size={12} /> : <Wifi size={12} />}
                {connectivityLabel}
              </span>
              {plugin.lifecycle === 'experimental' && (
                <span className="hub-badge warn">Experimental</span>
              )}
              <button
                type="button"
                className={`hub-btn sm ${panel === 'settings' ? 'primary' : ''}`}
                onClick={() => setPanel(panel === 'settings' ? 'none' : 'settings')}
              >
                <Settings2 size={14} /> Config
              </button>
              <button
                type="button"
                className={`hub-btn sm ${panel === 'resources' ? 'primary' : ''}`}
                onClick={() => setPanel(panel === 'resources' ? 'none' : 'resources')}
              >
                <HardDrive size={14} /> Recursos ({resources.filter((r) => r.installed).length}/{resources.length})
              </button>
              <button
                type="button"
                className={`hub-btn sm ${panel === 'manifest' ? 'primary' : ''}`}
                onClick={() => setPanel(panel === 'manifest' ? 'none' : 'manifest')}
              >
                <Info size={14} /> Manifesto
              </button>
            </div>
          </section>

          {toast && (
            <div
              className={toast.tone === 'error' ? 'hub-alert' : 'hub-card'}
              style={{
                padding: '10px 14px',
                borderColor: toast.tone === 'ok' ? 'rgba(16, 185, 129, 0.45)' : undefined
              }}
              role="status"
            >
              {toast.text}
            </div>
          )}

          {panel === 'settings' && (
            <section className="hub-card">
              {configError && <p role="alert" className="hub-alert">{configError}</p>}
              <div className="hub-card-head">
                <h3>
                  <Settings2 size={16} /> Configurações de {plugin.name}
                </h3>
                {saving && <span className="hub-badge accent">Salvando…</span>}
              </div>
              {plugin.settingsSchema.length === 0 ? (
                <p className="plugin-desc">Este plugin não possui opções adicionais configuráveis.</p>
              ) : (
                <div className="hub-form-grid">
                  {plugin.settingsSchema.map((field) => {
                    const val = config[field.key] ?? field.defaultValue
                    if (field.type === 'boolean') {
                      return (
                        <label
                          key={field.key}
                          style={{ display: 'flex', alignItems: 'center', gap: 10, fontSize: '0.88rem' }}
                        >
                          <input
                            type="checkbox"
                            checked={Boolean(val)}
                            onChange={(e) => void handleFieldChange(field.key, e.target.checked)}
                          />
                          <span>{field.label}</span>
                        </label>
                      )
                    }
                    if (field.type === 'select' && field.options) {
                      return (
                        <label key={field.key} className="hub-field">
                          <span>{field.label}</span>
                          <select
                            value={String(val)}
                            onChange={(e) => void handleFieldChange(field.key, e.target.value)}
                          >
                            {field.options.map((opt) => (
                              <option key={opt.value} value={opt.value}>
                                {opt.label}
                              </option>
                            ))}
                          </select>
                        </label>
                      )
                    }
                    return (
                      <label key={field.key} className="hub-field">
                        <span>{field.label}</span>
                        <input
                          type={field.type === 'number' ? 'number' : 'text'}
                          value={String(val)}
                          onChange={(e) =>
                            void handleFieldChange(
                              field.key,
                              field.type === 'number' ? Number(e.target.value) : e.target.value
                            )
                          }
                        />
                      </label>
                    )
                  })}
                </div>
              )}
            </section>
          )}

          {panel === 'resources' && (
            <section className="hub-card">
              <div className="hub-card-head">
                <h3>
                  <HardDrive size={16} /> Recursos locais e bases de dados ({plugin.name})
                </h3>
                <label className="hub-btn sm" style={{ cursor: 'pointer' }}>
                  Importar arquivo local
                  <input
                    type="file"
                    hidden
                    onChange={(e) => void handleManualImport(e.target.files?.[0])}
                  />
                </label>
              </div>
              {resErr && <div className="hub-alert" style={{ marginBottom: 10 }}>{resErr}</div>}
              {resources.length === 0 ? (
                <p className="plugin-desc">
                  Este plugin não exige pacotes externos grandes. Você ainda pode importar arquivos auxiliares manualmente acima.
                </p>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                  {resources.map((res) => (
                    <div
                      key={res.id}
                      style={{
                        border: '1px solid var(--border)',
                        borderRadius: 10,
                        padding: 12,
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        flexWrap: 'wrap',
                        gap: 10
                      }}
                    >
                      <div style={{ minWidth: 220, flex: 1 }}>
                        <div style={{ fontWeight: 650, fontSize: '0.9rem' }}>
                          {res.name}{' '}
                          <span className="hub-badge">{res.format}</span>{' '}
                          <span className="hub-badge">{res.license}</span>
                        </div>
                        <div className="plugin-desc" style={{ fontSize: '0.82rem' }}>
                          {res.description} · ~{formatBytesShort(res.installed ? res.installedSizeBytes : res.estimatedSizeBytes)}
                        </div>
                        {res.transfer && res.transfer.status === 'downloading' && (
                          <div className="fin-track" style={{ marginTop: 6 }}>
                            <div className="fin-fill" style={{ width: `${res.transfer.percent}%`, background: 'var(--accent)' }} />
                          </div>
                        )}
                      </div>
                      <div className="hub-actions">
                        {res.installed ? (
                          <>
                            <span className="hub-badge ok">Instalado</span>
                            <button
                              type="button"
                              className="hub-btn sm danger-ghost"
                              disabled={resBusy === res.id}
                              onClick={() => void handleResourceAction(res.id, 'delete')}
                            >
                              Excluir
                            </button>
                          </>
                        ) : res.transfer?.status === 'downloading' ? (
                          <>
                            <button
                              type="button"
                              className="hub-btn sm"
                              onClick={() => void handleResourceAction(res.id, 'pause')}
                            >
                              Pausar
                            </button>
                            <button
                              type="button"
                              className="hub-btn sm danger-ghost"
                              onClick={() => void handleResourceAction(res.id, 'cancel')}
                            >
                              Cancelar
                            </button>
                          </>
                        ) : (
                          <>
                            {res.downloadUrl && (
                              <button
                                type="button"
                                className="hub-btn primary sm"
                                disabled={resBusy === res.id}
                                onClick={() => void handleResourceAction(res.id, 'download')}
                              >
                                {res.transfer?.status === 'paused' ? 'Retomar' : 'Baixar'}
                              </button>
                            )}
                            <label className="hub-btn sm" style={{ cursor: 'pointer' }}>
                              Importar
                              <input
                                type="file"
                                hidden
                                onChange={(e) => void handleManualImport(e.target.files?.[0], res.id)}
                              />
                            </label>
                          </>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>
          )}

          {panel === 'manifest' && (
            <section className="hub-card">
              <div className="hub-card-head">
                <h3>
                  <ShieldCheck size={16} /> Manifesto, Licenças e Compatibilidade
                </h3>
                <span className="hub-badge">{plugin.distribution.packageName}</span>
              </div>
              <div className="hub-form-grid" style={{ marginBottom: 14 }}>
                <div>
                  <strong style={{ fontSize: '0.84rem' }}>Compatibilidade Multiplataforma</strong>
                  <div className="hub-actions" style={{ marginTop: 6 }}>
                    <span className="hub-badge">Windows: {plugin.platforms.windows}</span>
                    <span className="hub-badge">Linux: {plugin.platforms.linux}</span>
                    <span className="hub-badge">Web: {plugin.platforms.web}</span>
                    <span className="hub-badge">Android: {plugin.platforms.android}</span>
                  </div>
                  {plugin.platforms.notes && (
                    <p className="plugin-desc" style={{ marginTop: 6, fontSize: '0.82rem' }}>
                      {plugin.platforms.notes}
                    </p>
                  )}
                </div>
                <div>
                  <strong style={{ fontSize: '0.84rem' }}>Licença e Redistribuição</strong>
                  <p className="plugin-desc" style={{ marginTop: 4, fontSize: '0.84rem' }}>
                    <code>{plugin.license.spdx}</code> — {plugin.license.name}. {plugin.license.redistributionNotes}
                  </p>
                  <div className="hub-actions" style={{ marginTop: 6 }}>
                    {plugin.permissions.map((perm) => (
                      <span key={perm} className="hub-badge">
                        {perm}
                      </span>
                    ))}
                  </div>
                </div>
              </div>
              <div className="hub-form-grid">
                <div>
                  <strong style={{ fontSize: '0.84rem' }}>Funcionalidades disponíveis</strong>
                  <ul className="plugin-caps" style={{ marginTop: 6 }}>
                    {plugin.statusNotes.implemented.map((item) => (
                      <li key={item}>
                        <CheckCircle2 size={14} /> <span>{item}</span>
                      </li>
                    ))}
                  </ul>
                </div>
                <div>
                  <strong style={{ fontSize: '0.84rem' }}>Dependências e Próximos Passos</strong>
                  <div className="hub-actions" style={{ marginTop: 6, marginBottom: 8 }}>
                    {plugin.dependencies.map((d) => (
                      <span key={d.name} className="hub-badge">
                        <Cpu size={11} /> {d.name} ({d.status})
                      </span>
                    ))}
                  </div>
                  {plugin.statusNotes.pending.length > 0 && (
                    <ul style={{ margin: 0, paddingLeft: 18, fontSize: '0.82rem', color: 'var(--muted)' }}>
                      {plugin.statusNotes.pending.map((p) => (
                        <li key={p}>{p}</li>
                      ))}
                    </ul>
                  )}
                  {plugin.statusNotes.blockers && plugin.statusNotes.blockers.length > 0 && (
                    <div className="hub-badge warn" style={{ marginTop: 8 }}>
                      <CloudOff size={12} /> {plugin.statusNotes.blockers.join(' · ')}
                    </div>
                  )}
                </div>
              </div>
            </section>
          )}

          <PluginErrorBoundary pluginName={plugin.name}>{children}</PluginErrorBoundary>
        </div>
      </main>
    </div>
  )
}
