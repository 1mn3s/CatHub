export type TranscriptSegment = {
  id: string
  startSec: number
  endSec: number
  text: string
}

export type AudioMarkerRecord = {
  id: string
  recordingId: string
  timeSec: number
  label: string
  createdAt: string
}

export const WHISPER_LANGUAGE_LABELS: Record<string, string> = {
  auto: 'Detecção automática',
  pt: 'Português (Brasil)',
  en: 'Inglês',
  es: 'Espanhol',
  fr: 'Francês',
  de: 'Alemão',
  it: 'Italiano',
  ja: 'Japonês',
  zh: 'Chinês',
  ru: 'Russo',
  ko: 'Coreano',
  ar: 'Árabe',
  nl: 'Holandês',
  pl: 'Polonês',
  tr: 'Turco'
}

export function formatLanguageLabel(code: string | null | undefined): string {
  if (!code) return 'Não identificado'
  const normalized = code.trim().toLowerCase()
  return WHISPER_LANGUAGE_LABELS[normalized] || normalized.toUpperCase()
}

export function formatHms(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return '00:00:00'
  const total = Math.floor(sec)
  const h = Math.floor(total / 3600)
  const m = Math.floor((total % 3600) / 60)
  const s = total % 60
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
}

export function formatSrtTime(sec: number): string {
  const safe = Number.isFinite(sec) && sec >= 0 ? sec : 0
  const totalMs = Math.round(safe * 1000)
  const h = Math.floor(totalMs / 3_600_000)
  const m = Math.floor((totalMs % 3_600_000) / 60_000)
  const s = Math.floor((totalMs % 60_000) / 1000)
  const ms = totalMs % 1000
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')},${String(ms).padStart(3, '0')}`
}

export function formatVttTime(sec: number): string {
  return formatSrtTime(sec).replace(',', '.')
}

export function formatDatePtBr(iso: string): string {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return iso
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${pad(date.getDate())}/${pad(date.getMonth() + 1)}/${date.getFullYear()} ${pad(date.getHours())}:${pad(date.getMinutes())}`
}

export function formatTranscriptionMarkdown(params: {
  title: string
  createdAt: string
  durationSec: number
  language: string | null
  modelName: string
  segments: TranscriptSegment[]
  markers: AudioMarkerRecord[]
  personalNotes?: string
}): string {
  const sortedSegments = [...params.segments].sort((a, b) => a.startSec - b.startSec)
  const sortedMarkers = [...params.markers].sort((a, b) => a.timeSec - b.timeSec)

  const transcriptBody =
    sortedSegments.length > 0
      ? sortedSegments
          .map((seg) => `[${formatHms(seg.startSec)}] ${seg.text.trim()}`)
          .filter((line) => line.length > 10)
          .join('\n\n')
      : '_Nenhum segmento transcrito._'

  const markersBody =
    sortedMarkers.length > 0
      ? sortedMarkers.map((m) => `- [${formatHms(m.timeSec)}] ${m.label.trim()}`).join('\n')
      : '_Nenhum marcador registrado._'

  const notesBody = (params.personalNotes || '').trim()

  return [
    `# ${params.title.trim() || 'Gravação de áudio'}`,
    '',
    `- Data: ${formatDatePtBr(params.createdAt)}`,
    `- Duração: ${formatHms(params.durationSec)}`,
    `- Idioma: ${formatLanguageLabel(params.language)}`,
    `- Modelo de transcrição: ${params.modelName || 'Não informado'}`,
    '',
    '## Transcrição',
    '',
    transcriptBody,
    '',
    '## Marcadores',
    '',
    markersBody,
    '',
    '## Observações pessoais',
    '',
    notesBody
  ].join('\n').trimEnd() + '\n'
}

export function formatTranscriptionTxt(segments: TranscriptSegment[]): string {
  return [...segments]
    .sort((a, b) => a.startSec - b.startSec)
    .map((seg) => `[${formatHms(seg.startSec)}] ${seg.text.trim()}`)
    .join('\n')
    .trimEnd() + '\n'
}

