import { useCallback, useEffect, useRef, useState } from 'react'
import {
  Download,
  ExternalLink,
  FilePlus2,
  Film,
  ListVideo,
  NotebookPen,
  Play,
  RefreshCw,
  Square,
  Trash2,
  Upload
} from 'lucide-react'
import type { PluginViewProps } from '../../sdk/types'
import { formatBytesShort } from '../../sdk/host'
import { VideoDownloadStatus } from '../../../web/src/features/library/VideoDownloadStatus'
import type { VideoDownloadJob } from '../../../web/src/features/library/VideoDownloadStatus'

type VideoItem = {
  id: string
  title: string
  fileName: string
  mimeType: string
  size: number
  src: string
  sourceUrl: string | null
  duration: number | null
  uploader: string | null
  createdAt: string
}

type VideoCapabilities = {
  ytDlp: { available: boolean; version: string | null }
  ffmpeg: { available: boolean; version: string | null }
  installHint: string
  supportedCookieBrowsers?: string[]
}

type NoteSummary = {
  id: string
  title: string
}

type CatHubVideoBridge = {
  runtimeRequest<T>(path: string, method?: string, body?: string): Promise<T>
  listNotes(query?: string): Promise<NoteSummary[]>
  insertVideoInNote(pageId: string, video: VideoItem): Promise<{ ok: boolean }>
  createNoteWithVideo(title: string, video: VideoItem): Promise<{ id: string; title: string }>
  uploadVideoAsset(file: File, title?: string): Promise<{ video: VideoItem }>
}

function getBridge(): CatHubVideoBridge {
  return (window as unknown as { CatHub: CatHubVideoBridge }).CatHub
}

function formatDuration(sec: number | null): string {
  if (!sec || !Number.isFinite(sec)) return ''
  const h = Math.floor(sec / 3600)
  const m = Math.floor((sec % 3600) / 60)
  const s = Math.floor(sec % 60)
  if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
  return `${m}:${String(s).padStart(2, '0')}`
}

function parseUrlsInput(raw: string): string[] {
  const seen = new Set<string>()
  const out: string[] = []
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim()
    if (!trimmed || !/^https?:\/\//i.test(trimmed)) continue
    if (!seen.has(trimmed)) {
      seen.add(trimmed)
      out.push(trimmed)
    }
  }
  return out
}

