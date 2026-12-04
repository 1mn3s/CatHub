import { lazy, Suspense, useCallback, useEffect, useMemo, useState } from 'react'
import type { ComponentType } from 'react'
import { usePlugins } from '../features/plugins/PluginsContext'
import { LoadingState } from '../components/LoadingState'
import { PLUGIN_LOADERS } from './registry'
import { createPluginHost, fetchResourcesApi } from './sdk/host'
import { PluginIconGlyph } from './sdk/icons'
import { PluginFrame } from './sdk/PluginFrame'
import type { PluginViewProps, ResourceView } from './sdk/types'

const lazyCache = new Map<string, ComponentType<PluginViewProps>>()

function getLazyPluginComponent(pluginId: string): ComponentType<PluginViewProps> | null {
  const existing = lazyCache.get(pluginId)
  if (existing) return existing
  const loader = PLUGIN_LOADERS[pluginId]
  if (!loader) return null
  const Comp = lazy(loader)
  lazyCache.set(pluginId, Comp)
  return Comp
}

type Props = {
  pluginId: string
  initialTab?: string
  initialQuery?: string
  theme: 'light' | 'dark'
  onTheme: () => void
  onSettings: () => void
  onBackToHub: () => void
  onOpenPlugin: (id: string, query?: string, tab?: string) => void
  onTabChange?: (tab: string) => void
  onOpenNote: (pageId: string) => void
  onNoteCreated?: (pageId: string) => void
  onLibrary: () => void
  onCurriculum: () => void
  onDashboard: () => void
  onChat: () => void
  onFlashcards: () => void
  onGraph: () => void
  onCalendar: () => void
  onFinance: () => void
}

