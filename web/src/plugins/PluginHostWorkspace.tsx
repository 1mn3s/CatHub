import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Download, ShieldCheck, Trash2, Upload } from 'lucide-react'
import { api } from '../api'
import { usePlugins } from '../features/plugins/PluginsContext'
import { createPluginHost, fetchResourcesApi } from './sdk/host'
import { PluginFrame } from './sdk/PluginFrame'
import type { ResourceView } from './sdk/types'

const SYNCED_CSS_VARS = [
  '--bg',
  '--surface',
  '--surface2',
  '--border',
  '--text',
  '--muted',
  '--accent',
  '--accent-dim',
  '--accent-fg',
  '--danger',
  '--orange',
  '--radius-md',
  '--radius-lg'
] as const

function collectCatHubCssVars(): Record<string, string> {
  if (typeof window === 'undefined') return {}
  const computed = getComputedStyle(document.documentElement)
  const vars: Record<string, string> = {}
  for (const name of SYNCED_CSS_VARS) {
    const val = computed.getPropertyValue(name).trim()
    if (val) vars[name] = val
  }
  return vars
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => {
      const dataUrl = String(reader.result || '')
      const comma = dataUrl.indexOf(',')
      resolve(comma >= 0 ? dataUrl.slice(comma + 1) : '')
    }
    reader.onerror = () => reject(new Error('Falha ao codificar áudio gravado'))
    reader.readAsDataURL(blob)
  })
}