export default function CatVideoView({ config, host }: PluginViewProps) {
  const [caps, setCaps] = useState<VideoCapabilities | null>(null)
  const [videos, setVideos] = useState<VideoItem[]>([])
  const [notes, setNotes] = useState<NoteSummary[]>([])
  const [selectedNoteId, setSelectedNoteId] = useState('')
  const [urlInput, setUrlInput] = useState('')
  const [title, setTitle] = useState('')
  const [quality, setQuality] = useState(String(config.defaultQuality || '720'))
  const [cookiesFromBrowser, setCookiesFromBrowser] = useState('')
  const [search, setSearch] = useState('')
  const [previewId, setPreviewId] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [status, setStatus] = useState('')
  const [error, setError] = useState('')
  const cancelQueueRef = useRef(false)
  const mounted = useRef(true)
  const [downloadJob, setDownloadJob] = useState<VideoDownloadJob | null>(null)
  const [now, setNow] = useState(Date.now())

  useEffect(() => {
    mounted.current = true
    return () => { mounted.current = false }
  }, [])

  useEffect(() => {
    if (!downloadJob) return
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [Boolean(downloadJob)])

  const activeJobIdRef = useRef<string | null>(null)
  const pollDownload = useCallback(async (initialJob: VideoDownloadJob & { video?: VideoItem }) => {
    const bridge = getBridge()
    let job = initialJob
    let transientErrors = 0
    activeJobIdRef.current = job.id
    try {
      while (mounted.current) {
        setDownloadJob(job)
        if (job.state === 'cancelled') throw new Error('Download cancelado.')
        if (job.state === 'failed') throw new Error(job.error || 'Falha ao baixar vídeo.')
        if (job.state === 'completed') return job.video || null
        await new Promise((resolve) => setTimeout(resolve, 1000))
        if (!mounted.current) return null
        try {
          const result = await bridge.runtimeRequest<{ download: typeof job }>(
            `/plugin-runtime/video/downloads/${encodeURIComponent(job.id)}`, 'GET'
          )
          job = result.download
          transientErrors = 0
        } catch (pollErr) {
          transientErrors++
          if (transientErrors >= 3) throw pollErr
        }
      }
      return null
    } finally {
      if (activeJobIdRef.current === initialJob.id) activeJobIdRef.current = null
    }
  }, [])

  const handleCancelActiveDownload = useCallback(async () => {
    cancelQueueRef.current = true
    const id = activeJobIdRef.current || downloadJob?.id
    if (!id) return
    setStatus('Cancelando download…')
    try {
      await getBridge().runtimeRequest(
        `/plugin-runtime/video/downloads/${encodeURIComponent(id)}`,
        'DELETE'
      )
    } catch { /* ignore */ }
  }, [downloadJob?.id])

  const refresh = useCallback(async () => {
    const bridge = getBridge()
    try {
      const [capRes, libRes, noteRes, jobsRes] = await Promise.all([
        bridge.runtimeRequest<VideoCapabilities>('/plugin-runtime/video/capabilities', 'GET'),
        bridge.runtimeRequest<{ videos: VideoItem[] }>('/plugin-runtime/video/library', 'GET'),
        bridge.listNotes(''),
        bridge.runtimeRequest<{ downloads: Array<VideoDownloadJob & { video?: VideoItem }> }>('/plugin-runtime/video/downloads', 'GET').catch(() => ({ downloads: [] }))
      ])
      if (!mounted.current) return
      setCaps(capRes)
      setVideos(libRes.videos || [])
      setNotes(noteRes || [])
      if (!selectedNoteId && noteRes?.length) {
        setSelectedNoteId(noteRes[0].id)
      }
      const running = (jobsRes.downloads || []).find((d) => d.state === 'running')
      if (running && !activeJobIdRef.current) {
        setBusy(true)
        setStatus('Retomando acompanhamento do download em andamento…')
        void pollDownload(running)
          .then((video) => {
            if (!mounted.current) return
            if (video) {
              setVideos((prev) => [video, ...prev.filter((v) => v.id !== video.id)])
              host.notify('Vídeo salvo no armazenamento local do CatHub!', 'ok')
            }
          })
          .catch((e) => {
            if (mounted.current) setError(e instanceof Error ? e.message : 'Download interrompido.')
          })
          .finally(() => {
            if (mounted.current) {
              setDownloadJob(null)
              setStatus('')
              setBusy(false)
            }
          })
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Falha ao carregar biblioteca de vídeos.')
    }
  }, [selectedNoteId, pollDownload, host])

  useEffect(() => {
    void refresh()
  }, [])

  const parsedUrls = parseUrlsInput(urlInput)

  const handleResolvePlaylist = async () => {
    const firstUrl = parsedUrls[0]
    if (!firstUrl) {
      setError('Cole a URL de uma playlist primeiro.')
      return
    }
    setBusy(true)
    setError('')
    setStatus('Lendo vídeos da playlist…')
    try {
      const res = await getBridge().runtimeRequest<{
        title: string | null
        items: Array<{ url: string; title: string }>
      }>(
        '/plugin-runtime/video/resolve',
        'POST',
        JSON.stringify({
          url: firstUrl,
          limit: 20,
          cookiesFromBrowser: cookiesFromBrowser || undefined
        })
      )
      if (!res.items.length) {
        setError('Nenhum vídeo encontrado nessa playlist.')
      } else {
        setUrlInput(res.items.map((item) => item.url).join('\n'))
        host.notify(`${res.items.length} vídeo(s) carregado(s) na fila!`, 'ok')
      }
      setStatus('')
    } catch (e) {
      setStatus('')
      setError(e instanceof Error ? e.message : 'Não foi possível ler a playlist.')
    } finally {
      setBusy(false)
    }
  }

  const handleDownload = async (event: React.FormEvent) => {
    event.preventDefault()
    const queue = parseUrlsInput(urlInput)
    if (!queue.length) {
      setError('Cole ao menos uma URL válida começando com http:// ou https://.')
      return
    }
    cancelQueueRef.current = false
    setBusy(true)
    setError('')
    const bridge = getBridge()
    let succeeded = 0
    const failedUrls: string[] = []
    let lastError = ''

    try {
      for (let index = 0; index < queue.length; index++) {
        if (!mounted.current) return
        if (cancelQueueRef.current) {
          failedUrls.push(...queue.slice(index))
          lastError = 'Fila interrompida após o vídeo atual. Os links restantes foram preservados.'
          break
        }
        const currentUrl = queue[index]
        setStatus(
          queue.length === 1
            ? 'Baixando vídeo para o armazenamento local do CatHub…'
            : `Baixando vídeo ${index + 1} de ${queue.length}…`
        )
        try {
          setDownloadJob(null)
          const res = await bridge.runtimeRequest<{ download: VideoDownloadJob & { video?: VideoItem } }>(
            '/plugin-runtime/video/downloads',
            'POST',
            JSON.stringify({
              url: currentUrl,
              title: queue.length === 1 ? title.trim() || undefined : undefined,
              quality,
              cookiesFromBrowser: cookiesFromBrowser || undefined
            })
          )
          const video = await pollDownload(res.download)
          if (!mounted.current) return
          if (!video) throw new Error('O download terminou sem retornar um vídeo.')
          succeeded++
          setVideos((prev) => [video, ...prev.filter((v) => v.id !== video.id)])
        } catch (e) {
          failedUrls.push(currentUrl)
          lastError = e instanceof Error ? e.message : 'Falha ao baixar vídeo.'
        } finally {
          if (mounted.current) setDownloadJob(null)
        }
      }

      if (failedUrls.length) {
        setUrlInput(failedUrls.join('\n'))
        setError(
          succeeded > 0
            ? `${succeeded} vídeo(s) baixado(s), mas ${failedUrls.length} falhou(aram): ${lastError}`
            : lastError
        )
      } else {
        setUrlInput('')
        setTitle('')
      }
      if (succeeded > 0) {
        host.notify(
          succeeded === 1
            ? 'Vídeo salvo no armazenamento local do CatHub!'
            : `${succeeded} vídeos salvos no CatHub!`,
          'ok'
        )
      }
    } finally {
      if (mounted.current) {
        setStatus('')
        setBusy(false)
      }
      cancelQueueRef.current = false
    }
  }

  const handleLocalUpload = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(event.target.files || [])
    event.target.value = ''
    if (!files.length) return
    setBusy(true)
    setError('')
    const bridge = getBridge()
    let uploaded = 0
    try {
      for (let i = 0; i < files.length; i++) {
        const file = files[i]
        setStatus(
          files.length === 1
            ? `Enviando "${file.name}" para o armazenamento local…`
            : `Enviando ${i + 1} de ${files.length}: "${file.name}"…`
        )
        const res = await bridge.uploadVideoAsset(
          file,
          files.length === 1 ? title.trim() || undefined : undefined
        )
        uploaded++
        setVideos((prev) => [res.video, ...prev.filter((v) => v.id !== res.video.id)])
      }
      setTitle('')
      host.notify(
        uploaded === 1
          ? 'Vídeo salvo na biblioteca!'
          : `${uploaded} vídeos enviados para a biblioteca!`,
        'ok'
      )
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Falha ao enviar vídeo local.')
    } finally {
      setStatus('')
      setBusy(false)
    }
  }

  const handleInsertIntoNote = async (video: VideoItem) => {
    if (!selectedNoteId) {
      setError('Selecione uma nota de destino ou clique em "Nova nota com vídeo".')
      return
    }
    try {
      await getBridge().insertVideoInNote(selectedNoteId, video)
      host.notify(`Vídeo "${video.title}" inserido na nota!`, 'ok')
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Falha ao inserir vídeo na nota.')
    }
  }

  const handleCreateNoteWithVideo = async (video: VideoItem) => {
    try {
      await getBridge().createNoteWithVideo(video.title, video)
      host.notify(`Nova nota criada com "${video.title}"!`, 'ok')
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Falha ao criar nota com vídeo.')
    }
  }

  const handleDelete = async (video: VideoItem) => {
    try {
      await getBridge().runtimeRequest(`/plugin-runtime/video/${encodeURIComponent(video.id)}`, 'DELETE')
      setVideos((prev) => prev.filter((v) => v.id !== video.id))
      if (previewId === video.id) setPreviewId(null)
      host.notify(`Vídeo "${video.title}" removido do armazenamento local.`, 'info')
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Falha ao remover vídeo.')
    }
  }

  const filtered = videos.filter((v) => {
    const q = search.trim().toLowerCase()
    if (!q) return true
    return (
      v.title.toLowerCase().includes(q) ||
      v.fileName.toLowerCase().includes(q) ||
      (v.uploader || '').toLowerCase().includes(q)
    )
  })

  return (
    <div className="eco-stack">
      <section className="hub-card eco-stack">
        <div className="hub-card-head">
          <h3>
            <Film size={16} /> CatVideo — Download & Vídeos nas Notas
          </h3>
          <div className="hub-actions">
            <span className={`hub-badge ${caps?.ytDlp.available ? 'ok' : 'warn'}`}>
              yt-dlp: {caps?.ytDlp.available ? caps.ytDlp.version || 'Detectado' : 'Não instalado'}
            </span>
            <span className={`hub-badge ${caps?.ffmpeg.available ? 'ok' : ''}`}>
              FFmpeg: {caps?.ffmpeg.available ? 'Ativo' : 'Opcional'}
            </span>
            <button type="button" className="hub-btn sm" onClick={() => void refresh()} disabled={busy}>
              <RefreshCw size={14} /> Atualizar
            </button>
          </div>
        </div>

        <p style={{ margin: 0, fontSize: '0.84rem', color: 'var(--muted)' }}>
          Baixe vídeos únicos, vários links em lote (um por linha) ou playlists inteiras para manter cópias
          offline no CatHub (até 4 GB por vídeo). Também funciona em páginas com vídeo embutido, links diretos
          e uploads locais múltiplos.
        </p>

        {caps && !caps.ytDlp.available && (
          <div className="hub-alert" style={{ padding: '10px 12px', borderRadius: 10, border: '1px solid var(--border)', background: 'var(--surface2)' }}>
            <strong>Dica para YouTube/Instagram/TikTok/Vimeo:</strong> instale o <code>yt-dlp</code> com{' '}
            <code>{caps.installHint}</code>. Links diretos (<code>.mp4</code>, <code>.webm</code>, <code>.mkv</code>),
            páginas com vídeo HTML5 e arquivos locais já funcionam sem ele.
          </div>
        )}

        {error && (
          <div className="hub-alert error" role="alert">
            {error}
          </div>
        )}
        {status && (
          <div className="hub-alert" role="status" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
            <span>{status}</span>
            {busy && parsedUrls.length > 1 && (
              <button
                type="button"
                className="hub-btn sm"
                onClick={() => {
                  cancelQueueRef.current = true
                  setStatus('Cancelando após o vídeo atual…')
                }}
              >
                <Square size={12} /> Parar fila
              </button>
            )}
          </div>
        )}
        {downloadJob && (
          <VideoDownloadStatus
            job={downloadJob}
            now={now}
            onCancel={() => void handleCancelActiveDownload()}
          />
        )}

        <form onSubmit={handleDownload} className="eco-stack">
          <div className="hub-form-grid">
            <label className="hub-field" style={{ gridColumn: '1 / -1' }}>
              <span>URL(s) do vídeo — cole um link ou vários (um por linha) para baixar em lote</span>
              <textarea
                rows={3}
                required
                disabled={busy}
                placeholder={'https://www.youtube.com/watch?v=...\nhttps://vimeo.com/...\nhttps://.../video.mp4'}
                value={urlInput}
                onChange={(e) => setUrlInput(e.target.value)}
                style={{ width: '100%', resize: 'vertical', fontFamily: 'inherit' }}
              />
            </label>
            <label className="hub-field">
              <span>Título personalizado (opcional, para vídeo único)</span>
              <input
                type="text"
                disabled={busy || parsedUrls.length > 1}
                placeholder="Usa o título original do vídeo se vazio"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
              />
            </label>
            <label className="hub-field">
              <span>Qualidade máxima</span>
              <select value={quality} disabled={busy} onChange={(e) => setQuality(e.target.value)}>
                <option value="480">480p (leve)</option>
                <option value="720">720p (HD)</option>
                <option value="1080">1080p (Full HD)</option>
                <option value="best">Melhor disponível</option>
              </select>
            </label>
            <label className="hub-field">
              <span>Cookies do navegador (opcional, para vídeos restritos)</span>
              <select
                value={cookiesFromBrowser}
                disabled={busy || !caps?.ytDlp.available}
                onChange={(e) => setCookiesFromBrowser(e.target.value)}
              >
                <option value="">Não usar cookies</option>
                <option value="chrome">Google Chrome</option>
                <option value="edge">Microsoft Edge</option>
                <option value="firefox">Mozilla Firefox</option>
                <option value="brave">Brave</option>
                <option value="opera">Opera</option>
                <option value="vivaldi">Vivaldi</option>
              </select>
            </label>
          </div>
          <div className="hub-actions">
            <button type="submit" className="hub-btn primary" disabled={busy}>
              <Download size={14} />{' '}
              {busy
                ? 'Processando…'
                : parsedUrls.length > 1
                  ? `Baixar ${parsedUrls.length} vídeos em lote`
                  : 'Baixar vídeo para o CatHub'}
            </button>
            {caps?.ytDlp.available && parsedUrls.length === 1 && (
              <button
                type="button"
                className="hub-btn"
                disabled={busy}
                onClick={() => void handleResolvePlaylist()}
                title="Extrair lista de vídeos de uma playlist para a fila"
              >
                <ListVideo size={14} /> Extrair playlist
              </button>
            )}
            <label className="hub-btn" style={{ cursor: busy ? 'not-allowed' : 'pointer' }}>
              <Upload size={14} /> Enviar vídeo(s) local(is)
              <input
                type="file"
                multiple
                accept="video/mp4,video/webm,video/quicktime,video/ogg,video/x-matroska,.mp4,.webm,.mov,.m4v,.ogv,.mkv"
                hidden
                disabled={busy}
                onChange={handleLocalUpload}
              />
            </label>
          </div>
        </form>
      </section>

      <section className="hub-card eco-stack">
        <div className="hub-card-head">
          <h3>Biblioteca local de vídeos ({videos.length})</h3>
          <div className="hub-actions">
            <input
              type="search"
              placeholder="Buscar vídeo salvo…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              style={{ minWidth: 180 }}
            />
            {notes.length > 0 && (
              <select
                aria-label="Nota de destino"
                value={selectedNoteId}
                onChange={(e) => setSelectedNoteId(e.target.value)}
                style={{ maxWidth: 240 }}
              >
                {notes.map((n) => (
                  <option key={n.id} value={n.id}>
                    Nota: {n.title || 'Sem título'}
                  </option>
                ))}
              </select>
            )}
          </div>
        </div>

        {filtered.length === 0 ? (
          <p style={{ margin: 0, color: 'var(--muted)', fontSize: '0.86rem' }}>
            Nenhum vídeo salvo ainda. Cole um ou mais links acima ou envie arquivos locais para começar.
          </p>
        ) : (
          <div className="eco-stack">
            {filtered.map((video) => (
              <div
                key={video.id}
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 10,
                  padding: '12px 14px',
                  borderRadius: 10,
                  border: '1px solid var(--border)',
                  background: 'var(--surface2)'
                }}
              >
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 12,
                    flexWrap: 'wrap'
                  }}
                >
                  <div style={{ minWidth: 0, flex: '1 1 240px' }}>
                    <div style={{ fontWeight: 600, fontSize: '0.92rem' }}>{video.title}</div>
                    <div style={{ fontSize: '0.78rem', color: 'var(--muted)', display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 3 }}>
                      <span>{formatBytesShort(video.size)}</span>
                      {video.duration ? <span>· {formatDuration(video.duration)}</span> : null}
                      {video.uploader ? <span>· {video.uploader}</span> : null}
                      {video.sourceUrl ? (
                        <a href={video.sourceUrl} target="_blank" rel="noopener noreferrer" style={{ display: 'inline-flex', alignItems: 'center', gap: 3 }}>
                          <ExternalLink size={12} /> Fonte original
                        </a>
                      ) : null}
                    </div>
                  </div>
                  <div className="hub-actions">
                    <button
                      type="button"
                      className="hub-btn sm"
                      onClick={() => setPreviewId((cur) => (cur === video.id ? null : video.id))}
                    >
                      <Play size={14} /> {previewId === video.id ? 'Ocultar' : 'Assistir'}
                    </button>
                    <a
                      href={video.src.replace('?inline=1', '')}
                      download={video.fileName}
                      className="hub-btn sm"
                      title="Baixar arquivo de vídeo para este computador"
                      style={{ textDecoration: 'none' }}
                    >
                      <Download size={14} /> Salvar
                    </a>
                    {notes.length > 0 && (
                      <button
                        type="button"
                        className="hub-btn sm primary"
                        onClick={() => void handleInsertIntoNote(video)}
                      >
                        <NotebookPen size={14} /> Inserir na nota
                      </button>
                    )}
                    <button
                      type="button"
                      className="hub-btn sm"
                      onClick={() => void handleCreateNoteWithVideo(video)}
                    >
                      <FilePlus2 size={14} /> Nova nota
                    </button>
                    <button
                      type="button"
                      className="hub-btn sm danger"
                      onClick={() => void handleDelete(video)}
                      title="Remover vídeo do armazenamento local"
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                </div>
                {previewId === video.id && (
                  <video
                    src={video.src}
                    controls
                    preload="metadata"
                    style={{ width: '100%', maxHeight: 360, borderRadius: 8, background: '#000' }}
                  />
                )}
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  )
}
