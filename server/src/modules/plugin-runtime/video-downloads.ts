import { randomUUID } from 'node:crypto'
import { AppError } from '../../http/errors.js'
import { downloadVideoFromUrl } from './video.js'
import type { VideoRecord } from './video.js'
import { initialVideoProgress } from './video-progress.js'
import type { VideoDownloadProgress } from './video-progress.js'

type DownloadJob = {
  id: string
  state: 'running' | 'completed' | 'failed'
  progress: VideoDownloadProgress
  updatedAt: string
  video?: VideoRecord
  error?: string
}

type Downloader = (userId: string, body: unknown, options: {
  onProgress: (progress: VideoDownloadProgress) => void
}) => Promise<VideoRecord>

// Keep only small status records; video contents always stay on disk.
export class VideoDownloads {
  private jobs = new Map<string, { userId: string; job: DownloadJob; touched: number }>()
  constructor(private download: Downloader = downloadVideoFromUrl) {}

  private prune() {
    const now = Date.now()
    for (const [id, entry] of this.jobs) {
      if (entry.job.state !== 'running' && now - entry.touched > 15 * 60_000) this.jobs.delete(id)
    }
    const finished = [...this.jobs].filter(([, entry]) => entry.job.state !== 'running')
    for (const [id] of finished.slice(0, Math.max(0, finished.length - 50))) this.jobs.delete(id)
  }

  start(userId: string, body: unknown): DownloadJob {
    this.prune()
    const running = [...this.jobs.values()].filter((entry) => entry.job.state === 'running')
    if (running.length >= 2 || running.some((entry) => entry.userId === userId)) {
      throw new AppError('Já há um download em andamento. Aguarde a conclusão antes de iniciar outro.', 429)
    }
    const job: DownloadJob = {
      id: randomUUID(), state: 'running', progress: initialVideoProgress(), updatedAt: new Date().toISOString()
    }
    const entry = { userId, job, touched: Date.now() }
    this.jobs.set(job.id, entry)
    const update = () => {
      entry.touched = Date.now()
      job.updatedAt = new Date(entry.touched).toISOString()
    }
    void Promise.resolve().then(() => this.download(userId, body, {
      onProgress: (progress) => { job.progress = progress; update() }
    })).then((video) => {
      job.video = video
      job.state = 'completed'
      update()
      this.prune()
    }).catch((error: unknown) => {
      job.state = 'failed'
      job.error = error instanceof Error ? error.message : 'Falha ao baixar o vídeo.'
      update()
      this.prune()
    })
    return job
  }

  get(userId: string, id: string): DownloadJob {
    this.prune()
    const entry = this.jobs.get(id)
    if (!entry || entry.userId !== userId) throw new AppError('Download não encontrado. Consulte a biblioteca de vídeos.', 404)
    return entry.job
  }
}

export const videoDownloads = new VideoDownloads()
