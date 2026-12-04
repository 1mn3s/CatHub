import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react'
import type { ReactNode } from 'react'
import { api } from '../../api'
import type { PluginRecord } from '../../plugins/sdk/types'

export type { PluginRecord } from '../../plugins/sdk/types'

export type HubSectionId = 'plugins' | 'studies' | 'calendar' | 'finance' | 'drive-vault' | 'studio'

type PluginsContextValue = {
  plugins: PluginRecord[]
  modules: PluginRecord[]
  loading: boolean
  isEnabled: (id: string) => boolean
  togglePlugin: (id: string, enabled: boolean) => Promise<void>
  updatePluginConfig: (id: string, configPatch: Record<string, unknown>) => Promise<void>
  refreshPlugins: () => Promise<void>
  openHubSection: (section: HubSectionId) => void
  openPlugin: (pluginId: string, query?: string, tab?: string) => void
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
    lifecycle: 'core',
    tier: 'core',
    icon: 'graduation',
    route: '#/studies',
    defaultEnabled: true,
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
      extractable: false,
      minCoreVersion: '1.0.0',
      sha256: null,
      catalogUrl: null
    },
    statusNotes: { implemented: [], pending: [] },
    enabled: true,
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
    config: {},
    updatedAt: null
  }
]

const PluginsContext = createContext<PluginsContextValue>({
  plugins: DEFAULT_PLUGINS,
  modules: [],
  loading: false,
  isEnabled: (id) => DEFAULT_PLUGINS.some((p) => p.id === id && p.enabled),
  togglePlugin: async () => {},
  updatePluginConfig: async () => {},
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
  }
})

export function PluginsProvider({
  enabled = true,
  onOpenSection,
  onOpenPlugin,
  children
}: {
  enabled?: boolean
  onOpenSection: (section: HubSectionId) => void
  onOpenPlugin?: (pluginId: string, query?: string, tab?: string) => void
  children: ReactNode
}) {
  const [plugins, setPlugins] = useState<PluginRecord[]>(DEFAULT_PLUGINS)
  const [modules, setModules] = useState<PluginRecord[]>([])
  const [loading, setLoading] = useState(false)

  const refreshPlugins = useCallback(async () => {
    if (!enabled) return
    setLoading(true)
    try {
      const res = await api<{ plugins: PluginRecord[]; modules?: PluginRecord[] }>('/plugins')
      if (Array.isArray(res.plugins) && res.plugins.length > 0) {
        setPlugins(res.plugins)
      }
      if (Array.isArray(res.modules)) {
        setModules(res.modules)
      }
    } catch {
      // Keep defaults when offline or unauthenticated
    } finally {
      setLoading(false)
    }
  }, [enabled])

  useEffect(() => {
    void refreshPlugins()
  }, [refreshPlugins])

  const togglePlugin = useCallback(async (id: string, nextEnabled: boolean) => {
    setPlugins((prev) => prev.map((p) => (p.id === id ? { ...p, enabled: nextEnabled } : p)))
    setModules((prev) => prev.map((m) => (m.id === id ? { ...m, enabled: nextEnabled } : m)))
    try {
      const res = await api<{ plugin: PluginRecord }>(`/plugins/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        body: JSON.stringify({ enabled: nextEnabled })
      })
      setPlugins((prev) => prev.map((p) => (p.id === id ? res.plugin : p)))
      setModules((prev) => prev.map((m) => (m.id === id ? res.plugin : m)))
    } catch (err) {
      setPlugins((prev) => prev.map((p) => (p.id === id ? { ...p, enabled: !nextEnabled } : p)))
      setModules((prev) => prev.map((m) => (m.id === id ? { ...m, enabled: !nextEnabled } : m)))
      throw err
    }
  }, [])

  const updatePluginConfig = useCallback(
    async (id: string, configPatch: Record<string, unknown>) => {
      const res = await api<{ plugin: PluginRecord }>(`/plugins/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        body: JSON.stringify({ config: configPatch })
      })
      setPlugins((prev) => prev.map((p) => (p.id === id ? res.plugin : p)))
      setModules((prev) => prev.map((m) => (m.id === id ? res.plugin : m)))
    },
    []
  )

  const isEnabled = useCallback(
    (id: string) =>
      plugins.some((p) => p.id === id && p.enabled) ||
      modules.some((m) => m.id === id && m.enabled),
    [plugins, modules]
  )

  const openPlugin = useCallback(
    (pluginId: string, query?: string, tab?: string) => {
      if (pluginId === 'studies' || pluginId === 'calendar' || pluginId === 'finance' || pluginId === 'drive-vault') {
        onOpenSection(pluginId)
        return
      }
      // Redireciona automaticamente submódulo individual para sua Suíte na aba correta
      const subMod = modules.find((m) => m.id === pluginId)
      const targetId = subMod?.suiteId ?? pluginId
      const targetTab = subMod?.suiteId ? (tab ?? pluginId) : tab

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

  const value = useMemo<PluginsContextValue>(
    () => ({
      plugins,
      modules,
      loading,
      isEnabled,
      togglePlugin,
      updatePluginConfig,
      refreshPlugins,
      openHubSection: onOpenSection,
      openPlugin
    }),
    [plugins, modules, loading, isEnabled, togglePlugin, updatePluginConfig, refreshPlugins, onOpenSection, openPlugin]
  )

  return <PluginsContext.Provider value={value}>{children}</PluginsContext.Provider>
}

export function usePlugins() {
  return useContext(PluginsContext)
}
