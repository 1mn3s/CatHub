import { ResponsiveActions } from '../../components/ActionMenu'
import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  ArrowRight,
  Blocks,
  CheckCircle2,
  Cpu,
  Download,
  Eye,
  FolderOpen,
  HardDrive,
  Moon,
  Pause,
  Puzzle,
  RefreshCw,
  Search,
  Settings2,
  Sparkles,
  Sun,
  Trash2,
  Upload,
  Wifi,
  WifiOff,
  X
} from 'lucide-react'
import { HeaderNav } from '../../components/AppSidebar'
import { SidebarTools } from '../../components/SidebarTools'
import { Logo } from '../../components/Logo'
import { usePlugins } from './PluginsContext'
import type { PluginRecord } from './PluginsContext'
import { CATEGORY_META } from '../../plugins/sdk/types'
import type { PluginCategory, ResourceStorageInfo, ResourceView } from '../../plugins/sdk/types'
import { PluginIconGlyph } from '../../plugins/sdk/icons'
import {
  cancelDownloadResourceApi,
  deleteResourceApi,
  fetchResourcesApi,
  formatBytesShort,
  importManualResourceApi,
  pauseDownloadResourceApi,
  startDownloadResourceApi,
  updateResourceSettingsApi
} from '../../plugins/sdk/host'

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
  onOpenPlugin?: (pluginId: string) => void
}

