import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { chmodSync, existsSync, mkdtempSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const tempDir = mkdtempSync(join(tmpdir(), 'cathub-audio-test-'))
process.env.DATA_DIR = tempDir
process.env.CATSTUDY_MODE = 'AUTHENTICATED'
process.env.PUBLIC_ORIGIN = 'http://localhost:5173'
process.env.CATSTUDY_LOCAL_OWNER_ID = ''

const { createApp } = await import('./app.js')
const { db } = await import('./persistence/connection.js')
const { SUITE_PLUGINS } = await import('./modules/plugins/registry.js')
const audioService = await import('./modules/plugin-runtime/audio.js')
const audioFormat = await import('./modules/plugin-runtime/audio-format.js')

const app = createApp()
let sessionCookie = ''
let ownerId = ''

async function ensureAuthCookie() {
  if (sessionCookie) return sessionCookie
  const res = await app.request('/api/auth/setup', {
    method: 'POST',
    headers: { origin: 'http://localhost:5173', 'content-type': 'application/json' },
    body: JSON.stringify({ username: 'audioowner', password: 'strong-password-audio-789' })
  })
  sessionCookie = (res.headers.get('set-cookie') || '').split(';')[0]
  const row = db.prepare('SELECT id FROM users LIMIT 1').get() as { id: string }
  ownerId = row.id
  return sessionCookie
}

function installAndEnableCatAudio() {
  const suite = SUITE_PLUGINS.find((p) => p.id === 'cataudio')!
  const now = new Date().toISOString()
  db.prepare(
    `INSERT OR REPLACE INTO installed_plugins (
      user_id, plugin_id, version, manifest_json, sha256, source_kind, install_dir, entry_file, size_bytes, installed_at, updated_at
    ) VALUES (?, 'cataudio', ?, ?, 'testsha', 'local', ?, 'index.html', 1024, ?, ?)`
  ).run(ownerId, suite.version, JSON.stringify(suite), join(tempDir, 'pkg-cataudio'), now, now)
  db.prepare(
    `INSERT OR REPLACE INTO plugin_states (user_id, plugin_id, enabled, config_json, updated_at)
     VALUES (?, 'cataudio', 1, '{}', ?)`
  ).run(ownerId, now)
}

async function apiReq(path: string, init?: RequestInit) {
  const cookie = await ensureAuthCookie()
  return app.request(path, {
    ...init,
    headers: {
      origin: 'http://localhost:5173',
      cookie,
      ...(init?.headers ?? {})
    }
  })
}

async function apiJson<T = Record<string, unknown>>(path: string, init?: RequestInit) {
  const res = await apiReq(path, {
    ...init,
    headers: {
      'content-type': 'application/json',
      ...(init?.headers ?? {})
    }
  })
  const body = (await res.json()) as T
  return { status: res.status, body }
}

function makeMinimalWav(durationSec = 1): Buffer {
  const sampleRate = 16000
  const numSamples = Math.floor(sampleRate * durationSec)
  const dataBytes = numSamples * 2
  const buf = Buffer.alloc(44 + dataBytes)
  buf.write('RIFF', 0)
  buf.writeUInt32LE(36 + dataBytes, 4)
  buf.write('WAVE', 8)
  buf.write('fmt ', 12)
  buf.writeUInt32LE(16, 16) // PCM chunk size
  buf.writeUInt16LE(1, 20) // PCM
  buf.writeUInt16LE(1, 22) // mono
  buf.writeUInt32LE(sampleRate, 24)
  buf.writeUInt32LE(sampleRate * 2, 28)
  buf.writeUInt16LE(2, 32)
  buf.writeUInt16LE(16, 34)
  buf.write('data', 36)
  buf.writeUInt32LE(dataBytes, 40)
  // Low-amplitude 440Hz sine tone
  for (let i = 0; i < numSamples; i++) {
    const sample = Math.round(Math.sin((2 * Math.PI * 440 * i) / sampleRate) * 4000)
    buf.writeInt16LE(sample, 44 + i * 2)
  }
  return buf
}

test('CatAudio suite is registered in official plugins catalog and routes require installation', async () => {
  const suite = SUITE_PLUGINS.find((p) => p.id === 'cataudio')
  assert.ok(suite, 'cataudio standalone suite must exist')
  assert.equal(suite.tier, 'featured')
  assert.equal(suite.modules?.[0]?.id, 'cataudio')

  const blocked = await apiJson<{ error: string }>('/api/plugin-runtime/audio/recordings')
  assert.equal(blocked.status, 403)
  assert.match(blocked.body.error, /CatAudio/)
})

test('Audio format helpers: timestamps, Markdown/TXT/SRT/VTT exports, GGML validation, OS device parsers', () => {
  assert.equal(audioFormat.formatHms(0), '00:00:00')
  assert.equal(audioFormat.formatHms(3661), '01:01:01')
  assert.equal(audioFormat.formatSrtTime(12.345), '00:00:12,345')
  assert.equal(audioFormat.formatVttTime(12.345), '00:00:12.345')

  const segments = [
    { id: 's1', startSec: 0, endSec: 5.2, text: 'Início da explicação.' },
    { id: 's2', startSec: 15, endSec: 22.5, text: 'Continuação da explicação.' }
  ]
  const markers = [
    { id: 'm1', recordingId: 'r1', timeSec: 15, label: 'Ponto central', createdAt: '2026-12-22T14:00:00Z' }
  ]

  const md = audioFormat.formatTranscriptionMarkdown({
    title: 'Aula de Cálculo',
    createdAt: '2026-12-22T14:00:00Z',
    durationSec: 3600,
    language: 'pt',
    modelName: 'Whisper Small',
    segments,
    markers,
    personalNotes: 'Revisar teorema fundamental.'
  })
  assert.match(md, /^# Aula de Cálculo/)
  assert.match(md, /- Data: /)
  assert.match(md, /- Duração: 01:00:00/)
  assert.match(md, /- Idioma: Português \(Brasil\)/)
  assert.match(md, /- Modelo de transcrição: Whisper Small/)
  assert.match(md, /## Transcrição/)
  assert.match(md, /\[00:00:00\] Início da explicação\./)
  assert.match(md, /\[00:00:15\] Continuação da explicação\./)
  assert.match(md, /## Marcadores/)
  assert.match(md, /- \[00:00:15\] Ponto central/)
  assert.match(md, /## Observações pessoais/)
  assert.match(md, /Revisar teorema fundamental\./)

  assert.match(audioFormat.formatTranscriptionSrt(segments), /00:00:00,000 --> 00:00:05,200/)
  assert.match(audioFormat.formatTranscriptionVtt(segments), /^WEBVTT\n\n00:00:00\.000 --> 00:00:05\.200/)
  assert.match(audioFormat.formatTranscriptionTxt(segments), /\[00:00:15\] Continuação/)

  // GGML header check
  const validGgml = Buffer.alloc(32)
  validGgml.writeUInt32LE(0x67676d6c, 0)
  assert.equal(audioFormat.validateGgmlHeader(validGgml).valid, true)
  assert.equal(audioFormat.validateGgmlHeader(Buffer.from('<html>404 Not Found</html>')).valid, false)

  // Linux pactl & Windows dshow parsers
  const linuxDevs = audioFormat.parsePactlDetailedSources(`
Source #42
\tState: RUNNING
\tName: alsa_output.pci-0000.analog-stereo.monitor
\tDescription: Monitor of Built-in Audio Analog Stereo
Source #43
\tState: IDLE
\tName: alsa_input.usb-mic.mono
\tDescription: USB Condenser Mic
`)
  assert.equal(linuxDevs.length, 2)
  assert.equal(linuxDevs[0].kind, 'monitor')
  assert.equal(linuxDevs[1].kind, 'mic')

  const winDevs = audioFormat.parseDshowAudioDevices(`
[dshow @ 000] "Microphone (Realtek Audio)" (audio)
[dshow @ 000] "Stereo Mix (Realtek Audio)" (audio)
`)
  assert.equal(winDevs.length, 2)
  assert.equal(winDevs[0].kind, 'mic')
  assert.equal(winDevs[1].kind, 'monitor')

  // Disk estimate for 64kbps Opus (~28.8 MB/h)
  assert.ok(audioFormat.estimateRecordingHours(1024 * 1024 * 1024, 64) > 30)
})

test('Incremental recording, pause/resume, markers, Range streaming, rename, and deletion', async () => {
  await ensureAuthCookie()
  installAndEnableCatAudio()

  const caps = await apiJson<{
    storagePolicy: { syncExcluded: boolean }
    disk: { freeBytes: number }
  }>('/api/plugin-runtime/audio/capabilities')
  assert.equal(caps.status, 200)
  assert.equal(caps.body.storagePolicy.syncExcluded, true)

  // Start browser incremental recording
  const started = await apiJson<{ recording: { id: string; status: string; title: string } }>(
    '/api/plugin-runtime/audio/recordings/start',
    {
      method: 'POST',
      body: JSON.stringify({ title: 'Aula Longa Teste', source: 'mic', captureEngine: 'browser', mimeType: 'audio/wav', bitrateKbps: 64 })
    }
  )
  assert.equal(started.status, 201)
  const recId = started.body.recording.id
  assert.equal(started.body.recording.status, 'recording')

  // Append real WAV audio in 4 incremental chunks (simulating chunked streaming to disk)
  const wav = makeMinimalWav(1.5)
  const partSize = Math.ceil(wav.byteLength / 4)
  for (let i = 0; i < 4; i++) {
    const slice = wav.subarray(i * partSize, (i + 1) * partSize)
    const chunkRes = await apiReq(`/api/plugin-runtime/audio/recordings/${recId}/chunk`, {
      method: 'POST',
      headers: { 'content-type': 'application/octet-stream', 'x-elapsed-sec': String((i + 1) * 0.35) },
      body: new Uint8Array(slice)
    })
    assert.equal(chunkRes.status, 200)
  }

  // Add marker during recording
  const marker = await apiJson<{ marker: { id: string; timeSec: number; label: string } }>(
    `/api/plugin-runtime/audio/recordings/${recId}/markers`,
    { method: 'POST', body: JSON.stringify({ timeSec: 0.7, label: 'Definição importante' }) }
  )
  assert.equal(marker.status, 201)
  assert.equal(marker.body.marker.label, 'Definição importante')

  // Pause & resume
  const paused = await apiJson<{ recording: { status: string } }>(
    `/api/plugin-runtime/audio/recordings/${recId}/pause`,
    { method: 'POST', body: JSON.stringify({ elapsedSec: 1.4 }) }
  )
  assert.equal(paused.status, 200)
  assert.equal(paused.body.recording.status, 'paused')

  const resumed = await apiJson<{ recording: { status: string } }>(
    `/api/plugin-runtime/audio/recordings/${recId}/resume`,
    { method: 'POST', body: JSON.stringify({}) }
  )
  assert.equal(resumed.status, 200)
  assert.equal(resumed.body.recording.status, 'recording')

  // Finalize
  const fin = await apiJson<{ recording: { status: string; sizeBytes: number; durationSec: number } }>(
    `/api/plugin-runtime/audio/recordings/${recId}/finalize`,
    { method: 'POST', body: JSON.stringify({ durationSec: 1.5 }) }
  )
  assert.equal(fin.status, 200)
  assert.equal(fin.body.recording.status, 'ready')
  assert.equal(fin.body.recording.sizeBytes, wav.byteLength)
  assert.ok(fin.body.recording.durationSec >= 1.4)

  // HTTP 206 Range streaming
  const rangeRes = await apiReq(`/api/plugin-runtime/audio/recordings/${recId}/stream`, {
    headers: { range: 'bytes=0-43' }
  })
  assert.equal(rangeRes.status, 206)
  assert.equal(rangeRes.headers.get('content-range'), `bytes 0-43/${wav.byteLength}`)
  const rangeBytes = Buffer.from(await rangeRes.arrayBuffer())
  assert.equal(rangeBytes.byteLength, 44)
  assert.equal(rangeBytes.subarray(0, 4).toString('ascii'), 'RIFF')

  // Download attachment
  const dlRes = await apiReq(`/api/plugin-runtime/audio/recordings/${recId}/download`)
  assert.equal(dlRes.status, 200)
  assert.match(dlRes.headers.get('content-disposition') || '', /attachment;/)

  // Rename
  const renamed = await apiJson<{ recording: { title: string } }>(
    `/api/plugin-runtime/audio/recordings/${recId}`,
    { method: 'PATCH', body: JSON.stringify({ title: 'Aula 01 — Revisada' }) }
  )
  assert.equal(renamed.status, 200)
  assert.equal(renamed.body.recording.title, 'Aula 01 — Revisada')

  // Delete cleans DB & file on disk
  const rowBefore = audioService.getRecordingRow(ownerId, recId)
  assert.equal(existsSync(rowBefore.file_path), true)
  const del = await apiJson<{ deleted: boolean }>(`/api/plugin-runtime/audio/recordings/${recId}`, {
    method: 'DELETE'
  })
  assert.equal(del.status, 200)
  assert.equal(del.body.deleted, true)
  assert.equal(existsSync(rowBefore.file_path), false)
})

test('Interrupted recording recovery restores unfinalized audio from disk', async () => {
  await ensureAuthCookie()
  installAndEnableCatAudio()

  const started = await apiJson<{ recording: { id: string } }>(
    '/api/plugin-runtime/audio/recordings/start',
    { method: 'POST', body: JSON.stringify({ title: 'Queda de Energia', source: 'mic', mimeType: 'audio/wav' }) }
  )
  const recId = started.body.recording.id
  const wav = makeMinimalWav(1.0)
  await apiReq(`/api/plugin-runtime/audio/recordings/${recId}/chunk`, {
    method: 'POST',
    headers: { 'content-type': 'application/octet-stream', 'x-elapsed-sec': '1.0' },
    body: new Uint8Array(wav)
  })

  // Simulate unexpected restart
  audioService.initCatAudioRuntime()
  const afterCrash = audioService.getRecording(ownerId, recId)
  assert.equal(afterCrash.status, 'interrupted')

  // Recover via endpoint
  const recovered = await apiJson<{ recording: { status: string; sizeBytes: number } }>(
    `/api/plugin-runtime/audio/recordings/${recId}/recover`,
    { method: 'POST', body: '{}' }
  )
  assert.equal(recovered.status, 200)
  assert.equal(recovered.body.recording.status, 'ready')
  assert.ok(recovered.body.recording.sizeBytes > 0)
})

test('External audio import, Whisper model validation, local transcription, editing, export, and cancellation', async () => {
  await ensureAuthCookie()
  installAndEnableCatAudio()

  // Import external audio file via multipart form-data
  const wav = makeMinimalWav(1.0)
  const form = new FormData()
  form.append('file', new File([new Uint8Array(wav)], 'palestra.wav', { type: 'audio/wav' }))
  form.append('title', 'Palestra Importada')
  const imported = await apiReq('/api/plugin-runtime/audio/recordings/import', {
    method: 'POST',
    body: form
  })
  assert.equal(imported.status, 201)
  const importedJson = (await imported.json()) as { recording: { id: string; source: string; sizeBytes: number } }
  assert.equal(importedJson.recording.source, 'import')
  assert.equal(importedJson.recording.sizeBytes, wav.byteLength)
  const recId = importedJson.recording.id

  // Model manager lists all 5 Whisper tiers with pinned official SHA-256 hashes
  const modelsRes = await apiJson<{ models: Array<{ id: string; tier: string; expectedSha256: string | null }> }>('/api/plugin-runtime/audio/models')
  assert.equal(modelsRes.status, 200)
  const tiers = new Set(modelsRes.body.models.map((m) => m.tier))
  for (const t of ['tiny', 'base', 'small', 'medium', 'large']) {
    assert.ok(tiers.has(t), `Whisper model tier "${t}" must be listed`)
  }
  for (const m of modelsRes.body.models.filter((item) => item.id.startsWith('cataudio-whisper-'))) {
    assert.match(m.expectedSha256 || '', /^[a-f0-9]{64}$/, `Model ${m.id} must have pinned official SHA-256`)
  }

  // Reject corrupted model file
  const badModelForm = new FormData()
  badModelForm.append('file', new File([Buffer.from('<html>not a model</html>')], 'bad.bin'))
  const badModelRes = await apiReq('/api/plugin-runtime/audio/models/import', { method: 'POST', body: badModelForm })
  assert.equal(badModelRes.status, 400)

  // Import valid GGML model (>= 1 MB with ggml magic)
  const fakeModelBuf = Buffer.alloc(1024 * 1024 + 64)
  fakeModelBuf.writeUInt32LE(0x67676d6c, 0)
  const goodModelForm = new FormData()
  goodModelForm.append('file', new File([fakeModelBuf], 'ggml-tiny-test.bin'))
  goodModelForm.append('name', 'Whisper Tiny Test')
  const goodModelRes = await apiReq('/api/plugin-runtime/audio/models/import', { method: 'POST', body: goodModelForm })
  assert.equal(goodModelRes.status, 201)
  const importedModel = (await goodModelRes.json()) as { resource: { id: string } }
  const modelId = importedModel.resource.id

  // Verify model integrity
  const verifyRes = await apiJson<{ valid: boolean; sha256: string }>(
    `/api/plugin-runtime/audio/models/${encodeURIComponent(modelId)}/verify`,
    { method: 'POST', body: '{}' }
  )
  assert.equal(verifyRes.status, 200)
  assert.equal(verifyRes.body.valid, true)
  assert.equal(verifyRes.body.sha256.length, 64)

  // Create lightweight local mock whisper-cli script to test real child process execution & JSON parsing
  const mockWhisper = join(tempDir, 'mock-whisper.mjs')
  writeFileSync(
    mockWhisper,
    `#!${process.execPath}
import { writeFileSync } from 'node:fs'
const args = process.argv.slice(2)
const ofIdx = args.indexOf('-of')
const outPrefix = ofIdx >= 0 ? args[ofIdx + 1] : ''
process.stderr.write('whisper_full_with_state: auto-detected language: pt (p = 0.99)\\n')
process.stderr.write('whisper_print_progress_callback: progress = 50%\\n')
process.stderr.write('whisper_print_progress_callback: progress = 100%\\n')
writeFileSync(outPrefix + '.json', JSON.stringify({
  result: { language: 'pt' },
  transcription: [
    { offsets: { from: 0, to: 4200 }, text: ' Olá turma, hoje vamos estudar física.' },
    { offsets: { from: 4200, to: 9800 }, text: ' O professor João explicou a conservação de energia.' }
  ]
}))
`,
    'utf8'
  )
  chmodSync(mockWhisper, 0o755)

  const recPathBefore = audioService.getRecordingRow(ownerId, recId).file_path
  const hashBefore = statSync(recPathBefore).size

  const jobResult = await audioService.startTranscriptionJob(
    ownerId,
    recId,
    { modelId, language: 'auto', threads: 2, useGpu: false },
    { whisperBin: mockWhisper, skipConvert: true, awaitCompletion: true }
  )
  assert.equal(jobResult.status, 'done')
  assert.equal(jobResult.progress, 100)
  assert.equal(jobResult.detectedLanguage, 'pt')

  // Original audio preserved untouched
  assert.equal(statSync(recPathBefore).size, hashBefore)

  // Fetch transcription, edit/anonymize, and export in all formats
  const trGet = await apiJson<{ transcription: { segments: Array<{ id: string; startSec: number; endSec: number; text: string }> } }>(
    `/api/plugin-runtime/audio/recordings/${recId}/transcription`
  )
  assert.equal(trGet.status, 200)
  assert.equal(trGet.body.transcription.segments.length, 2)

  const editedSegments = trGet.body.transcription.segments.map((s) => ({
    ...s,
    text: s.text.replace('João', '[PROFESSOR]')
  }))
  const trPatch = await apiJson<{ transcription: { fullText: string; personalNotes: string } }>(
    `/api/plugin-runtime/audio/recordings/${recId}/transcription`,
    { method: 'PATCH', body: JSON.stringify({ segments: editedSegments, personalNotes: 'Revisar exercício 3.' }) }
  )
  assert.equal(trPatch.status, 200)
  assert.match(trPatch.body.transcription.fullText, /\[PROFESSOR\]/)
  assert.equal(trPatch.body.transcription.personalNotes, 'Revisar exercício 3.')

  for (const fmt of ['md', 'txt', 'srt', 'vtt'] as const) {
    const exp = await apiJson<{ content: string; fileName: string }>(
      `/api/plugin-runtime/audio/recordings/${recId}/export?format=${fmt}`
    )
    assert.equal(exp.status, 200)
    assert.ok(exp.body.fileName.endsWith(`.${fmt}`))
    assert.match(exp.body.content, /\[PROFESSOR\]/)
    if (fmt === 'md') {
      assert.match(exp.body.content, /# Palestra Importada/)
      assert.match(exp.body.content, /## Transcrição/)
      assert.match(exp.body.content, /## Marcadores/)
      assert.match(exp.body.content, /## Observações pessoais/)
      assert.match(exp.body.content, /Revisar exercício 3\./)
    }
  }

  // Test cancellation of an in-progress whisper.cpp child process
  const slowWhisper = join(tempDir, 'slow-whisper.mjs')
  writeFileSync(
    slowWhisper,
    `#!${process.execPath}
process.stderr.write('whisper_print_progress_callback: progress = 15%\\n')
setTimeout(() => {}, 30000)
`,
    'utf8'
  )
  chmodSync(slowWhisper, 0o755)

  const startedCancelJob = await audioService.startTranscriptionJob(
    ownerId,
    recId,
    { modelId, language: 'pt', threads: 1, useGpu: false },
    { whisperBin: slowWhisper, skipConvert: true, awaitCompletion: false }
  )
  assert.ok(['preparing', 'transcribing'].includes(startedCancelJob.status))
  await new Promise((r) => setTimeout(r, 150))

  const cancelled = await apiJson<{ job: { status: string } }>(
    `/api/plugin-runtime/audio/recordings/${recId}/transcribe`,
    { method: 'DELETE' }
  )
  assert.equal(cancelled.status, 200)
  assert.equal(cancelled.body.job.status, 'cancelled')

  // Real ffmpeg conversion check if ffmpeg is present on host
  let hasFfmpeg = false
  try {
    execFileSync('ffmpeg', ['-version'], { stdio: 'ignore' })
    hasFfmpeg = true
  } catch {
    hasFfmpeg = false
  }
  if (hasFfmpeg) {
    const convertedJob = await audioService.startTranscriptionJob(
      ownerId,
      recId,
      { modelId, language: 'pt', threads: 1, useGpu: false },
      { whisperBin: mockWhisper, skipConvert: false, awaitCompletion: true }
    )
    assert.equal(convertedJob.status, 'done')
  }

  // Long recording simulation: 200 incremental 16KB chunks (~3.2 MB written directly to disk, representing multi-hour Opus lecture)
  const longStart = await apiJson<{ recording: { id: string } }>(
    '/api/plugin-runtime/audio/recordings/start',
    { method: 'POST', body: JSON.stringify({ title: 'Aula 4 Horas Simulada', source: 'both', mimeType: 'audio/webm', bitrateKbps: 64 }) }
  )
  assert.equal(longStart.status, 201)
  const longId = longStart.body.recording.id
  const chunkPayload = Buffer.alloc(16 * 1024, 0x42)
  const rssBefore = process.memoryUsage().rss
  for (let i = 1; i <= 200; i++) {
    audioService.appendRecordingChunk(ownerId, longId, chunkPayload, i * 60)
  }
  const longFin = await audioService.finalizeRecordingSession(ownerId, longId, { durationSec: 12000 })
  const rssAfter = process.memoryUsage().rss
  assert.equal(longFin.status, 'ready')
  assert.equal(longFin.sizeBytes, 200 * 16 * 1024)
  assert.equal(longFin.durationSec, 12000)
  // Memory growth must stay minimal (no in-RAM audio accumulation)
  assert.ok(rssAfter - rssBefore < 40 * 1024 * 1024, `Unexpected RSS delta: ${rssAfter - rssBefore}`)
  await audioService.deleteRecording(ownerId, longId)
})

test('Live Linux PipeWire/PulseAudio native capture (mic + system monitor, pause/resume, Opus concat)', async (t) => {
  await ensureAuthCookie()
  installAndEnableCatAudio()

  const caps = await audioService.probeAudioCapabilities(ownerId)
  if (
    process.platform !== 'linux' ||
    (caps.audio.backend !== 'pipewire' && caps.audio.backend !== 'pulseaudio') ||
    !caps.audio.nativeSystemCapture ||
    !caps.audio.nativeMicCapture
  ) {
    t.skip('PipeWire/PulseAudio daemon with mic + monitor sources not active in this environment')
    return
  }

  const mic = caps.audio.devices.find((d) => d.kind === 'mic')!
  const mon = caps.audio.devices.find((d) => d.kind === 'monitor')!
  const rec = await audioService.startRecordingSession(ownerId, {
    title: 'PipeWire Native Test',
    source: 'both',
    captureEngine: caps.audio.backend,
    micDevice: mic.id,
    systemDevice: mon.id,
    micVolume: 1.0,
    systemVolume: 0.9,
    bitrateKbps: 64
  })
  assert.equal(rec.status, 'recording')

  await new Promise((r) => setTimeout(r, 900))
  const active = audioService.getActiveNativeStatus(ownerId)
  assert.equal(active.active, true)
  assert.equal(active.recordingId, rec.id)
  assert.ok(active.elapsedSec >= 0.5)

  await audioService.pauseRecordingSession(ownerId, rec.id)
  assert.equal(audioService.getActiveNativeStatus(ownerId).status, 'paused')
  await audioService.resumeRecordingSession(ownerId, rec.id)
  await new Promise((r) => setTimeout(r, 800))

  const fin = await audioService.finalizeRecordingSession(ownerId, rec.id)
  assert.equal(fin.status, 'ready')
  assert.ok(fin.sizeBytes > 1000, `Expected non-empty Opus OGG file, got ${fin.sizeBytes} bytes`)
  assert.ok(fin.durationSec >= 1.0, `Expected duration >= 1s, got ${fin.durationSec}`)
  await audioService.deleteRecording(ownerId, rec.id)
})

test('WASAPI Loopback PCM pipe to FFmpeg Opus pipeline (format handshake, live VU meter, pause/resume/concat)', async (t) => {
  await ensureAuthCookie()
  installAndEnableCatAudio()

  let hasFfmpeg = false
  try {
    execFileSync('ffmpeg', ['-version'], { stdio: 'ignore' })
    hasFfmpeg = true
  } catch {
    hasFfmpeg = false
  }
  if (!hasFfmpeg) {
    t.skip('FFmpeg not installed')
    return
  }

  // Simulate CatHub.exe --cataudio-wasapi-capture emitting CATHUB_WASAPI_FORMAT + real 440Hz PCM s16le stream
  const mockWasapiExe = join(tempDir, 'mock-wasapi-exe.mjs')
  writeFileSync(
    mockWasapiExe,
    `#!${process.execPath}
const args = process.argv.slice(2)
if (args[0] === '--cataudio-wasapi-list') {
  process.stdout.write(JSON.stringify([{ id: 'wasapi:default', label: 'Saída Padrão (WASAPI)', kind: 'monitor', isDefault: true }]))
  process.exit(0)
}
if (args[0] === '--cataudio-wasapi-capture') {
  process.stderr.write('CATHUB_WASAPI_FORMAT:{"format":"s16le","sampleRate":16000,"channels":1}\\n')
  const chunkSamples = 320 // 20ms at 16kHz
  let phase = 0
  const timer = setInterval(() => {
    const buf = Buffer.alloc(chunkSamples * 2)
    for (let i = 0; i < chunkSamples; i++) {
      const sample = Math.round(Math.sin((2 * Math.PI * 440 * phase++) / 16000) * 14000)
      buf.writeInt16LE(sample, i * 2)
    }
    if (!process.stdout.write(buf)) {
      // backpressure handled naturally
    }
  }, 20)
  process.stdout.on('error', () => { clearInterval(timer); process.exit(0) })
  process.on('SIGTERM', () => { clearInterval(timer); process.exit(0) })
}
`,
    'utf8'
  )
  chmodSync(mockWasapiExe, 0o755)

  const prevExe = process.env.CATHUB_DESKTOP_EXE
  process.env.CATHUB_DESKTOP_EXE = mockWasapiExe
  try {
    const rec = await audioService.startRecordingSession(ownerId, {
      title: 'WASAPI Loopback Pipeline Test',
      source: 'system',
      captureEngine: 'wasapi',
      systemDevice: 'wasapi:default',
      systemVolume: 1.0,
      bitrateKbps: 64
    })
    assert.equal(rec.status, 'recording')

    // Wait for RMS level to be emitted via ametadata direct=1
    let maxLevel = 0
    for (let i = 0; i < 12; i++) {
      await new Promise((r) => setTimeout(r, 120))
      const st = audioService.getActiveNativeStatus(ownerId)
      if (st.level > maxLevel) maxLevel = st.level
    }
    assert.ok(maxLevel > 0.2, `Expected live RMS VU level > 0.2 from 440Hz tone, got ${maxLevel}`)

    await audioService.pauseRecordingSession(ownerId, rec.id)
    assert.equal(audioService.getActiveNativeStatus(ownerId).status, 'paused')
    await audioService.resumeRecordingSession(ownerId, rec.id)
    await new Promise((r) => setTimeout(r, 700))

    const fin = await audioService.finalizeRecordingSession(ownerId, rec.id)
    assert.equal(fin.status, 'ready')
    assert.equal(fin.mimeType, 'audio/ogg')
    assert.ok(fin.sizeBytes > 1500, `Expected non-empty Opus OGG output, got ${fin.sizeBytes}`)
    assert.ok(fin.durationSec >= 1.2, `Expected >= 1.2s duration across 2 segments, got ${fin.durationSec}`)
    await audioService.deleteRecording(ownerId, rec.id)
  } finally {
    if (prevExe === undefined) delete process.env.CATHUB_DESKTOP_EXE
    else process.env.CATHUB_DESKTOP_EXE = prevExe
  }

  process.on('exit', () => {
    audioService.shutdownCatAudioRuntime()
    try {
      rmSync(tempDir, { recursive: true, force: true })
    } catch {
      // ignore
    }
  })
})
