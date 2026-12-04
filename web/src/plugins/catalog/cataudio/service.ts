export type AudioMarker = {
  id: string
  timeSec: number
  label: string
}

export function formatAudioTime(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return '00:00'
  const m = Math.floor(sec / 60)
  const s = Math.floor(sec % 60)
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
}

export function markersToMarkdown(fileName: string, markers: AudioMarker[]): string {
  const sorted = [...markers].sort((a, b) => a.timeSec - b.timeSec)
  return `# Marcadores de Áudio — ${fileName}\n\n${sorted.map((m) => `- **[${formatAudioTime(m.timeSec)}]** ${m.label}`).join('\n')}\n`
}