export function formatTranscriptionSrt(segments: TranscriptSegment[]): string {
  const sorted = [...segments].sort((a, b) => a.startSec - b.startSec)
  return (
    sorted
      .map((seg, idx) => {
        const end = seg.endSec > seg.startSec ? seg.endSec : seg.startSec + 1
        return `${idx + 1}\n${formatSrtTime(seg.startSec)} --> ${formatSrtTime(end)}\n${seg.text.trim()}`
      })
      .join('\n\n')
      .trimEnd() + '\n'
  )
}

export function formatTranscriptionVtt(segments: TranscriptSegment[]): string {
  const sorted = [...segments].sort((a, b) => a.startSec - b.startSec)
  const cues = sorted
    .map((seg) => {
      const end = seg.endSec > seg.startSec ? seg.endSec : seg.startSec + 1
      return `${formatVttTime(seg.startSec)} --> ${formatVttTime(end)}\n${seg.text.trim()}`
    })
    .join('\n\n')
  return `WEBVTT\n\n${cues}\n`
}

function parseTimestampStringToSec(raw: string): number {
  const m = raw.trim().match(/^(\d{2}):(\d{2}):(\d{2})[,.](\d{3})$/)
  if (!m) return 0
  return Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]) + Number(m[4]) / 1000
}

export function parseWhisperJsonOutput(rawJson: string): {
  detectedLanguage: string | null
  segments: TranscriptSegment[]
} {
  const parsed = JSON.parse(rawJson) as {
    result?: { language?: string }
    transcription?: Array<{
      offsets?: { from?: number; to?: number }
      timestamps?: { from?: string; to?: string }
      text?: string
    }>
  }

  const detectedLanguage =
    typeof parsed.result?.language === 'string' && parsed.result.language.trim()
      ? parsed.result.language.trim().toLowerCase()
      : null

  const items = Array.isArray(parsed.transcription) ? parsed.transcription : []
  const segments: TranscriptSegment[] = []

  for (let i = 0; i < items.length; i++) {
    const item = items[i]
    const text = typeof item?.text === 'string' ? item.text.trim() : ''
    if (!text) continue
    let startSec = 0
    let endSec = 0
    if (typeof item.offsets?.from === 'number' && Number.isFinite(item.offsets.from)) {
      startSec = item.offsets.from / 1000
    } else if (typeof item.timestamps?.from === 'string') {
      startSec = parseTimestampStringToSec(item.timestamps.from)
    }
    if (typeof item.offsets?.to === 'number' && Number.isFinite(item.offsets.to)) {
      endSec = item.offsets.to / 1000
    } else if (typeof item.timestamps?.to === 'string') {
      endSec = parseTimestampStringToSec(item.timestamps.to)
    }
    if (endSec < startSec) endSec = startSec
    segments.push({
      id: `seg_${i + 1}`,
      startSec: Number(startSec.toFixed(3)),
      endSec: Number(endSec.toFixed(3)),
      text
    })
  }

  return { detectedLanguage, segments }
}

export function parseWhisperProgress(line: string): number | null {
  const match = line.match(/progress\s*=\s*(\d{1,3})%/i)
  if (!match) return null
  const val = Number(match[1])
  if (!Number.isFinite(val)) return null
  return Math.max(0, Math.min(100, val))
}

export function parseWhisperDetectedLanguage(line: string): string | null {
  const match = line.match(/auto-detected language:\s*([a-z]{2,3})\b/i)
  if (!match) return null
  return match[1].toLowerCase()
}

// Known GGML / GGUF magic values (little-endian uint32)
const GGML_MAGICS = new Set([
  0x67676d6c, // 'ggml' (standard whisper.cpp ggml-*.bin)
  0x67676d66, // 'ggmf'
  0x67676a74, // 'ggjt'
  0x67676d72, // 'ggmr'
  0x46554747  // 'GGUF'
])