export function PluginHostWorkspace({
  pluginId,
  initialTab,
  initialQuery = '',
  theme,
  onTheme,
  onSettings,
  onBackToHub,
  onOpenPlugin,
  onTabChange,
  onOpenNote,
  onNoteCreated,
  onLibrary,
  onCurriculum,
  onDashboard,
  onChat,
  onFlashcards,
  onGraph,
  onCalendar,
  onFinance
}: Props) {
  const { plugins, modules, updatePluginConfig } = usePlugins()

  // Resolve either a Suite directly OR a legacy/sub-module ID redirected into its Suite
  const resolved = useMemo(() => {
    const directSuite = plugins.find((p) => p.id === pluginId)
    if (directSuite) {
      const firstModId = directSuite.modules?.[0]?.id
      const validTab =
        initialTab && directSuite.modules?.some((m) => m.id === initialTab)
          ? initialTab
          : firstModId
      return { suite: directSuite, defaultTab: validTab }
    }
    const subMod = modules.find((m) => m.id === pluginId)
    if (subMod?.suiteId) {
      const parentSuite = plugins.find((p) => p.id === subMod.suiteId) ?? null
      if (parentSuite) return { suite: parentSuite, defaultTab: subMod.id }
    }
    if (subMod) return { suite: subMod, defaultTab: subMod.id }
    return { suite: null, defaultTab: undefined }
  }, [plugins, modules, pluginId, initialTab])

  const suite = resolved.suite
  const [activeTab, setActiveTab] = useState<string | undefined>(resolved.defaultTab)
  const [resources, setResources] = useState<ResourceView[]>([])
  const [toast, setToast] = useState<{ text: string; tone: 'info' | 'ok' | 'error' } | null>(null)

  useEffect(() => {
    setActiveTab(resolved.defaultTab)
  }, [resolved.suite?.id, resolved.defaultTab])

  const targetPluginId = suite?.id ?? pluginId

  const refreshResources = useCallback(async () => {
    try {
      const res = await fetchResourcesApi(targetPluginId)
      setResources(res.resources)
    } catch {
      // Offline or unauthenticated fallback
    }
  }, [targetPluginId])

  useEffect(() => {
    void refreshResources()
  }, [refreshResources])

  useEffect(() => {
    const downloading = resources.some((r) => r.transfer?.status === 'downloading')
    if (!downloading) return
    const timer = window.setInterval(() => void refreshResources(), 1000)
    return () => window.clearInterval(timer)
  }, [resources, refreshResources])

  const notify = useCallback((text: string, tone: 'info' | 'ok' | 'error' = 'info') => {
    setToast({ text, tone })
    window.setTimeout(() => {
      setToast((curr) => (curr?.text === text ? null : curr))
    }, 4500)
  }, [])

  const host = useMemo(
    () =>
      createPluginHost({
        theme,
        initialQuery,
        onNotify: notify,
        onNoteCreated,
        onOpenNote,
        onOpenPlugin,
        onOpenResourceManager: onBackToHub
      }),
    [theme, initialQuery, notify, onNoteCreated, onOpenNote, onOpenPlugin, onBackToHub]
  )

  const currentModuleId = suite?.modules?.length
    ? (activeTab && suite.modules.some((m) => m.id === activeTab) ? activeTab : suite.modules[0].id)
    : suite?.id ?? pluginId

  const currentModuleRecord = useMemo(
    () => modules.find((m) => m.id === currentModuleId) ?? suite,
    [modules, currentModuleId, suite]
  )

  const PluginComponent = getLazyPluginComponent(currentModuleId)

  if (!suite || !PluginComponent || !currentModuleRecord) {
    return (
      <div className="hub-shell">
        <main className="hub-body" id="main-content">
          <div className="hub-container">
            <div className="hub-card">
              <h2>Plugin não encontrado: {pluginId}</h2>
              <p className="plugin-desc">
                O identificador solicitado não corresponde a nenhum módulo registrado na Central de Plugins.
              </p>
              <button type="button" className="hub-btn primary sm" onClick={onBackToHub}>
                Voltar à Central de Plugins
              </button>
            </div>
          </div>
        </main>
      </div>
    )
  }

  // Merge Suite namespaced settings (`<modId>.<key>`) into the active child module's config
  const mergedChildConfig = useMemo(() => {
    const base = { ...(currentModuleRecord.config || {}) }
    const prefix = `${currentModuleRecord.id}.`
    for (const [k, v] of Object.entries(suite.config || {})) {
      if (k.startsWith(prefix)) {
        base[k.slice(prefix.length)] = v
      }
    }
    return base
  }, [currentModuleRecord, suite.config])

  const handleSaveSuiteConfig = async (patch: Record<string, unknown>) => {
    await updatePluginConfig(suite.id, patch)
    // Also mirror `<modId>.<key>` settings onto the underlying module record for backend runtime compatibility (e.g. catterminal, catapi)
    const byMod = new Map<string, Record<string, unknown>>()
    for (const [k, v] of Object.entries(patch)) {
      const dot = k.indexOf('.')
      if (dot > 0) {
        const modId = k.slice(0, dot)
        const key = k.slice(dot + 1)
        const bucket = byMod.get(modId) ?? {}
        bucket[key] = v
        byMod.set(modId, bucket)
      }
    }
    for (const [modId, modPatch] of byMod) {
      await updatePluginConfig(modId, modPatch).catch(() => {})
    }
  }

  const handleSelectTab = (modId: string) => {
    setActiveTab(modId)
    onTabChange?.(modId)
  }

  const childResources = resources.filter((r) => r.pluginId === currentModuleRecord.id)

  return (
    <PluginFrame
      plugin={suite}
      config={suite.config}
      onSaveConfig={handleSaveSuiteConfig}
      resources={resources}
      onRefreshResources={refreshResources}
      toast={toast}
      theme={theme}
      onTheme={onTheme}
      onSettings={onSettings}
      onBackToHub={onBackToHub}
      onLibrary={onLibrary}
      onCurriculum={onCurriculum}
      onDashboard={onDashboard}
      onChat={onChat}
      onFlashcards={onFlashcards}
      onGraph={onGraph}
      onCalendar={onCalendar}
      onFinance={onFinance}
    >
      {suite.modules && suite.modules.length > 1 && (
        <div className="hub-tabs" role="tablist" aria-label={`Ferramentas em ${suite.name}`}>
          {suite.modules.map((mod) => (
            <button
              key={mod.id}
              type="button"
              role="tab"
              aria-selected={currentModuleId === mod.id}
              className={`hub-tab ${currentModuleId === mod.id ? 'active' : ''}`}
              onClick={() => handleSelectTab(mod.id)}
              title={mod.tagline}
            >
              <PluginIconGlyph icon={mod.icon} size={14} />
              <span>{mod.name}</span>
            </button>
          ))}
        </div>
      )}

      <Suspense fallback={<LoadingState label={`Carregando ${currentModuleRecord.name}…`} />}>
        <PluginComponent
          key={currentModuleRecord.id}
          plugin={currentModuleRecord}
          config={mergedChildConfig}
          saveConfig={(patch) => updatePluginConfig(currentModuleRecord.id, patch)}
          resources={childResources}
          host={host}
        />
      </Suspense>
    </PluginFrame>
  )
}
