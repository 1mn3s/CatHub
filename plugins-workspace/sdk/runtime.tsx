import { Component, Suspense, lazy, useEffect, useState } from 'react'
import type { ComponentType, ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import type { CatHubPluginHost, PluginRecord, PluginViewProps, ResourceView } from './types'
import type { CatHubBridgeAPI } from './types.d'

type Context = {
  apiVersion?: number
  plugin: PluginRecord
  modules?: PluginRecord[]
  config: Record<string, unknown>
  resources?: ResourceView[]
  theme: 'light' | 'dark'
  initialQuery: string
  initialTab?: string
}

type Bridge = CatHubBridgeAPI & {
  getCapabilities(): ReturnType<CatHubPluginHost['getCapabilities']>
  loadInstalledResourceText(id: string): Promise<string>
  openNote(id: string): Promise<void>
  openResourceManager(): Promise<void>
  setActiveTab(id: string): Promise<void>
  uploadAttachment(file: File): Promise<string>
}

const bridge = window.CatHub as Bridge

class PluginBoundary extends Component<{ children: ReactNode }, { error: string }> {
  state = { error: '' }
  static getDerivedStateFromError(error: Error) {
    return { error: error.message }
  }
  render() {
    if (this.state.error) {
      return (
        <section role="alert" className="plugin-suite-error-card">
          <h2>Não foi possível abrir esta ferramenta</h2>
          <p>{this.state.error}</p>
          <button type="button" className="hub-btn primary sm" onClick={() => this.setState({ error: '' })}>
            Tentar novamente
          </button>
        </section>
      )
    }
    return this.props.children
  }
}

function ToolSkeleton() {
  return (
    <div className="plugin-suite-skeleton" role="status" aria-label="Carregando ferramenta">
      <div className="pm-skeleton-line wide" />
      <div className="pm-skeleton-grid">
        <div className="pm-skeleton-box" />
        <div className="pm-skeleton-box" />
      </div>
    </div>
  )
}

export function mountSuite(
  loaders: Record<string, () => Promise<{ default: ComponentType<PluginViewProps> }>>
) {
  const toolIds = Object.keys(loaders)
  const views = Object.fromEntries(
    Object.entries(loaders).map(([id, loader]) => [id, lazy(loader)])
  )

  function Suite() {
    const [context, setContext] = useState<Context | null>(null)
    const [active, setActive] = useState('')
    const [error, setError] = useState('')

    useEffect(() => {
      let alive = true
      void bridge.ready().then((payload) => {
        if (!alive) return
        const data = payload as unknown as Context
        setContext(data)
        setActive(data.initialTab && views[data.initialTab] ? data.initialTab : toolIds[0])
      })
      const receive = (event: MessageEvent) => {
        if (
          event.source !== window.parent ||
          event.data?.channel !== 'cathub-plugin-v1' ||
          event.data.type !== 'context'
        )
          return
        const data = event.data.payload as Context
        setContext(data)
        if (data.initialTab && views[data.initialTab]) setActive(data.initialTab)
      }
      const rejection = (event: PromiseRejectionEvent) => {
        event.preventDefault()
        setError(
          event.reason instanceof Error
            ? event.reason.message
            : 'A operação não foi concluída. Tente novamente.'
        )
      }
      window.addEventListener('message', receive)
      window.addEventListener('unhandledrejection', rejection)
      return () => {
        alive = false
        window.removeEventListener('message', receive)
        window.removeEventListener('unhandledrejection', rejection)
      }
    }, [])

    // Alt+1..9 keyboard shortcuts to switch tools inside a multi-tool suite
    useEffect(() => {
      if (toolIds.length <= 1) return
      const onKey = (e: KeyboardEvent) => {
        if (!e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return
        const idx = Number(e.key) - 1
        if (idx >= 0 && idx < toolIds.length) {
          e.preventDefault()
          const nextId = toolIds[idx]
          setActive(nextId)
          setError('')
          void bridge.setActiveTab(nextId)
        }
      }
      window.addEventListener('keydown', onKey)
      return () => window.removeEventListener('keydown', onKey)
    }, [])

    if (!context) {
      return error ? (
        <div role="alert" className="hub-alert">
          {error}
        </div>
      ) : (
        <ToolSkeleton />
      )
    }

    if ((context.apiVersion || 1) < 2) {
      return (
        <div role="alert" className="hub-alert">
          Atualize o CatHub para executar esta versão das ferramentas de plugins.
        </div>
      )
    }

    const module = context.modules?.find((item) => item.id === active)
    const config = { ...module?.config }
    for (const [key, value] of Object.entries(context.config)) {
      if (key.startsWith(`${active}.`)) config[key.slice(active.length + 1)] = value
    }

    const toolResources = (context.resources || []).filter(
      (resource) => resource.pluginId === active || module?.resourceIds.includes(resource.id)
    )
    const installedResCount = toolResources.filter((r) => r.installed).length

    const host: CatHubPluginHost = {
      theme: context.theme,
      initialQuery: context.initialQuery,
      notify: (text, tone) => {
        void bridge.notify(text, tone).catch((err) => setError(String(err)))
      },
      createNote: bridge.createNote,
      createFlashcard: bridge.createFlashcard,
      indexKnowledgeForAI: bridge.indexKnowledgeForAI,
      proxyFetch: bridge.proxyFetch,
      getCapabilities: bridge.getCapabilities,
      loadInstalledResourceText: bridge.loadInstalledResourceText,
      uploadAttachment: bridge.uploadAttachment,
      openPlugin: (id, query, tab) => {
        void bridge.openPlugin(id, query, tab)
      },
      openNote: (id) => {
        void bridge.openNote(id)
      },
      openResourceManager: () => {
        void bridge.openResourceManager()
      }
    }

    const View = views[active]

    return (
      <main className="plugin-suite-runtime">
        {toolIds.length > 1 && (
          <nav className="plugin-suite-tabs" role="tablist" aria-label="Ferramentas da suíte">
            {toolIds.map((id, index) => {
              const mod = context.modules?.find((item) => item.id === id)
              const isSelected = active === id
              return (
                <button
                  key={id}
                  type="button"
                  role="tab"
                  aria-selected={isSelected}
                  className={`plugin-suite-tab ${isSelected ? 'active' : ''}`}
                  title={
                    mod?.tagline
                      ? `${mod.name} — ${mod.tagline}${index < 9 ? ` (Alt+${index + 1})` : ''}`
                      : undefined
                  }
                  onClick={() => {
                    setActive(id)
                    setError('')
                    void bridge.setActiveTab(id)
                  }}
                >
                  <span>{mod?.shortName || id}</span>
                  {index < 9 && <kbd className="plugin-suite-kbd">Alt+{index + 1}</kbd>}
                </button>
              )
            })}
          </nav>
        )}

        {(module?.tagline || toolResources.length > 0) && (
          <div className="plugin-suite-toolhead">
            <div className="plugin-suite-toolhead-info">
              <strong>{module?.name || context.plugin.name}</strong>
              {module?.tagline && <span>{module.tagline}</span>}
            </div>
            {toolResources.length > 0 && (
              <button
                type="button"
                className="hub-btn sm"
                onClick={() => host.openResourceManager()}
                title="Gerenciar recursos offline desta ferramenta"
              >
                Recursos ({installedResCount}/{toolResources.length})
              </button>
            )}
          </div>
        )}

        {error && (
          <div role="alert" className="hub-alert plugin-suite-alert">
            <span>{error}</span>
            <button type="button" className="hub-btn sm" onClick={() => setError('')}>
              Fechar
            </button>
          </div>
        )}

        <div className="plugin-suite-view" key={`${active}:${context.initialQuery}`}>
          <PluginBoundary>
            <Suspense fallback={<ToolSkeleton />}>
              {View && (
                <View
                  plugin={module || context.plugin}
                  config={config}
                  resources={toolResources}
                  host={host}
                  saveConfig={async (patch) => {
                    const namespaced = Object.fromEntries(
                      Object.entries(patch).map(([key, value]) => [`${active}.${key}`, value])
                    )
                    await bridge.saveConfig(namespaced)
                    setContext((previous) =>
                      previous ? { ...previous, config: { ...previous.config, ...namespaced } } : previous
                    )
                  }}
                />
              )}
            </Suspense>
          </PluginBoundary>
        </div>
      </main>
    )
  }

  createRoot(document.getElementById('root')!).render(<Suite />)
}
