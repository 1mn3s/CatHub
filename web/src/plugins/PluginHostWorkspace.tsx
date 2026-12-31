import { fetchWithProfile } from '../api'
import { writePrivateText } from '../features/security/browserVault'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { AlertTriangle, Download, Puzzle, RefreshCw, ShieldCheck, Trash2, Upload, X } from 'lucide-react'
import { api } from '../api'
import { Dialog } from '../components/Dialog'
import { uploadWorkspaceAsset } from '../features/library/fileImport'
import { audioSessionManager } from '../features/audio/audioSessionManager'
import type { AudioSourceKind, CaptureEngineKind } from '../features/audio/audioSessionManager'
import { usePlugins } from '../features/plugins/PluginsContext'
import { SCIENCE_SUITE_TABS } from '../features/plugins/scienceAliases'
import { createPluginHost, fetchResourcesApi } from './sdk/host'
import { PluginIconGlyph } from './sdk/icons'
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
  const [reloadNonce, setReloadNonce] = useState(0)
  const [confirmUninstall, setConfirmUninstall] = useState(false)

  const plugin = useMemo(() => {
    const direct = plugins.find((p) => p.id === pluginId)
    if (direct) return direct
    if (SCIENCE_SUITE_TABS[pluginId]) return plugins.find(p => p.id === 'catstem') ?? null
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
  }, [plugin?.id, plugin?.installed, plugin?.enabled, plugin?.entryUrl, reloadNonce])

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
      initialTab: initialTab ?? (pluginId !== plugin.id ? SCIENCE_SUITE_TABS[pluginId] ?? pluginId : undefined)
    }
  }, [plugin, pluginId, suiteModules, resources, theme, initialQuery, initialTab])

  // Sync live context + theme/CSS vars whenever theme, config, resources, or tab changes
  useEffect(() => {
    const payload = buildContextPayload()
    if (!payload) return
    iframeRef.current?.contentWindow?.postMessage(
      { channel: 'cathub-plugin-v1', type: 'context', payload },
      '*'
    )
  }, [buildContextPayload])

  // Forward live CatAudio recording & playback state updates only when CatAudio iframe is open
  useEffect(() => {
    if (!plugin || (plugin.id !== 'cataudio' && plugin.id !== 'catmediastudio') || !srcDocHtml) return
    const unsubRec = audioSessionManager.subscribeRecording((snap) => {
      iframeRef.current?.contentWindow?.postMessage(
        { channel: 'cathub-plugin-v1', type: 'audioRecordingState', payload: snap },
        '*'
      )
    })
    const unsubPlay = audioSessionManager.subscribePlayback((snap) => {
      iframeRef.current?.contentWindow?.postMessage(
        { channel: 'cathub-plugin-v1', type: 'audioPlaybackState', payload: snap },
        '*'
      )
    })
    return () => {
      unsubRec()
      unsubPlay()
    }
  }, [plugin, srcDocHtml])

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
            const res = await fetchWithProfile(`/api/pages/${encodeURIComponent(pageId)}/export/md`, { credentials: 'same-origin' })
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
            if (
              rawPath.startsWith('/plugin-runtime/video/') &&
              !allowedPerms.has('network') &&
              !allowedPerms.has('attachments:write')
            ) {
              throw new Error('Permissão network/attachments:write não declarada no manifesto')
            }
            if (
              rawPath.startsWith('/plugin-runtime/audio/') &&
              !allowedPerms.has('microphone') &&
              !allowedPerms.has('storage')
            ) {
              throw new Error('Permissão microphone/storage não declarada no manifesto')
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
          case 'insertVideoInNote': {
            if (!allowedPerms.has('notes:write')) {
              throw new Error('Permissão notes:write não declarada no manifesto')
            }
            const pageId = String(p.pageId || '').trim()
            const video = (p.video && typeof p.video === 'object' ? p.video : {}) as Record<string, unknown>
            const src = typeof video.src === 'string' ? video.src.trim() : ''
            if (!pageId || !/^\/api\/workspace\/assets\/[a-z0-9_-]{1,100}(\?inline=1)?$/i.test(src)) {
              throw new Error('Nota ou vídeo inválido para inserção')
            }
            const nodes = [
              {
                type: 'video',
                attrs: {
                  src,
                  title: typeof video.title === 'string' ? video.title.slice(0, 200) : 'Vídeo',
                  sourceUrl: typeof video.sourceUrl === 'string' ? video.sourceUrl : null,
                  caption: '',
                  mimeType: typeof video.mimeType === 'string' ? video.mimeType : 'video/mp4',
                  width: 100
                }
              },
              { type: 'paragraph' }
            ]
            try {
              await writePrivateText('cathub.pending-editor-insert', JSON.stringify({ nodes, documentId: pageId }), sessionStorage)
            } catch {}
            host.openNote(pageId)
            reply({ ok: true, pageId })
            break
          }
          case 'createNoteWithVideo': {
            if (!allowedPerms.has('notes:write')) {
              throw new Error('Permissão notes:write não declarada no manifesto')
            }
            const video = (p.video && typeof p.video === 'object' ? p.video : {}) as Record<string, unknown>
            const src = typeof video.src === 'string' ? video.src.trim() : ''
            if (!/^\/api\/workspace\/assets\/[a-z0-9_-]{1,100}(\?inline=1)?$/i.test(src)) {
              throw new Error('Vídeo inválido para criação de nota')
            }
            const title =
              (typeof p.title === 'string' && p.title.trim()) ||
              (typeof video.title === 'string' && video.title.trim()) ||
              'Nota com vídeo'
            const created = await api<{ page: { id: string; title: string } }>('/pages', {
              method: 'POST',
              body: JSON.stringify({
                title: title.slice(0, 160),
                content: {
                  type: 'doc',
                  content: [
                    {
                      type: 'video',
                      attrs: {
                        src,
                        title: typeof video.title === 'string' ? video.title.slice(0, 200) : title.slice(0, 200),
                        sourceUrl: typeof video.sourceUrl === 'string' ? video.sourceUrl : null,
                        caption: '',
                        mimeType: typeof video.mimeType === 'string' ? video.mimeType : 'video/mp4',
                        width: 100
                      }
                    },
                    { type: 'paragraph' }
                  ]
                }
              })
            })
            onNoteCreated?.(created.page.id)
            host.openNote(created.page.id)
            reply({ id: created.page.id, title: created.page.title })
            break
          }
          case 'uploadVideoAsset': {
            if (!allowedPerms.has('attachments:write')) {
              throw new Error('Permissão attachments:write não declarada no manifesto')
            }
            const fileName = String(p.name || 'video.mp4')
            const fileType = String(p.type || 'video/mp4')
            const file =
              p.file instanceof File
                ? p.file
                : p.file instanceof Blob
                  ? new File([p.file], fileName, { type: p.file.type || fileType })
                  : base64ToFile(String(p.base64 || ''), fileName, fileType)
            const attachment = await uploadWorkspaceAsset(file)
            const assetId = attachment.href.split('/').pop() || ''
            const reg = await api<{ video: unknown }>('/plugin-runtime/video/register', {
              method: 'POST',
              body: JSON.stringify({
                assetId,
                title: typeof p.title === 'string' && p.title.trim() ? p.title.trim() : file.name.replace(/\.[^.]+$/, ''),
                mimeType: file.type || undefined
              })
            })
            reply(reg)
            break
          }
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
          case 'audioListDevices': {
            if (!allowedPerms.has('microphone')) throw new Error('Permissão microphone não declarada no manifesto')
            reply(await audioSessionManager.listBrowserAudioDevices())
            break
          }
          case 'audioRequestMicPermission': {
            if (!allowedPerms.has('microphone')) throw new Error('Permissão microphone não declarada no manifesto')
            reply(await audioSessionManager.requestMicrophonePermission())
            break
          }
          case 'audioStartSession': {
            if (!allowedPerms.has('microphone')) throw new Error('Permissão microphone não declarada no manifesto')
            reply(
              await audioSessionManager.startRecording({
                title: typeof p.title === 'string' ? p.title : undefined,
                source: (['mic', 'system', 'both'].includes(String(p.source)) ? String(p.source) : 'mic') as AudioSourceKind,
                captureEngine: (['browser', 'pipewire', 'pulseaudio', 'dshow', 'wasapi'].includes(String(p.captureEngine))
                  ? String(p.captureEngine)
                  : 'browser') as CaptureEngineKind,
                micDeviceId: typeof p.micDeviceId === 'string' ? p.micDeviceId : undefined,
                systemDeviceId: typeof p.systemDeviceId === 'string' ? p.systemDeviceId : undefined,
                micVolume: typeof p.micVolume === 'number' ? p.micVolume : 1,
                systemVolume: typeof p.systemVolume === 'number' ? p.systemVolume : 1,
                bitrateKbps: typeof p.bitrateKbps === 'number' ? p.bitrateKbps : 64
              })
            )
            break
          }
          case 'audioPauseSession': {
            if (!allowedPerms.has('microphone')) throw new Error('Permissão microphone não declarada no manifesto')
            reply(await audioSessionManager.pauseRecording())
            break
          }
          case 'audioResumeSession': {
            if (!allowedPerms.has('microphone')) throw new Error('Permissão microphone não declarada no manifesto')
            reply(await audioSessionManager.resumeRecording())
            break
          }
          case 'audioStopSession': {
            if (!allowedPerms.has('microphone')) throw new Error('Permissão microphone não declarada no manifesto')
            reply(await audioSessionManager.stopRecording(typeof p.title === 'string' ? p.title : undefined))
            break
          }
          case 'audioSetVolumes': {
            if (!allowedPerms.has('microphone')) throw new Error('Permissão microphone não declarada no manifesto')
            reply(audioSessionManager.setVolumes(Number(p.micVolume ?? 1), Number(p.systemVolume ?? 1)))
            break
          }
          case 'audioAddLiveMarker': {
            if (!allowedPerms.has('microphone')) throw new Error('Permissão microphone não declarada no manifesto')
            reply(await audioSessionManager.addLiveMarker(typeof p.label === 'string' ? p.label : undefined))
            break
          }
          case 'audioGetRecordingState': {
            reply(audioSessionManager.getRecordingSnapshot())
            break
          }
          case 'audioPlay': {
            reply(
              await audioSessionManager.playRecording(
                String(p.recordingId || ''),
                String(p.title || 'Gravação'),
                typeof p.startSec === 'number' ? p.startSec : undefined,
                typeof p.durationSec === 'number' ? p.durationSec : undefined
              )
            )
            break
          }
          case 'audioPause': {
            reply(audioSessionManager.pausePlayback())
            break
          }
          case 'audioSeek': {
            reply(audioSessionManager.seekPlayback(Number(p.timeSec || 0)))
            break
          }
          case 'audioSetRate': {
            reply(audioSessionManager.setPlaybackRate(Number(p.rate || 1)))
            break
          }
          case 'audioStopPlayback': {
            reply(audioSessionManager.stopPlayback())
            break
          }
          case 'audioGetPlaybackState': {
            reply(audioSessionManager.getPlaybackSnapshot())
            break
          }
          case 'audioImportFile': {
            if (!allowedPerms.has('storage') && !allowedPerms.has('filesystem')) {
              throw new Error('Permissão storage/filesystem não declarada no manifesto')
            }
            const fileName = String(p.name || 'audio.opus')
            const fileType = String(p.type || 'audio/ogg')
            const file =
              p.file instanceof File
                ? p.file
                : p.file instanceof Blob
                  ? new File([p.file], fileName, { type: p.file.type || fileType })
                  : base64ToFile(String(p.base64 || ''), fileName, fileType)
            reply(await audioSessionManager.importAudioFile(file, typeof p.title === 'string' ? p.title : undefined))
            break
          }
          case 'audioImportModel': {
            if (!allowedPerms.has('storage') && !allowedPerms.has('filesystem')) {
              throw new Error('Permissão storage/filesystem não declarada no manifesto')
            }
            const fileName = String(p.name || 'ggml-model.bin')
            const file =
              p.file instanceof File
                ? p.file
                : p.file instanceof Blob
                  ? new File([p.file], fileName, { type: 'application/octet-stream' })
                  : base64ToFile(String(p.base64 || ''), fileName, 'application/octet-stream')
            reply(await audioSessionManager.importWhisperModel(file, typeof p.label === 'string' ? p.label : undefined))
            break
          }
          case 'audioDownloadRecording': {
            audioSessionManager.triggerRecordingDownload(
              String(p.recordingId || ''),
              typeof p.fileName === 'string' ? p.fileName : undefined
            )
            reply({ ok: true })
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
            <div className="pm-empty-state">
              <div className="pm-empty-icon">
                <Puzzle size={26} />
              </div>
              <h2>Plugin não encontrado: {pluginId}</h2>
              <p>
                Este plugin ainda não está instalado ou registrado no catálogo. Baixe-o ou importe o
                pacote em Configurações → Plugins.
              </p>
              <div className="hub-actions" style={{ justifyContent: 'center' }}>
                <button type="button" className="hub-btn sm" onClick={onLibrary}>
                  Voltar às Notas
                </button>
                <button type="button" className="hub-btn primary sm" onClick={onBackToHub}>
                  Abrir Plugins
                </button>
              </div>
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
        <section className="pm-empty-state">
          <div className="pm-empty-icon">
            <PluginIconGlyph icon={plugin.icon} size={26} />
          </div>
          <h3>Plugin pausado</h3>
          <p>
            <strong>{plugin.name}</strong> está instalado neste dispositivo, mas foi desativado.
            Ative-o novamente para voltar a executá-lo no sandbox.
          </p>
          <div className="hub-actions" style={{ justifyContent: 'center' }}>
            <button
              type="button"
              className="hub-btn primary sm"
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
            <button
              type="button"
              className="hub-btn sm danger-ghost"
              disabled={busy}
              onClick={() => setConfirmUninstall(true)}
            >
              <Trash2 size={14} /> Desinstalar
            </button>
          </div>
        </section>
      ) : plugin.installed && plugin.entryUrl ? (
        <section className="pm-stage">
          <div className="pm-stage-bar">
            <div className="pm-stage-status">
              <span className="pm-status-dot is-on" title={plugin.installedSha256 ? `SHA-256: ${plugin.installedSha256}` : 'Sandbox isolado'}>
                <i aria-hidden="true" /> Sandbox verificado
              </span>
              {plugin.installedSha256 && (
                <span className="pm-stage-hash" title={`SHA-256: ${plugin.installedSha256}`}>
                  <ShieldCheck size={12} /> {plugin.installedSha256.slice(0, 10)}
                </span>
              )}
            </div>
            <div className="pm-stage-actions">
              <button
                type="button"
                className="pm-icon-action"
                title="Recarregar plugin"
                aria-label="Recarregar plugin"
                disabled={busy}
                onClick={() => setReloadNonce((n) => n + 1)}
              >
                <RefreshCw size={14} />
              </button>
              <button
                type="button"
                className="pm-icon-action danger"
                title="Desinstalar plugin"
                aria-label="Desinstalar plugin"
                disabled={busy}
                onClick={() => setConfirmUninstall(true)}
              >
                <Trash2 size={14} />
              </button>
            </div>
          </div>
          {srcDocHtml ? (
            <iframe
              key={`${plugin.id}-${reloadNonce}`}
              ref={iframeRef}
              title={plugin.name}
              srcDoc={srcDocHtml}
              sandbox="allow-scripts allow-forms allow-downloads"
              className="pm-stage-iframe"
              style={{ height: frameHeight }}
            />
          ) : (
            <div className="pm-stage-loading" role="status">
              <div className="pm-skeleton-line wide" />
              <div className="pm-skeleton-grid">
                <div className="pm-skeleton-box" />
                <div className="pm-skeleton-box" />
              </div>
              <span>Inicializando sandbox isolado de {plugin.name}…</span>
            </div>
          )}
        </section>
      ) : (
        <section className="pm-empty-state">
          <div className="pm-empty-icon">
            <PluginIconGlyph icon={plugin.icon} size={26} />
          </div>
          <h3>Plugin ainda não baixado</h3>
          <p>
            Baixe o pacote oficial de <strong>{plugin.name}</strong> ou importe um arquivo{' '}
            <code>.cathub-plugin.json</code> para começar a usá-lo neste dispositivo.
          </p>
          <div className="hub-actions" style={{ justifyContent: 'center' }}>
            <button
              type="button"
              className="hub-btn primary sm"
              disabled={busy}
              onClick={() => void handleDownload()}
            >
              <Download size={14} /> {busy ? 'Baixando…' : `Baixar ${plugin.name}`}
            </button>
            <label className="hub-btn sm" style={{ cursor: 'pointer' }}>
              <Upload size={14} /> Importar pacote
              <input
                type="file"
                accept=".json"
                hidden
                disabled={busy}
                onChange={(e) => void handleImport(e.target.files?.[0])}
              />
            </label>
          </div>
        </section>
      )}

      {confirmUninstall && (
        <Dialog
          className="pm-dialog pm-dialog-sm"
          labelledBy="plugin-host-uninstall-title"
          busy={busy}
          onClose={() => setConfirmUninstall(false)}
        >
          <header className="pm-dialog-header is-danger">
            <div className="pm-dialog-title-wrap">
              <div className="pm-dialog-icon is-danger">
                <AlertTriangle size={21} />
              </div>
              <div className="pm-dialog-title-text">
                <h2 id="plugin-host-uninstall-title">Desinstalar {plugin.name}?</h2>
                <p>O ícone será removido do header imediatamente.</p>
              </div>
            </div>
            <button
              type="button"
              className="pm-dialog-close"
              aria-label="Fechar"
              disabled={busy}
              onClick={() => setConfirmUninstall(false)}
            >
              <X size={17} />
            </button>
          </header>
          <div className="pm-dialog-body">
            <p style={{ margin: 0, fontSize: '0.86rem', lineHeight: 1.55, color: 'var(--muted)' }}>
              Suas notas, flashcards e anexos criados continuam salvos na biblioteca. Você poderá
              reinstalar este plugin em Configurações → Plugins quando quiser.
            </p>
          </div>
          <footer className="pm-dialog-footer">
            <div className="pm-dialog-footer-actions">
              <button type="button" className="hub-btn sm" onClick={() => setConfirmUninstall(false)}>
                Cancelar
              </button>
              <button
                type="button"
                className="hub-btn sm pm-danger-btn"
                disabled={busy}
                onClick={async () => {
                  setConfirmUninstall(false)
                  await handleUninstall()
                }}
              >
                <Trash2 size={14} /> Desinstalar
              </button>
            </div>
          </footer>
        </Dialog>
      )}
    </PluginFrame>
  )
}
