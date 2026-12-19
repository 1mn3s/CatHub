import { useEffect, useRef, useState } from 'react'
import { Download, Film, FolderOpen, Upload, X } from 'lucide-react'
import { api } from '../../api'
import { Dialog } from '../../components/Dialog'
import { uploadWorkspaceAsset } from './fileImport'
import { VideoDownloadStatus } from './VideoDownloadStatus'
import type { VideoDownloadJob } from './VideoDownloadStatus'

export type VideoLibraryItem = {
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
}

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B'
  const units = ['B', 'KB', 'MB', 'GB']
  let i = 0
  let v = bytes
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024
    i++
  }
  return `${v.toFixed(i === 0 ? 0 : 1)} ${units[i]}`
}

function formatDuration(sec: number | null): string {
  if (!sec || !Number.isFinite(sec)) return ''
  const mins = Math.floor(sec / 60)
  const rem = Math.floor(sec % 60)
  return `${mins}:${String(rem).padStart(2, '0')}`
}

export type VideoInsertResult = {
  video: VideoLibraryItem
  width: 65 | 85 | 100
  caption: string
}

type Props = {
  open: boolean
  initialUrl?: string
  insertHint?: string
  onClose: () => void
  onInsert: (result: VideoInsertResult) => void
}

export function VideoInsertDialog({ open, initialUrl = '', insertHint, onClose, onInsert }: Props) {
  const [tab, setTab] = useState<'url' | 'upload' | 'library'>('url')
  const [url, setUrl] = useState(initialUrl)
  const [title, setTitle] = useState('')
  const [caption, setCaption] = useState('')
  const [quality, setQuality] = useState<'480' | '720' | '1080' | 'best'>('720')
  const [width, setWidth] = useState<65 | 85 | 100>(100)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [caps, setCaps] = useState<VideoCapabilities | null>(null)
  const [videos, setVideos] = useState<VideoLibraryItem[]>([])
  const [search, setSearch] = useState('')
  const [downloadJob, setDownloadJob] = useState<VideoDownloadJob | null>(null)
  const [downloading, setDownloading] = useState(false)
  const [now, setNow] = useState(Date.now())
  const mounted = useRef(true)
  const activeJobIdRef = useRef<string | null>(null)

  useEffect(() => {
    mounted.current = true
    return () => { mounted.current = false }
  }, [])

  useEffect(() => {
    if (!downloading) return
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [downloading])

  const trackDownloadJob = async (
    initialJob: VideoDownloadJob & { video?: VideoLibraryItem },
    autoInsert: boolean
  ) => {
    let job = initialJob
    let transientErrors = 0
    activeJobIdRef.current = job.id
    setBusy(true)
    setDownloading(true)
    setError('')
    try {
      while (mounted.current) {
        setDownloadJob(job)
        if (job.state === 'cancelled') throw new Error('Download cancelado.')
        if (job.state === 'failed') throw new Error(job.error || 'Falha ao baixar o vídeo.')
        if (job.state === 'completed') break
        await new Promise((resolve) => setTimeout(resolve, 1000))
        if (!mounted.current) return
        try {
          const status = await api<{ download: typeof job }>(
            `/plugin-runtime/video/downloads/${encodeURIComponent(job.id)}`,
            { cache: 'no-store' }
          )
          job = status.download
          transientErrors = 0
        } catch (pollErr) {
          transientErrors++
          if (transientErrors >= 3) throw pollErr
        }
      }
      if (!mounted.current) return
      if (!job.video) throw new Error('O download terminou sem retornar um vídeo.')
      setVideos((prev) => [job.video!, ...prev.filter((v) => v.id !== job.video!.id)])
      if (autoInsert) {
        setUrl('')
        setTitle('')
        const finalCaption = caption.trim()
        setCaption('')
        onInsert({ video: job.video, width, caption: finalCaption })
        onClose()
      }
    } catch (e) {
      if (mounted.current) {
        setError(
          `${e instanceof Error ? e.message : 'Falha ao baixar o vídeo.'} Se o acompanhamento foi interrompido, consulte a biblioteca antes de tentar novamente.`
        )
      }
    } finally {
      if (activeJobIdRef.current === initialJob.id) activeJobIdRef.current = null
      if (mounted.current) {
        setBusy(false)
        setDownloading(false)
        setDownloadJob(null)
      }
    }
  }

  const cancelActiveDownload = async () => {
    const id = activeJobIdRef.current || downloadJob?.id
    if (!id) return
    try {
      await api(`/plugin-runtime/video/downloads/${encodeURIComponent(id)}`, { method: 'DELETE' })
    } catch { /* ignore */ }
  }

  useEffect(() => {
    if (!open) return
    setError('')
    if (initialUrl) {
      setTab('url')
      setUrl(initialUrl)
    }
    let cancelled = false
    void api<VideoCapabilities>('/plugin-runtime/video/capabilities')
      .then((res) => {
        if (!cancelled) setCaps(res)
      })
      .catch(() => {})
    void api<{ videos: VideoLibraryItem[] }>('/plugin-runtime/video/library')
      .then((res) => {
        if (!cancelled) setVideos(res.videos || [])
      })
      .catch(() => {})
    void api<{ downloads: Array<VideoDownloadJob & { video?: VideoLibraryItem }> }>(
      '/plugin-runtime/video/downloads',
      { cache: 'no-store' }
    )
      .then((res) => {
        if (cancelled) return
        const running = (res.downloads || []).find((d) => d.state === 'running')
        if (running && !activeJobIdRef.current) {
          void trackDownloadJob(running, false)
        }
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [open, initialUrl])

  if (!open) return null

  const handleDownload = async (event: React.FormEvent) => {
    event.preventDefault()
    const trimmed = url.trim()
    if (!trimmed) {
      setError('Cole a URL do vídeo para baixar.')
      return
    }
    setBusy(true)
    setError('')
    setDownloading(true)
    setDownloadJob(null)
    try {
      const res = await api<{ download: VideoDownloadJob & { video?: VideoLibraryItem } }>(
        '/plugin-runtime/video/downloads',
        {
          method: 'POST',
          body: JSON.stringify({
            url: trimmed,
            title: title.trim() || undefined,
            quality
          })
        }
      )
      await trackDownloadJob(res.download, true)
    } catch (e) {
      if (mounted.current) {
        setError(
          `${e instanceof Error ? e.message : 'Falha ao baixar o vídeo.'} Se o acompanhamento foi interrompido, consulte a biblioteca antes de tentar novamente.`
        )
        setBusy(false)
        setDownloading(false)
      }
    }
  }

  const handleFileChange = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    setBusy(true)
    setError('')
    try {
      const attachment = await uploadWorkspaceAsset(file)
      const assetId = attachment.href.split('/').pop() || ''
      const res = await api<{ video: VideoLibraryItem }>('/plugin-runtime/video/register', {
        method: 'POST',
        body: JSON.stringify({
          assetId,
          title: title.trim() || file.name.replace(/\.[^.]+$/, ''),
          mimeType: file.type || undefined
        })
      })
      setTitle('')
      const finalCaption = caption.trim()
      setCaption('')
      onInsert({ video: res.video, width, caption: finalCaption })
      onClose()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Falha ao enviar vídeo local.')
    } finally {
      setBusy(false)
    }
  }

  const filteredVideos = videos.filter((v) => {
    const q = search.trim().toLowerCase()
    if (!q) return true
    return v.title.toLowerCase().includes(q) || v.fileName.toLowerCase().includes(q)
  })

  const lockClose = busy && !downloading
  return (
    <Dialog labelledBy="catvideo-dialog-title" busy={lockClose} onClose={onClose}>
      <div className="dialog-head" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 }}>
        <h2 id="catvideo-dialog-title" style={{ margin: 0, fontSize: '1.05rem', display: 'inline-flex', alignItems: 'center', gap: 8 }}>
          <Film size={18} aria-hidden="true" /> Inserir vídeo no texto (CatVideo)
        </h2>
        <button type="button" className="icon-btn sm" disabled={lockClose} onClick={onClose} aria-label="Fechar">
          <X size={16} />
        </button>
      </div>
      <div className="video-insert-tabs" role="tablist" aria-label="Origem do vídeo">
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'url'}
          className={`video-insert-tab${tab === 'url' ? ' active' : ''}`}
          onClick={() => {
            setTab('url')
            setError('')
          }}
        >
          <Download size={14} aria-hidden="true" /> Baixar por URL
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'upload'}
          className={`video-insert-tab${tab === 'upload' ? ' active' : ''}`}
          onClick={() => {
            setTab('upload')
            setError('')
          }}
        >
          <Upload size={14} aria-hidden="true" /> Arquivo local
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'library'}
          className={`video-insert-tab${tab === 'library' ? ' active' : ''}`}
          onClick={() => {
            setTab('library')
            setError('')
          }}
        >
          <FolderOpen size={14} aria-hidden="true" /> Biblioteca ({videos.length})
        </button>
      </div>

      {error && (
        <div className="alert error" role="alert" style={{ marginBottom: 10 }}>
          {error}
        </div>
      )}

      {downloading && (
        <VideoDownloadStatus
          job={downloadJob}
          now={now}
          onCancel={() => void cancelActiveDownload()}
        />
      )}

      {tab === 'url' && (
        <form className="video-insert-form" onSubmit={handleDownload}>
          <div className="video-insert-field">
            <label htmlFor="catvideo-url-input">Link do vídeo</label>
            <input
              id="catvideo-url-input"
              type="url"
              required
              disabled={busy}
              placeholder="https://www.youtube.com/watch?v=... ou link direto .mp4/.webm"
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              autoFocus
            />
          </div>
          <div className="video-insert-row">
            <div className="video-insert-field">
              <label htmlFor="catvideo-title-input">Título na nota (opcional)</label>
              <input
                id="catvideo-title-input"
                type="text"
                disabled={busy}
                placeholder="Ex.: Entrevista de campo — parte 1"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
              />
            </div>
            <div className="video-insert-field">
              <label htmlFor="catvideo-quality-select">Qualidade máx.</label>
              <select
                id="catvideo-quality-select"
                disabled={busy}
                value={quality}
                onChange={(e) => setQuality(e.target.value as '480' | '720' | '1080' | 'best')}
              >
                <option value="480">480p (leve)</option>
                <option value="720">720p (HD)</option>
                <option value="1080">1080p (Full HD)</option>
                <option value="best">Melhor disponível</option>
              </select>
            </div>
          </div>
          <div className="video-insert-row">
            <div className="video-insert-field">
              <label htmlFor="catvideo-caption-input">Legenda / anotação (opcional)</label>
              <input
                id="catvideo-caption-input"
                type="text"
                disabled={busy}
                placeholder="Ex.: Trecho importante para citar na pesquisa"
                value={caption}
                onChange={(e) => setCaption(e.target.value)}
                maxLength={500}
              />
            </div>
            <div className="video-insert-field">
              <label htmlFor="catvideo-width-select">Tamanho na nota</label>
              <select
                id="catvideo-width-select"
                disabled={busy}
                value={width}
                onChange={(e) => setWidth(Number(e.target.value) as 65 | 85 | 100)}
              >
                <option value={65}>Compacto (65%)</option>
                <option value={85}>Médio (85%)</option>
                <option value={100}>Largo (100%)</option>
              </select>
            </div>
          </div>
          {insertHint && (
            <p className="video-insert-hint">{insertHint}</p>
          )}
          {caps && !caps.ytDlp.available && (
            <p className="video-insert-hint">
              <strong>yt-dlp não detectado:</strong> links diretos (.mp4/.webm) funcionam agora.
              Para baixar do YouTube/Vimeo, instale com <code>{caps.installHint}</code>.
            </p>
          )}
          {caps && caps.ytDlp.available && (
            <p className="video-insert-hint">
              yt-dlp {caps.ytDlp.version} detectado
              {caps.ffmpeg.available ? ' + FFmpeg ativo' : ' (sem FFmpeg: usa stream único compatível)'}.
              O vídeo será salvo localmente no CatHub e inserido aqui no texto.
            </p>
          )}
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 4 }}>
            <button type="button" className="btn secondary" disabled={lockClose} onClick={onClose}>
              {downloading ? 'Fechar (continuar em segundo plano)' : 'Cancelar'}
            </button>
            <button type="submit" className="btn primary" disabled={busy}>
              <Film size={15} aria-hidden="true" />{' '}
              {busy ? 'Baixando vídeo…' : 'Baixar e inserir no texto'}
            </button>
          </div>
        </form>
      )}

      {tab === 'upload' && (
        <div className="video-insert-form">
          <div className="video-insert-field">
            <label htmlFor="catvideo-local-title">Título na nota (opcional)</label>
            <input
              id="catvideo-local-title"
              type="text"
              disabled={busy}
              placeholder="Usa o nome do arquivo se ficar em branco"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
            />
          </div>
          <div className="video-insert-field">
            <label htmlFor="catvideo-local-file">Arquivo de vídeo (.mp4, .webm, .mov, .m4v, .ogv)</label>
            <input
              id="catvideo-local-file"
              type="file"
              disabled={busy}
              accept="video/mp4,video/webm,video/quicktime,video/ogg,.mp4,.webm,.mov,.m4v,.ogv"
              onChange={handleFileChange}
            />
          </div>
          <p className="video-insert-hint">
            {busy
              ? 'Enviando vídeo para o armazenamento local do CatHub…'
              : 'O vídeo é salvo por streaming no armazenamento local e inserido diretamente nesta posição da nota.'}
          </p>
        </div>
      )}

      {tab === 'library' && (
        <div className="video-insert-form">
          <input
            type="search"
            placeholder="Filtrar vídeos já baixados…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          {filteredVideos.length === 0 ? (
            <p className="video-insert-hint">
              Nenhum vídeo salvo ainda. Baixe um vídeo por URL ou envie um arquivo local.
            </p>
          ) : (
            <div className="video-insert-list">
              {filteredVideos.map((v) => (
                <div key={v.id} className="video-insert-item">
                  <div className="video-insert-item-meta">
                    <strong title={v.title}>{v.title}</strong>
                    <span>
                      {formatBytes(v.size)}
                      {v.duration ? ` · ${formatDuration(v.duration)}` : ''}
                      {v.uploader ? ` · ${v.uploader}` : ''}
                    </span>
                  </div>
                  <button
                    type="button"
                    className="btn primary sm"
                    onClick={() => {
                      onInsert({ video: v, width, caption: '' })
                      onClose()
                    }}
                  >
                    Inserir
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </Dialog>
  )
}