type HubTab = 'all' | 'active' | 'experimental' | 'available' | 'resources'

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
  const { plugins, togglePlugin, updatePluginConfig, openPlugin } = usePlugins()
  const [tab, setTab] = useState<HubTab>('all')
  const [category, setCategory] = useState<'all' | PluginCategory>('all')
  const [search, setSearch] = useState('')
  const [offlineOnly, setOfflineOnly] = useState(false)
  const [busyId, setBusyId] = useState<string | null>(null)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [configPluginId, setConfigPluginId] = useState<string | null>(null)

  // Resource Manager state
  const [resources, setResources] = useState<ResourceView[]>([])
  const [storage, setStorage] = useState<ResourceStorageInfo | null>(null)
  const [resourceSearch, setResourceSearch] = useState('')
  const [customDirInput, setCustomDirInput] = useState('')
  const [resBusyId, setResBusyId] = useState<string | null>(null)

  const refreshResources = useCallback(async () => {
    try {
      const data = await fetchResourcesApi()
      setResources(data.resources)
      setStorage(data.storage)
      setCustomDirInput(data.storage.storageDir)
    } catch {
      // Ignore when offline
    }
  }, [])

  useEffect(() => {
    void refreshResources()
  }, [refreshResources])

  useEffect(() => {
    const downloading = resources.some((r) => r.transfer?.status === 'downloading')
    if (!downloading) return
    const timer = window.setInterval(() => void refreshResources(), 900)
    return () => window.clearInterval(timer)
  }, [resources, refreshResources])

  const activeCount = plugins.filter((p) => p.enabled).length
  const experimentalCount = plugins.filter((p) => p.lifecycle === 'experimental').length
  const offlineCapableCount = plugins.filter((p) => p.connectivity !== 'online').length

  const resourcesByPlugin = useMemo(() => {
    const map = new Map<string, ResourceView[]>()
    for (const r of resources) {
      const list = map.get(r.pluginId) ?? []
      list.push(r)
      map.set(r.pluginId, list)
    }
    return map
  }, [resources])

  const filteredPlugins = useMemo(() => {
    const q = search.trim().toLowerCase()
    return plugins.filter((p) => {
      if (tab === 'active' && !p.enabled) return false
      if (tab === 'experimental' && p.lifecycle !== 'experimental') return false
      if (tab === 'available' && p.enabled) return false
      if (category !== 'all' && p.category !== category) return false
      if (offlineOnly && p.connectivity === 'online') return false
      if (q) {
        const hay = `${p.name} ${p.id} ${p.tagline} ${p.description} ${p.dependencies.map((d) => d.name).join(' ')}`.toLowerCase()
        if (!hay.includes(q)) return false
      }
      return true
    })
  }, [plugins, tab, category, offlineOnly, search])

  const filteredResources = useMemo(() => {
    const q = resourceSearch.trim().toLowerCase()
    return resources.filter((r) => {
      if (!q) return true
      return `${r.name} ${r.pluginId} ${r.description} ${r.license} ${r.format}`.toLowerCase().includes(q)
    })
  }, [resources, resourceSearch])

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

  const handleLaunchPlugin = async (plugin: PluginRecord) => {
    if (!plugin.enabled) {
      try {
        await togglePlugin(plugin.id, true)
      } catch {
        // Still allow opening
      }
    }
    if (plugin.id === 'studies') (onStudies ?? onDashboard)()
    else if (plugin.id === 'calendar') onCalendar()
    else if (plugin.id === 'finance') onFinance()
    else if (plugin.id === 'drive-vault') onDriveVault()
    else if (onOpenPlugin) onOpenPlugin(plugin.id)
    else openPlugin(plugin.id)
  }

  const handleResourceAction = async (id: string, action: 'download' | 'pause' | 'cancel' | 'delete') => {
    setResBusyId(id)
    setError('')
    setNotice('')
    try {
      if (action === 'download') await startDownloadResourceApi(id)
      else if (action === 'pause') await pauseDownloadResourceApi(id)
      else if (action === 'cancel') await cancelDownloadResourceApi(id)
      else if (action === 'delete') await deleteResourceApi(id)
      await refreshResources()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Falha na operação do recurso.')
    } finally {
      setResBusyId(null)
    }
  }

  const handleManualImport = async (pluginId: string, file: File | undefined, resourceId?: string) => {
    if (!file) return
    setResBusyId(resourceId || 'manual')
    setError('')
    setNotice('')
    try {
      const res = await importManualResourceApi({ pluginId, resourceId, file })
      setNotice(`Arquivo "${res.resource.fileName}" importado e verificado (SHA-256: ${res.resource.sha256.slice(0, 12)}…).`)
      await refreshResources()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao importar arquivo.')
    } finally {
      setResBusyId(null)
    }
  }

  const handleSaveStorageDir = async (resetDefault = false) => {
    setError('')
    setNotice('')
    try {
      const res = await updateResourceSettingsApi({
        storageDir: resetDefault ? null : customDirInput.trim()
      })
      setCustomDirInput(res.settings.storageDir)
      setNotice(`Diretório de recursos atualizado para: ${res.settings.storageDir}`)
      await refreshResources()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Diretório inválido.')
    }
  }

  const configPlugin = configPluginId ? plugins.find((p) => p.id === configPluginId) ?? null : null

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
                <Blocks size={14} /> Arquitetura Modular · Ecossistema CatHub
              </span>
              <h1>Central de Plugins do Hub</h1>
              <p>
                Explore os módulos nativos e o ecossistema embrionário de 39 plugins open source. Todos são
                carregados sob demanda (lazy loading) e preparados para distribuição independente futura.
              </p>
            </div>
            <div className="hub-actions">
              <span className="hub-badge accent">
                <Puzzle size={13} /> {activeCount} de {plugins.length} ativos
              </span>
              <span className="hub-badge ok">
                <WifiOff size={13} /> {offlineCapableCount} offline/híbridos
              </span>
              <span className="hub-badge">
                <HardDrive size={13} /> {formatBytesShort(storage?.usedBytes ?? 0)} em recursos
              </span>
            </div>
          </section>

          <section className="hub-kpi-grid" aria-label="Resumo do ecossistema">
            <div className="hub-kpi">
              <div className="hub-kpi-label">Total de Plugins</div>
              <div className="hub-kpi-value">{plugins.length}</div>
              <div className="hub-kpi-sub">4 núcleo + {experimentalCount} experimentais</div>
            </div>
            <div className="hub-kpi">
              <div className="hub-kpi-label">Ativos agora</div>
              <div className="hub-kpi-value">{activeCount}</div>
              <div className="hub-kpi-sub">Carregados sob demanda</div>
            </div>
            <div className="hub-kpi">
              <div className="hub-kpi-label">Recursos Instalados</div>
              <div className="hub-kpi-value">{storage?.installedCount ?? 0}</div>
              <div className="hub-kpi-sub">De {resources.length} no catálogo local</div>
            </div>
            <div className="hub-kpi">
              <div className="hub-kpi-label">Espaço em Disco</div>
              <div className="hub-kpi-value">{formatBytesShort(storage?.usedBytes ?? 0)}</div>
              <div className="hub-kpi-sub">Separado do código dos plugins</div>
            </div>
          </section>

          <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 12, alignItems: 'center' }}>
            <div className="hub-tabs" role="tablist" aria-label="Visões da Central">
              <button type="button" role="tab" aria-selected={tab === 'all'} className={`hub-tab ${tab === 'all' ? 'active' : ''}`} onClick={() => setTab('all')}>
                Todos ({plugins.length})
              </button>
              <button type="button" role="tab" aria-selected={tab === 'active'} className={`hub-tab ${tab === 'active' ? 'active' : ''}`} onClick={() => setTab('active')}>
                Ativos ({activeCount})
              </button>
              <button type="button" role="tab" aria-selected={tab === 'experimental'} className={`hub-tab ${tab === 'experimental' ? 'active' : ''}`} onClick={() => setTab('experimental')}>
                Experimentais ({experimentalCount})
              </button>
              <button type="button" role="tab" aria-selected={tab === 'available'} className={`hub-tab ${tab === 'available' ? 'active' : ''}`} onClick={() => setTab('available')}>
                Disponíveis ({plugins.length - activeCount})
              </button>
              <button type="button" role="tab" aria-selected={tab === 'resources'} className={`hub-tab ${tab === 'resources' ? 'active' : ''}`} onClick={() => setTab('resources')}>
                <HardDrive size={14} /> Recursos ({storage?.installedCount ?? 0})
              </button>
            </div>
          </div>

          {error && (
            <div className="hub-alert" role="alert">
              {error}
            </div>
          )}
          {notice && (
            <div className="hub-card" style={{ padding: '10px 14px', borderColor: 'rgba(16,185,129,0.45)' }} role="status">
              {notice}
            </div>
          )}

          {tab !== 'resources' ? (
            <>
              <section className="hub-card" style={{ padding: 14 }}>
                <div className="fin-filters">
                  <div style={{ position: 'relative', flex: '1 1 260px' }}>
                    <Search size={15} style={{ position: 'absolute', left: 11, top: 11, color: 'var(--muted)' }} />
                    <input
                      type="search"
                      className="fin-input"
                      style={{ width: '100%', paddingLeft: 34 }}
                      placeholder="Pesquisar plugin, biblioteca, tecnologia (ex.: Kiwix, Math.js, ECharts, SQL)…"
                      value={search}
                      onChange={(e) => setSearch(e.target.value)}
                    />
                  </div>
                  <select
                    className="fin-select"
                    aria-label="Filtrar por categoria"
                    value={category}
                    onChange={(e) => setCategory(e.target.value as 'all' | PluginCategory)}
                  >
                    <option value="all">Todas as categorias ({plugins.length})</option>
                    {(Object.keys(CATEGORY_META) as PluginCategory[]).map((cat) => {
                      const count = plugins.filter((p) => p.category === cat).length
                      if (count === 0) return null
                      return (
                        <option key={cat} value={cat}>
                          {CATEGORY_META[cat].label} ({count})
                        </option>
                      )
                    })}
                  </select>
                  <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: '0.84rem', cursor: 'pointer' }}>
                    <input
                      type="checkbox"
                      checked={offlineOnly}
                      onChange={(e) => setOfflineOnly(e.target.checked)}
                    />
                    <span>Somente Offline / Híbridos</span>
                  </label>
                </div>
              </section>

              {configPlugin && (
                <section className="hub-card" aria-label={`Configurações de ${configPlugin.name}`}>
                  <div className="hub-card-head">
                    <h3>
                      <Settings2 size={16} /> Configurações — {configPlugin.name}
                    </h3>
                    <button type="button" className="hub-btn sm" onClick={() => setConfigPluginId(null)}>
                      <X size={14} /> Fechar
                    </button>
                  </div>
                  {configPlugin.settingsSchema.length === 0 ? (
                    <p className="plugin-desc">Este plugin utiliza apenas o estado ativo/inativo sem opções extras.</p>
                  ) : (
                    <div className="hub-form-grid">
                      {configPlugin.settingsSchema.map((field) => {
                        const val = configPlugin.config[field.key] ?? field.defaultValue
                        if (field.type === 'boolean') {
                          return (
                            <label key={field.key} style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: '0.88rem' }}>
                              <input
                                type="checkbox"
                                checked={Boolean(val)}
                                onChange={(e) => void updatePluginConfig(configPlugin.id, { [field.key]: e.target.checked })}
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
                                onChange={(e) => void updatePluginConfig(configPlugin.id, { [field.key]: e.target.value })}
                              >
                                {field.options.map((opt) => (
                                  <option key={opt.value} value={opt.value}>{opt.label}</option>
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
                                void updatePluginConfig(configPlugin.id, {
                                  [field.key]: field.type === 'number' ? Number(e.target.value) : e.target.value
                                })
                              }
                            />
                          </label>
                        )
                      })}
                    </div>
                  )}
                </section>
              )}

              <section className="plugins-grid" aria-label="Plugins instalados">
                {filteredPlugins.map((plugin) => {
                  const pluginResources = resourcesByPlugin.get(plugin.id) ?? []
                  const installedResCount = pluginResources.filter((r) => r.installed).length
                  const pluginDiskBytes = storage?.byPlugin[plugin.id] ?? 0
                  return (
                    <article
                      key={plugin.id}
                      className={`hub-card plugin-card ${plugin.enabled ? 'enabled' : ''}`}
                    >
                      <div className="plugin-card-top">
                        <div className="plugin-title-group">
                          <div className="plugin-icon-box">
                            <PluginIconGlyph icon={plugin.icon} size={23} />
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
                        <span className="hub-badge">{CATEGORY_META[plugin.category]?.label ?? plugin.category}</span>
                        <span className="hub-badge">v{plugin.version}</span>
                        {plugin.lifecycle === 'experimental' && (
                          <span className="hub-badge warn">Experimental</span>
                        )}
                        <span className={`hub-badge ${plugin.connectivity === 'offline' ? 'ok' : 'accent'}`}>
                          {plugin.connectivity === 'offline' ? <WifiOff size={11} /> : <Wifi size={11} />}
                          {plugin.connectivity === 'offline'
                            ? 'Offline'
                            : plugin.connectivity === 'hybrid'
                              ? 'Híbrido'
                              : 'Online'}
                        </span>
                        {plugin.readOnly && (
                          <span className="hub-badge accent">
                            <Eye size={12} /> Somente leitura
                          </span>
                        )}
                      </div>

                      <p className="plugin-desc">{plugin.description}</p>

                      {plugin.capabilities.length > 0 && (
                        <ul className="plugin-caps">
                          {plugin.capabilities.slice(0, 3).map((cap) => (
                            <li key={cap}>
                              <CheckCircle2 size={14} />
                              <span>{cap}</span>
                            </li>
                          ))}
                        </ul>
                      )}

                      <div className="hub-actions" style={{ fontSize: '0.76rem' }}>
                        <span className="hub-badge" title="Compatibilidade Windows / Linux / Web / Android">
                          Win:{plugin.platforms.windows[0].toUpperCase()} · Lin:{plugin.platforms.linux[0].toUpperCase()} · Web:{plugin.platforms.web[0].toUpperCase()} · And:{plugin.platforms.android[0].toUpperCase()}
                        </span>
                        <span className="hub-badge" title="Licença">
                          {plugin.license.spdx}
                        </span>
                        {plugin.dependencies.length > 0 && (
                          <span className="hub-badge">
                            <Cpu size={11} /> {plugin.dependencies.length} dep.
                          </span>
                        )}
                        {pluginResources.length > 0 && (
                          <span className="hub-badge">
                            <HardDrive size={11} /> {installedResCount}/{pluginResources.length} rec.
                            {pluginDiskBytes > 0 ? ` (${formatBytesShort(pluginDiskBytes)})` : ''}
                          </span>
                        )}
                      </div>

                      <div className="plugin-card-footer">
                        <div className="hub-actions">
                          <button
                            type="button"
                            className="hub-btn sm"
                            disabled={busyId === plugin.id}
                            onClick={() => void handleToggle(plugin)}
                          >
                            {plugin.enabled ? 'Desativar' : 'Ativar'}
                          </button>
                          {plugin.settingsSchema.length > 0 && (
                            <button
                              type="button"
                              className="hub-btn sm"
                              aria-label={`Configurar ${plugin.name}`}
                              onClick={() => setConfigPluginId(configPluginId === plugin.id ? null : plugin.id)}
                            >
                              <Settings2 size={13} />
                            </button>
                          )}
                        </div>
                        <button
                          type="button"
                          className="hub-btn primary sm"
                          onClick={() => void handleLaunchPlugin(plugin)}
                        >
                          Abrir {plugin.shortName} <ArrowRight size={14} />
                        </button>
                      </div>
                    </article>
                  )
                })}
              </section>
            </>
          ) : (
            <section style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
              <div className="hub-card">
                <div className="hub-card-head">
                  <h3>
                    <FolderOpen size={17} /> Diretório e Armazenamento de Recursos
                  </h3>
                  <button type="button" className="hub-btn sm" onClick={() => void refreshResources()}>
                    <RefreshCw size={14} /> Atualizar
                  </button>
                </div>
                <p className="plugin-desc" style={{ marginBottom: 12 }}>
                  Bases de dados, enciclopédias ZIM, dicionários, mapas e modelos de IA ficam separados do código dos plugins e nunca são baixados automaticamente.
                </p>
                <div className="fin-filters">
                  <input
                    type="text"
                    className="fin-input"
                    style={{ flex: '1 1 320px' }}
                    value={customDirInput}
                    onChange={(e) => setCustomDirInput(e.target.value)}
                    placeholder="Caminho local para armazenar recursos…"
                  />
                  <button type="button" className="hub-btn primary sm" onClick={() => void handleSaveStorageDir(false)}>
                    Salvar diretório
                  </button>
                  <button type="button" className="hub-btn sm" onClick={() => void handleSaveStorageDir(true)}>
                    Restaurar padrão
                  </button>
                </div>
              </div>

              <div className="hub-card">
                <div className="hub-card-head">
                  <h3>
                    <HardDrive size={17} /> Catálogo Centralizado de Recursos ({filteredResources.length})
                  </h3>
                  <input
                    type="search"
                    className="fin-input"
                    placeholder="Filtrar recurso ou plugin…"
                    value={resourceSearch}
                    onChange={(e) => setResourceSearch(e.target.value)}
                  />
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                  {filteredResources.map((res) => (
                    <div
                      key={res.id}
                      style={{
                        border: '1px solid var(--border)',
                        borderRadius: 12,
                        padding: 14,
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        flexWrap: 'wrap',
                        gap: 12
                      }}
                    >
                      <div style={{ flex: '1 1 320px', minWidth: 0 }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                          <strong>{res.name}</strong>
                          <span className="hub-badge accent">{res.pluginId}</span>
                          <span className="hub-badge">v{res.version}</span>
                          <span className="hub-badge">{res.format}</span>
                          <span className="hub-badge">{res.license}</span>
                          {res.verified && <span className="hub-badge ok">SHA-256 OK</span>}
                          {res.updateAvailable && <span className="hub-badge warn">Atualização disponível</span>}
                        </div>
                        <p className="plugin-desc" style={{ marginTop: 4, fontSize: '0.84rem' }}>
                          {res.description} · Tamanho:{' '}
                          {formatBytesShort(res.installed ? res.installedSizeBytes : res.estimatedSizeBytes)}
                          {res.notes ? ` · ${res.notes}` : ''}
                        </p>
                        {res.transfer && (res.transfer.status === 'downloading' || res.transfer.status === 'paused') && (
                          <div style={{ marginTop: 8 }}>
                            <div className="fin-progress-meta">
                              <span>
                                {res.transfer.status === 'paused' ? 'Pausado' : 'Baixando'} · {res.transfer.percent}%
                              </span>
                              <span>
                                {formatBytesShort(res.transfer.downloadedBytes)} / {formatBytesShort(res.transfer.totalBytes)}
                              </span>
                            </div>
                            <div className="fin-track">
                              <div className="fin-fill" style={{ width: `${res.transfer.percent}%`, background: 'var(--accent)' }} />
                            </div>
                          </div>
                        )}
                        {res.transfer?.error && (
                          <div className="hub-alert" style={{ marginTop: 8 }}>
                            {res.transfer.error}
                          </div>
                        )}
                      </div>

                      <div className="hub-actions">
                        {res.installed ? (
                          <>
                            <span className="hub-badge ok">Instalado offline</span>
                            <button
                              type="button"
                              className="hub-btn sm danger-ghost"
                              disabled={resBusyId === res.id}
                              onClick={() => void handleResourceAction(res.id, 'delete')}
                            >
                              <Trash2 size={14} /> Excluir
                            </button>
                          </>
                        ) : res.transfer?.status === 'downloading' ? (
                          <>
                            <button type="button" className="hub-btn sm" onClick={() => void handleResourceAction(res.id, 'pause')}>
                              <Pause size={14} /> Pausar
                            </button>
                            <button type="button" className="hub-btn sm danger-ghost" onClick={() => void handleResourceAction(res.id, 'cancel')}>
                              <X size={14} /> Cancelar
                            </button>
                          </>
                        ) : (
                          <>
                            {res.downloadUrl && (
                              <button
                                type="button"
                                className="hub-btn primary sm"
                                disabled={resBusyId === res.id}
                                onClick={() => void handleResourceAction(res.id, 'download')}
                              >
                                <Download size={14} /> {res.transfer?.status === 'paused' ? 'Retomar' : 'Baixar'}
                              </button>
                            )}
                            <label className="hub-btn sm" style={{ cursor: 'pointer' }}>
                              <Upload size={14} /> Importar manual
                              <input
                                type="file"
                                hidden
                                onChange={(e) => void handleManualImport(res.pluginId, e.target.files?.[0], res.id)}
                              />
                            </label>
                            {res.homepageUrl && (
                              <a
                                href={res.homepageUrl}
                                target="_blank"
                                rel="noreferrer"
                                className="hub-btn sm"
                                style={{ textDecoration: 'none' }}
                              >
                                Fonte
                              </a>
                            )}
                          </>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </section>
          )}

          <section className="hub-card">
            <div className="hub-card-head">
              <h3>
                <Sparkles size={17} /> CatHub como plataforma extensível e pronta para distribuição
              </h3>
              <span className="hub-badge">CatHub Core v1.3.0 · Manifesto v1</span>
            </div>
            <p className="plugin-desc">
              Cada plugin possui manifesto validado, rota independente (<code>#/plugins/&lt;id&gt;</code>),
              configurações isoladas no SQLite, permissões declaradas, carregamento sob demanda e separação
              completa dos recursos baixáveis — pronto para futura extração em pacotes individuais no site oficial do CatHub.
            </p>
          </section>
        </div>
      </main>
    </div>
  )
}
