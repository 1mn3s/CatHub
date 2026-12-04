export function buildFfmpegCommand(params: {
  inputName: string
  outputFormat: string
  startSec?: string
  durationSec?: string
  audioOnly?: boolean
}): string {
  const safeIn = params.inputName.replace(/["`$\\]/g, '') || 'input.mp4'
  const baseName = safeIn.replace(/\.[^.]+$/, '')
  const fmt = params.outputFormat.replace(/[^a-z0-9]/gi, '').toLowerCase() || 'mp3'
  const parts = ['ffmpeg', '-y']
  if (params.startSec?.trim()) parts.push('-ss', params.startSec.trim())
  parts.push('-i', `"${safeIn}"`)
  if (params.durationSec?.trim()) parts.push('-t', params.durationSec.trim())
  if (params.audioOnly || fmt === 'mp3' || fmt === 'wav' || fmt === 'ogg') {
    parts.push('-vn')
  }
  parts.push(`"${baseName}_cathub.${fmt}"`)
  return parts.join(' ')
}

export function formatMediaDuration(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '00:00'
  const total = Math.floor(seconds)
  const mins = Math.floor(total / 60)
  const secs = total % 60
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`
}
