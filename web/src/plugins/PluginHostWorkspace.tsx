import { lazy, Suspense, useCallback, useEffect, useMemo, useState } from 'react'
import type { ComponentType } from 'react'
import { usePlugins } from '../features/plugins/PluginsContext'
import { LoadingState } from '../components/LoadingState'
import { PLUGIN_LOADERS } from './registry'
import { createPluginHost, fetchResourcesApi } from './sdk/host'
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
  initialQuery?: string
  theme: 'light' | 'dark'
  onTheme: () => void
  onSettings: () => void
  onBackToHub: () => void
  onOpenPlugin: (id: string, query?: string) => void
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
  initialQuery = '',
  theme,
  onTheme,
  onSettings,
  onBackToHub,
  onOpenPlugin,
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
  const { plugins, updatePluginConfig } = usePlugins()
  const plugin = useMemo(() => plugins.find((p) => p.id === pluginId) ?? null, [plugins, pluginId])
  const [resources, setResources] = useState<ResourceView[]>([])
  const [toast, setToast] = useState<{ text: string; tone: 'info' | 'ok' | 'error' } | null>(null)

  const refreshResources = useCallback(async () => {
    try {
      const res = await fetchResourcesApi(pluginId)
      setResources(res.resources)
    } catch {
      // Offline or unauthenticated fallback
    }
  }, [pluginId])

  useEffect(() => {
    void refreshResources()
  }, [refreshResources])

  // Poll while any resource for this plugin is actively downloading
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

  const PluginComponent = getLazyPluginComponent(pluginId)

  if (!plugin || !PluginComponent) {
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

  return (
    <PluginFrame
      plugin={plugin}
      config={plugin.config}
      onSaveConfig={(patch) => updatePluginConfig(plugin.id, patch)}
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
      <Suspense fallback={<LoadingState label={`Carregando ${plugin.name}…`} />}>
        <PluginComponent
          plugin={plugin}
          config={plugin.config}
          saveConfig={(patch) => updatePluginConfig(plugin.id, patch)}
          resources={resources}
          host={host}
        />
      </Suspense>
    </PluginFrame>
  )
}
