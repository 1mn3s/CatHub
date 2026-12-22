import { useState } from 'react'
import { BookmarkPlus, ExternalLink, Pause, Play, Square } from 'lucide-react'
import { audioSessionManager } from './audioSessionManager'
import type { RecordingSnapshot } from './audioSessionManager'
import './background-audio.css'

function formatHms(sec: number): string {
  const total = Math.max(0, Math.floor(sec))
  const h = Math.floor(total / 3600)
  const m = Math.floor((total % 3600) / 60)
  const s = total % 60
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
}

type Props = {
  snapshot: RecordingSnapshot
  isOnCatAudio: boolean
  onOpenCatAudio: () => void
}

export function BackgroundAudioBar({ snapshot, isOnCatAudio, onOpenCatAudio }: Props) {
  const [busy, setBusy] = useState(false)
  const [markerFlash, setMarkerFlash] = useState(false)

  const handleTogglePause = async () => {
    setBusy(true)
    try {
      if (snapshot.status === 'recording') {
        await audioSessionManager.pauseRecording()
      } else if (snapshot.status === 'paused') {
        await audioSessionManager.resumeRecording()
      }
    } finally {
      setBusy(false)
    }
  }

  const handleStop = async () => {
    setBusy(true)
    try {
      await audioSessionManager.stopRecording()
    } finally {
      setBusy(false)
    }
  }

  const handleQuickMarker = async () => {
    try {
      await audioSessionManager.addLiveMarker()
      setMarkerFlash(true)
      window.setTimeout(() => setMarkerFlash(false), 1100)
    } catch {
      // ignore
    }
  }

  const paused = snapshot.status === 'paused'
  const finalizing = snapshot.status === 'finalizing'

  return (
    <aside
      className={`bg-audio-bar ${paused ? 'is-paused' : ''}`}
      role="status"
      aria-live="polite"
      aria-label="Indicador de gravação de áudio ativa"
    >
      <span className="bg-audio-dot" aria-hidden="true" />
      <div className="bg-audio-info" onClick={onOpenCatAudio} title="Voltar ao CatAudio">
        <span className="bg-audio-title">
          {finalizing ? 'Finalizando gravação…' : snapshot.title || 'CatAudio gravando'}
        </span>
        <span className="bg-audio-meta">
          <span>{paused ? 'PAUSADO' : 'REC'}</span>
          <strong>{formatHms(snapshot.elapsedSec)}</strong>
          <span className="bg-audio-meter" aria-hidden="true">
            <span
              className="bg-audio-meter-fill"
              style={{ width: `${Math.round(snapshot.level * 100)}%` }}
            />
          </span>
        </span>
      </div>
      <div className="bg-audio-actions">
        <button
          type="button"
          className="hub-btn sm"
          disabled={busy || finalizing}
          onClick={() => void handleQuickMarker()}
          title="Adicionar marcador com timestamp atual"
        >
          <BookmarkPlus size={13} />
          {markerFlash ? 'Marcado!' : ''}
        </button>
        <button
          type="button"
          className="hub-btn sm"
          disabled={busy || finalizing}
          onClick={() => void handleTogglePause()}
          title={paused ? 'Retomar gravação' : 'Pausar gravação'}
          aria-label={paused ? 'Retomar gravação' : 'Pausar gravação'}
        >
          {paused ? <Play size={13} /> : <Pause size={13} />}
        </button>
        <button
          type="button"
          className="hub-btn sm danger-ghost"
          disabled={busy || finalizing}
          onClick={() => void handleStop()}
          title="Finalizar gravação"
          aria-label="Finalizar gravação"
        >
          <Square size={13} />
        </button>
        {!isOnCatAudio && (
          <button
            type="button"
            className="hub-btn primary sm"
            onClick={onOpenCatAudio}
            title="Abrir CatAudio"
          >
            <ExternalLink size={13} />
          </button>
        )}
      </div>
    </aside>
  )
}
