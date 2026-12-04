import { ResponsiveActions } from '../../components/ActionMenu'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowRight,
  Blocks,
  CheckCircle2,
  Code2,
  Download,
  Eye,
  FolderOpen,
  Globe,
  HardDrive,
  Layers,
  Moon,
  Pause,
  Puzzle,
  RefreshCw,
  Search,
  Settings2,
  ShieldCheck,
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
import { Dialog } from '../../components/Dialog'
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

type HubTab = 'all' | 'installed' | 'downloadable' | 'featured' | 'resources'

const PERMISSION_LABELS: Record<string, string> = {
  network: 'Rede — consultar APIs públicas via proxy seguro do CatHub',
  filesystem: 'Arquivos locais — abrir/exportar arquivos escolhidos por você',
  storage: 'Armazenamento — salvar preferências do plugin no SQLite',
  microphone: 'Microfone — gravar áudio ou ditado sob sua ação',
  camera: 'Câmera — captura de imagem sob sua ação',
  process: 'Processos locais — detectar binários (FFmpeg/Python) e comandos opt-in',
  'notes:read': 'Ler notas da sua Biblioteca (quando você selecionar)',
  'notes:write': 'Criar novas notas na sua Biblioteca',
  'flashcards:write': 'Criar flashcards SM-2 nos seus baralhos',
  'ai:knowledge': 'Indexar documentos para a IA Local (RAG)',
  'curriculum:write': 'Integrar itens ao Planejamento de Estudos',
  'attachments:write': 'Enviar anexos/imagens para sua biblioteca'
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
  const {
    plugins,
    catalogUrl,
    loading,
    error: catalogError,
    refreshCatalog,
    refreshPlugins,
    togglePlugin,
    updatePluginConfig,
    installPlugin,
    importPluginFile,
    uninstallPlugin,
    updateCatalogUrl,
    openPlugin
  } = usePlugins()

  const [tab, setTab] = useState<HubTab>('all')
  const [category, setCategory] = useState<'all' | PluginCategory>('all')
  const [search, setSearch] = useState('')
  const [offlineOnly, setOfflineOnly] = useState(false)
  const [busyId, setBusyId] = useState<string | null>(null)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [configPluginId, setConfigPluginId] = useState<string | null>(null)
  const [confirmInstallPlugin, setConfirmInstallPlugin] = useState<PluginRecord | null>(null)
  const [showCatalogConfig, setShowCatalogConfig] = useState(false)
  const [catalogInput, setCatalogInput] = useState(catalogUrl || '')

  const [resources, setResources] = useState<ResourceView[]>([])
  const [storage, setStorage] = useState<ResourceStorageInfo | null>(null)
  const [resourceSearch, setResourceSearch] = useState('')
  const [customDirInput, setCustomDirInput] = useState('')
  const [resBusyId, setResBusyId] = useState<string | null>(null)
  const [refreshing, setRefreshing] = useState(false)
  const storageDirectory = useRef<string | null>(null)

  useEffect(() => {
    setCatalogInput(catalogUrl || '')
  }, [catalogUrl])

  const refreshResources = useCallback(async () => {
    try {
      const data = await fetchResourcesApi()
      setResources(data.resources)
      setStorage(data.storage)
      if (storageDirectory.current !== data.storage.storageDir) { storageDirectory.current = data.storage.storageDir; setCustomDirInput(data.storage.storageDir) }
    } catch (error) { setError(error instanceof Error ? error.message : 'Falha ao carregar recursos.') }
  }, [])

  useEffect(() => {
    void refreshResources()
  }, [refreshResources])

  useEffect(() => {
    const downloading = resources.some((r) => r.transfer?.status === 'downloading' || r.transfer?.status === 'verifying')
    if (!downloading) return
    const timer = window.setInterval(() => void refreshResources(), 900)
    return () => window.clearInterval(timer)
  }, [resources, refreshResources])

  const installedCount = plugins.filter((p) => p.installed).length
  const downloadableCount = plugins.filter((p) => !p.installed).length
  const featuredCount = plugins.filter((p) => p.tier === 'featured').length
  const coreCount = plugins.filter((p) => p.installKind === 'core' || p.lifecycle === 'core').length

  const filteredPlugins = useMemo(() => {
    const q = search.trim().toLowerCase()
    return plugins.filter((p) => {
      if (tab === 'installed' && !p.installed) return false
      if (tab === 'downloadable' && p.installed) return false
      if (tab === 'featured' && p.tier !== 'featured') return false
      if (category !== 'all' && p.category !== category) return false
      if (offlineOnly && p.connectivity === 'online') return false
      if (q) {
        const modsText = (p.modules ?? []).map((m) => `${m.id} ${m.name} ${m.tagline}`).join(' ')
        const hay = `${p.name} ${p.id} ${p.tagline} ${p.description} ${modsText}`.toLowerCase()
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

  const handleDownloadInstall = async (plugin: PluginRecord) => {
    setBusyId(plugin.id)
    setError('')
    setNotice('')
    try {
      await installPlugin(plugin.id)
      setNotice(`Plugin "${plugin.name}" baixado, verificado (SHA-256) e instalado com sucesso!`)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível baixar este plugin.')
    } finally {
      setBusyId(null)
    }
  }

  const handleImportPackage = async (file: File | undefined) => {
    if (!file) return
    setBusyId('import')
    setError('')
    setNotice('')
    try {
      const installed = await importPluginFile(file)
      setNotice(`Plugin "${installed.name}" (v${installed.version}) importado e instalado no ambiente sandbox!`)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Pacote de plugin inválido.')
    } finally {
      setBusyId(null)
    }
  }

  const handleUninstall = async (plugin: PluginRecord) => {
    if (!window.confirm(`Desinstalar ${plugin.name}? Os documentos criados permanecem na biblioteca.`)) return
    setBusyId(plugin.id)
    setError('')
    setNotice('')
    try {
      await uninstallPlugin(plugin.id)
      setNotice(`Plugin "${plugin.name}" removido do dispositivo.`)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao desinstalar plugin.')
    } finally {
      setBusyId(null)
    }
  }

  const handleLaunch = (plugin: PluginRecord, subTab?: string) => {
    if (plugin.id === 'studies') (onStudies ?? onDashboard)()
    else if (plugin.id === 'calendar') onCalendar()
    else if (plugin.id === 'finance') onFinance()
    else if (plugin.id === 'drive-vault') onDriveVault()
    else if (onOpenPlugin) onOpenPlugin(plugin.id, undefined, subTab)
    else openPlugin(plugin.id, undefined, subTab)
  }
  const saveConfig = async (id: string, patch: Record<string, unknown>) => {
    try { await updatePluginConfig(id, patch) } catch (error) { setError(error instanceof Error ? error.message : 'Falha ao salvar configuração.') }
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

  const handleManualResourceImport = async (pluginId: string, file: File | undefined, resourceId?: string) => {
    if (!file) return
    setResBusyId(resourceId || 'manual')
    setError('')
    setNotice('')
    try {
      const res = await importManualResourceApi({ pluginId, resourceId, file })
      setNotice(`Recurso "${res.resource.fileName}" importado (SHA-256: ${res.resource.sha256.slice(0, 12)}…).`)
      await refreshResources()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao importar recurso.')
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
    const isCore = plugin.installKind === 'core' || plugin.lifecycle === 'core'
    const isInstalled = Boolean(plugin.installed)

    return (
      <article
        key={plugin.id}
        className={`hub-card plugin-card ${isInstalled && plugin.enabled ? 'enabled' : ''}`}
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
          {isInstalled && (
            <button
              type="button"
              role="switch"
              aria-checked={plugin.enabled}
              aria-label={`${plugin.enabled ? 'Desativar' : 'Ativar'} ${plugin.name}`}
              disabled={busyId !== null}
              className={`hub-switch ${plugin.enabled ? 'on' : ''}`}
              onClick={() => void handleToggle(plugin)}
            />
          )}
        </div>

        <div className="hub-actions">
          <span className="hub-badge">{CATEGORY_META[plugin.category]?.label ?? plugin.category}</span>
          <span className="hub-badge">v{plugin.version}</span>
          {isCore ? (
            <span className="hub-badge ok">Núcleo</span>
          ) : isInstalled ? (
            <span className="hub-badge ok">
              <CheckCircle2 size={11} /> Instalado
            </span>
          ) : (
            <span className="hub-badge accent">Disponível p/ download</span>
          )}
          {plugin.modules && plugin.modules.length > 0 && (
            <span className="hub-badge">
              <Layers size={11} /> {plugin.modules.length} módulos
            </span>
          )}
          <span className={`hub-badge ${plugin.connectivity === 'offline' ? 'ok' : ''}`}>
            {plugin.connectivity === 'offline' ? <WifiOff size={11} /> : <Wifi size={11} />}
            {plugin.connectivity === 'offline' ? 'Offline' : plugin.connectivity === 'hybrid' ? 'Híbrido' : 'Online'}
          </span>
          {plugin.readOnly && (
            <span className="hub-badge accent">
              <Eye size={12} /> Somente leitura
            </span>
          )}
        </div>

        <p className="plugin-desc">{plugin.description}</p>

        {plugin.modules && plugin.modules.length > 0 && (
          <div className="hub-actions" style={{ fontSize: '0.76rem' }}>
            {plugin.modules.map((mod) => (
              <span key={mod.id} className="hub-badge">
                {mod.name}
              </span>
            ))}
          </div>
        )}

        <div className="hub-actions" style={{ fontSize: '0.76rem' }}>
          <span className="hub-badge">
            Win:{plugin.platforms.windows[0].toUpperCase()} · Lin:{plugin.platforms.linux[0].toUpperCase()} · Web:{plugin.platforms.web[0].toUpperCase()} · And:{plugin.platforms.android[0].toUpperCase()}
          </span>
          <span className="hub-badge">{plugin.license.spdx}</span>
          {Boolean(plugin.sizeBytes) && (
            <span className="hub-badge">{formatBytesShort(plugin.sizeBytes || 0)}</span>
          )}
        </div>

        <div className="plugin-card-footer">
          <div className="hub-actions">
            {isInstalled ? (
              <>
                <button
                  type="button"
                  className="hub-btn sm"
                  disabled={busyId !== null}
                  onClick={() => void handleToggle(plugin)}
                >
                  {plugin.enabled ? 'Desativar' : 'Ativar'}
                </button>
                {!isCore && (
                  <button
                    type="button"
                    className="hub-btn sm danger-ghost"
                    disabled={busyId !== null}
                    onClick={() => void handleUninstall(plugin)}
                    title="Desinstalar plugin"
                  >
                    <Trash2 size={13} />
                  </button>
                )}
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
              </>
            ) : (
              <span className="plugin-desc" style={{ fontSize: '0.78rem' }}>
                {plugin.downloadReady ? 'Pronto p/ instalar' : 'Download separado'}
              </span>
            )}
          </div>

          {isInstalled ? (
            plugin.enabled && (
              <button
                type="button"
                className="hub-btn primary sm"
                onClick={() => handleLaunch(plugin)}
              >
                Abrir {plugin.shortName} <ArrowRight size={14} />
              </button>
            )
          ) : (
            <button
              type="button"
              className="hub-btn primary sm"
              disabled={busyId !== null}
              onClick={() => setConfirmInstallPlugin(plugin)}
            >
              <Download size={14} /> {busyId === plugin.id ? 'Baixando…' : 'Baixar'}
            </button>
          )}
          {plugin.updateAvailable && <button type="button" className="hub-btn primary sm" disabled={busyId !== null} onClick={() => void handleDownloadInstall(plugin)}>Atualizar para {plugin.availableVersion}</button>}
        </div>
      </article>
    )
  }

  const coreList = filteredPlugins.filter((p) => p.installKind === 'core' || p.lifecycle === 'core')
  const installedExternalList = filteredPlugins.filter((p) => p.installed && p.installKind === 'installed')
  const featuredCatalogList = filteredPlugins.filter((p) => !p.installed && p.tier === 'featured')
  const otherCatalogList = filteredPlugins.filter((p) => !p.installed && p.tier !== 'featured')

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
                <Blocks size={14} /> CatHub Core Enxuto · Plugins Sob Demanda
              </span>
              <h1>Central de Plugins do Hub</h1>
              <p>
                O CatHub Core permanece leve apenas com os {coreCount} módulos núcleo. Baixe suítes oficiais ou
                importe plugins comunitários (<code>.cathub-plugin.json</code>) executados em sandbox isolado.
              </p>
            </div>
            <div className="hub-actions">
              <button type="button" className="hub-btn sm" disabled={refreshing || loading} onClick={async () => {
                setRefreshing(true); setError(''); setNotice('')
                try { await refreshCatalog(); setNotice('Catálogo de plugins atualizado.') } catch (error) { setError(error instanceof Error ? error.message : 'Falha ao atualizar catálogo.'); await refreshPlugins() } finally { setRefreshing(false) }
              }}><RefreshCw size={14} /> {refreshing ? 'Atualizando catálogo…' : 'Atualizar catálogo'}</button>
              <label className="hub-btn primary sm" style={{ cursor: 'pointer' }}>
                <Upload size={14} /> Importar Plugin
                <input
                  type="file"
                  accept=".json"
                  hidden
                  disabled={busyId !== null}
                  onChange={(e) => void handleImportPackage(e.target.files?.[0])}
                />
              </label>
              <button
                type="button"
                className="hub-btn sm"
                onClick={() => setShowCatalogConfig((v) => !v)}
              >
                <Globe size={14} /> Catálogo Remoto
              </button>
            </div>
          </section>

          {showCatalogConfig && (
            <section className="hub-card eco-stack">
              <div className="hub-card-head">
                <h3><Globe size={16} /> URL do Catálogo Remoto de Plugins</h3>
                <button type="button" className="hub-btn sm" onClick={() => setShowCatalogConfig(false)}>
                  <X size={14} />
                </button>
              </div>
              <p className="plugin-desc">
                Configure um endereço <code>catalog.json</code> oficial ou próprio para baixar plugins com verificação SHA-256. Em desenvolvimento local, pacotes gerados em <code>plugins-workspace/dist-packages/</code> aparecem automaticamente prontos para download.
              </p>
              <div className="fin-filters">
                <input
                  type="url"
                  className="fin-input"
                  style={{ flex: '1 1 320px' }}
                  placeholder="https://plugins.cathub.app/catalog.json"
                  value={catalogInput}
                  onChange={(e) => setCatalogInput(e.target.value)}
                />
                <button
                  type="button"
                  className="hub-btn primary sm"
                  onClick={async () => {
                    try {
                      await updateCatalogUrl(catalogInput.trim() || null)
                      setNotice('Configuração do catálogo remoto salva!')
                    } catch (err) {
                      setError(err instanceof Error ? err.message : 'URL inválida')
                    }
                  }}
                >
                  Salvar Catálogo
                </button>
              </div>
            </section>
          )}

          <section className="hub-kpi-grid" aria-label="Resumo do Hub">
            <div className="hub-kpi">
              <div className="hub-kpi-label">Instalados</div>
              <div className="hub-kpi-value">{installedCount}</div>
              <div className="hub-kpi-sub">{coreCount} núcleo + {installedCount - coreCount} externos</div>
            </div>
            <div className="hub-kpi">
              <div className="hub-kpi-label">Disponíveis p/ Baixar</div>
              <div className="hub-kpi-value">{downloadableCount}</div>
              <div className="hub-kpi-sub">Download separado do núcleo</div>
            </div>
            <div className="hub-kpi">
              <div className="hub-kpi-label">Suítes em Destaque</div>
              <div className="hub-kpi-value">{featuredCount}</div>
              <div className="hub-kpi-sub">Curadoria Top 7 + especializadas</div>
            </div>
            <div className="hub-kpi">
              <div className="hub-kpi-label">Recursos Offline</div>
              <div className="hub-kpi-value">{formatBytesShort(storage?.usedBytes ?? 0)}</div>
              <div className="hub-kpi-sub">{storage?.installedCount ?? 0} de {resources.length} bases</div>
            </div>
          </section>

          <div className="hub-tabs" role="tablist" aria-label="Visões da Central">
            <button type="button" role="tab" aria-selected={tab === 'all'} className={`hub-tab ${tab === 'all' ? 'active' : ''}`} onClick={() => setTab('all')}>
              Todos ({plugins.length})
            </button>
            <button type="button" role="tab" aria-selected={tab === 'installed'} className={`hub-tab ${tab === 'installed' ? 'active' : ''}`} onClick={() => setTab('installed')}>
              <Puzzle size={13} /> Instalados ({installedCount})
            </button>
            <button type="button" role="tab" aria-selected={tab === 'downloadable'} className={`hub-tab ${tab === 'downloadable' ? 'active' : ''}`} onClick={() => setTab('downloadable')}>
              <Download size={13} /> Para Baixar ({downloadableCount})
            </button>
            <button type="button" role="tab" aria-selected={tab === 'featured'} className={`hub-tab ${tab === 'featured' ? 'active' : ''}`} onClick={() => setTab('featured')}>
              <Star size={13} /> Destaques ({featuredCount})
            </button>
            <button type="button" role="tab" aria-selected={tab === 'resources'} className={`hub-tab ${tab === 'resources' ? 'active' : ''}`} onClick={() => setTab('resources')}>
              <HardDrive size={14} /> Recursos ({storage?.installedCount ?? 0})
            </button>
          </div>

          {loading && <p role="status">Carregando plugins…</p>}
          {(error || catalogError) && <div className="hub-alert" role="alert">{error || catalogError}</div>}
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
                      placeholder="Pesquisar plugin, suíte ou ferramenta…"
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
                              onChange={(e) => void saveConfig(configPlugin.id, { [field.key]: e.target.checked })}
                            />
                            <span>{field.label}</span>
                          </label>
                        )
                      }
                      if (field.type === 'select') return <label key={field.key} className="hub-field"><span>{field.label}</span><select value={String(val)} onChange={e => void saveConfig(configPlugin.id, { [field.key]: e.target.value })}>{field.options?.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}</select></label>
                      return (
                        <label key={field.key} className="hub-field">
                          <span>{field.label}</span>
                          <input
                            type={field.type === 'number' ? 'number' : 'text'}
                            value={String(val)}
                            onChange={(e) =>
                              void saveConfig(configPlugin.id, {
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
                  {coreList.length > 0 && (
                    <section className="eco-stack">
                      <div className="hub-card-head" style={{ marginBottom: 0 }}>
                        <h2 style={{ margin: 0, fontSize: '1.08rem' }}>Núcleo do CatHub ({coreList.length})</h2>
                        <span className="hub-badge ok">Incluídos no aplicativo principal</span>
                      </div>
                      <div className="plugins-grid">{coreList.map(renderCard)}</div>
                    </section>
                  )}

                  {installedExternalList.length > 0 && (
                    <section className="eco-stack">
                      <div className="hub-card-head" style={{ marginBottom: 0 }}>
                        <h2 style={{ margin: 0, fontSize: '1.08rem' }}>Plugins Instalados ({installedExternalList.length})</h2>
                        <span className="hub-badge accent">Executando em sandbox isolado</span>
                      </div>
                      <div className="plugins-grid">{installedExternalList.map(renderCard)}</div>
                    </section>
                  )}

                  {featuredCatalogList.length > 0 && (
                    <section className="eco-stack">
                      <div className="hub-card-head" style={{ marginBottom: 0 }}>
                        <h2 style={{ display: 'flex', alignItems: 'center', gap: 8, margin: 0, fontSize: '1.1rem' }}>
                          <Star size={17} style={{ color: 'var(--accent)' }} /> Destaques para Baixar (Top {featuredCatalogList.length})
                        </h2>
                        <span className="hub-badge accent">Download separado sob demanda</span>
                      </div>
                      <div className="plugins-grid">{featuredCatalogList.map(renderCard)}</div>
                    </section>
                  )}

                  {otherCatalogList.length > 0 && (
                    <section className="eco-stack">
                      <div className="hub-card-head" style={{ marginBottom: 0 }}>
                        <h2 style={{ margin: 0, fontSize: '1.08rem' }}>Catálogo Adicional & Comunidade ({otherCatalogList.length})</h2>
                      </div>
                      <div className="plugins-grid">{otherCatalogList.map(renderCard)}</div>
                    </section>
                  )}
                </div>
              ) : (
                <section className="plugins-grid">{filteredPlugins.map(renderCard)}</section>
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
                <div className="fin-filters">
                  <input
                    type="text"
                    className="fin-input"
                    style={{ flex: '1 1 320px' }}
                    value={customDirInput}
                    onChange={(e) => setCustomDirInput(e.target.value)}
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
                          <span className="hub-badge">{res.format}</span>
                          <span className="hub-badge">{res.license}</span>
                        </div>
                        <p className="plugin-desc" style={{ marginTop: 4, fontSize: '0.84rem' }}>
                          {res.description} · {formatBytesShort(res.installed ? res.installedSizeBytes : res.estimatedSizeBytes)}
                        </p>
                        {res.transfer && <div className="plugin-resource-transfer">
                          <span role="status">{res.transfer.status === 'verifying' ? 'Verificando arquivo…' : res.transfer.status === 'paused' ? 'Pausado' : res.transfer.status === 'error' ? 'Falha no download' : res.transfer.status === 'downloading' ? 'Baixando…' : res.transfer.status === 'installed' ? 'Instalado' : 'Download cancelado'} · {formatBytesShort(res.transfer.downloadedBytes)}{res.transfer.totalBytes > 0 && ` / ${formatBytesShort(res.transfer.totalBytes)}`}</span>
                          {['downloading', 'paused', 'verifying'].includes(res.transfer.status) && <progress aria-label={`Download de ${res.name}`} max="100" value={res.transfer.percent} />}
                          {res.transfer.error && <p role="alert">{res.transfer.error}</p>}
                        </div>}
                      </div>
                      <div className="hub-actions">
                        {res.installed ? (
                          <button type="button" className="hub-btn sm danger-ghost" disabled={resBusyId === res.id} onClick={() => void handleResourceAction(res.id, 'delete')}>
                            <Trash2 size={14} /> Excluir
                          </button>
                        ) : res.transfer?.status === 'downloading' || res.transfer?.status === 'verifying' ? (
                          <>
                            <button type="button" className="hub-btn sm" disabled={res.transfer?.status === 'verifying' || resBusyId === res.id} onClick={() => void handleResourceAction(res.id, 'pause')}>
                              <Pause size={14} /> Pausar
                            </button>
                            <button type="button" className="hub-btn sm danger-ghost" onClick={() => void handleResourceAction(res.id, 'cancel')}>
                              <X size={14} /> Cancelar
                            </button>
                          </>
                        ) : (
                          <>
                            {res.downloadUrl && (
                              <button type="button" className="hub-btn primary sm" disabled={resBusyId === res.id} onClick={() => void handleResourceAction(res.id, 'download')}>
                                <Download size={14} /> {res.transfer?.status === 'paused' ? 'Retomar download' : 'Baixar'}
                              </button>
                            )}
                            <label className="hub-btn sm" style={{ cursor: 'pointer' }}>
                              <Upload size={14} /> Importar
                              <input type="file" hidden onChange={(e) => void handleManualResourceImport(res.pluginId, e.target.files?.[0], res.id)} />
                            </label>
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
              <h3><Code2 size={17} /> Crie seus próprios plugins em 3 passos</h3>
              <span className="hub-badge accent"><Sparkles size={12} /> SDK Comunitário</span>
            </div>
            <p className="plugin-desc" style={{ marginBottom: 8 }}>
              Qualquer pessoa pode desenvolver e compartilhar plugins independentes sem mexer no código do CatHub Core, usando o ambiente separado <code>plugins-workspace/</code>:
            </p>
            <pre className="eco-pre">{`cd plugins-workspace
npm run create-plugin -- meu-plugin
npm run build:plugin -- community/meu-plugin
# Depois clique em "Importar Plugin" acima e selecione dist-packages/meu-plugin.cathub-plugin.json`}</pre>
          </section>
        </div>
      </main>

      {confirmInstallPlugin && (
        <Dialog
          labelledBy="plugin-install-dialog-title"
          busy={busyId !== null}
          onClose={() => setConfirmInstallPlugin(null)}
        >
          <div className="eco-stack">
            <h2 id="plugin-install-dialog-title" style={{ margin: 0, fontSize: '1.1rem' }}>
              Instalar {confirmInstallPlugin.name}
            </h2>
            <p className="plugin-desc" style={{ margin: 0 }}>
              {confirmInstallPlugin.description}
            </p>
            <div className="hub-actions">
              <span className="hub-badge">v{confirmInstallPlugin.version}</span>
              <span className="hub-badge">{confirmInstallPlugin.license.spdx}</span>
              {Boolean(confirmInstallPlugin.sizeBytes) && (
                <span className="hub-badge">{formatBytesShort(confirmInstallPlugin.sizeBytes || 0)}</span>
              )}
              <span className="hub-badge ok">
                <ShieldCheck size={12} /> Execução em Sandbox + SHA-256
              </span>
            </div>
            <div>
              <strong style={{ fontSize: '0.86rem' }}>Permissões solicitadas pelo manifesto:</strong>
              <ul className="plugin-caps" style={{ marginTop: 8 }}>
                {confirmInstallPlugin.permissions.length === 0 ? (
                  <li><span>Nenhuma permissão especial solicitada.</span></li>
                ) : (
                  confirmInstallPlugin.permissions.map((perm) => (
                    <li key={perm}>
                      <CheckCircle2 size={14} />
                      <span>{PERMISSION_LABELS[perm] ?? perm}</span>
                    </li>
                  ))
                )}
              </ul>
            </div>
            <div className="hub-actions" style={{ justifyContent: 'flex-end', marginTop: 8 }}>
              <button type="button" className="hub-btn sm" onClick={() => setConfirmInstallPlugin(null)}>
                Cancelar
              </button>
              <button
                type="button"
                className="hub-btn primary sm"
                disabled={busyId !== null}
                onClick={async () => {
                  const target = confirmInstallPlugin
                  setConfirmInstallPlugin(null)
                  await handleDownloadInstall(target)
                }}
              >
                <Download size={14} /> Confirmar e Instalar
              </button>
            </div>
          </div>
        </Dialog>
      )}
    </div>
  )
}
