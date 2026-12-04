import { Component, Suspense, lazy, useEffect, useState } from 'react'
import type { ComponentType, ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import type { CatHubPluginHost, PluginRecord, PluginViewProps, ResourceView } from './types'
import type { CatHubBridgeAPI } from './types.d'

type Context = { apiVersion?: number; plugin: PluginRecord; modules?: PluginRecord[]; config: Record<string, unknown>; resources?: ResourceView[]; theme: 'light' | 'dark'; initialQuery: string; initialTab?: string }
type Bridge = CatHubBridgeAPI & { getCapabilities(): ReturnType<CatHubPluginHost['getCapabilities']>; loadInstalledResourceText(id: string): Promise<string>; openNote(id: string): Promise<void>; openResourceManager(): Promise<void>; setActiveTab(id: string): Promise<void>; uploadAttachment(file: File): Promise<string> }
const bridge = window.CatHub as Bridge

class PluginBoundary extends Component<{ children: ReactNode }, { error: string }> {
  state = { error: '' }
  static getDerivedStateFromError(error: Error) { return { error: error.message } }
  render() { return this.state.error ? <section role="alert" className="hub-card"><h2>Não foi possível abrir esta ferramenta</h2><p>{this.state.error}</p><button className="hub-btn" onClick={() => this.setState({ error: '' })}>Tentar novamente</button></section> : this.props.children }
}

export function mountSuite(loaders: Record<string, () => Promise<{ default: ComponentType<PluginViewProps> }>>) {
  const views = Object.fromEntries(Object.entries(loaders).map(([id, loader]) => [id, lazy(loader)]))
  function Suite() {
    const [context, setContext] = useState<Context | null>(null)
    const [active, setActive] = useState('')
    const [error, setError] = useState('')
    useEffect(() => {
      let alive = true
      void bridge.ready().then(payload => {
        if (!alive) return
        const data = payload as unknown as Context
        setContext(data)
        setActive(data.initialTab && views[data.initialTab] ? data.initialTab : Object.keys(views)[0])
      })
      const receive = (event: MessageEvent) => {
        if (event.source !== window.parent || event.data?.channel !== 'cathub-plugin-v1' || event.data.type !== 'context') return
        const data = event.data.payload as Context
        setContext(data)
        if (data.initialTab && views[data.initialTab]) setActive(data.initialTab)
      }
      const rejection = (event: PromiseRejectionEvent) => { event.preventDefault(); setError(event.reason instanceof Error ? event.reason.message : 'A operação não foi concluída. Tente novamente.') }
      window.addEventListener('message', receive)
      window.addEventListener('unhandledrejection', rejection)
      return () => { alive = false; window.removeEventListener('message', receive); window.removeEventListener('unhandledrejection', rejection) }
    }, [])
    if (!context) return error ? <p role="alert">{error}</p> : <p role="status">Conectando ferramenta ao CatHub…</p>
    if ((context.apiVersion || 1) < 2) return <p role="alert">Atualize o CatHub para executar esta versão das ferramentas de plugins.</p>
    const module = context.modules?.find(item => item.id === active)
    const config = { ...module?.config }
    for (const [key, value] of Object.entries(context.config)) if (key.startsWith(`${active}.`)) config[key.slice(active.length + 1)] = value
    const host: CatHubPluginHost = {
      theme: context.theme, initialQuery: context.initialQuery,
      notify: (text, tone) => { void bridge.notify(text, tone).catch(err => setError(String(err))) },
      createNote: bridge.createNote, createFlashcard: bridge.createFlashcard, indexKnowledgeForAI: bridge.indexKnowledgeForAI,
      proxyFetch: bridge.proxyFetch, getCapabilities: bridge.getCapabilities,
      loadInstalledResourceText: bridge.loadInstalledResourceText, uploadAttachment: bridge.uploadAttachment,
      openPlugin: (id, query, tab) => { void bridge.openPlugin(id, query, tab) },
      openNote: id => { void bridge.openNote(id) }, openResourceManager: () => { void bridge.openResourceManager() }
    }
    const View = views[active]
    return <main className="plugin-suite-runtime">
      <nav className="plugin-suite-tabs" aria-label="Ferramentas da suíte">{Object.keys(views).map(id => <button key={id} type="button" className={`hub-btn ${active === id ? 'primary' : ''}`} aria-pressed={active === id} onClick={() => { setActive(id); setError(''); void bridge.setActiveTab(id) }}>{context.modules?.find(item => item.id === id)?.shortName || id}</button>)}</nav>
      {error && <div role="alert" className="hub-alert">{error}<button className="hub-btn sm" onClick={() => setError('')}>Fechar</button></div>}
      <PluginBoundary key={`${active}:${context.initialQuery}`}><Suspense fallback={<p role="status">Carregando ferramenta…</p>}>
        {View && <View plugin={module || context.plugin} config={config} resources={(context.resources || []).filter(resource => resource.pluginId === active || module?.resourceIds.includes(resource.id))} host={host} saveConfig={async patch => {
          const namespaced = Object.fromEntries(Object.entries(patch).map(([key, value]) => [`${active}.${key}`, value]))
          await bridge.saveConfig(namespaced)
          setContext(previous => previous ? { ...previous, config: { ...previous.config, ...namespaced } } : previous)
        }} />}
      </Suspense></PluginBoundary>
    </main>
  }
  createRoot(document.getElementById('root')!).render(<Suite />)
}