export function validateGgmlHeader(header: Buffer): { valid: boolean; reason?: string } {
  if (header.byteLength < 16) {
    return { valid: false, reason: 'Arquivo de modelo muito pequeno ou truncado.' }
  }
  const magicLE = header.readUInt32LE(0)
  const magicBE = header.readUInt32BE(0)
  if (GGML_MAGICS.has(magicLE) || GGML_MAGICS.has(magicBE)) {
    return { valid: true }
  }
  // Reject HTML / JSON error pages explicitly
  const asciiPrefix = header.subarray(0, 16).toString('utf8').trimStart()
  if (asciiPrefix.startsWith('<') || asciiPrefix.startsWith('{')) {
    return { valid: false, reason: 'Arquivo inválido (parece página HTML ou resposta de erro, não um modelo GGML).' }
  }
  return { valid: false, reason: 'Assinatura binária GGML não reconhecida para whisper.cpp.' }
}

export function estimateRecordingHours(freeBytes: number, bitrateKbps: number): number {
  if (!Number.isFinite(freeBytes) || freeBytes <= 0) return 0
  const safeBitrate = Math.max(16, Math.min(512, bitrateKbps || 64))
  const bytesPerSec = (safeBitrate * 1000) / 8
  return Number((freeBytes / bytesPerSec / 3600).toFixed(1))
}

export function parsePactlShortSources(stdout: string): Array<{
  id: string
  name: string
  kind: 'mic' | 'monitor'
  state: string
}> {
  const out: Array<{ id: string; name: string; kind: 'mic' | 'monitor'; state: string }> = []
  for (const rawLine of stdout.split(/\r?\n/)) {
    const line = rawLine.trim()
    if (!line) continue
    const parts = line.split(/\t+/)
    if (parts.length < 2) continue
    const name = parts[1].trim()
    const state = (parts[parts.length - 1] || '').trim()
    if (!name) continue
    out.push({
      id: name,
      name,
      kind: name.endsWith('.monitor') ? 'monitor' : 'mic',
      state
    })
  }
  return out
}

export function parsePactlDetailedSources(stdout: string): Array<{
  id: string
  label: string
  kind: 'mic' | 'monitor'
  state: string
}> {
  const blocks = stdout.split(/\n(?=Source #\d+)/)
  const devices: Array<{ id: string; label: string; kind: 'mic' | 'monitor'; state: string }> = []
  for (const block of blocks) {
    const nameMatch = block.match(/^\s*Name:\s*(.+)$/m)
    if (!nameMatch) continue
    const id = nameMatch[1].trim()
    const descMatch = block.match(/^\s*Description:\s*(.+)$/m)
    const stateMatch = block.match(/^\s*State:\s*(.+)$/m)
    const label = descMatch ? descMatch[1].trim() : id
    const state = stateMatch ? stateMatch[1].trim() : 'UNKNOWN'
    devices.push({
      id,
      label,
      kind: id.endsWith('.monitor') ? 'monitor' : 'mic',
      state
    })
  }
  return devices
}

export function parseDshowAudioDevices(stderr: string): Array<{
  id: string
  label: string
  kind: 'mic' | 'monitor'
}> {
  const devices: Array<{ id: string; label: string; kind: 'mic' | 'monitor' }> = []
  let inAudioSection = false
  for (const rawLine of stderr.split(/\r?\n/)) {
    if (/DirectShow video devices/i.test(rawLine)) {
      inAudioSection = false
      continue
    }
    if (/DirectShow audio devices/i.test(rawLine)) {
      inAudioSection = true
      continue
    }
    // Newer ffmpeg prints "(audio)" inline on each line without a section header
    const isAudioLine = inAudioSection || /\(audio\)\s*$/i.test(rawLine)
    if (!isAudioLine) continue
    if (/Alternative name/i.test(rawLine)) continue
    const quoted = rawLine.match(/"([^"]+)"/)
    if (!quoted) continue
    const label = quoted[1].trim()
    if (!label) continue
    const lower = label.toLowerCase()
    const isLoopback =
      lower.includes('stereo mix') ||
      lower.includes('mixagem est') ||
      lower.includes('loopback') ||
      lower.includes('what u hear') ||
      lower.includes('vb-audio') ||
      lower.includes('cable output')
    devices.push({
      id: `audio=${label}`,
      label,
      kind: isLoopback ? 'monitor' : 'mic'
    })
  }
  return devices
}
