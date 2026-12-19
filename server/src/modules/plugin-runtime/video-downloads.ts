import { randomUUID } from 'node:crypto'
import { AppError } from '../../http/errors.js'
import { downloadVideoFromUrl } from './video.js'
import type { VideoRecord } from './video.js'
import { initialVideoProgress } from './video-progress.js'
import type { VideoDownloadProgress } from './video-progress.js'

export type DownloadJob = {
  id: string
  state: 'running' | 'completed' | 'failed' | 'cancelled'
  progress: VideoDownloadProgress
  updatedAt: string
  video?: VideoRecord
  error?: string
}

type Downloader = (userId: string, body: unknown, options: {
  onProgress: (progress: VideoDownloadProgress) => void
  signal?: AbortSignal
}) => Promise<VideoRecord>

type JobEntry = {
  userId: string
  job: DownloadJob
  touched: number
  controller: AbortController
}

// Keep only small status records; video contents always stay on disk.
export class VideoDownloads {
  private jobs = new Map<string, JobEntry>()
  constructor(private download: Downloader = downloadVideoFromUrl) {}

  private prune() {
    const now = Date.now()
    for (const [id, entry] of this.jobs) {
      if (entry.job.state !== 'running' && now - entry.touched > 15 * 60_000) this.jobs.delete(id)
    }
    const finished = [...this.jobs].filter(([, entry]) => entry.job.state !== 'running')
    for (const [id] of finished.slice(0, Math.max(0, finished.length - 50))) this.jobs.delete(id)
  }

  private assertSlotAvailable(userId: string) {
    this.prune()
    const running = [...this.jobs.values()].filter((entry) => entry.job.state === 'running')
    if (running.length >= 2 || running.some((entry) => entry.userId === userId)) {
      throw new AppError('Já há um download em andamento. Aguarde a conclusão antes de iniciar outro.', 429)
    }
  }

  start(userId: string, body: unknown): DownloadJob {
    this.assertSlotAvailable(userId)
    const job: DownloadJob = {
      id: randomUUID(), state: 'running', progress: initialVideoProgress(), updatedAt: new Date().toISOString()
    }
    const controller = new AbortController()
    const entry: JobEntry = { userId, job, touched: Date.now(), controller }
    this.jobs.set(job.id, entry)
    const update = () => {
      entry.touched = Date.now()
      job.updatedAt = new Date(entry.touched).toISOString()
    }
    void Promise.resolve().then(() => this.download(userId, body, {
      onProgress: (progress) => {
        if (job.state !== 'running') return
        job.progress = progress
        update()
      },
      signal: controller.signal
    })).then((video) => {
      if (job.state !== 'running') return
      job.video = video
      job.state = 'completed'
      update()
      this.prune()
    }).catch((error: unknown) => {
      if (job.state === 'cancelled' || controller.signal.aborted) {
        job.state = 'cancelled'
        job.error = 'Download cancelado.'
      } else {
        job.state = 'failed'
        job.error = error instanceof Error ? error.message : 'Falha ao baixar o vídeo.'
      }
      update()
      this.prune()
    })
    return job
  }

  async runSync(userId: string, body: unknown, signal?: AbortSignal): Promise<VideoRecord> {
    this.assertSlotAvailable(userId)
    const job: DownloadJob = {
      id: randomUUID(), state: 'running', progress: initialVideoProgress(), updatedAt: new Date().toISOString()
    }
    const controller = new AbortController()
    const onAbort = () => controller.abort()
    if (signal) {
      if (signal.aborted) controller.abort()
      else signal.addEventListener('abort', onAbort, { once: true })
    }
    const entry: JobEntry = { userId, job, touched: Date.now(), controller }
    this.jobs.set(job.id, entry)
    const update = () => {
      entry.touched = Date.now()
      job.updatedAt = new Date(entry.touched).toISOString()
    }
    try {
      const video = await this.download(userId, body, {
        onProgress: (progress) => {
          if (job.state !== 'running') return
          job.progress = progress
          update()
        },
        signal: controller.signal
      })
      job.video = video
      job.state = 'completed'
      update()
      this.prune()
      return video
    } catch (error) {
      job.state = controller.signal.aborted ? 'cancelled' : 'failed'
      job.error = controller.signal.aborted
        ? 'Download cancelado.'
        : error instanceof Error ? error.message : 'Falha ao baixar o vídeo.'
      update()
      this.prune()
      throw error
    } finally {
      signal?.removeEventListener('abort', onAbort)
    }
  }

  get(userId: string, id: string): DownloadJob {
    this.prune()
    const entry = this.jobs.get(id)
    if (!entry || entry.userId !== userId) throw new AppError('Download não encontrado. Consulte a biblioteca de vídeos.', 404)
    return entry.job
  }

  list(userId: string): DownloadJob[] {
    this.prune()
    return [...this.jobs.values()]
      .filter((entry) => entry.userId === userId)
      .sort((a, b) => b.touched - a.touched)
      .map((entry) => entry.job)
  }

  cancel(userId: string, id: string): DownloadJob {
    this.prune()
    const entry = this.jobs.get(id)
    if (!entry || entry.userId !== userId) {
      throw new AppError('Download não encontrado.', 404)
    }
    if (entry.job.state === 'running') {
      entry.job.state = 'cancelled'
      entry.job.error = 'Download cancelado.'
      entry.touched = Date.now()
      entry.job.updatedAt = new Date(entry.touched).toISOString()
      entry.controller.abort()
    }
    return entry.job
  }

  cancelAll() {
    for (const entry of this.jobs.values()) {
      if (entry.job.state === 'running') {
        entry.job.state = 'cancelled'
        entry.job.error = 'Servidor encerrado.'
        entry.controller.abort()
      }
    }
  }
}

export const videoDownloads = new VideoDownloads()
