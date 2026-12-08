import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  AlertTriangle,
  ArrowRight,
  Blocks,
  CheckCircle2,
  Code2,
  Download,
  Eye,
  FolderOpen,
  Globe,
  HardDrive,
  Info,
  Layers,
  Pause,
  Puzzle,
  RefreshCw,
  Search,
  Settings2,
  ShieldCheck,
  Sparkles,
  Star,
  Trash2,
  Upload,
  Wifi,
  WifiOff,
  X
} from 'lucide-react'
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

export type PluginsCatalogViewProps = {
  embedded?: boolean
  onLaunchPlugin?: (plugin: PluginRecord, subTab?: string) => void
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

function formatPermission(perm: string): { title: string; detail: string } {
  const raw = PERMISSION_LABELS[perm]
  if (!raw) return { title: perm, detail: 'Permissão declarada no manifesto do plugin.' }
  const [title, ...rest] = raw.split(' — ')
  return { title, detail: rest.join(' — ') || '' }
}

export function PluginsCatalogView({ embedded = false, onLaunchPlugin }: PluginsCatalogViewProps) {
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
  const [detailPlugin, setDetailPlugin] = useState<PluginRecord | null>(null)
  const [expandedDescIds, setExpandedDescIds] = useState<Record<string, boolean>>({})
  const [confirmInstallPlugin, setConfirmInstallPlugin] = useState<PluginRecord | null>(null)
  const [confirmUninstallPlugin, setConfirmUninstallPlugin] = useState<PluginRecord | null>(null)
  const [showCatalogConfig, setShowCatalogConfig] = useState(false)
  const [configSavedNotice, setConfigSavedNotice] = useState(false)
  const [showDevGuide, setShowDevGuide] = useState(false)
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

  useEffect(() => {
    if (!notice) return
    const timer = window.setTimeout(() => setNotice(''), 5500)
    return () => window.clearTimeout(timer)
  }, [notice])

  const refreshResources = useCallback(async () => {
    try {
      const data = await fetchResourcesApi()
      setResources(data.resources)
      setStorage(data.storage)
      if (storageDirectory.current !== data.storage.storageDir) {
        storageDirectory.current = data.storage.storageDir
        setCustomDirInput(data.storage.storageDir)
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Falha ao carregar recursos.')
    }
  }, [])

  useEffect(() => {
    void refreshResources()
  }, [refreshResources])

  useEffect(() => {
    const downloading = resources.some(
      (r) => r.transfer?.status === 'downloading' || r.transfer?.status === 'verifying'
    )
    if (!downloading) return
    const timer = window.setInterval(() => void refreshResources(), 900)
    return () => window.clearInterval(timer)
  }, [resources, refreshResources])

  const installedCount = plugins.filter((p) => p.installed).length
  const downloadableCount = plugins.filter((p) => !p.installed).length
  const featuredCount = plugins.filter((p) => p.tier === 'featured').length
  const coreCount = plugins.filter((p) => p.installKind === 'core' || p.lifecycle === 'core').length
  const externalInstalledCount = installedCount - coreCount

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
      return `${r.name} ${r.pluginId} ${r.description} ${r.license} ${r.format}`
        .toLowerCase()
        .includes(q)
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

  const handleUninstallConfirmed = async (plugin: PluginRecord) => {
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
    if (onLaunchPlugin) {
      onLaunchPlugin(plugin, subTab)
    } else {
      openPlugin(plugin.id, undefined, subTab)
    }
  }

  const saveConfig = async (id: string, patch: Record<string, unknown>) => {
    try {
      await updatePluginConfig(id, patch)
      setConfigSavedNotice(true)
      window.setTimeout(() => setConfigSavedNotice(false), 1800)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Falha ao salvar configuração.')
    }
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
    const isActive = isInstalled && plugin.enabled
    const isDownloading = busyId === plugin.id
    const visibleModules = (plugin.modules ?? []).slice(0, 4)
    const hiddenModulesCount = Math.max(0, (plugin.modules?.length ?? 0) - visibleModules.length)

    return (
      <article
        key={plugin.id}
        data-category={plugin.category}
        className={`pm-card ${isActive ? 'is-enabled' : ''} ${!isInstalled ? 'is-catalog' : ''}`}
      >
        <div className="pm-card-head">
          <button
            type="button"
            className="pm-card-identity pm-card-identity-btn"
            onClick={() => setDetailPlugin(plugin)}
            aria-label={`Ver detalhes de ${plugin.name}`}
          >
            <div className={`pm-icon ${isActive ? 'is-active' : ''}`}>
              <PluginIconGlyph icon={plugin.icon} size={21} />
            </div>
            <div className="pm-title-col">
              <div className="pm-title-row">
                <h3>{plugin.name}</h3>
                <span className="pm-version">v{plugin.version}</span>
                {plugin.tier === 'featured' && (
                  <span className="pm-pill featured">
                    <Star size={10} /> Destaque
                  </span>
                )}
                {isCore && <span className="pm-pill core">Módulo incluído</span>}
              </div>
              <p className="pm-tagline">{plugin.tagline}</p>
            </div>
          </button>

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

        <p className={`pm-desc ${expandedDescIds[plugin.id] ? 'is-expanded' : ''}`}>
          {plugin.description}
        </p>
        {plugin.description.length > 90 && (
          <button
            type="button"
            className="pm-desc-toggle"
            aria-expanded={Boolean(expandedDescIds[plugin.id])}
            onClick={() =>
              setExpandedDescIds((prev) => ({ ...prev, [plugin.id]: !prev[plugin.id] }))
            }
          >
            {expandedDescIds[plugin.id] ? 'Mostrar menos' : 'Ver descrição completa'}
          </button>
        )}

        {visibleModules.length > 0 && (
          <div className="pm-modules" aria-label="Módulos incluídos">
            <Layers size={12} className="pm-modules-ico" aria-hidden="true" />
            {visibleModules.map((mod) => (
              <span key={mod.id} className="pm-module-chip">
                {mod.name}
              </span>
            ))}
            {hiddenModulesCount > 0 && (
              <span className="pm-module-chip muted">+{hiddenModulesCount}</span>
            )}
          </div>
        )}

        <div className="pm-meta">
          <span>{CATEGORY_META[plugin.category]?.label ?? plugin.category}</span>
          <span className="pm-meta-dot" aria-hidden="true" />
          <span className={`pm-meta-item ${plugin.connectivity === 'offline' ? 'ok' : ''}`}>
            {plugin.connectivity === 'offline' ? <WifiOff size={11} /> : <Wifi size={11} />}
            {plugin.connectivity === 'offline'
              ? 'Offline'
              : plugin.connectivity === 'hybrid'
                ? 'Híbrido'
                : 'Online'}
          </span>
          {Boolean(plugin.sizeBytes) && (
            <>
              <span className="pm-meta-dot" aria-hidden="true" />
              <span>{formatBytesShort(plugin.sizeBytes || 0)}</span>
            </>
          )}
          <span className="pm-meta-dot" aria-hidden="true" />
          <span>{plugin.license.spdx}</span>
          {plugin.readOnly && (
            <>
              <span className="pm-meta-dot" aria-hidden="true" />
              <span className="pm-meta-item">
                <Eye size={11} /> Leitura
              </span>
            </>
          )}
        </div>

        <div className="pm-card-footer">
          <div className="pm-footer-left">
            {isInstalled ? (
              <>
                <span className={`pm-status-dot ${plugin.enabled ? 'is-on' : ''}`}>
                  <i aria-hidden="true" />
                  {plugin.enabled ? 'Ativo' : 'Pausado'}
                </span>
                <button
                  type="button"
                  className="pm-icon-action"
                  aria-label={`Detalhes de ${plugin.name}`}
                  title="Ver detalhes"
                  onClick={() => setDetailPlugin(plugin)}
                >
                  <Info size={14} />
                </button>
                {plugin.settingsSchema.length > 0 && (
                  <button
                    type="button"
                    className={`pm-icon-action ${configPluginId === plugin.id ? 'active' : ''}`}
                    aria-label={`Configurar ${plugin.name}`}
                    title="Configurar plugin"
                    onClick={() => setConfigPluginId(plugin.id)}
                  >
                    <Settings2 size={14} />
                  </button>
                )}
                {!isCore && (
                  <button
                    type="button"
                    className="pm-icon-action danger"
                    disabled={busyId !== null}
                    onClick={() => setConfirmUninstallPlugin(plugin)}
                    title="Desinstalar plugin"
                    aria-label={`Desinstalar ${plugin.name}`}
                  >
                    <Trash2 size={14} />
                  </button>
                )}
              </>
            ) : (
              <>
                <span className="pm-trust-note">
                  <ShieldCheck size={13} /> Sandbox · SHA-256
                </span>
                <button
                  type="button"
                  className="pm-icon-action"
                  aria-label={`Detalhes de ${plugin.name}`}
                  title="Ver detalhes"
                  onClick={() => setDetailPlugin(plugin)}
                >
                  <Info size={14} />
                </button>
              </>
            )}
          </div>

          <div className="pm-footer-right">
            {plugin.updateAvailable && (
              <button
                type="button"
                className="hub-btn sm"
                disabled={busyId !== null}
                onClick={() => void handleDownloadInstall(plugin)}
              >
                Atualizar {plugin.availableVersion}
              </button>
            )}
            {isInstalled ? (
              plugin.enabled ? (
                <button
                  type="button"
                  className="hub-btn primary sm"
                  onClick={() => handleLaunch(plugin)}
                >
                  Abrir <ArrowRight size={13} />
                </button>
              ) : (
                <button
                  type="button"
                  className="hub-btn primary sm"
                  disabled={busyId !== null}
                  onClick={() => void handleToggle(plugin)}
                >
                  {isCore ? 'Ativar módulo' : 'Ativar plugin'}
                </button>
              )
            ) : (
              <button
                type="button"
                className="hub-btn primary sm"
                disabled={busyId !== null}
                onClick={() => setConfirmInstallPlugin(plugin)}
              >
                <Download size={13} /> {isDownloading ? 'Baixando…' : 'Baixar plugin'}
              </button>
            )}
          </div>
        </div>
      </article>
    )
  }

  const installedExternalList = filteredPlugins.filter((p) => p.installed && p.installKind === 'installed')
  const coreList = filteredPlugins.filter((p) => p.installKind === 'core' || p.lifecycle === 'core')
  const featuredCatalogList = filteredPlugins.filter((p) => !p.installed && p.tier === 'featured')
  const otherCatalogList = filteredPlugins.filter((p) => !p.installed && p.tier !== 'featured')

  return (
    <div className={`pm-root ${embedded ? 'is-embedded' : ''}`}>
      <section className="pm-banner">
        <div className="pm-banner-copy">
          {!embedded && (
            <span className="hub-eyebrow">
              <Blocks size={13} /> Ferramentas para o seu dia a dia
            </span>
          )}
          {embedded ? (
            <div className="pm-stats-strip" aria-label="Resumo de plugins">
              <span className="pm-stat-chip ok">
                <CheckCircle2 size={13} /> <strong>{installedCount}</strong> instalados ({externalInstalledCount} externos)
              </span>
              <span className="pm-stat-chip accent">
                <Download size={13} /> <strong>{downloadableCount}</strong> para baixar
              </span>
              <span className="pm-stat-chip">
                <HardDrive size={13} /> <strong>{formatBytesShort(storage?.usedBytes ?? 0)}</strong> em recursos
              </span>
            </div>
          ) : (
            <>
              <h1>Central de Plugins</h1>
              <p>
                Escolha as ferramentas que fazem sentido para você. As instaladas ficam na barra
                superior; você também pode importar seus próprios pacotes.
              </p>
            </>
          )}
        </div>
        <div className="pm-banner-actions">
          <button
            type="button"
            className="hub-btn sm"
            disabled={refreshing || loading}
            onClick={async () => {
              setRefreshing(true)
              setError('')
              setNotice('')
              try {
                await refreshCatalog()
                setNotice('Catálogo de plugins atualizado.')
              } catch (err) {
                setError(err instanceof Error ? err.message : 'Falha ao atualizar catálogo.')
                await refreshPlugins()
              } finally {
                setRefreshing(false)
              }
            }}
          >
            <RefreshCw size={13} className={refreshing ? 'spin' : ''} />
            {refreshing ? 'Atualizando…' : 'Atualizar'}
          </button>
          <label className="hub-btn primary sm" style={{ cursor: 'pointer' }}>
            <Upload size={13} /> Importar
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
            onClick={() => setShowCatalogConfig(true)}
            title="Configurar URL do catálogo remoto"
          >
            <Globe size={13} /> Catálogo
          </button>
        </div>
      </section>

      {!embedded && (
        <section className="hub-kpi-grid" aria-label="Resumo do Hub">
          <div className="hub-kpi">
            <div className="hub-kpi-label">Instalados</div>
            <div className="hub-kpi-value">{installedCount}</div>
            <div className="hub-kpi-sub">
              {coreCount} núcleo + {externalInstalledCount} externos
            </div>
          </div>
          <div className="hub-kpi">
            <div className="hub-kpi-label">Disponíveis p/ Baixar</div>
            <div className="hub-kpi-value">{downloadableCount}</div>
            <div className="hub-kpi-sub">Download separado do núcleo</div>
          </div>
          <div className="hub-kpi">
            <div className="hub-kpi-label">Suítes em Destaque</div>
            <div className="hub-kpi-value">{featuredCount}</div>
            <div className="hub-kpi-sub">Curadoria oficial</div>
          </div>
          <div className="hub-kpi">
            <div className="hub-kpi-label">Recursos Offline</div>
            <div className="hub-kpi-value">{formatBytesShort(storage?.usedBytes ?? 0)}</div>
            <div className="hub-kpi-sub">
              {storage?.installedCount ?? 0} de {resources.length} bases
            </div>
          </div>
        </section>
      )}

      <div className="pm-toolbar">
        <div className="hub-tabs pm-tabs" role="tablist" aria-label="Visões de plugins">
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'all'}
            className={`hub-tab ${tab === 'all' ? 'active' : ''}`}
            onClick={() => setTab('all')}
          >
            Todos <span className="pm-tab-count">{plugins.length}</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'installed'}
            className={`hub-tab ${tab === 'installed' ? 'active' : ''}`}
            onClick={() => setTab('installed')}
          >
            <Puzzle size={13} /> Instalados <span className="pm-tab-count">{installedCount}</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'downloadable'}
            className={`hub-tab ${tab === 'downloadable' ? 'active' : ''}`}
            onClick={() => setTab('downloadable')}
          >
            <Download size={13} /> Para Baixar <span className="pm-tab-count">{downloadableCount}</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'featured'}
            className={`hub-tab ${tab === 'featured' ? 'active' : ''}`}
            onClick={() => setTab('featured')}
          >
            <Star size={13} /> Destaques <span className="pm-tab-count">{featuredCount}</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'resources'}
            className={`hub-tab ${tab === 'resources' ? 'active' : ''}`}
            onClick={() => setTab('resources')}
          >
            <HardDrive size={13} /> Recursos <span className="pm-tab-count">{storage?.installedCount ?? 0}</span>
          </button>
        </div>
      </div>

      {loading && plugins.length === 0 && (
        <div className="pm-grid" aria-label="Carregando plugins" role="status">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="pm-skeleton-card">
              <div className="pm-skeleton-head">
                <div className="pm-skeleton-avatar" />
                <div className="pm-skeleton-lines">
                  <div className="pm-skeleton-line" style={{ width: '58%' }} />
                  <div className="pm-skeleton-line" style={{ width: '82%' }} />
                </div>
              </div>
              <div className="pm-skeleton-line" style={{ width: '92%' }} />
              <div className="pm-skeleton-line" style={{ width: '70%' }} />
            </div>
          ))}
        </div>
      )}
      {(error || catalogError) && (
        <div className="hub-alert" role="alert">
          {error || catalogError}
        </div>
      )}
      {notice && (
        <div className="pm-notice" role="status">
          <CheckCircle2 size={15} />
          <span>{notice}</span>
          <button type="button" className="pm-icon-action" onClick={() => setNotice('')}>
            <X size={13} />
          </button>
        </div>
      )}

      {tab !== 'resources' ? (
        <>
          <div className="pm-filter-bar">
            <div className="pm-search-wrap">
              <Search size={14} className="pm-search-ico" aria-hidden="true" />
              <input
                type="search"
                className="pm-search-input"
                placeholder="Pesquisar plugin, suíte ou ferramenta…"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
              {search && (
                <button
                  type="button"
                  className="pm-search-clear"
                  aria-label="Limpar pesquisa"
                  onClick={() => setSearch('')}
                >
                  <X size={13} />
                </button>
              )}
            </div>
            <select
              className="pm-select"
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
            <button
              type="button"
              className={`pm-filter-pill ${offlineOnly ? 'active' : ''}`}
              aria-pressed={offlineOnly}
              onClick={() => setOfflineOnly((v) => !v)}
            >
              <WifiOff size={13} /> Offline
            </button>
          </div>

          {filteredPlugins.length === 0 ? (
            <div className="pm-empty-state compact">
              <div className="pm-empty-icon">
                <Puzzle size={22} />
              </div>
              <p>Nenhum plugin encontrado com os filtros atuais.</p>
              {(search || category !== 'all' || offlineOnly || tab !== 'all') && (
                <button
                  type="button"
                  className="hub-btn sm"
                  onClick={() => {
                    setSearch('')
                    setCategory('all')
                    setOfflineOnly(false)
                    setTab('all')
                  }}
                >
                  Limpar filtros
                </button>
              )}
            </div>
          ) : tab === 'all' ? (
            <div className="pm-sections">
              {installedExternalList.length > 0 && (
                <section className="pm-section">
                  <div className="pm-section-head">
                    <h4>Plugins Instalados ({installedExternalList.length})</h4>
                    <span>Exibidos com ícone no header</span>
                  </div>
                  <div className="pm-grid">{installedExternalList.map(renderCard)}</div>
                </section>
              )}

              {featuredCatalogList.length > 0 && (
                <section className="pm-section">
                  <div className="pm-section-head">
                    <h4>
                      <Star size={14} className="pm-accent-ico" /> Destaques para Baixar ({featuredCatalogList.length})
                    </h4>
                    <span>Download sob demanda</span>
                  </div>
                  <div className="pm-grid">{featuredCatalogList.map(renderCard)}</div>
                </section>
              )}

              {otherCatalogList.length > 0 && (
                <section className="pm-section">
                  <div className="pm-section-head">
                    <h4>Catálogo Adicional ({otherCatalogList.length})</h4>
                  </div>
                  <div className="pm-grid">{otherCatalogList.map(renderCard)}</div>
                </section>
              )}

              {coreList.length > 0 && (
                <section className="pm-section">
                  <div className="pm-section-head">
                    <h4>Módulos do Núcleo ({coreList.length})</h4>
                    <span>Integrados ao CatHub</span>
                  </div>
                  <div className="pm-grid">{coreList.map(renderCard)}</div>
                </section>
              )}
            </div>
          ) : (
            <div className="pm-grid">{filteredPlugins.map(renderCard)}</div>
          )}
        </>
      ) : (
        <section className="pm-sections">
          <div className="pm-drawer-card">
            <div className="hub-card-head" style={{ marginBottom: 10 }}>
              <h3>
                <FolderOpen size={15} /> Diretório de Recursos Offline
              </h3>
              <button type="button" className="hub-btn sm" onClick={() => void refreshResources()}>
                <RefreshCw size={13} /> Atualizar
              </button>
            </div>
            <div className="fin-filters">
              <input
                type="text"
                className="fin-input"
                style={{ flex: '1 1 260px' }}
                value={customDirInput}
                onChange={(e) => setCustomDirInput(e.target.value)}
              />
              <button type="button" className="hub-btn primary sm" onClick={() => void handleSaveStorageDir(false)}>
                Salvar
              </button>
              <button type="button" className="hub-btn sm" onClick={() => void handleSaveStorageDir(true)}>
                Padrão
              </button>
            </div>
          </div>

          <div className="pm-drawer-card">
            <div className="hub-card-head" style={{ marginBottom: 10 }}>
              <h3>
                <HardDrive size={15} /> Recursos ({filteredResources.length})
              </h3>
              <input
                type="search"
                className="fin-input"
                placeholder="Filtrar recurso ou plugin…"
                value={resourceSearch}
                onChange={(e) => setResourceSearch(e.target.value)}
              />
            </div>
            <div className="pm-resources-list">
              {filteredResources.map((res) => (
                <div key={res.id} className="pm-resource-row">
                  <div className="pm-resource-info">
                    <div className="pm-title-row">
                      <strong>{res.name}</strong>
                      <span className="pm-pill core">{res.pluginId}</span>
                      <span className="pm-version">{res.format}</span>
                    </div>
                    <p className="pm-desc">
                      {res.description} ·{' '}
                      {formatBytesShort(res.installed ? res.installedSizeBytes : res.estimatedSizeBytes)}
                    </p>
                    {res.transfer && (
                      <div className="plugin-resource-transfer">
                        <span role="status">
                          {res.transfer.status === 'verifying'
                            ? 'Verificando arquivo…'
                            : res.transfer.status === 'paused'
                              ? 'Pausado'
                              : res.transfer.status === 'error'
                                ? 'Falha no download'
                                : res.transfer.status === 'downloading'
                                  ? 'Baixando…'
                                  : res.transfer.status === 'installed'
                                    ? 'Instalado'
                                    : 'Download cancelado'}{' '}
                          · {formatBytesShort(res.transfer.downloadedBytes)}
                          {res.transfer.totalBytes > 0 && ` / ${formatBytesShort(res.transfer.totalBytes)}`}
                        </span>
                        {['downloading', 'paused', 'verifying'].includes(res.transfer.status) && (
                          <progress aria-label={`Download de ${res.name}`} max="100" value={res.transfer.percent} />
                        )}
                        {res.transfer.error && <p role="alert">{res.transfer.error}</p>}
                      </div>
                    )}
                  </div>
                  <div className="hub-actions">
                    {res.installed ? (
                      <button
                        type="button"
                        className="hub-btn sm danger-ghost"
                        disabled={resBusyId === res.id}
                        onClick={() => void handleResourceAction(res.id, 'delete')}
                      >
                        <Trash2 size={13} /> Excluir
                      </button>
                    ) : res.transfer?.status === 'downloading' || res.transfer?.status === 'verifying' ? (
                      <>
                        <button
                          type="button"
                          className="hub-btn sm"
                          disabled={res.transfer?.status === 'verifying' || resBusyId === res.id}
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
                            disabled={resBusyId === res.id}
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
                            onChange={(e) => void handleManualResourceImport(res.pluginId, e.target.files?.[0], res.id)}
                          />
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

      <section className="pm-dev-footer">
        <button
          type="button"
          className="pm-dev-toggle"
          aria-expanded={showDevGuide}
          onClick={() => setShowDevGuide((v) => !v)}
        >
          <span>
            <Code2 size={14} /> Criar seus próprios plugins (SDK Comunitário)
          </span>
          <span className="pm-pill featured">
            <Sparkles size={10} /> {showDevGuide ? 'Ocultar' : 'Ver guia'}
          </span>
        </button>
        {showDevGuide && (
          <div className="pm-dev-body">
            <p className="pm-desc" style={{ marginBottom: 8 }}>
              Desenvolva e compartilhe plugins independentes sem alterar o núcleo usando{' '}
              <code>plugins-workspace/</code>:
            </p>
            <pre className="eco-pre">{`cd plugins-workspace
npm run create-plugin -- meu-plugin
npm run build:plugin -- community/meu-plugin
# Clique em "Importar" acima e selecione dist-packages/meu-plugin.cathub-plugin.json`}</pre>
          </div>
        )}
      </section>

      {confirmInstallPlugin && (
        <Dialog
          className="pm-dialog"
          labelledBy="plugin-install-dialog-title"
          busy={busyId !== null}
          onClose={() => setConfirmInstallPlugin(null)}
        >
          <header className="pm-dialog-header">
            <div className="pm-dialog-title-wrap">
              <div className="pm-dialog-icon">
                <PluginIconGlyph icon={confirmInstallPlugin.icon} size={23} />
              </div>
              <div className="pm-dialog-title-text">
                <h2 id="plugin-install-dialog-title">
                  Instalar {confirmInstallPlugin.name}
                  <span className="pm-version">v{confirmInstallPlugin.version}</span>
                </h2>
                <p>{confirmInstallPlugin.tagline}</p>
              </div>
            </div>
            <button
              type="button"
              className="pm-dialog-close"
              aria-label="Fechar"
              disabled={busyId !== null}
              onClick={() => setConfirmInstallPlugin(null)}
            >
              <X size={17} />
            </button>
          </header>

          <div className="pm-dialog-body">
            <p style={{ margin: 0, fontSize: '0.88rem', lineHeight: 1.55, color: 'var(--muted)' }}>
              {confirmInstallPlugin.description}
            </p>
            <div className="hub-actions">
              <span className="hub-badge">{CATEGORY_META[confirmInstallPlugin.category]?.label ?? confirmInstallPlugin.category}</span>
              <span className="hub-badge">{confirmInstallPlugin.license.spdx}</span>
              {Boolean(confirmInstallPlugin.sizeBytes) && (
                <span className="hub-badge">{formatBytesShort(confirmInstallPlugin.sizeBytes || 0)}</span>
              )}
              <span className="hub-badge ok">
                <ShieldCheck size={12} /> Sandbox + SHA-256
              </span>
            </div>

            <div className="pm-modal-section">
              <h3 className="pm-modal-section-title">
                <ShieldCheck size={13} /> Permissões solicitadas
              </h3>
              <ul className="pm-perm-list">
                {confirmInstallPlugin.permissions.length === 0 ? (
                  <li className="pm-perm-item">
                    <span className="pm-perm-ico">
                      <CheckCircle2 size={13} />
                    </span>
                    <div className="pm-perm-text">
                      <strong>Sem permissões especiais</strong>
                      <span>Executa isoladamente sem acesso a rede ou arquivos.</span>
                    </div>
                  </li>
                ) : (
                  confirmInstallPlugin.permissions.map((perm) => {
                    const info = formatPermission(perm)
                    return (
                      <li key={perm} className="pm-perm-item">
                        <span className="pm-perm-ico">
                          <CheckCircle2 size={13} />
                        </span>
                        <div className="pm-perm-text">
                          <strong>{info.title}</strong>
                          {info.detail && <span>{info.detail}</span>}
                        </div>
                      </li>
                    )
                  })
                )}
              </ul>
            </div>
          </div>

          <footer className="pm-dialog-footer">
            <span className="pm-dialog-footer-hint">
              <ShieldCheck size={13} /> Verificação automática de integridade
            </span>
            <div className="pm-dialog-footer-actions">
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
                <Download size={14} /> Confirmar e Baixar
              </button>
            </div>
          </footer>
        </Dialog>
      )}

      {confirmUninstallPlugin && (
        <Dialog
          className="pm-dialog pm-dialog-sm"
          labelledBy="plugin-uninstall-dialog-title"
          busy={busyId !== null}
          onClose={() => setConfirmUninstallPlugin(null)}
        >
          <header className="pm-dialog-header is-danger">
            <div className="pm-dialog-title-wrap">
              <div className="pm-dialog-icon is-danger">
                <AlertTriangle size={22} />
              </div>
              <div className="pm-dialog-title-text">
                <h2 id="plugin-uninstall-dialog-title">Desinstalar {confirmUninstallPlugin.name}?</h2>
                <p>O ícone será removido do header imediatamente.</p>
              </div>
            </div>
            <button
              type="button"
              className="pm-dialog-close"
              aria-label="Fechar"
              disabled={busyId !== null}
              onClick={() => setConfirmUninstallPlugin(null)}
            >
              <X size={17} />
            </button>
          </header>

          <div className="pm-dialog-body">
            <p style={{ margin: 0, fontSize: '0.87rem', lineHeight: 1.55, color: 'var(--muted)' }}>
              Os documentos, notas e flashcards criados por este plugin permanecem salvos na sua biblioteca.
              Você poderá baixá-lo novamente quando quiser.
            </p>
          </div>

          <footer className="pm-dialog-footer">
            <div className="pm-dialog-footer-actions">
              <button type="button" className="hub-btn sm" onClick={() => setConfirmUninstallPlugin(null)}>
                Cancelar
              </button>
              <button
                type="button"
                className="hub-btn sm pm-danger-btn"
                disabled={busyId !== null}
                onClick={async () => {
                  const target = confirmUninstallPlugin
                  setConfirmUninstallPlugin(null)
                  await handleUninstallConfirmed(target)
                }}
              >
                <Trash2 size={14} /> Desinstalar
              </button>
            </div>
          </footer>
        </Dialog>
      )}

      {configPlugin && (
        <Dialog
          className="pm-dialog"
          labelledBy="plugin-config-dialog-title"
          onClose={() => setConfigPluginId(null)}
        >
          <header className="pm-dialog-header">
            <div className="pm-dialog-title-wrap">
              <div className="pm-dialog-icon">
                <PluginIconGlyph icon={configPlugin.icon} size={22} />
              </div>
              <div className="pm-dialog-title-text">
                <h2 id="plugin-config-dialog-title">Configurar {configPlugin.name}</h2>
                <p>Preferências salvas automaticamente no dispositivo.</p>
              </div>
            </div>
            <button
              type="button"
              className="pm-dialog-close"
              aria-label="Fechar"
              onClick={() => setConfigPluginId(null)}
            >
              <X size={17} />
            </button>
          </header>

          <div className="pm-dialog-body">
            <div className="pm-field-stack">
              {configPlugin.settingsSchema.map((field) => {
                const val = configPlugin.config[field.key] ?? field.defaultValue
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
                        onClick={() => void saveConfig(configPlugin.id, { [field.key]: !checked })}
                      />
                    </div>
                  )
                }
                if (field.type === 'select') {
                  return (
                    <label key={field.key} className="pm-field-box">
                      <span>{field.label}</span>
                      <select
                        value={String(val)}
                        onChange={(e) => void saveConfig(configPlugin.id, { [field.key]: e.target.value })}
                      >
                        {field.options?.map((option) => (
                          <option key={option.value} value={option.value}>
                            {option.label}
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
                        void saveConfig(configPlugin.id, {
                          [field.key]: field.type === 'number' ? Number(e.target.value) : e.target.value
                        })
                      }
                    />
                  </label>
                )
              })}
            </div>
          </div>

          <footer className="pm-dialog-footer">
            <span className="pm-dialog-footer-hint">
              {configSavedNotice ? (
                <>
                  <CheckCircle2 size={13} style={{ color: '#10b981' }} /> Alterações salvas
                </>
              ) : (
                'Alterações aplicadas em tempo real'
              )}
            </span>
            <div className="pm-dialog-footer-actions">
              <button type="button" className="hub-btn primary sm" onClick={() => setConfigPluginId(null)}>
                Concluir
              </button>
            </div>
          </footer>
        </Dialog>
      )}

      {detailPlugin && (
        <Dialog
          className="pm-dialog pm-dialog-lg"
          labelledBy="plugin-detail-dialog-title"
          onClose={() => setDetailPlugin(null)}
        >
          <header className="pm-dialog-header">
            <div className="pm-dialog-title-wrap">
              <div className="pm-dialog-icon">
                <PluginIconGlyph icon={detailPlugin.icon} size={23} />
              </div>
              <div className="pm-dialog-title-text">
                <h2 id="plugin-detail-dialog-title">
                  {detailPlugin.name}
                  <span className="pm-version">v{detailPlugin.version}</span>
                </h2>
                <p>{detailPlugin.tagline}</p>
              </div>
            </div>
            <button
              type="button"
              className="pm-dialog-close"
              aria-label="Fechar"
              onClick={() => setDetailPlugin(null)}
            >
              <X size={17} />
            </button>
          </header>

          <div className="pm-dialog-body">
            <p style={{ margin: 0, fontSize: '0.89rem', lineHeight: 1.6, color: 'var(--text)' }}>
              {detailPlugin.description}
            </p>

            <div className="pm-detail-grid">
              <div className="pm-detail-stat">
                <small>Categoria</small>
                <strong>{CATEGORY_META[detailPlugin.category]?.label ?? detailPlugin.category}</strong>
              </div>
              <div className="pm-detail-stat">
                <small>Conectividade</small>
                <strong>
                  {detailPlugin.connectivity === 'offline'
                    ? '100% Offline'
                    : detailPlugin.connectivity === 'hybrid'
                      ? 'Híbrido (Local + Web)'
                      : 'Online (API Pública)'}
                </strong>
              </div>
              <div className="pm-detail-stat">
                <small>Licença</small>
                <strong>
                  {detailPlugin.license.spdx} · {detailPlugin.license.name}
                </strong>
              </div>
              <div className="pm-detail-stat">
                <small>Compatibilidade</small>
                <strong>
                  Win: {detailPlugin.platforms.windows} · Lin: {detailPlugin.platforms.linux} · Web:{' '}
                  {detailPlugin.platforms.web}
                </strong>
              </div>
            </div>

            {detailPlugin.modules && detailPlugin.modules.length > 0 && (
              <div className="pm-modal-section">
                <h3 className="pm-modal-section-title">
                  <Layers size={13} /> Módulos incluídos ({detailPlugin.modules.length})
                </h3>
                <div className="pm-modules">
                  {detailPlugin.modules.map((mod) => (
                    <span key={mod.id} className="pm-module-chip">
                      {mod.name}
                    </span>
                  ))}
                </div>
              </div>
            )}

            <div className="pm-modal-section">
              <h3 className="pm-modal-section-title">
                <ShieldCheck size={13} /> Permissões do manifesto
              </h3>
              <ul className="pm-perm-list">
                {detailPlugin.permissions.length === 0 ? (
                  <li className="pm-perm-item">
                    <span className="pm-perm-ico">
                      <CheckCircle2 size={13} />
                    </span>
                    <div className="pm-perm-text">
                      <strong>Sem permissões especiais</strong>
                      <span>Executa de forma totalmente isolada.</span>
                    </div>
                  </li>
                ) : (
                  detailPlugin.permissions.map((perm) => {
                    const info = formatPermission(perm)
                    return (
                      <li key={perm} className="pm-perm-item">
                        <span className="pm-perm-ico">
                          <CheckCircle2 size={13} />
                        </span>
                        <div className="pm-perm-text">
                          <strong>{info.title}</strong>
                          {info.detail && <span>{info.detail}</span>}
                        </div>
                      </li>
                    )
                  })
                )}
              </ul>
            </div>
          </div>

          <footer className="pm-dialog-footer">
            <span className="pm-dialog-footer-hint">
              {Boolean(detailPlugin.sizeBytes)
                ? `Tamanho: ${formatBytesShort(detailPlugin.sizeBytes || 0)}`
                : detailPlugin.distribution.packageName}
            </span>
            <div className="pm-dialog-footer-actions">
              <button type="button" className="hub-btn sm" onClick={() => setDetailPlugin(null)}>
                Fechar
              </button>
              {detailPlugin.installed ? (
                detailPlugin.enabled && (
                  <button
                    type="button"
                    className="hub-btn primary sm"
                    onClick={() => {
                      const target = detailPlugin
                      setDetailPlugin(null)
                      handleLaunch(target)
                    }}
                  >
                    Abrir <ArrowRight size={14} />
                  </button>
                )
              ) : (
                <button
                  type="button"
                  className="hub-btn primary sm"
                  onClick={() => {
                    const target = detailPlugin
                    setDetailPlugin(null)
                    setConfirmInstallPlugin(target)
                  }}
                >
                  <Download size={14} /> Baixar plugin
                </button>
              )}
            </div>
          </footer>
        </Dialog>
      )}

      {showCatalogConfig && (
        <Dialog
          className="pm-dialog pm-dialog-sm"
          labelledBy="plugin-catalog-dialog-title"
          onClose={() => setShowCatalogConfig(false)}
        >
          <header className="pm-dialog-header">
            <div className="pm-dialog-title-wrap">
              <div className="pm-dialog-icon">
                <Globe size={21} />
              </div>
              <div className="pm-dialog-title-text">
                <h2 id="plugin-catalog-dialog-title">Catálogo Remoto</h2>
                <p>Configure a origem dos pacotes de plugins.</p>
              </div>
            </div>
            <button
              type="button"
              className="pm-dialog-close"
              aria-label="Fechar"
              onClick={() => setShowCatalogConfig(false)}
            >
              <X size={17} />
            </button>
          </header>

          <div className="pm-dialog-body">
            <p style={{ margin: 0, fontSize: '0.84rem', lineHeight: 1.5, color: 'var(--muted)' }}>
              Informe a URL de um <code>catalog.json</code> oficial ou próprio para baixar plugins com
              verificação SHA-256. Deixe em branco para usar o padrão.
            </p>
            <label className="pm-field-box">
              <span>URL do catálogo</span>
              <input
                type="url"
                placeholder="https://plugins.cathub.app/catalog.json"
                value={catalogInput}
                onChange={(e) => setCatalogInput(e.target.value)}
              />
            </label>
          </div>

          <footer className="pm-dialog-footer">
            <div className="pm-dialog-footer-actions">
              <button
                type="button"
                className="hub-btn sm"
                onClick={async () => {
                  setCatalogInput('')
                  try {
                    await updateCatalogUrl(null)
                    setNotice('Catálogo remoto restaurado para o padrão.')
                    setShowCatalogConfig(false)
                  } catch (err) {
                    setError(err instanceof Error ? err.message : 'Falha ao restaurar catálogo.')
                  }
                }}
              >
                Restaurar padrão
              </button>
              <button
                type="button"
                className="hub-btn primary sm"
                onClick={async () => {
                  try {
                    await updateCatalogUrl(catalogInput.trim() || null)
                    setNotice('Configuração do catálogo remoto salva!')
                    setShowCatalogConfig(false)
                  } catch (err) {
                    setError(err instanceof Error ? err.message : 'URL inválida')
                  }
                }}
              >
                Salvar
              </button>
            </div>
          </footer>
        </Dialog>
      )}
    </div>
  )
}