function base64ToFile(base64: string, name: string, type: string): File {
  const bin = atob(base64)
  const bytes = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i)
  return new File([bytes], name, { type })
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
  const { plugins, modules, togglePlugin, updatePluginConfig, installPlugin, importPluginFile, uninstallPlugin } = usePlugins()
  const iframeRef = useRef<HTMLIFrameElement | null>(null)
  const recorderRef = useRef<{ recorder: MediaRecorder; stream: MediaStream; chunks: Blob[] } | null>(null)
  const [resources, setResources] = useState<ResourceView[]>([])
  const [srcDocHtml, setSrcDocHtml] = useState<string | null>(null)
  const [frameHeight, setFrameHeight] = useState(560)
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

  const suiteModules = useMemo(() => {
    if (!plugin) return []
    const ids = new Set(plugin.modules?.map((m) => m.id) ?? [])
    return modules.filter((m) => ids.has(m.id) || m.suiteId === plugin.id)
  }, [plugin, modules])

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
    if (!plugin?.installed || !plugin.enabled || !plugin.entryUrl) {
      setSrcDocHtml(null)
      return
    }
    let cancelled = false
    setSrcDocHtml(null)
    setFrameHeight(560)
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
  }, [plugin?.id, plugin?.installed, plugin?.enabled, plugin?.entryUrl])

  useEffect(() => {
    return () => {
      if (recorderRef.current) {
        try {
          if (recorderRef.current.recorder.state !== 'inactive') recorderRef.current.recorder.stop()
          recorderRef.current.stream.getTracks().forEach((t) => t.stop())
        } catch {}
        recorderRef.current = null
      }
    }
  }, [plugin?.id, plugin?.enabled])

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

  const buildContextPayload = useCallback(() => {
    if (!plugin) return null
    return {
      apiVersion: 2,
      plugin,
      modules: suiteModules,
      config: plugin.config,
      resources,
      theme,
      cssVars: collectCatHubCssVars(),
      initialQuery,
      initialTab
    }
  }, [plugin, suiteModules, resources, theme, initialQuery, initialTab])

  // Sync live context + theme/CSS vars whenever theme, config, resources, or tab changes
  useEffect(() => {
    const payload = buildContextPayload()
    if (!payload) return
    iframeRef.current?.contentWindow?.postMessage(
      { channel: 'cathub-plugin-v1', type: 'context', payload },
      '*'
    )
  }, [buildContextPayload])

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
        height?: number
      }
      if (!msg || msg.channel !== 'cathub-plugin-v1') return

      if (msg.type === 'resize' && typeof msg.height === 'number' && Number.isFinite(msg.height)) {
        setFrameHeight(Math.max(460, Math.min(4800, Math.round(msg.height))))
        return
      }

      if (msg.type === 'handshake') {
        const payload = buildContextPayload()
        if (payload) {
          win.postMessage({ channel: 'cathub-plugin-v1', type: 'init', payload }, '*')
        }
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
          case 'listNotes': {
            if (!allowedPerms.has('notes:read')) throw new Error('Permissão notes:read não declarada no manifesto')
            const q = typeof p.query === 'string' && p.query.trim() ? `?q=${encodeURIComponent(p.query.trim())}` : ''
            const data = await api<{ pages: Array<{ id: string; title: string; preview?: string }> }>(`/pages${q}`)
            reply((data.pages || []).slice(0, 50).map((pg) => ({ id: pg.id, title: pg.title, preview: pg.preview })))
            break
          }
          case 'readNote': {
            if (!allowedPerms.has('notes:read')) throw new Error('Permissão notes:read não declarada no manifesto')
            const pageId = String(p.id || '').trim()
            if (!pageId) throw new Error('ID da nota obrigatório')
            const res = await fetch(`/api/pages/${encodeURIComponent(pageId)}/export/md`, { credentials: 'same-origin' })
            if (!res.ok) throw new Error('Nota não encontrada')
            const markdown = await res.text()
            const meta = await api<{ page: { id: string; title: string } }>(`/pages/${encodeURIComponent(pageId)}`)
            reply({ id: meta.page.id, title: meta.page.title, markdown })
            break
          }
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
          case 'runtimeRequest': {
            const rawPath = String(p.path || '').trim()
            const method = String(p.method || 'GET').toUpperCase()
            if (!rawPath.startsWith('/plugin-runtime/')) {
              throw new Error('Rota de runtime não autorizada')
            }
            if (rawPath.startsWith('/plugin-runtime/network/') && !allowedPerms.has('network')) {
              throw new Error('Permissão network não declarada no manifesto')
            }
            if (rawPath.startsWith('/plugin-runtime/terminal/') && !allowedPerms.has('process')) {
              throw new Error('Permissão process não declarada no manifesto')
            }
            reply(
              await api(rawPath, {
                method,
                ...(typeof p.body === 'string' && method !== 'GET' ? { body: p.body } : {})
              })
            )
            break
          }
          case 'getCapabilities':
            reply(await host.getCapabilities())
            break
          case 'loadInstalledResourceText':
            if (!allowedPerms.has('storage') && !allowedPerms.has('filesystem')) {
              throw new Error('Permissão storage/filesystem não declarada no manifesto')
            }
            reply(await host.loadInstalledResourceText(String(p.resourceId || '')))
            break
          case 'uploadAttachment': {
            if (!allowedPerms.has('attachments:write')) {
              throw new Error('Permissão attachments:write não declarada no manifesto')
            }
            const file = base64ToFile(
              String(p.base64 || ''),
              String(p.name || 'attachment.png'),
              String(p.type || 'image/png')
            )
            reply(await host.uploadAttachment(file))
            break
          }
          case 'openNote':
            host.openNote(String(p.pageId || ''))
            reply({ ok: true })
            break
          case 'openResourceManager':
            host.openResourceManager()
            reply({ ok: true })
            break
          case 'setActiveTab':
            onTabChange?.(String(p.tab || ''))
            reply({ ok: true })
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
          case 'startAudioRecording': {
            if (!allowedPerms.has('microphone')) throw new Error('Permissão microphone não declarada no manifesto')
            if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
              throw new Error('Gravação de áudio não suportada neste navegador.')
            }
            if (recorderRef.current) {
              recorderRef.current.stream.getTracks().forEach((t) => t.stop())
              recorderRef.current = null
            }
            const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
            const chunks: Blob[] = []
            const recorder = new MediaRecorder(stream)
            recorder.ondataavailable = (ev) => {
              if (ev.data && ev.data.size > 0) chunks.push(ev.data)
            }
            recorder.start()
            recorderRef.current = { recorder, stream, chunks }
            reply({ ok: true })
            break
          }
          case 'stopAudioRecording': {
            if (!allowedPerms.has('microphone')) throw new Error('Permissão microphone não declarada no manifesto')
            const active = recorderRef.current
            if (!active) throw new Error('Nenhuma gravação ativa.')
            recorderRef.current = null
            const blob = await new Promise<Blob>((resolve, reject) => {
              active.recorder.onstop = () => {
                active.stream.getTracks().forEach((t) => t.stop())
                resolve(new Blob(active.chunks, { type: active.recorder.mimeType || 'audio/webm' }))
              }
              active.recorder.onerror = () => {
                active.stream.getTracks().forEach((t) => t.stop())
                reject(new Error('Erro ao finalizar gravação de áudio.'))
              }
              if (active.recorder.state === 'inactive') {
                active.stream.getTracks().forEach((t) => t.stop())
                resolve(new Blob(active.chunks, { type: active.recorder.mimeType || 'audio/webm' }))
              } else {
                active.recorder.stop()
              }
            })
            const base64 = await blobToBase64(blob)
            reply({ base64, mimeType: blob.type || 'audio/webm' })
            break
          }
          default:
            throw new Error(`Método RPC desconhecido: ${msg.method}`)
        }
      } catch (err) {
        reply(undefined, err instanceof Error ? err.message : 'Erro na execução da ponte CatHub')
      }
    }

    window.addEventListener('message', onMessage)
    return () => window.removeEventListener('message', onMessage)
  }, [plugin, buildContextPayload, host, updatePluginConfig, onTabChange])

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

      {plugin.installed && !plugin.enabled ? (
        <section className="hub-card eco-stack">
          <h3 style={{ margin: 0 }}>Plugin desativado</h3>
          <p className="plugin-desc">
            Este plugin está instalado neste dispositivo, mas foi desativado na Central de Plugins. Ative-o para voltar a executá-lo em sandbox.
          </p>
          <div className="hub-actions">
            <button
              type="button"
              className="hub-btn primary"
              disabled={busy}
              onClick={async () => {
                setBusy(true)
                setError('')
                try {
                  await togglePlugin(plugin.id, true)
                } catch (err) {
                  setError(err instanceof Error ? err.message : 'Falha ao ativar plugin.')
                } finally {
                  setBusy(false)
                }
              }}
            >
              Ativar plugin
            </button>
            <button type="button" className="hub-btn sm danger-ghost" disabled={busy} onClick={() => void handleUninstall()}>
              <Trash2 size={14} /> Desinstalar
            </button>
          </div>
        </section>
      ) : plugin.installed && plugin.entryUrl ? (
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
                height: frameHeight,
                minHeight: 460,
                border: '1px solid var(--border)',
                borderRadius: 12,
                background: 'var(--bg)',
                transition: 'height 140ms ease'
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
