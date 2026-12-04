import { ResponsiveActions } from '../../components/ActionMenu'
import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  ArrowRight,
  Blocks,
  Cpu,
  Download,
  Eye,
  FolderOpen,
  HardDrive,
  Layers,
  Moon,
  Pause,
  Puzzle,
  RefreshCw,
  Search,
  Settings2,
  Sparkles,
  Star,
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
  onOpenPlugin?: (pluginId: string, query?: string, tab?: string) => void
}

type HubTab = 'all' | 'featured' | 'specialized' | 'core' | 'active' | 'resources'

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
  const { plugins, modules, togglePlugin, updatePluginConfig, openPlugin } = usePlugins()
  const [tab, setTab] = useState<HubTab>('all')
  const [category, setCategory] = useState<'all' | PluginCategory>('all')
  const [search, setSearch] = useState('')
  const [offlineOnly, setOfflineOnly] = useState(false)
  const [busyId, setBusyId] = useState<string | null>(null)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [configPluginId, setConfigPluginId] = useState<string | null>(null)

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
  const featuredCount = plugins.filter((p) => p.tier === 'featured').length
  const specializedCount = plugins.filter((p) => p.tier === 'specialized').length
  const coreCount = plugins.filter((p) => p.tier === 'core' || p.lifecycle === 'core').length
  const totalToolsCount = modules.length || 39

  // Map resources to both their individual module AND parent Suite
  const resourcesByPlugin = useMemo(() => {
    const map = new Map<string, ResourceView[]>()
    for (const p of plugins) {
      const memberIds = new Set([p.id, ...(p.modules?.map((m) => m.id) ?? [])])
      const matched = resources.filter((r) => memberIds.has(r.pluginId))
      map.set(p.id, matched)
    }
    return map
  }, [plugins, resources])

  const diskBytesForPlugin = useCallback(
    (p: PluginRecord) => {
      if (!storage) return 0
      const ids = [p.id, ...(p.modules?.map((m) => m.id) ?? [])]
      return ids.reduce((acc, id) => acc + (storage.byPlugin[id] ?? 0), 0)
    },
    [storage]
  )

  const filteredPlugins = useMemo(() => {
    const q = search.trim().toLowerCase()
    return plugins.filter((p) => {
      if (tab === 'active' && !p.enabled) return false
      if (tab === 'featured' && p.tier !== 'featured') return false
      if (tab === 'specialized' && p.tier !== 'specialized') return false
      if (tab === 'core' && p.tier !== 'core' && p.lifecycle !== 'core') return false
      if (category !== 'all' && p.category !== category) return false
      if (offlineOnly && p.connectivity === 'online') return false
      if (q) {
        const modsText = (p.modules ?? []).map((m) => `${m.id} ${m.name} ${m.tagline}`).join(' ')
        const hay = `${p.name} ${p.id} ${p.tagline} ${p.description} ${modsText} ${p.dependencies.map((d) => d.name).join(' ')}`.toLowerCase()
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

  const handleLaunchPlugin = async (plugin: PluginRecord, subTab?: string) => {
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
    else if (onOpenPlugin) onOpenPlugin(plugin.id, undefined, subTab)
    else openPlugin(plugin.id, undefined, subTab)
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

  const renderCard = (plugin: PluginRecord) => {
    const pluginResources = resourcesByPlugin.get(plugin.id) ?? []
    const installedResCount = pluginResources.filter((r) => r.installed).length
    const pluginDiskBytes = diskBytesForPlugin(plugin)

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
              <h2 style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                {plugin.name}
                {plugin.tier === 'featured' && (
                  <span className="hub-badge accent" style={{ fontSize: 10.5 }}>
                    <Star size={10} /> Destaque
                  </span>
                )}
              </h2>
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
          {plugin.modules && plugin.modules.length > 0 && (
            <span className="hub-badge accent">
              <Layers size={11} /> {plugin.modules.length} ferramentas
            </span>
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

        {plugin.modules && plugin.modules.length > 0 && (
          <div className="hub-actions" aria-label={`Ferramentas incluídas em ${plugin.name}`}>
            {plugin.modules.map((mod) => (
              <button
                key={mod.id}
                type="button"
                className="hub-btn sm"
                title={`Abrir diretamente ${mod.name}: ${mod.tagline}`}
                onClick={() => void handleLaunchPlugin(plugin, mod.id)}
              >
                <PluginIconGlyph icon={mod.icon} size={13} /> {mod.name}
              </button>
            ))}
          </div>
        )}

        <div className="hub-actions" style={{ fontSize: '0.76rem' }}>
          <span className="hub-badge" title="Compatibilidade Windows / Linux / Web / Android">
            Win:{plugin.platforms.windows[0].toUpperCase()} · Lin:{plugin.platforms.linux[0].toUpperCase()} · Web:{plugin.platforms.web[0].toUpperCase()} · And:{plugin.platforms.android[0].toUpperCase()}
          </span>
          <span className="hub-badge">{plugin.license.spdx}</span>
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
  }

  const featuredList = filteredPlugins.filter((p) => p.tier === 'featured')
  const specializedList = filteredPlugins.filter((p) => p.tier === 'specialized')
  const coreList = filteredPlugins.filter((p) => p.tier === 'core' || p.lifecycle === 'core')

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
                <Blocks size={14} /> Arquitetura Modular · Suítes Curadas do CatHub
              </span>
              <h1>Central de Plugins do Hub</h1>
              <p>
                {totalToolsCount} ferramentas open source consolidadas em <strong>12 suítes temáticas</strong>{' '}
                (Top 7 Destaques + 5 Especializadas) ao lado dos {coreCount} módulos núcleo. Cada aba carrega sob demanda.
              </p>
            </div>
            <div className="hub-actions">
              <span className="hub-badge accent">
                <Star size={13} /> Top {featuredCount} Destaques
              </span>
              <span className="hub-badge">
                <Puzzle size={13} /> {activeCount} de {plugins.length} ativos
              </span>
              <span className="hub-badge">
                <HardDrive size={13} /> {formatBytesShort(storage?.usedBytes ?? 0)} em recursos
              </span>
            </div>
          </section>

          <section className="hub-kpi-grid" aria-label="Resumo do ecossistema">
            <div className="hub-kpi">
              <div className="hub-kpi-label">Suítes + Núcleo</div>
              <div className="hub-kpi-value">{plugins.length}</div>
              <div className="hub-kpi-sub">{featuredCount} destaques · {specializedCount} especializadas · {coreCount} núcleo</div>
            </div>
            <div className="hub-kpi">
              <div className="hub-kpi-label">Ferramentas Integradas</div>
              <div className="hub-kpi-value">{totalToolsCount}</div>
              <div className="hub-kpi-sub">Carregamento lazy por aba</div>
            </div>
            <div className="hub-kpi">
              <div className="hub-kpi-label">Recursos Instalados</div>
              <div className="hub-kpi-value">{storage?.installedCount ?? 0}</div>
              <div className="hub-kpi-sub">De {resources.length} bases/modelos no catálogo</div>
            </div>
            <div className="hub-kpi">
              <div className="hub-kpi-label">Espaço em Disco</div>
              <div className="hub-kpi-value">{formatBytesShort(storage?.usedBytes ?? 0)}</div>
              <div className="hub-kpi-sub">Separado do código dos plugins</div>
            </div>
          </section>

          <div className="hub-tabs" role="tablist" aria-label="Visões da Central">
            <button type="button" role="tab" aria-selected={tab === 'all'} className={`hub-tab ${tab === 'all' ? 'active' : ''}`} onClick={() => setTab('all')}>
              Todos ({plugins.length})
            </button>
            <button type="button" role="tab" aria-selected={tab === 'featured'} className={`hub-tab ${tab === 'featured' ? 'active' : ''}`} onClick={() => setTab('featured')}>
              <Star size={13} /> Destaques ({featuredCount})
            </button>
            <button type="button" role="tab" aria-selected={tab === 'specialized'} className={`hub-tab ${tab === 'specialized' ? 'active' : ''}`} onClick={() => setTab('specialized')}>
              Especializadas ({specializedCount})
            </button>
            <button type="button" role="tab" aria-selected={tab === 'core'} className={`hub-tab ${tab === 'core' ? 'active' : ''}`} onClick={() => setTab('core')}>
              Núcleo ({coreCount})
            </button>
            <button type="button" role="tab" aria-selected={tab === 'active'} className={`hub-tab ${tab === 'active' ? 'active' : ''}`} onClick={() => setTab('active')}>
              Ativos ({activeCount})
            </button>
            <button type="button" role="tab" aria-selected={tab === 'resources'} className={`hub-tab ${tab === 'resources' ? 'active' : ''}`} onClick={() => setTab('resources')}>
              <HardDrive size={14} /> Recursos ({storage?.installedCount ?? 0})
            </button>
          </div>

          {error && <div className="hub-alert" role="alert">{error}</div>}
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
                      placeholder="Pesquisar suíte, ferramenta ou tecnologia (ex.: Kiwix, PDF, Math.js, ECharts, Regex, SQL)…"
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
                    <input type="checkbox" checked={offlineOnly} onChange={(e) => setOfflineOnly(e.target.checked)} />
                    <span>Somente Offline / Híbridos</span>
                  </label>
                </div>
              </section>

              {configPlugin && (
                <section className="hub-card" aria-label={`Configurações de ${configPlugin.name}`}>
                  <div className="hub-card-head">
                    <h3><Settings2 size={16} /> Configurações — {configPlugin.name}</h3>
                    <button type="button" className="hub-btn sm" onClick={() => setConfigPluginId(null)}>
                      <X size={14} /> Fechar
                    </button>
                  </div>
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
                </section>
              )}

              {tab === 'all' ? (
                <div className="eco-stack">
                  {featuredList.length > 0 && (
                    <section className="eco-stack" aria-label="Destaques principais">
                      <div className="hub-card-head" style={{ marginBottom: 0 }}>
                        <h2 style={{ display: 'flex', alignItems: 'center', gap: 8, margin: 0, fontSize: '1.12rem' }}>
                          <Star size={17} style={{ color: 'var(--accent)' }} /> Destaques — Top {featuredList.length} Suítes Recomendadas
                        </h2>
                        <span className="hub-badge accent">Maior impacto para estudos & produtividade</span>
                      </div>
                      <div className="plugins-grid">{featuredList.map(renderCard)}</div>
                    </section>
                  )}

                  {specializedList.length > 0 && (
                    <section className="eco-stack" aria-label="Suítes especializadas">
                      <div className="hub-card-head" style={{ marginBottom: 0 }}>
                        <h2 style={{ margin: 0, fontSize: '1.08rem' }}>Suítes Especializadas ({specializedList.length})</h2>
                        <span className="hub-badge">Segurança, Multimídia, Geografia, Astronomia e Economia</span>
                      </div>
                      <div className="plugins-grid">{specializedList.map(renderCard)}</div>
                    </section>
                  )}

                  {coreList.length > 0 && (
                    <section className="eco-stack" aria-label="Módulos núcleo do CatHub">
                      <div className="hub-card-head" style={{ marginBottom: 0 }}>
                        <h2 style={{ margin: 0, fontSize: '1.08rem' }}>Núcleo do CatHub ({coreList.length})</h2>
                        <span className="hub-badge ok">Módulos integrados ao header</span>
                      </div>
                      <div className="plugins-grid">{coreList.map(renderCard)}</div>
                    </section>
                  )}
                </div>
              ) : (
                <section className="plugins-grid" aria-label="Plugins filtrados">
                  {filteredPlugins.map(renderCard)}
                </section>
              )}
            </>
          ) : (
            <section style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
              <div className="hub-card">
                <div className="hub-card-head">
                  <h3><FolderOpen size={17} /> Diretório e Armazenamento de Recursos</h3>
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
                  <h3><HardDrive size={17} /> Catálogo Centralizado de Recursos ({filteredResources.length})</h3>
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
                          {res.description} · Tamanho: {formatBytesShort(res.installed ? res.installedSizeBytes : res.estimatedSizeBytes)}
                          {res.notes ? ` · ${res.notes}` : ''}
                        </p>
                        {res.transfer && (res.transfer.status === 'downloading' || res.transfer.status === 'paused') && (
                          <div style={{ marginTop: 8 }}>
                            <div className="fin-progress-meta">
                              <span>{res.transfer.status === 'paused' ? 'Pausado' : 'Baixando'} · {res.transfer.percent}%</span>
                              <span>{formatBytesShort(res.transfer.downloadedBytes)} / {formatBytesShort(res.transfer.totalBytes)}</span>
                            </div>
                            <div className="fin-track">
                              <div className="fin-fill" style={{ width: `${res.transfer.percent}%`, background: 'var(--accent)' }} />
                            </div>
                          </div>
                        )}
                        {res.transfer?.error && <div className="hub-alert" style={{ marginTop: 8 }}>{res.transfer.error}</div>}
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
                              <input type="file" hidden onChange={(e) => void handleManualImport(res.pluginId, e.target.files?.[0], res.id)} />
                            </label>
                            {res.homepageUrl && (
                              <a href={res.homepageUrl} target="_blank" rel="noreferrer" className="hub-btn sm" style={{ textDecoration: 'none' }}>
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
              <h3><Sparkles size={17} /> Suítes Modulares Prontas para Extração Individual</h3>
              <span className="hub-badge">CatHub Core v1.3.0 · Manifesto v2</span>
            </div>
            <p className="plugin-desc">
              Cada suíte agrupa ferramentas complementares em abas carregadas sob demanda, mantendo cada submódulo isolado
              e com rotas compatíveis (<code>#/plugins/&lt;suite&gt;?tab=&lt;ferramenta&gt;</code>) para distribuição individual futura no site do CatHub.
            </p>
          </section>
        </div>
      </main>
    </div>
  )
}
