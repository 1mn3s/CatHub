import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Download, ShieldCheck, Trash2, Upload } from 'lucide-react'
import { api } from '../api'
import { usePlugins } from '../features/plugins/PluginsContext'
import { createPluginHost, fetchResourcesApi } from './sdk/host'
import { PluginFrame } from './sdk/PluginFrame'
import type { ResourceView } from './sdk/types'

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
  const { plugins, modules, updatePluginConfig, installPlugin, importPluginFile, uninstallPlugin } = usePlugins()
  const iframeRef = useRef<HTMLIFrameElement | null>(null)
  const [resources, setResources] = useState<ResourceView[]>([])
  const [srcDocHtml, setSrcDocHtml] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [toast, setToast] = useState<{ text: string; tone: 'info' | 'ok' | 'error' } | null>(null)

  const plugin = useMemo(() => {
    const direct = plugins.find((p) => p.id === pluginId)
    if (direct) return direct
    const sub = modules.find((m) => m.id === pluginId)
    if (sub?.suiteId) return plugins.find((p) => p.id === sub.suiteId) ?? null
    return null
  }, [plugins, modules, pluginId])

  const targetPluginId = plugin?.id ?? pluginId

  const refreshResources = useCallback(async () => {
    try {
      const res = await fetchResourcesApi(targetPluginId)
      setResources(res.resources)
    } catch {}
  }, [targetPluginId])

  useEffect(() => {
    void refreshResources()
  }, [refreshResources])

  useEffect(() => {
    if (!plugin?.installed || !plugin.entryUrl) {
      setSrcDocHtml(null)
      return
    }
    let cancelled = false
    setSrcDocHtml(null)
    void api<{ html: string }>(`/plugins/installed/${encodeURIComponent(plugin.id)}/srcdoc`)
      .then((res) => {
        if (!cancelled) setSrcDocHtml(res.html)
      })
      .catch((err) => {
        if (!cancelled) setError(err instanceof Error ? err.message : 'Falha ao carregar pacote do plugin.')
      })
    return () => {
      cancelled = true
    }
  }, [plugin?.id, plugin?.installed, plugin?.entryUrl])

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

  // Sync theme changes to running sandboxed iframe
  useEffect(() => {
    iframeRef.current?.contentWindow?.postMessage(
      { channel: 'cathub-plugin-v1', type: 'theme', payload: { theme } },
      '*'
    )
  }, [theme])

  // Permission-checked postMessage RPC bridge between sandboxed plugin iframe and CatHub Core
  useEffect(() => {
    if (!plugin || !plugin.installed || !plugin.entryUrl) return
    const allowedPerms = new Set(plugin.permissions)

    const onMessage = async (event: MessageEvent) => {
      const win = iframeRef.current?.contentWindow
      if (!win || event.source !== win) return
      const msg = event.data as {
        channel?: string
        type?: string
        id?: string
        method?: string
        params?: Record<string, unknown>
      }
      if (!msg || msg.channel !== 'cathub-plugin-v1') return

      if (msg.type === 'handshake') {
        win.postMessage(
          {
            channel: 'cathub-plugin-v1',
            type: 'init',
            payload: {
              plugin: {
                id: plugin.id,
                name: plugin.name,
                version: plugin.version,
                permissions: plugin.permissions
              },
              config: plugin.config,
              theme,
              initialQuery,
              initialTab
            }
          },
          '*'
        )
        return
      }

      if (msg.type !== 'request' || !msg.id || !msg.method) return
      const reply = (result?: unknown, errMsg?: string) => {
        win.postMessage(
          { channel: 'cathub-plugin-v1', type: 'response', id: msg.id, result, error: errMsg },
          '*'
        )
      }

      try {
        const p = msg.params || {}
        switch (msg.method) {
          case 'notify':
            host.notify(String(p.text || ''), (p.tone as 'info' | 'ok' | 'error') || 'info')
            reply({ ok: true })
            break
          case 'createNote':
            if (!allowedPerms.has('notes:write')) throw new Error('Permissão notes:write não declarada no manifesto')
            reply(await host.createNote(String(p.title || ''), String(p.markdown || '')))
            break
          case 'createFlashcard':
            if (!allowedPerms.has('flashcards:write')) throw new Error('Permissão flashcards:write não declarada no manifesto')
            reply(await host.createFlashcard(String(p.front || ''), String(p.back || ''), String(p.deck || 'Plugins')))
            break
          case 'indexKnowledgeForAI':
            if (!allowedPerms.has('ai:knowledge')) throw new Error('Permissão ai:knowledge não declarada no manifesto')
            reply(
              await host.indexKnowledgeForAI({
                title: String(p.title || ''),
                extractedText: String(p.extractedText || ''),
                description: typeof p.description === 'string' ? p.description : undefined,
                kind: (p.kind as 'book' | 'pdf' | 'image') || 'book'
              })
            )
            break
          case 'proxyFetch':
            if (!allowedPerms.has('network')) throw new Error('Permissão network não declarada no manifesto')
            reply(
              await host.proxyFetch({
                url: String(p.url || ''),
                method: typeof p.method === 'string' ? p.method : 'GET',
                headers: (p.headers as Record<string, string>) || {},
                body: typeof p.body === 'string' ? p.body : undefined
              })
            )
            break
          case 'saveConfig':
            if (!allowedPerms.has('storage')) throw new Error('Permissão storage não declarada no manifesto')
            await updatePluginConfig(plugin.id, (p.patch as Record<string, unknown>) || {})
            reply({ ok: true })
            break
          case 'openPlugin':
            host.openPlugin(
              String(p.pluginId || ''),
              typeof p.query === 'string' ? p.query : undefined,
              typeof p.tab === 'string' ? p.tab : undefined
            )
            reply({ ok: true })
            break
          default:
            throw new Error(`Método RPC desconhecido: ${msg.method}`)
        }
      } catch (err) {
        reply(undefined, err instanceof Error ? err.message : 'Erro na execução da ponte CatHub')
      }
    }

    window.addEventListener('message', onMessage)
    return () => window.removeEventListener('message', onMessage)
  }, [plugin, theme, initialQuery, initialTab, host, updatePluginConfig])

  if (!plugin) {
    return (
      <div className="hub-shell">
        <main className="hub-body" id="main-content">
          <div className="hub-container">
            <div className="hub-card">
              <h2>Plugin não encontrado: {pluginId}</h2>
              <p className="plugin-desc">
                Este plugin ainda não está instalado ou registrado no catálogo. Baixe-o ou importe o pacote na Central de Plugins.
              </p>
              <button type="button" className="hub-btn primary sm" onClick={onBackToHub}>
                Ir para Central de Plugins
              </button>
            </div>
          </div>
        </main>
      </div>
    )
  }

  const handleDownload = async () => {
    setBusy(true)
    setError('')
    try {
      await installPlugin(plugin.id)
      notify(`Plugin ${plugin.name} instalado e pronto para uso!`, 'ok')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Falha ao baixar plugin.')
    } finally {
      setBusy(false)
    }
  }

  const handleImport = async (file: File | undefined) => {
    if (!file) return
    setBusy(true)
    setError('')
    try {
      const installed = await importPluginFile(file)
      notify(`Pacote "${installed.name}" instalado com verificação SHA-256!`, 'ok')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Falha ao importar pacote.')
    } finally {
      setBusy(false)
    }
  }

  const handleUninstall = async () => {
    setBusy(true)
    setError('')
    try {
      await uninstallPlugin(plugin.id)
      notify(`Plugin ${plugin.name} desinstalado.`, 'info')
      onBackToHub()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Falha ao desinstalar.')
    } finally {
      setBusy(false)
    }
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
      {error && <div className="hub-alert" role="alert">{error}</div>}

      {plugin.installed && plugin.entryUrl ? (
        <section className="hub-card eco-stack" style={{ padding: 12 }}>
          <div className="hub-card-head" style={{ marginBottom: 4 }}>
            <div className="hub-actions">
              <span className="hub-badge ok">
                <ShieldCheck size={12} /> Executando em Sandbox Isolado
              </span>
              {plugin.installedSha256 && (
                <span className="hub-badge eco-mono">SHA-256: {plugin.installedSha256.slice(0, 12)}…</span>
              )}
            </div>
            <button type="button" className="hub-btn sm danger-ghost" disabled={busy} onClick={() => void handleUninstall()}>
              <Trash2 size={14} /> Desinstalar
            </button>
          </div>
          {srcDocHtml ? (
            <iframe
              ref={iframeRef}
              title={plugin.name}
              srcDoc={srcDocHtml}
              sandbox="allow-scripts allow-forms allow-downloads"
              style={{
                width: '100%',
                minHeight: 540,
                border: '1px solid var(--border)',
                borderRadius: 12,
                background: 'var(--bg)'
              }}
            />
          ) : (
            <p className="plugin-desc" style={{ padding: 20 }}>Carregando ambiente sandbox do plugin…</p>
          )}
        </section>
      ) : (
        <section className="hub-card eco-stack">
          <h3 style={{ margin: 0 }}>Plugin ainda não baixado neste dispositivo</h3>
          <p className="plugin-desc">
            Os plugins opcionais do CatHub ficam separados do núcleo para manter o app leve. Baixe o pacote oficial
            ou importe um arquivo <code>.cathub-plugin.json</code> gerado no ambiente <code>plugins-workspace/</code>.
          </p>
          <div className="hub-actions">
            <button type="button" className="hub-btn primary" disabled={busy} onClick={() => void handleDownload()}>
              <Download size={15} /> {busy ? 'Baixando…' : `Baixar ${plugin.name}`}
            </button>
            <label className="hub-btn" style={{ cursor: 'pointer' }}>
              <Upload size={15} /> Importar pacote (.cathub-plugin.json)
              <input type="file" accept=".json" hidden disabled={busy} onChange={(e) => void handleImport(e.target.files?.[0])} />
            </label>
          </div>
        </section>
      )}
    </PluginFrame>
  )
}
