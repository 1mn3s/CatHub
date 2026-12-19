import type { VideoDownloadProgress } from '../../../../server/src/modules/plugin-runtime/video-progress'
import { formatBytes } from './docMetrics'

export type VideoDownloadJob = {
  id: string
  state: 'running' | 'completed' | 'failed' | 'cancelled'
  progress: VideoDownloadProgress
  updatedAt: string
  error?: string
}

const labels = {
  preparing: 'Preparando download e consultando o site…',
  downloading: 'Recebendo o vídeo…',
  processing: 'Processando e unindo áudio e vídeo…',
  saving: 'Salvando vídeo na biblioteca…'
}

export function VideoDownloadStatus({
  job,
  now,
  onCancel
}: {
  job: VideoDownloadJob | null
  now: number
  onCancel?: () => void
}) {
  const progress = job?.progress
  const stale = job && now - Date.parse(job.updatedAt) > 20_000
  const total = progress?.totalBytes
  const percent = progress && total ? Math.min(100, progress.downloadedBytes / total * 100) : null
  return (
    <div className="video-insert-hint" role="status" aria-live="polite" aria-atomic="true">
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
        <strong>{progress ? labels[progress.stage] : 'Solicitando início do download…'}</strong>
        {job?.state === 'running' && onCancel && (
          <button type="button" className="btn quiet sm" onClick={onCancel}>
            Cancelar download
          </button>
        )}
      </div>
      <progress
        aria-label="Progresso do download de vídeo"
        max={100}
        value={progress?.stage === 'downloading' ? percent ?? undefined : undefined}
        style={{ display: 'block', width: '100%', margin: '8px 0' }}
      />
      {progress?.stage === 'downloading' && (
        <span>
          {percent !== null ? `${percent.toFixed(1)}% · ` : ''}
          {formatBytes(progress.downloadedBytes)}{total ? ` de ${formatBytes(total)}` : ' recebidos (tamanho total indisponível)'}
          {progress.speedBytesPerSecond ? ` · ${formatBytes(progress.speedBytesPerSecond)}/s` : ''}
          {progress.etaSeconds !== null ? ` · ~${Math.ceil(progress.etaSeconds)} s restantes` : ''}
          <br />
        </span>
      )}
      <span>{stale
        ? 'Sem novos dados há mais de 20 s. O servidor ainda está executando a tarefa; a origem pode estar demorando.'
        : 'Acompanhando o servidor. Áudio e vídeo podem ser baixados em etapas separadas.'}</span>
    </div>
  )
}
