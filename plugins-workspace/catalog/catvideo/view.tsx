import { useCallback, useEffect, useState } from 'react'
import { Download, ExternalLink, FilePlus2, Film, NotebookPen, RefreshCw, Trash2, Upload } from 'lucide-react'
import type { PluginViewProps } from '../../sdk/types'
import { formatBytesShort } from '../../sdk/host'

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

export default function CatVideoView({ config, host }: PluginViewProps) {
  const [caps, setCaps] = useState<VideoCapabilities | null>(null)
  const [videos, setVideos] = useState<VideoItem[]>([])
  const [notes, setNotes] = useState<NoteSummary[]>([])
  const [selectedNoteId, setSelectedNoteId] = useState('')
  const [url, setUrl] = useState('')
  const [title, setTitle] = useState('')
  const [quality, setQuality] = useState(String(config.defaultQuality || '720'))
  const [search, setSearch] = useState('')
  const [busy, setBusy] = useState(false)
  const [status, setStatus] = useState('')
  const [error, setError] = useState('')

  const refresh = useCallback(async () => {
    const bridge = getBridge()
    try {
      const [capRes, libRes, noteRes] = await Promise.all([
        bridge.runtimeRequest<VideoCapabilities>('/plugin-runtime/video/capabilities', 'GET'),
        bridge.runtimeRequest<{ videos: VideoItem[] }>('/plugin-runtime/video/library', 'GET'),
        bridge.listNotes('')
      ])
      setCaps(capRes)
      setVideos(libRes.videos || [])
      setNotes(noteRes || [])
      if (!selectedNoteId && noteRes?.length) {
        setSelectedNoteId(noteRes[0].id)
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Falha ao carregar biblioteca de vídeos.')
    }
  }, [selectedNoteId])

  useEffect(() => {
    void refresh()
  }, [])

  const handleDownload = async (event: React.FormEvent) => {
    event.preventDefault()
    const trimmed = url.trim()
    if (!trimmed) return
    setBusy(true)
    setError('')
    setStatus('Baixando vídeo para o armazenamento local do CatHub…')
    try {
      const bridge = getBridge()
      const res = await bridge.runtimeRequest<{ video: VideoItem }>(
        '/plugin-runtime/video/download',
        'POST',
        JSON.stringify({
          url: trimmed,
          title: title.trim() || undefined,
          quality
        })
      )
      setUrl('')
      setTitle('')
      setStatus('')
      setVideos((prev) => [res.video, ...prev.filter((v) => v.id !== res.video.id)])
      host.notify(`Vídeo "${res.video.title}" salvo no CatHub!`, 'ok')
    } catch (e) {
      setStatus('')
      setError(e instanceof Error ? e.message : 'Não foi possível baixar o vídeo.')
    } finally {
      setBusy(false)
    }
  }

  const handleLocalUpload = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    setBusy(true)
    setError('')
    setStatus(`Enviando "${file.name}" para o armazenamento local…`)
    try {
      const bridge = getBridge()
      const res = await bridge.uploadVideoAsset(file, title.trim() || undefined)
      setTitle('')
      setStatus('')
      setVideos((prev) => [res.video, ...prev.filter((v) => v.id !== res.video.id)])
      host.notify(`Vídeo "${res.video.title}" salvo na biblioteca!`, 'ok')
    } catch (e) {
      setStatus('')
      setError(e instanceof Error ? e.message : 'Falha ao enviar vídeo local.')
    } finally {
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
          Baixe vídeos da sua pesquisa para manter uma cópia offline no CatHub. Com o CatVideo ativo, você também
          pode digitar <code>/video</code> ou clicar no ícone de vídeo direto no editor para baixar e embutir o
          player exatamente onde está o cursor.
        </p>

        {caps && !caps.ytDlp.available && (
          <div className="hub-alert" style={{ padding: '10px 12px', borderRadius: 10, border: '1px solid var(--border)', background: 'var(--surface2)' }}>
            <strong>Dica para YouTube/Vimeo:</strong> instale o <code>yt-dlp</code> com{' '}
            <code>{caps.installHint}</code>. Links diretos (<code>.mp4</code>, <code>.webm</code>) e arquivos
            locais já funcionam sem ele.
          </div>
        )}

        {error && (
          <div className="hub-alert error" role="alert">
            {error}
          </div>
        )}
        {status && (
          <div className="hub-alert" role="status">
            {status}
          </div>
        )}

        <form onSubmit={handleDownload} className="eco-stack">
          <div className="hub-form-grid">
            <label className="hub-field" style={{ gridColumn: '1 / -1' }}>
              <span>URL do vídeo (YouTube, Vimeo, sites suportados pelo yt-dlp ou link direto .mp4/.webm)</span>
              <input
                type="url"
                required
                disabled={busy}
                placeholder="https://www.youtube.com/watch?v=... ou https://.../video.mp4"
                value={url}
                onChange={(e) => setUrl(e.target.value)}
              />
            </label>
            <label className="hub-field">
              <span>Título personalizado (opcional)</span>
              <input
                type="text"
                disabled={busy}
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
          </div>
          <div className="hub-actions">
            <button type="submit" className="hub-btn primary" disabled={busy}>
              <Download size={14} /> {busy ? 'Processando…' : 'Baixar vídeo para o CatHub'}
            </button>
            <label className="hub-btn" style={{ cursor: busy ? 'not-allowed' : 'pointer' }}>
              <Upload size={14} /> Enviar vídeo local (.mp4 / .webm)
              <input
                type="file"
                accept="video/mp4,video/webm,video/quicktime,video/ogg,.mp4,.webm,.mov,.m4v,.ogv"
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
            Nenhum vídeo salvo ainda. Cole um link acima ou envie um arquivo local para começar.
          </p>
        ) : (
          <div className="eco-stack">
            {filtered.map((video) => (
              <div
                key={video.id}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 12,
                  flexWrap: 'wrap',
                  padding: '12px 14px',
                  borderRadius: 10,
                  border: '1px solid var(--border)',
                  background: 'var(--surface2)'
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
            ))}
          </div>
        )}
      </section>
    </div>
  )
}
