import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { api } from '../../api'
import { ENABLE_LEGACY_SYNC_PROVIDERS } from '../github-sync/flags'
import { SCIENCE_SUITE_TABS } from './scienceAliases'
import type { PluginRecord } from '../../plugins/sdk/types'

export type { PluginRecord } from '../../plugins/sdk/types'

export type HubSectionId = 'plugins' | 'studies' | 'calendar' | 'finance' | 'drive-vault' | 'studio' | 'gallery'

type PluginsContextValue = {
  plugins: PluginRecord[]
  modules: PluginRecord[]
  activePluginId: string | null
  catalogUrl: string | null
  loading: boolean
  error: string
  refreshCatalog: () => Promise<void>
  isEnabled: (id: string) => boolean
  togglePlugin: (id: string, enabled: boolean) => Promise<void>
  updatePluginConfig: (id: string, configPatch: Record<string, unknown>) => Promise<void>
  installPlugin: (id: string, overrideUrl?: string) => Promise<PluginRecord>
  importPluginFile: (file: File) => Promise<PluginRecord>
  uninstallPlugin: (id: string) => Promise<void>
  updateCatalogUrl: (url: string | null) => Promise<void>
  refreshPlugins: () => Promise<void>
  openHubSection: (section: HubSectionId) => void
  openPlugin: (pluginId: string, query?: string, tab?: string) => void
  openPluginsSettings: () => void
}

const CORE_PLATFORMS = {
  windows: 'full' as const,
  linux: 'full' as const,
  web: 'full' as const,
  android: 'full' as const
}

const DEFAULT_PLUGINS: PluginRecord[] = [
  {
    id: 'studies',
    name: 'Estudos',
    shortName: 'Estudos',
    tagline: 'Painel de aprendizagem, Pomodoro, trilhas, plano de estudos e exercícios',
    description:
      'Unifica o Painel de Aprendizagem e o Planejamento de Estudos em um único plugin modular.',
    category: 'productivity',
    version: '1.0.0',
    lifecycle: 'stable',
    tier: 'featured',
    icon: 'graduation',
    route: '#/studies',
    defaultEnabled: false,
    connectivity: 'offline',
    platforms: CORE_PLATFORMS,
    license: { spdx: 'MIT', name: 'CatHub Core MIT', redistributionNotes: 'Módulo nativo.' },
    dependencies: [],
    permissions: ['storage'],
    capabilities: [],
    integrations: ['notes', 'flashcards', 'planner'],
    settingsSchema: [],
    resourceIds: [],
    distribution: {
      packageName: '@cathub/core-studies',
      extractable: true,
      minCoreVersion: '1.0.0',
      sha256: null,
      catalogUrl: null
    },
    statusNotes: { implemented: [], pending: [] },
    enabled: false,
    installed: false,
    installKind: 'catalog',
    config: {},
    updatedAt: null
  },
  {
    id: 'calendar',
    name: 'Agenda Conectada',
    shortName: 'Agenda',
    tagline: 'Receba eventos do Google Agenda, Outlook e iCal (somente leitura)',
    description:
      'Conecte links iCal (.ics) do Google Agenda, Outlook ou Apple Calendar em modo somente leitura.',
    category: 'integrations',
    version: '1.0.0',
    lifecycle: 'core',
    tier: 'core',
    icon: 'calendar',
    route: '#/calendar',
    defaultEnabled: true,
    readOnly: true,
    connectivity: 'hybrid',
    platforms: CORE_PLATFORMS,
    license: { spdx: 'MIT', name: 'CatHub Core MIT', redistributionNotes: 'Módulo nativo.' },
    dependencies: [],
    permissions: ['network', 'storage'],
    capabilities: [],
    integrations: ['planner', 'sync'],
    settingsSchema: [],
    resourceIds: [],
    distribution: {
      packageName: '@cathub/core-calendar',
      extractable: true,
      minCoreVersion: '1.0.0',
      sha256: null,
      catalogUrl: null
    },
    statusNotes: { implemented: [], pending: [] },
    enabled: true,
    installed: true,
    installKind: 'core',
    config: {},
    updatedAt: null
  },
  {
    id: 'finance',
    name: 'Gestão Financeira',
    shortName: 'Financeiro',
    tagline: 'Contas, cartões, lançamentos parcelados, orçamentos e metas',
    description: 'Controle financeiro completo integrado ao CatHub.',
    category: 'finance',
    version: '1.0.0',
    lifecycle: 'core',
    tier: 'core',
    icon: 'wallet',
    route: '#/finance',
    defaultEnabled: true,
    connectivity: 'offline',
    platforms: CORE_PLATFORMS,
    license: { spdx: 'MIT', name: 'CatHub Core MIT', redistributionNotes: 'Módulo nativo.' },
    dependencies: [],
    permissions: ['storage'],
    capabilities: [],
    integrations: ['sync'],
    settingsSchema: [],
    resourceIds: [],
    distribution: {
      packageName: '@cathub/core-finance',
      extractable: true,
      minCoreVersion: '1.0.0',
      sha256: null,
      catalogUrl: null
    },
    statusNotes: { implemented: [], pending: [] },
    enabled: true,
    installed: true,
    installKind: 'core',
    config: {},
    updatedAt: null
  },
  {
    id: 'drive-vault',
    name: 'Cofre Google Drive',
    shortName: 'Drive',
    tagline: 'Backup e pastas no Google Drive com criptografia ponta-a-ponta (AES-256-GCM)',
    description: 'Criptografia local antes de enviar qualquer arquivo ao Google Drive.',
    category: 'integrations',
    version: '1.0.0',
    lifecycle: 'core',
    tier: 'core',
    icon: 'cloud-lock',
    route: '#/drive-vault',
    defaultEnabled: true,
    connectivity: 'hybrid',
    platforms: CORE_PLATFORMS,
    license: { spdx: 'MIT', name: 'CatHub Core MIT', redistributionNotes: 'Módulo nativo.' },
    dependencies: [],
    permissions: ['network', 'filesystem', 'storage'],
    capabilities: [],
    integrations: ['notes', 'sync'],
    settingsSchema: [],
    resourceIds: [],
    distribution: {
      packageName: '@cathub/core-drive-vault',
      extractable: true,
      minCoreVersion: '1.0.0',
      sha256: null,
      catalogUrl: null
    },
    statusNotes: { implemented: [], pending: [] },
    enabled: true,
    installed: true,
    installKind: 'core',
    config: {},
    updatedAt: null
  }
]

