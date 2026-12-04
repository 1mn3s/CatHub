import { useEffect, useRef, useState } from 'react'
import { AudioWaveform, BookmarkPlus, FilePlus2, Pause, Play, Trash2, Upload } from 'lucide-react'
import WaveSurfer from 'wavesurfer.js'
import type { PluginViewProps } from '../../sdk/types'
import { formatAudioTime, markersToMarkdown } from './service'
import type { AudioMarker } from './service'

export default function CatAudioView({ config, host }: PluginViewProps) {
  const waveRef = useRef<HTMLDivElement | null>(null)
  const wsRef = useRef<WaveSurfer | null>(null)
  const [fileName, setFileName] = useState('')
  const [playing, setPlaying] = useState(false)
  const [currentTime, setCurrentTime] = useState(0)
  const [duration, setDuration] = useState(0)
  const [rate, setRate] = useState(Number(config.defaultPlaybackRate || 1))
  const [zoom, setZoom] = useState(20)
  const [markerLabel, setMarkerLabel] = useState('')
  const [markers, setMarkers] = useState<AudioMarker[]>([])

  useEffect(() => {
    if (!waveRef.current) return
    const ws = WaveSurfer.create({
      container: waveRef.current,
      waveColor: '#64748b',
      progressColor: '#10b981',
      cursorColor: '#f59e0b',
      height: 120,
      normalize: true
    })
    ws.on('play', () => setPlaying(true))
    ws.on('pause', () => setPlaying(false))
    ws.on('timeupdate', (t) => setCurrentTime(t))
    ws.on('ready', (dur) => setDuration(dur))
    wsRef.current = ws
    return () => {
      ws.destroy()
      wsRef.current = null
    }
  }, [])

  useEffect(() => {
    wsRef.current?.setPlaybackRate(rate)
  }, [rate])

  useEffect(() => {
    if (duration > 0) wsRef.current?.zoom(zoom)
  }, [zoom, duration])

  const loadAudio = async (file: File | undefined) => {
    if (!file || !wsRef.current) return
    setFileName(file.name)
    setMarkers([])
    await wsRef.current.loadBlob(file)
  }

  const addMarker = () => {
    const label = markerLabel.trim() || `Trecho ${markers.length + 1}`
    setMarkers((prev) => [...prev, { id: crypto.randomUUID(), timeSec: currentTime, label }])
    setMarkerLabel('')
  }

  return (
    <div className="eco-stack">
      <section className="hub-card eco-stack">
        <div className="hub-card-head">
          <h3><AudioWaveform size={16} /> Estúdio de Áudio (WaveSurfer.js · Offline)</h3>
          <div className="hub-actions">
            <label className="hub-btn primary sm" style={{ cursor: 'pointer' }}>
              <Upload size={14} /> Abrir Áudio
              <input type="file" accept="audio/*" hidden onChange={(e) => void loadAudio(e.target.files?.[0])} />
            </label>
            <button type="button" className="hub-btn sm" disabled={!fileName} onClick={() => void wsRef.current?.playPause()}>
              {playing ? <Pause size={14} /> : <Play size={14} />} {playing ? 'Pausar' : 'Reproduzir'}
            </button>
            <span className="hub-badge eco-mono">
              {formatAudioTime(currentTime)} / {formatAudioTime(duration)}
            </span>
          </div>
        </div>

        <div ref={waveRef} style={{ borderRadius: 10, border: '1px solid var(--border)', padding: 10, background: 'var(--surface2)' }} />

        <div className="fin-filters">
          <label className="hub-field">
            <span>Velocidade ({rate}x)</span>
            <input type="range" min="0.5" max="2" step="0.1" value={rate} onChange={(e) => setRate(Number(e.target.value))} />
          </label>
          <label className="hub-field">
            <span>Zoom ({zoom} px/s)</span>
            <input type="range" min="0" max="150" step="10" value={zoom} onChange={(e) => setZoom(Number(e.target.value))} />
          </label>
        </div>
      </section>

      <section className="hub-card eco-stack">
        <div className="hub-card-head">
          <h3>Marcadores de Estudo ({markers.length})</h3>
          <button
            type="button"
            className="hub-btn sm"
            disabled={markers.length === 0}
            onClick={() => void host.createNote(`Áudio: ${fileName || 'Gravação'}`, markersToMarkdown(fileName || 'Áudio', markers))}
          >
            <FilePlus2 size={14} /> Exportar Marcadores para Nota
          </button>
        </div>
        <div className="fin-filters">
          <input
            type="text"
            className="fin-input"
            style={{ flex: 1 }}
            value={markerLabel}
            onChange={(e) => setMarkerLabel(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && addMarker()}
            placeholder="Nota para o timestamp atual…"
          />
          <button type="button" className="hub-btn primary sm" disabled={!fileName} onClick={addMarker}>
            <BookmarkPlus size={14} /> Marcar {formatAudioTime(currentTime)}
          </button>
        </div>
        {markers.map((m) => (
          <div key={m.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: 8, borderRadius: 8, border: '1px solid var(--border)' }}>
            <button
              type="button"
              style={{ border: 0, background: 'transparent', cursor: 'pointer', color: 'var(--text)', textAlign: 'left', flex: 1 }}
              onClick={() => wsRef.current?.setTime(m.timeSec)}
            >
              <span className="hub-badge accent eco-mono">{formatAudioTime(m.timeSec)}</span> {m.label}
            </button>
            <button type="button" className="hub-btn sm danger-ghost" onClick={() => setMarkers((p) => p.filter((x) => x.id !== m.id))}>
              <Trash2 size={13} />
            </button>
          </div>
        ))}
      </section>
    </div>
  )
}
