import { useEffect, useRef, useState } from 'react'
import { Camera, Copy, Film, Upload } from 'lucide-react'
import type { PluginViewProps, RuntimeCapabilities } from '../../sdk/types'
import { formatBytesShort } from '../../sdk/host'
import { buildFfmpegCommand, formatMediaDuration } from './service'

export default function CatMediaView({ config, host }: PluginViewProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null)
  const [file, setFile] = useState<File | null>(null)
  const [mediaUrl, setMediaUrl] = useState<string | null>(null)
  const [meta, setMeta] = useState<{ duration: number; width: number; height: number } | null>(null)
  const [format, setFormat] = useState(String(config.defaultFormat || 'mp3'))
  const [startSec, setStartSec] = useState('00:00:00')
  const [durationSec, setDurationSec] = useState('')
  const [frameDataUrl, setFrameDataUrl] = useState<string | null>(null)
  const [caps, setCaps] = useState<RuntimeCapabilities | null>(null)

  useEffect(() => {
    void host.getCapabilities().then(setCaps).catch(() => {})
    return () => {
      if (mediaUrl) URL.revokeObjectURL(mediaUrl)
    }
  }, [])

  const onSelectFile = (f: File | undefined) => {
    if (!f) return
    if (mediaUrl) URL.revokeObjectURL(mediaUrl)
    setFile(f)
    setMediaUrl(URL.createObjectURL(f))
    setFrameDataUrl(null)
    setMeta(null)
  }

  const captureFrame = () => {
    const video = videoRef.current
    if (!video || !video.videoWidth) return
    const canvas = document.createElement('canvas')
    canvas.width = video.videoWidth
    canvas.height = video.videoHeight
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    ctx.drawImage(video, 0, 0)
    setFrameDataUrl(canvas.toDataURL('image/png'))
    host.notify(`Quadro capturado em ${formatMediaDuration(video.currentTime)}!`, 'ok')
  }

  const ffmpegCmd = buildFfmpegCommand({
    inputName: file?.name || 'video.mp4',
    outputFormat: format,
    startSec,
    durationSec
  })

  return (
    <div className="eco-stack">
      <section className="hub-card eco-stack">
        <div className="hub-card-head">
          <h3><Film size={16} /> CatMedia — Inspetor Local & FFmpeg</h3>
          <div className="hub-actions">
            <span className={`hub-badge ${caps?.binaries.ffmpeg?.available ? 'ok' : 'warn'}`}>
              FFmpeg local: {caps?.binaries.ffmpeg?.available ? 'Detectado no sistema' : 'Não encontrado no PATH'}
            </span>
            <label className="hub-btn primary sm" style={{ cursor: 'pointer' }}>
              <Upload size={14} /> Abrir Áudio / Vídeo
              <input type="file" accept="video/*,audio/*" hidden onChange={(e) => onSelectFile(e.target.files?.[0])} />
            </label>
          </div>
        </div>

        {file && mediaUrl ? (
          <div className="eco-split">
            <div className="eco-stack">
              {file.type.startsWith('video/') ? (
                <video
                  ref={videoRef}
                  controls
                  src={mediaUrl}
                  style={{ width: '100%', maxHeight: 340, borderRadius: 10, background: '#000' }}
                  onLoadedMetadata={(e) => {
                    const v = e.currentTarget
                    setMeta({ duration: v.duration, width: v.videoWidth, height: v.videoHeight })
                  }}
                />
              ) : (
                <audio
                  controls
                  src={mediaUrl}
                  style={{ width: '100%' }}
                  onLoadedMetadata={(e) => setMeta({ duration: e.currentTarget.duration, width: 0, height: 0 })}
                />
              )}
              <div className="hub-actions">
                <span className="hub-badge">{file.name}</span>
                <span className="hub-badge">{formatBytesShort(file.size)}</span>
                {meta && <span className="hub-badge accent">{formatMediaDuration(meta.duration)}</span>}
                {meta && meta.width > 0 && <span className="hub-badge">{meta.width}×{meta.height}</span>}
                {file.type.startsWith('video/') && (
                  <button type="button" className="hub-btn sm primary" onClick={captureFrame}>
                    <Camera size={14} /> Capturar Frame PNG
                  </button>
                )}
              </div>
              {frameDataUrl && (
                <div className="eco-stack">
                  <img src={frameDataUrl} alt="Quadro capturado" style={{ maxWidth: '100%', borderRadius: 8, border: '1px solid var(--border)' }} />
                  <a href={frameDataUrl} download={`${file.name}-frame.png`} className="hub-btn sm" style={{ alignSelf: 'flex-start', textDecoration: 'none' }}>
                    Baixar Frame PNG
                  </a>
                </div>
              )}
            </div>

            <div className="eco-stack">
              <h4 style={{ margin: 0 }}>Gerador de Comando FFmpeg (Corte / Conversão)</h4>
              <div className="hub-form-grid">
                <label className="hub-field">
                  <span>Formato de saída</span>
                  <select value={format} onChange={(e) => setFormat(e.target.value)}>
                    <option value="mp3">MP3 (Extrair Áudio)</option>
                    <option value="wav">WAV (Áudio sem perda)</option>
                    <option value="mp4">MP4 (Vídeo H.264)</option>
                    <option value="webm">WebM</option>
                    <option value="gif">GIF Animado</option>
                  </select>
                </label>
                <label className="hub-field">
                  <span>Início (-ss)</span>
                  <input type="text" value={startSec} onChange={(e) => setStartSec(e.target.value)} placeholder="00:00:10" />
                </label>
                <label className="hub-field">
                  <span>Duração (-t, opcional)</span>
                  <input type="text" value={durationSec} onChange={(e) => setDurationSec(e.target.value)} placeholder="30" />
                </label>
              </div>
              <pre className="eco-pre">{ffmpegCmd}</pre>
              <button
                type="button"
                className="hub-btn sm"
                onClick={async () => {
                  await navigator.clipboard.writeText(ffmpegCmd)
                  host.notify('Comando FFmpeg copiado!', 'ok')
                }}
              >
                <Copy size={14} /> Copiar Comando FFmpeg
              </button>
            </div>
          </div>
        ) : (
          <p className="plugin-desc">
            Abra qualquer arquivo de vídeo ou áudio local para inspecionar duração/resolução, capturar quadros PNG offline e preparar comandos FFmpeg de corte ou conversão.
          </p>
        )}
      </section>
    </div>
  )
}