const PluginsContext = createContext<PluginsContextValue>({
  plugins: DEFAULT_PLUGINS,
  modules: [],
  activePluginId: null,
  catalogUrl: null,
  loading: false,
  error: '',
  refreshCatalog: async () => {},
  isEnabled: (id) => DEFAULT_PLUGINS.some((p) => p.id === id && p.enabled),
  togglePlugin: async () => {},
  updatePluginConfig: async () => {},
  installPlugin: async () => DEFAULT_PLUGINS[0],
  importPluginFile: async () => DEFAULT_PLUGINS[0],
  uninstallPlugin: async () => {},
  updateCatalogUrl: async () => {},
  refreshPlugins: async () => {},
  openHubSection: (section) => {
    window.location.hash = `#/${section}`
  },
  openPlugin: (pluginId, query, tab) => {
    const qs = new URLSearchParams()
    if (tab) qs.set('tab', tab)
    if (query) qs.set('q', query)
    const suffix = qs.toString()
    window.location.hash = suffix
      ? `#/plugins/${encodeURIComponent(pluginId)}?${suffix}`
      : `#/plugins/${encodeURIComponent(pluginId)}`
  },
  openPluginsSettings: () => {
    window.location.hash = '#/plugins'
  }
})

export function PluginsProvider({
  enabled = true,
  activePluginId = null,
  onOpenSection,
  onOpenPlugin,
  onOpenPluginsSettings,
  children
}: {
  enabled?: boolean
  activePluginId?: string | null
  onOpenSection: (section: HubSectionId) => void
  onOpenPlugin?: (pluginId: string, query?: string, tab?: string) => void
  onOpenPluginsSettings?: () => void
  children: ReactNode
}) {
  const [plugins, setPlugins] = useState<PluginRecord[]>(DEFAULT_PLUGINS)
  const [modules, setModules] = useState<PluginRecord[]>([])
  const [catalogUrl, setCatalogUrl] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const generation = useRef(0)
  const configQueues = useRef(new Map<string, Promise<void>>())
  const pendingConfigs = useRef(new Map<string, Array<{ token: object; patch: Record<string, unknown> }>>())
  const savedConfigs = useRef(new Map<string, Record<string, unknown>>())

  const refreshPlugins = useCallback(async () => {
    if (!enabled) return
    const request = ++generation.current
    setLoading(true)
    setError('')
    try {
      const res = await api<{
        plugins: PluginRecord[]
        modules?: PluginRecord[]
        catalogSettings?: { catalogUrl: string | null }
      }>('/plugins')
      if (request !== generation.current) return
      if (Array.isArray(res.plugins) && res.plugins.length > 0) {
        setPlugins(res.plugins)
      }
      if (Array.isArray(res.modules)) {
        setModules(res.modules)
      }
      if (res.catalogSettings) {
        setCatalogUrl(res.catalogSettings.catalogUrl)
      }
    } catch (error) {
      if (request === generation.current) setError(error instanceof Error ? error.message : 'Não foi possível carregar os plugins.')
    } finally {
      if (request === generation.current) setLoading(false)
    }
  }, [enabled])

  useEffect(() => {
    if (!enabled) { generation.current++; setPlugins(DEFAULT_PLUGINS); setModules([]); setCatalogUrl(null); setError(''); setLoading(false); return }
    void refreshPlugins()
  }, [enabled, refreshPlugins])

  const togglePlugin = useCallback(async (id: string, nextEnabled: boolean) => {
    setPlugins((prev) => prev.map((p) => (p.id === id ? { ...p, enabled: nextEnabled } : p)))
    try {
      const res = await api<{ plugin: PluginRecord }>(`/plugins/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        body: JSON.stringify({ enabled: nextEnabled })
      })
      setPlugins((prev) => prev.map((p) => (p.id === id ? { ...p, ...res.plugin } : p)))
      setModules(previous => previous.map(module => module.suiteId === id ? { ...module, enabled: nextEnabled && module.installed === true } : module))
      void api<{ modules: PluginRecord[] }>('/plugins/modules').then(response => setModules(response.modules)).catch(error => setError(error instanceof Error ? error.message : 'Não foi possível atualizar as ferramentas.'))
    } catch (err) {
      setPlugins((prev) => prev.map((p) => (p.id === id ? { ...p, enabled: !nextEnabled } : p)))
      throw err
    }
  }, [])

  const updatePluginConfig = useCallback((id: string, configPatch: Record<string, unknown>) => {
    const token = {}
    pendingConfigs.current.set(id, [...(pendingConfigs.current.get(id) || []), { token, patch: configPatch }])
    const pending = () => Object.assign({}, ...(pendingConfigs.current.get(id) || []).map(item => item.patch)) as Record<string, unknown>
    setPlugins(previous => previous.map(plugin => {
      if (plugin.id !== id) return plugin
      if (!savedConfigs.current.has(id)) savedConfigs.current.set(id, plugin.config)
      return { ...plugin, config: { ...plugin.config, ...configPatch } }
    }))
    const previous = configQueues.current.get(id) || Promise.resolve()
    const task = previous.catch(() => {}).then(async () => {
      try {
      const res = await api<{ plugin: PluginRecord }>(`/plugins/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        body: JSON.stringify({ config: configPatch })
      })
      savedConfigs.current.set(id, res.plugin.config)
      pendingConfigs.current.set(id, (pendingConfigs.current.get(id) || []).filter(item => item.token !== token))
      setPlugins((prev) => prev.map((p) => (p.id === id ? { ...p, ...res.plugin, config: { ...res.plugin.config, ...pending() } } : p)))
      } catch (error) {
        pendingConfigs.current.set(id, (pendingConfigs.current.get(id) || []).filter(item => item.token !== token))
        setPlugins(previous => previous.map(plugin => plugin.id === id ? { ...plugin, config: { ...(savedConfigs.current.get(id) || {}), ...pending() } } : plugin))
        throw error
      }
    })
    configQueues.current.set(id, task)
    void task.finally(() => { if (configQueues.current.get(id) === task) { configQueues.current.delete(id); savedConfigs.current.delete(id); pendingConfigs.current.delete(id) } }).catch(() => {})
    return task
  }, [])

  const refreshCatalog = useCallback(async () => { await api('/plugins/refresh-catalog', { method: 'POST' }); await refreshPlugins() }, [refreshPlugins])

  const installPlugin = useCallback(
    async (id: string, overrideUrl?: string) => {
      const res = await api<{ plugin: PluginRecord }>(`/plugins/${encodeURIComponent(id)}/install`, {
        method: 'POST',
        body: JSON.stringify(overrideUrl ? { url: overrideUrl } : {})
      })
      await refreshPlugins()
      return res.plugin
    },
    [refreshPlugins]
  )

  const importPluginFile = useCallback(
    async (file: File) => {
      const form = new FormData()
      form.append('file', file)
      const res = await api<{ plugin: PluginRecord }>('/plugins/import', {
        method: 'POST',
        body: form
      })
      await refreshPlugins()
      return res.plugin
    },
    [refreshPlugins]
  )

  const uninstallPlugin = useCallback(
    async (id: string) => {
      await api(`/plugins/${encodeURIComponent(id)}/uninstall`, { method: 'DELETE' })
      await refreshPlugins()
    },
    [refreshPlugins]
  )

  const updateCatalogUrl = useCallback(async (nextUrl: string | null) => {
    const res = await api<{ settings: { catalogUrl: string | null } }>('/plugins/catalog-settings', {
      method: 'PATCH',
      body: JSON.stringify({ catalogUrl: nextUrl })
    })
    setCatalogUrl(res.settings.catalogUrl)
  }, [])

  const isEnabled = useCallback(
    (id: string) => {
      if (!ENABLE_LEGACY_SYNC_PROVIDERS && id === 'drive-vault') return false
      return (
        plugins.some((p) => p.id === id && p.enabled && p.installed !== false) ||
        modules.some((m) => m.id === id && m.enabled && m.installed === true)
      )
    },
    [plugins, modules]
  )

  const openPlugin = useCallback(
    (pluginId: string, query?: string, tab?: string) => {
      if (pluginId === 'studies' || pluginId === 'calendar' || pluginId === 'finance' || pluginId === 'drive-vault') {
        onOpenSection(pluginId)
        return
      }
      const subMod = modules.find((m) => m.id === pluginId)
      const legacyTab = SCIENCE_SUITE_TABS[pluginId]
      const targetId = subMod?.suiteId ?? (legacyTab ? 'catstem' : pluginId)
      const targetTab = subMod?.suiteId ? (tab ?? pluginId) : tab ?? legacyTab
      if (onOpenPlugin) {
        onOpenPlugin(targetId, query, targetTab)
      } else {
        const qs = new URLSearchParams()
        if (targetTab) qs.set('tab', targetTab)
        if (query) qs.set('q', query)
        const suffix = qs.toString()
        window.location.hash = suffix
          ? `#/plugins/${encodeURIComponent(targetId)}?${suffix}`
          : `#/plugins/${encodeURIComponent(targetId)}`
      }
    },
    [modules, onOpenSection, onOpenPlugin]
  )

  const openPluginsSettings = useCallback(() => {
    if (onOpenPluginsSettings) {
      onOpenPluginsSettings()
    } else {
      onOpenSection('plugins')
    }
  }, [onOpenPluginsSettings, onOpenSection])

  const visiblePlugins = useMemo(
    () =>
      ENABLE_LEGACY_SYNC_PROVIDERS ? plugins : plugins.filter((p) => p.id !== 'drive-vault'),
    [plugins]
  )

  const value = useMemo<PluginsContextValue>(
    () => ({
      plugins: visiblePlugins,
      modules,
      activePluginId,
      catalogUrl,
      loading,
      error,
      refreshCatalog,
      isEnabled,
      togglePlugin,
      updatePluginConfig,
      installPlugin,
      importPluginFile,
      uninstallPlugin,
      updateCatalogUrl,
      refreshPlugins,
      openHubSection: onOpenSection,
      openPlugin,
      openPluginsSettings
    }),
    [
      visiblePlugins,
      modules,
      activePluginId,
      catalogUrl,
      loading,
      error,
      refreshCatalog,
      isEnabled,
      togglePlugin,
      updatePluginConfig,
      installPlugin,
      importPluginFile,
      uninstallPlugin,
      updateCatalogUrl,
      refreshPlugins,
      onOpenSection,
      openPlugin,
      openPluginsSettings
    ]
  )

  return <PluginsContext.Provider value={value}>{children}</PluginsContext.Provider>
}

export function usePlugins() {
  return useContext(PluginsContext)
}
