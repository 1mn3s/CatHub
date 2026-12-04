import { Component, useState } from 'react'
import type { ReactNode } from 'react'
import {
  AlertTriangle,
  Blocks,
  CheckCircle2,
  CloudOff,
  Cpu,
  Download,
  HardDrive,
  Info,
  Maximize2,
  Minimize2,
  Moon,
  Pause,
  Settings2,
  ShieldCheck,
  Sun,
  Trash2,
  Upload,
  Wifi,
  WifiOff,
  X
} from 'lucide-react'
import { Dialog } from '../../components/Dialog'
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
  const [focusMode, setFocusMode] = useState(false)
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
          <button type="button" className="hub-btn sm" onClick={onBackToHub} title="Gerenciar e baixar plugins nas Configurações">
            <Blocks size={14} /> Plugins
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
        <div className={`hub-container ${focusMode ? 'is-plugin-focus' : ''}`}>
          {!focusMode ? (
            <section className="hub-hero plugin-frame-hero">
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
                <button
                  type="button"
                  className="hub-btn sm"
                  title="Expandir em modo foco"
                  aria-label="Expandir em modo foco"
                  onClick={() => setFocusMode(true)}
                >
                  <Maximize2 size={14} /> Foco
                </button>
              </div>
            </section>
          ) : (
            <div className="pm-focus-strip">
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <PluginIconGlyph icon={plugin.icon} size={17} />
                <strong>{plugin.name}</strong>
              </div>
              <div className="hub-actions">
                <button
                  type="button"
                  className="hub-btn sm"
                  onClick={() => setPanel('settings')}
                >
                  <Settings2 size={13} /> Config
                </button>
                <button
                  type="button"
                  className="hub-btn sm"
                  onClick={() => setPanel('resources')}
                >
                  <HardDrive size={13} /> Recursos
                </button>
                <button
                  type="button"
                  className="hub-btn primary sm"
                  onClick={() => setFocusMode(false)}
                >
                  <Minimize2 size={13} /> Sair do foco
                </button>
              </div>
            </div>
          )}

          {toast && (
            <div
              className={`pm-toast is-${toast.tone}`}
              role="status"
            >
              {toast.tone === 'error' ? (
                <AlertTriangle size={15} />
              ) : toast.tone === 'ok' ? (
                <CheckCircle2 size={15} />
              ) : (
                <Info size={15} />
              )}
              <span>{toast.text}</span>
            </div>
          )}

          <PluginErrorBoundary pluginName={plugin.name}>{children}</PluginErrorBoundary>
        </div>
      </main>

      {panel !== 'none' && (
        <Dialog
          className="pm-dialog pm-dialog-lg"
          labelledBy="plugin-frame-modal-title"
          onClose={() => setPanel('none')}
        >
          <header className="pm-dialog-header">
            <div className="pm-dialog-title-wrap">
              <div className="pm-dialog-icon">
                <PluginIconGlyph icon={plugin.icon} size={22} />
              </div>
              <div className="pm-dialog-title-text">
                <h2 id="plugin-frame-modal-title">
                  {plugin.name}
                  <span className="pm-version">v{plugin.version}</span>
                </h2>
                <p>{plugin.tagline}</p>
              </div>
            </div>
            <button
              type="button"
              className="pm-dialog-close"
              aria-label="Fechar"
              onClick={() => setPanel('none')}
            >
              <X size={17} />
            </button>
          </header>

          <div className="pm-dialog-tabs" role="tablist" aria-label="Opções do plugin">
            <button
              type="button"
              role="tab"
              aria-selected={panel === 'settings'}
              className={`pm-dialog-tab ${panel === 'settings' ? 'active' : ''}`}
              onClick={() => setPanel('settings')}
            >
              <Settings2 size={14} /> Configurações
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={panel === 'resources'}
              className={`pm-dialog-tab ${panel === 'resources' ? 'active' : ''}`}
              onClick={() => setPanel('resources')}
            >
              <HardDrive size={14} /> Recursos ({resources.filter((r) => r.installed).length}/{resources.length})
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={panel === 'manifest'}
              className={`pm-dialog-tab ${panel === 'manifest' ? 'active' : ''}`}
              onClick={() => setPanel('manifest')}
            >
              <Info size={14} /> Manifesto
            </button>
          </div>

          <div className="pm-dialog-body">
            {panel === 'settings' && (
              <>
                {configError && (
                  <p role="alert" className="hub-alert" style={{ margin: 0 }}>
                    {configError}
                  </p>
                )}
                {plugin.settingsSchema.length === 0 ? (
                  <div className="hub-empty" style={{ padding: '24px 16px' }}>
                    <Settings2 size={24} />
                    <p style={{ margin: 0 }}>Este plugin não possui opções adicionais configuráveis.</p>
                  </div>
                ) : (
                  <div className="pm-field-stack">
                    {plugin.settingsSchema.map((field) => {
                      const val = config[field.key] ?? field.defaultValue
                      if (field.type === 'boolean') {
                        const checked = Boolean(val)
                        return (
                          <div key={field.key} className="pm-toggle-row">
                            <div className="pm-toggle-row-text">
                              <strong>{field.label}</strong>
                            </div>
                            <button
                              type="button"
                              role="switch"
                              aria-checked={checked}
                              aria-label={field.label}
                              className={`hub-switch ${checked ? 'on' : ''}`}
                              onClick={() => void handleFieldChange(field.key, !checked)}
                            />
                          </div>
                        )
                      }
                      if (field.type === 'select' && field.options) {
                        return (
                          <label key={field.key} className="pm-field-box">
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
                        <label key={field.key} className="pm-field-box">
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
              </>
            )}

            {panel === 'resources' && (
              <>
                <div className="hub-card-head" style={{ marginBottom: 0 }}>
                  <span style={{ fontSize: '0.84rem', color: 'var(--muted)' }}>
                    Bases de dados e arquivos offline usados por este plugin.
                  </span>
                  <label className="hub-btn sm" style={{ cursor: 'pointer' }}>
                    <Upload size={13} /> Importar arquivo
                    <input
                      type="file"
                      hidden
                      onChange={(e) => void handleManualImport(e.target.files?.[0])}
                    />
                  </label>
                </div>
                {resErr && (
                  <div className="hub-alert" role="alert">
                    {resErr}
                  </div>
                )}
                {resources.length === 0 ? (
                  <div className="hub-empty" style={{ padding: '24px 16px' }}>
                    <HardDrive size={24} />
                    <p style={{ margin: 0 }}>
                      Este plugin não exige pacotes externos grandes. Você pode importar arquivos auxiliares acima.
                    </p>
                  </div>
                ) : (
                  <div className="pm-resources-list">
                    {resources.map((res) => (
                      <div key={res.id} className="pm-resource-row">
                        <div className="pm-resource-info">
                          <div className="pm-title-row">
                            <strong>{res.name}</strong>
                            <span className="pm-version">{res.format}</span>
                            <span className="pm-version">{res.license}</span>
                          </div>
                          <p className="pm-desc" style={{ marginTop: 3 }}>
                            {res.description} · ~
                            {formatBytesShort(res.installed ? res.installedSizeBytes : res.estimatedSizeBytes)}
                          </p>
                          {res.transfer && res.transfer.status === 'downloading' && (
                            <div className="fin-track" style={{ marginTop: 6 }}>
                              <div
                                className="fin-fill"
                                style={{ width: `${res.transfer.percent}%`, background: 'var(--accent)' }}
                              />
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
                                <Trash2 size={13} /> Excluir
                              </button>
                            </>
                          ) : res.transfer?.status === 'downloading' ? (
                            <>
                              <button
                                type="button"
                                className="hub-btn sm"
                                onClick={() => void handleResourceAction(res.id, 'pause')}
                              >
                                <Pause size={13} /> Pausar
                              </button>
                              <button
                                type="button"
                                className="hub-btn sm danger-ghost"
                                onClick={() => void handleResourceAction(res.id, 'cancel')}
                              >
                                <X size={13} /> Cancelar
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
                                  <Download size={13} />{' '}
                                  {res.transfer?.status === 'paused' ? 'Retomar' : 'Baixar'}
                                </button>
                              )}
                              <label className="hub-btn sm" style={{ cursor: 'pointer' }}>
                                <Upload size={13} /> Importar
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
              </>
            )}

            {panel === 'manifest' && (
              <>
                <div className="pm-detail-grid">
                  <div className="pm-detail-stat">
                    <small>Pacote</small>
                    <strong>{plugin.distribution.packageName}</strong>
                  </div>
                  <div className="pm-detail-stat">
                    <small>Licença</small>
                    <strong>
                      {plugin.license.spdx} — {plugin.license.name}
                    </strong>
                  </div>
                  <div className="pm-detail-stat">
                    <small>Conectividade</small>
                    <strong>{connectivityLabel}</strong>
                  </div>
                  <div className="pm-detail-stat">
                    <small>Plataformas</small>
                    <strong>
                      Win: {plugin.platforms.windows} · Lin: {plugin.platforms.linux} · Web:{' '}
                      {plugin.platforms.web}
                    </strong>
                  </div>
                </div>

                {plugin.permissions.length > 0 && (
                  <div className="pm-modal-section">
                    <h3 className="pm-modal-section-title">
                      <ShieldCheck size={13} /> Permissões ({plugin.permissions.length})
                    </h3>
                    <div className="hub-actions">
                      {plugin.permissions.map((perm) => (
                        <span key={perm} className="hub-badge">
                          {perm}
                        </span>
                      ))}
                    </div>
                  </div>
                )}

                {plugin.statusNotes.implemented.length > 0 && (
                  <div className="pm-modal-section">
                    <h3 className="pm-modal-section-title">
                      <CheckCircle2 size={13} /> Funcionalidades disponíveis
                    </h3>
                    <ul className="plugin-caps">
                      {plugin.statusNotes.implemented.map((item) => (
                        <li key={item}>
                          <CheckCircle2 size={14} /> <span>{item}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                {(plugin.dependencies.length > 0 || plugin.statusNotes.pending.length > 0) && (
                  <div className="pm-modal-section">
                    <h3 className="pm-modal-section-title">
                      <Cpu size={13} /> Dependências &amp; Roadmap
                    </h3>
                    {plugin.dependencies.length > 0 && (
                      <div className="hub-actions">
                        {plugin.dependencies.map((d) => (
                          <span key={d.name} className="hub-badge">
                            <Cpu size={11} /> {d.name} ({d.status})
                          </span>
                        ))}
                      </div>
                    )}
                    {plugin.statusNotes.pending.length > 0 && (
                      <ul style={{ margin: 0, paddingLeft: 18, fontSize: '0.82rem', color: 'var(--muted)' }}>
                        {plugin.statusNotes.pending.map((p) => (
                          <li key={p}>{p}</li>
                        ))}
                      </ul>
                    )}
                    {plugin.statusNotes.blockers && plugin.statusNotes.blockers.length > 0 && (
                      <div className="hub-badge warn">
                        <CloudOff size={12} /> {plugin.statusNotes.blockers.join(' · ')}
                      </div>
                    )}
                  </div>
                )}
              </>
            )}
          </div>

          <footer className="pm-dialog-footer">
            <span className="pm-dialog-footer-hint">
              {saving ? 'Salvando alterações…' : `${CATEGORY_META[plugin.category]?.label ?? plugin.category} · v${plugin.version}`}
            </span>
            <div className="pm-dialog-footer-actions">
              <button type="button" className="hub-btn primary sm" onClick={() => setPanel('none')}>
                Fechar
              </button>
            </div>
          </footer>
        </Dialog>
      )}
    </div>
  )
}
