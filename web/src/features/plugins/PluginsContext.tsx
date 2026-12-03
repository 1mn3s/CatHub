import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react'
import type { ReactNode } from 'react'
import { api } from '../../api'

export type HubSectionId = 'plugins' | 'studies' | 'calendar' | 'finance' | 'drive-vault' | 'studio'

export type PluginRecord = {
  id: string
  name: string
  shortName: string
  tagline: string
  description: string
  category: 'productivity' | 'finance' | 'integrations'
  version: string
  icon: 'graduation' | 'calendar' | 'wallet' | 'cloud-lock'
  route: string
  defaultEnabled: boolean
  readOnly?: boolean
  capabilities: string[]
  enabled: boolean
  config: Record<string, unknown>
  updatedAt: string | null
}

type PluginsContextValue = {
  plugins: PluginRecord[]
  loading: boolean
  isEnabled: (id: string) => boolean
  togglePlugin: (id: string, enabled: boolean) => Promise<void>
  refreshPlugins: () => Promise<void>
  openHubSection: (section: HubSectionId) => void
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
    icon: 'graduation',
    route: '#/studies',
    defaultEnabled: true,
    capabilities: [],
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
    icon: 'calendar',
    route: '#/calendar',
    defaultEnabled: true,
    readOnly: true,
    capabilities: [],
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
    icon: 'wallet',
    route: '#/finance',
    defaultEnabled: true,
    capabilities: [],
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
    icon: 'cloud-lock',
    route: '#/drive-vault',
    defaultEnabled: true,
    capabilities: [],
    enabled: true,
    config: {},
    updatedAt: null
  }
]

const PluginsContext = createContext<PluginsContextValue>({
  plugins: DEFAULT_PLUGINS,
  loading: false,
  isEnabled: (id) => DEFAULT_PLUGINS.some((p) => p.id === id && p.enabled),
  togglePlugin: async () => {},
  refreshPlugins: async () => {},
  openHubSection: (section) => {
    window.location.hash = `#/${section}`
  }
})

export function PluginsProvider({
  enabled = true,
  onOpenSection,
  children
}: {
  enabled?: boolean
  onOpenSection: (section: HubSectionId) => void
  children: ReactNode
}) {
  const [plugins, setPlugins] = useState<PluginRecord[]>(DEFAULT_PLUGINS)
  const [loading, setLoading] = useState(false)

  const refreshPlugins = useCallback(async () => {
    if (!enabled) return
    setLoading(true)
    try {
      const res = await api<{ plugins: PluginRecord[] }>('/plugins')
      if (Array.isArray(res.plugins) && res.plugins.length > 0) {
        setPlugins(res.plugins)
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
    try {
      const res = await api<{ plugin: PluginRecord }>(`/plugins/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        body: JSON.stringify({ enabled: nextEnabled })
      })
      setPlugins((prev) => prev.map((p) => (p.id === id ? res.plugin : p)))
    } catch (err) {
      setPlugins((prev) => prev.map((p) => (p.id === id ? { ...p, enabled: !nextEnabled } : p)))
      throw err
    }
  }, [])

  const isEnabled = useCallback(
    (id: string) => plugins.some((p) => p.id === id && p.enabled),
    [plugins]
  )

  const value = useMemo<PluginsContextValue>(
    () => ({
      plugins,
      loading,
      isEnabled,
      togglePlugin,
      refreshPlugins,
      openHubSection: onOpenSection
    }),
    [plugins, loading, isEnabled, togglePlugin, refreshPlugins, onOpenSection]
  )

  return <PluginsContext.Provider value={value}>{children}</PluginsContext.Provider>
}

export function usePlugins() {
  return useContext(PluginsContext)
}
