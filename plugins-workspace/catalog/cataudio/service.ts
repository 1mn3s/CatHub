export type AudioMarker = {
  id: string
  timeSec: number
  label: string
}

export type TranscriptSegment = {
  id: string
  startSec: number
  endSec: number
  text: string
}

export const WHISPER_LANGUAGES: ReadonlyArray<{ code: string; label: string }> = [
  { code: 'pt', label: 'Português (Brasil)' },
  { code: 'auto', label: 'Detecção automática' },
  { code: 'en', label: 'Inglês' },
  { code: 'es', label: 'Espanhol' },
  { code: 'fr', label: 'Francês' },
  { code: 'de', label: 'Alemão' },
  { code: 'it', label: 'Italiano' },
  { code: 'ja', label: 'Japonês' },
  { code: 'zh', label: 'Chinês' },
  { code: 'ru', label: 'Russo' },
  { code: 'ko', label: 'Coreano' },
  { code: 'ar', label: 'Árabe' },
  { code: 'nl', label: 'Holandês' },
  { code: 'pl', label: 'Polonês' },
  { code: 'tr', label: 'Turco' }
]

export function formatAudioTime(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return '00:00'
  const total = Math.floor(sec)
  const h = Math.floor(total / 3600)
  const m = Math.floor((total % 3600) / 60)
  const s = total % 60
  if (h > 0) {
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
  }
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
}

export function formatAudioHms(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return '00:00:00'
  const total = Math.floor(sec)
  const h = Math.floor(total / 3600)
  const m = Math.floor((total % 3600) / 60)
  const s = total % 60
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
}

export function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B'
  const units = ['B', 'KB', 'MB', 'GB']
  let val = bytes
  let idx = 0
  while (val >= 1024 && idx < units.length - 1) {
    val /= 1024
    idx++
  }
  return `${val >= 100 || idx === 0 ? val.toFixed(0) : val.toFixed(1)} ${units[idx]}`
}

export function formatRecordingDate(iso: string): string {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return iso
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${pad(date.getDate())}/${pad(date.getMonth() + 1)}/${date.getFullYear()} ${pad(date.getHours())}:${pad(date.getMinutes())}`
}

export function sourceLabel(source: string): string {
  switch (source) {
    case 'mic':
      return 'Microfone'
    case 'system':
      return 'Áudio interno'
    case 'both':
      return 'Mic + Sistema'
    case 'import':
      return 'Importado'
    default:
      return source
  }
}

export function transcriptionStatusLabel(status: string): string {
  switch (status) {
    case 'done':
      return 'Transcrita'
    case 'transcribing':
    case 'queued':
      return 'Transcrevendo…'
    case 'error':
      return 'Erro na transcrição'
    case 'cancelled':
      return 'Cancelada'
    default:
      return 'Sem transcrição'
  }
}

export function markersToMarkdown(fileName: string, markers: AudioMarker[]): string {
  const sorted = [...markers].sort((a, b) => a.timeSec - b.timeSec)
  return `# Marcadores de Áudio — ${fileName}\n\n${sorted.map((m) => `- **[${formatAudioTime(m.timeSec)}]** ${m.label}`).join('\n')}\n`
}

export function anonymizeSegments(
  segments: TranscriptSegment[],
  findTerm: string,
  replacement: string
): { segments: TranscriptSegment[]; count: number } {
  const term = findTerm.trim()
  if (!term) return { segments, count: 0 }
  const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const regex = new RegExp(escaped, 'gi')
  let count = 0
  const next = segments.map((seg) => {
    const matches = seg.text.match(regex)
    if (!matches) return seg
    count += matches.length
    return { ...seg, text: seg.text.replace(regex, replacement) }
  })
  return { segments: next, count }
}

export function triggerTextDownload(fileName: string, content: string, mimeType: string): void {
  const blob = new Blob([content], { type: mimeType })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = fileName
  document.body.appendChild(a)
  a.click()
  a.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}
