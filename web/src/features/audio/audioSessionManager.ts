import { api, fetchWithProfile } from '../../api'

export type AudioSourceKind = 'mic' | 'system' | 'both'
export type CaptureEngineKind = 'browser' | 'pipewire' | 'pulseaudio' | 'dshow' | 'wasapi'

export type BrowserAudioDevice = {
  deviceId: string
  label: string
  kind: 'audioinput'
}

export type RecordingSnapshot = {
  active: boolean
  recordingId: string | null
  title: string
  status: 'idle' | 'recording' | 'paused' | 'finalizing'
  source: AudioSourceKind
  engine: CaptureEngineKind
  elapsedSec: number
  level: number
  sizeBytes: number
  micVolume: number
  systemVolume: number
  markersCount: number
  error: string | null
}

export type PlaybackSnapshot = {
  recordingId: string | null
  title: string
  playing: boolean
  currentTime: number
  duration: number
  playbackRate: number
  loading: boolean
  error: string | null
}

export type StartRecordingParams = {
  title?: string
  source: AudioSourceKind
  captureEngine: CaptureEngineKind
  micDeviceId?: string
  systemDeviceId?: string
  micVolume?: number
  systemVolume?: number
  bitrateKbps?: number
}

const DEFAULT_RECORDING: RecordingSnapshot = {
  active: false,
  recordingId: null,
  title: '',
  status: 'idle',
  source: 'mic',
  engine: 'browser',
  elapsedSec: 0,
  level: 0,
  sizeBytes: 0,
  micVolume: 1,
  systemVolume: 1,
  markersCount: 0,
  error: null
}

const DEFAULT_PLAYBACK: PlaybackSnapshot = {
  recordingId: null,
  title: '',
  playing: false,
  currentTime: 0,
  duration: 0,
  playbackRate: 1,
  loading: false,
  error: null
}

function pickSupportedRecorderMime(): string {
  if (typeof MediaRecorder === 'undefined') return 'audio/webm'
  const preferred = [
    'audio/webm;codecs=opus',
    'audio/ogg;codecs=opus',
    'audio/webm',
    'audio/ogg'
  ]
  for (const mime of preferred) {
    try {
      if (MediaRecorder.isTypeSupported(mime)) return mime
    } catch {
      // ignore
    }
  }
  return ''
}

class CatAudioSessionManager {
  private recState: RecordingSnapshot = { ...DEFAULT_RECORDING }
  private playState: PlaybackSnapshot = { ...DEFAULT_PLAYBACK }
  private recListeners = new Set<(snap: RecordingSnapshot) => void>()
  private playListeners = new Set<(snap: PlaybackSnapshot) => void>()

  // Browser WebAudio / MediaRecorder internals
  private recorder: MediaRecorder | null = null
  private audioCtx: AudioContext | null = null
  private micStream: MediaStream | null = null
  private sysStream: MediaStream | null = null
  private micGain: GainNode | null = null
  private sysGain: GainNode | null = null
  private analyser: AnalyserNode | null = null
  private analyserBuf: Float32Array<ArrayBuffer> | null = null
  private uploadChain: Promise<void> = Promise.resolve()
  private accumulatedSec = 0
  private segmentStartMs: number | null = null
  private meterTimer: number | null = null
  private nativePollTimer: number | null = null
  private beforeUnloadBound = false

  // Host-side same-origin streaming audio player (HTTP 206 Range requests)
  private audioEl: HTMLAudioElement | null = null

  getRecordingSnapshot(): RecordingSnapshot {
    return { ...this.recState }
  }

  getPlaybackSnapshot(): PlaybackSnapshot {
    return { ...this.playState }
  }

  subscribeRecording(fn: (snap: RecordingSnapshot) => void): () => void {
    this.recListeners.add(fn)
    fn(this.getRecordingSnapshot())
    return () => this.recListeners.delete(fn)
  }

  subscribePlayback(fn: (snap: PlaybackSnapshot) => void): () => void {
    this.playListeners.add(fn)
    fn(this.getPlaybackSnapshot())
    return () => this.playListeners.delete(fn)
  }

  private emitRecording() {
    const snap = this.getRecordingSnapshot()
    for (const fn of this.recListeners) {
      try { fn(snap) } catch { /* ignore */ }
    }
  }

  private emitPlayback() {
    const snap = this.getPlaybackSnapshot()
    for (const fn of this.playListeners) {
      try { fn(snap) } catch { /* ignore */ }
    }
  }

  private onBeforeUnload = (ev: BeforeUnloadEvent) => {
    if (this.recState.active && (this.recState.status === 'recording' || this.recState.status === 'paused')) {
      ev.preventDefault()
      ev.returnValue = 'Há uma gravação de áudio ativa no CatAudio. Deseja realmente sair?'
    }
  }

  private bindUnloadGuard(active: boolean) {
    if (typeof window === 'undefined') return
    if (active && !this.beforeUnloadBound) {
      window.addEventListener('beforeunload', this.onBeforeUnload)
      this.beforeUnloadBound = true
    } else if (!active && this.beforeUnloadBound) {
      window.removeEventListener('beforeunload', this.onBeforeUnload)
      this.beforeUnloadBound = false
    }
  }

  async listBrowserAudioDevices(): Promise<BrowserAudioDevice[]> {
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.enumerateDevices) {
      return []
    }
    try {
      const devices = await navigator.mediaDevices.enumerateDevices()
      return devices
        .filter((d) => d.kind === 'audioinput')
        .map((d, idx) => ({
          deviceId: d.deviceId,
          label: d.label || `Microfone ${idx + 1}`,
          kind: 'audioinput' as const
        }))
    } catch {
      return []
    }
  }

  async requestMicrophonePermission(): Promise<BrowserAudioDevice[]> {
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      throw new Error('API de microfone (MediaDevices) indisponível neste ambiente.')
    }
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
    stream.getTracks().forEach((t) => t.stop())
    return this.listBrowserAudioDevices()
  }

  private getCurrentElapsedSec(): number {
    const extra = this.segmentStartMs ? (Date.now() - this.segmentStartMs) / 1000 : 0
    return Number((this.accumulatedSec + extra).toFixed(2))
  }

  private cleanupBrowserNodes() {
    if (this.meterTimer !== null) {
      window.clearInterval(this.meterTimer)
      this.meterTimer = null
    }
    try { this.micStream?.getTracks().forEach((t) => t.stop()) } catch { /* ignore */ }
    try { this.sysStream?.getTracks().forEach((t) => t.stop()) } catch { /* ignore */ }
    try { void this.audioCtx?.close() } catch { /* ignore */ }
    this.micStream = null
    this.sysStream = null
    this.micGain = null
    this.sysGain = null
    this.analyser = null
    this.analyserBuf = null
    this.audioCtx = null
    this.recorder = null
  }

  private stopNativePolling() {
    if (this.nativePollTimer !== null) {
      window.clearInterval(this.nativePollTimer)
      this.nativePollTimer = null
    }
  }

  async startRecording(params: StartRecordingParams): Promise<RecordingSnapshot> {
    if (this.recState.active) {
      throw new Error('Já existe uma gravação em andamento.')
    }

    const micVolume = Math.max(0, Math.min(2, Number.isFinite(params.micVolume) ? Number(params.micVolume) : 1))
    const systemVolume = Math.max(0, Math.min(2, Number.isFinite(params.systemVolume) ? Number(params.systemVolume) : 1))
    const bitrateKbps = Math.max(24, Math.min(192, Math.round(params.bitrateKbps || 64)))

    const isNative =
      params.captureEngine === 'pipewire' ||
      params.captureEngine === 'pulseaudio' ||
      params.captureEngine === 'dshow' ||
      params.captureEngine === 'wasapi'

    if (isNative) {
      const res = await api<{ recording: { id: string; title: string } }>('/plugin-runtime/audio/recordings/start', {
        method: 'POST',
        body: JSON.stringify({
          title: params.title,
          source: params.source,
          captureEngine: params.captureEngine,
          micDevice: params.micDeviceId || undefined,
          systemDevice: params.systemDeviceId || undefined,
          micVolume,
          systemVolume,
          bitrateKbps
        })
      })

      this.recState = {
        active: true,
        recordingId: res.recording.id,
        title: res.recording.title,
        status: 'recording',
        source: params.source,
        engine: params.captureEngine,
        elapsedSec: 0,
        level: 0,
        sizeBytes: 0,
        micVolume,
        systemVolume,
        markersCount: 0,
        error: null
      }
      this.bindUnloadGuard(true)
      this.emitRecording()
      this.startNativePolling()
      return this.getRecordingSnapshot()
    }

    // Browser / WebAudio incremental disk streaming mode
    if (typeof navigator === 'undefined' || !navigator.mediaDevices || typeof MediaRecorder === 'undefined') {
      throw new Error('Gravação de áudio pelo navegador (MediaRecorder) indisponível neste ambiente.')
    }

    let micStream: MediaStream | null = null
    let sysStream: MediaStream | null = null

    try {
      if (params.source === 'mic' || params.source === 'both') {
        const audioConstraints: MediaTrackConstraints = params.micDeviceId
          ? { deviceId: { exact: params.micDeviceId }, echoCancellation: false, noiseSuppression: false, autoGainControl: false }
          : { echoCancellation: false, noiseSuppression: false, autoGainControl: false }
        micStream = await navigator.mediaDevices.getUserMedia({ audio: audioConstraints })
      }

      if (params.source === 'system' || params.source === 'both') {
        if (!navigator.mediaDevices.getDisplayMedia) {
          throw new Error(
            'Captura de áudio do sistema via navegador (getDisplayMedia) indisponível neste WebView. Use a captura nativa (PipeWire/PulseAudio ou loopback).'
          )
        }
        sysStream = await navigator.mediaDevices.getDisplayMedia({
          audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
          video: { width: 1, height: 1, frameRate: 1 }
        })
        if (sysStream.getAudioTracks().length === 0) {
          throw new Error(
            'Nenhuma faixa de áudio foi compartilhada. Marque a opção "Compartilhar áudio do sistema/guia" ao selecionar a tela.'
          )
        }
      }

      const AudioCtxCtor = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext
      const audioCtx = new AudioCtxCtor()
      const dest = audioCtx.createMediaStreamDestination()
      const analyser = audioCtx.createAnalyser()
      analyser.fftSize = 512
      analyser.smoothingTimeConstant = 0.75

      let micGain: GainNode | null = null
      let sysGain: GainNode | null = null

      if (micStream) {
        const src = audioCtx.createMediaStreamSource(micStream)
        micGain = audioCtx.createGain()
        micGain.gain.value = micVolume
        src.connect(micGain)
        micGain.connect(dest)
        micGain.connect(analyser)
      }

      if (sysStream) {
        const audioOnlyStream = new MediaStream(sysStream.getAudioTracks())
        const src = audioCtx.createMediaStreamSource(audioOnlyStream)
        sysGain = audioCtx.createGain()
        sysGain.gain.value = systemVolume
        src.connect(sysGain)
        sysGain.connect(dest)
        sysGain.connect(analyser)
      }

      const mimeType = pickSupportedRecorderMime()
      const started = await api<{ recording: { id: string; title: string } }>('/plugin-runtime/audio/recordings/start', {
        method: 'POST',
        body: JSON.stringify({
          title: params.title,
          source: params.source,
          captureEngine: 'browser',
          mimeType: mimeType || 'audio/webm',
          bitrateKbps
        })
      })

      const recorderOptions: MediaRecorderOptions = {
        audioBitsPerSecond: bitrateKbps * 1000
      }
      if (mimeType) recorderOptions.mimeType = mimeType
      const recorder = new MediaRecorder(dest.stream, recorderOptions)

      this.micStream = micStream
      this.sysStream = sysStream
      this.audioCtx = audioCtx
      this.micGain = micGain
      this.sysGain = sysGain
      this.analyser = analyser
      this.analyserBuf = new Float32Array(new ArrayBuffer(analyser.fftSize * 4))
      this.recorder = recorder
      this.accumulatedSec = 0
      this.segmentStartMs = Date.now()
      this.uploadChain = Promise.resolve()

      const recId = started.recording.id

      recorder.ondataavailable = (ev) => {
        if (!ev.data || ev.data.size === 0) return
        const chunk = ev.data
        const elapsed = this.getCurrentElapsedSec()
        this.uploadChain = this.uploadChain
          .then(async () => {
            const resp = await fetchWithProfile(
              `/api/plugin-runtime/audio/recordings/${encodeURIComponent(recId)}/chunk`,
              {
                method: 'POST',
                headers: {
                  'Content-Type': 'application/octet-stream',
                  'X-Elapsed-Sec': String(elapsed)
                },
                body: chunk,
                credentials: 'same-origin'
              }
            )
            if (resp.ok) {
              const data = (await resp.json()) as { sizeBytes?: number }
              if (typeof data.sizeBytes === 'number' && this.recState.recordingId === recId) {
                this.recState.sizeBytes = data.sizeBytes
              }
            }
          })
          .catch((err) => {
            if (this.recState.recordingId === recId) {
              this.recState.error = err instanceof Error ? err.message : 'Falha ao gravar bloco em disco'
              this.emitRecording()
            }
          })
      }

      recorder.onerror = () => {
        this.recState.error = 'Erro no gravador de áudio do navegador.'
        this.emitRecording()
      }

      // If user stops screen sharing externally, finalize gracefully
      if (sysStream) {
        const track = sysStream.getAudioTracks()[0]
        if (track) {
          track.onended = () => {
            if (this.recState.active && this.recState.recordingId === recId && this.recState.status !== 'finalizing') {
              void this.stopRecording()
            }
          }
        }
      }

      // Stream chunks to disk every 5 seconds so long 2-4h lectures never accumulate in RAM
      recorder.start(5000)

      this.recState = {
        active: true,
        recordingId: recId,
        title: started.recording.title,
        status: 'recording',
        source: params.source,
        engine: 'browser',
        elapsedSec: 0,
        level: 0,
        sizeBytes: 0,
        micVolume,
        systemVolume,
        markersCount: 0,
        error: null
      }
      this.bindUnloadGuard(true)
      this.emitRecording()

      // Lightweight ~10Hz VU meter & timer loop (0 CPU when idle)
      this.meterTimer = window.setInterval(() => {
        if (!this.recState.active) return
        let level = 0
        if (this.recState.status === 'recording' && this.analyser && this.analyserBuf) {
          this.analyser.getFloatTimeDomainData(this.analyserBuf)
          let sumSq = 0
          for (let i = 0; i < this.analyserBuf.length; i++) {
            const v = this.analyserBuf[i]
            sumSq += v * v
          }
          const rms = Math.sqrt(sumSq / this.analyserBuf.length)
          level = Math.max(0, Math.min(1, rms * 3.4))
        }
        this.recState.elapsedSec = this.getCurrentElapsedSec()
        this.recState.level = level
        this.emitRecording()
      }, 120)

      return this.getRecordingSnapshot()
    } catch (err) {
      micStream?.getTracks().forEach((t) => t.stop())
      sysStream?.getTracks().forEach((t) => t.stop())
      this.cleanupBrowserNodes()
      throw err
    }
  }

  private startNativePolling() {
    this.stopNativePolling()
    this.nativePollTimer = window.setInterval(() => {
      if (!this.recState.active || this.recState.engine === 'browser') {
        this.stopNativePolling()
        return
      }
      void api<{
        active: boolean
        recordingId: string | null
        title: string | null
        status: 'idle' | 'recording' | 'paused'
        elapsedSec: number
        level: number
        sizeBytes: number
        error: string | null
      }>('/plugin-runtime/audio/native/status')
        .then((st) => {
          if (!st.active && this.recState.status !== 'finalizing') {
            this.stopNativePolling()
            this.recState = { ...DEFAULT_RECORDING }
            this.bindUnloadGuard(false)
            this.emitRecording()
            return
          }
          if (st.active) {
            this.recState.elapsedSec = st.elapsedSec
            this.recState.level = st.level
            this.recState.sizeBytes = st.sizeBytes
            this.recState.status = st.status === 'paused' ? 'paused' : 'recording'
            if (st.error) this.recState.error = st.error
            this.emitRecording()
          }
        })
        .catch(() => {
          // transient poll failure
        })
    }, 500)
  }

  async pauseRecording(): Promise<RecordingSnapshot> {
    if (!this.recState.active || !this.recState.recordingId || this.recState.status !== 'recording') {
      return this.getRecordingSnapshot()
    }
    const recId = this.recState.recordingId
    if (this.recState.engine === 'browser') {
      if (this.recorder && this.recorder.state === 'recording') {
        this.recorder.pause()
      }
      if (this.segmentStartMs) {
        this.accumulatedSec += (Date.now() - this.segmentStartMs) / 1000
        this.segmentStartMs = null
      }
      this.recState.status = 'paused'
      this.recState.level = 0
      this.recState.elapsedSec = this.getCurrentElapsedSec()
      this.emitRecording()
      await api(`/plugin-runtime/audio/recordings/${encodeURIComponent(recId)}/pause`, {
        method: 'POST',
        body: JSON.stringify({ elapsedSec: this.recState.elapsedSec })
      })
    } else {
      await api(`/plugin-runtime/audio/recordings/${encodeURIComponent(recId)}/pause`, {
        method: 'POST',
        body: JSON.stringify({})
      })
      this.recState.status = 'paused'
      this.recState.level = 0
      this.emitRecording()
    }
    return this.getRecordingSnapshot()
  }

  async resumeRecording(): Promise<RecordingSnapshot> {
    if (!this.recState.active || !this.recState.recordingId || this.recState.status !== 'paused') {
      return this.getRecordingSnapshot()
    }
    const recId = this.recState.recordingId
    if (this.recState.engine === 'browser') {
      if (this.recorder && this.recorder.state === 'paused') {
        this.recorder.resume()
      }
      this.segmentStartMs = Date.now()
      this.recState.status = 'recording'
      this.emitRecording()
      await api(`/plugin-runtime/audio/recordings/${encodeURIComponent(recId)}/resume`, {
        method: 'POST',
        body: JSON.stringify({})
      })
    } else {
      await api(`/plugin-runtime/audio/recordings/${encodeURIComponent(recId)}/resume`, {
        method: 'POST',
        body: JSON.stringify({})
      })
      this.recState.status = 'recording'
      this.emitRecording()
    }
    return this.getRecordingSnapshot()
  }

  setVolumes(micVolume: number, systemVolume: number): RecordingSnapshot {
    const mic = Math.max(0, Math.min(2, Number(micVolume)))
    const sys = Math.max(0, Math.min(2, Number(systemVolume)))
    this.recState.micVolume = mic
    this.recState.systemVolume = sys
    if (this.micGain) this.micGain.gain.value = mic
    if (this.sysGain) this.sysGain.gain.value = sys
    this.emitRecording()
    return this.getRecordingSnapshot()
  }

  async addLiveMarker(label?: string): Promise<{ id: string; timeSec: number; label: string }> {
    if (!this.recState.active || !this.recState.recordingId) {
      throw new Error('Nenhuma gravação ativa para adicionar marcador.')
    }
    const timeSec = this.recState.engine === 'browser' ? this.getCurrentElapsedSec() : this.recState.elapsedSec
    const text = (label || '').trim() || `Marcador ${this.recState.markersCount + 1}`
    const res = await api<{ marker: { id: string; timeSec: number; label: string } }>(
      `/plugin-runtime/audio/recordings/${encodeURIComponent(this.recState.recordingId)}/markers`,
      {
        method: 'POST',
        body: JSON.stringify({ timeSec, label: text })
      }
    )
    this.recState.markersCount += 1
    this.emitRecording()
    return res.marker
  }

  async stopRecording(finalTitle?: string): Promise<{ recording: unknown }> {
    if (!this.recState.active || !this.recState.recordingId) {
      throw new Error('Nenhuma gravação ativa.')
    }
    const recId = this.recState.recordingId
    const engine = this.recState.engine
    this.recState.status = 'finalizing'
    this.recState.level = 0
    this.emitRecording()

    try {
      let durationSec = this.recState.elapsedSec
      if (engine === 'browser') {
        durationSec = this.getCurrentElapsedSec()
        const rec = this.recorder
        if (rec && rec.state !== 'inactive') {
          await new Promise<void>((resolveStop) => {
            rec.onstop = () => resolveStop()
            try { rec.stop() } catch { resolveStop() }
          })
        }
        // Wait for final chunk upload to finish writing to disk
        await this.uploadChain
        this.cleanupBrowserNodes()
      } else {
        this.stopNativePolling()
      }

      const finalized = await api<{ recording: unknown }>(
        `/plugin-runtime/audio/recordings/${encodeURIComponent(recId)}/finalize`,
        {
          method: 'POST',
          body: JSON.stringify({
            durationSec,
            ...(finalTitle?.trim() ? { title: finalTitle.trim() } : {})
          })
        }
      )
      return finalized
    } finally {
      this.accumulatedSec = 0
      this.segmentStartMs = null
      this.recState = { ...DEFAULT_RECORDING }
      this.bindUnloadGuard(false)
      this.emitRecording()
    }
  }

  // ==================== HOST STREAMING AUDIO PLAYER (HTTP 206 Range) ====================

  private ensureAudioElement(): HTMLAudioElement {
    if (this.audioEl) return this.audioEl
    const el = new Audio()
    el.preload = 'metadata'
    el.addEventListener('play', () => {
      this.playState.playing = true
      this.playState.error = null
      this.emitPlayback()
    })
    el.addEventListener('pause', () => {
      this.playState.playing = false
      this.emitPlayback()
    })
    el.addEventListener('ended', () => {
      this.playState.playing = false
      this.emitPlayback()
    })
    el.addEventListener('loadedmetadata', () => {
      if (Number.isFinite(el.duration) && el.duration > 0) {
        this.playState.duration = el.duration
      }
      this.playState.loading = false
      this.emitPlayback()
    })
    el.addEventListener('timeupdate', () => {
      this.playState.currentTime = el.currentTime || 0
      if (Number.isFinite(el.duration) && el.duration > 0) {
        this.playState.duration = el.duration
      }
      this.emitPlayback()
    })
    el.addEventListener('error', () => {
      this.playState.playing = false
      this.playState.loading = false
      this.playState.error = 'Não foi possível reproduzir este arquivo de áudio.'
      this.emitPlayback()
    })
    this.audioEl = el
    return el
  }

  async playRecording(recordingId: string, title: string, startSec?: number, fallbackDuration?: number): Promise<PlaybackSnapshot> {
    const el = this.ensureAudioElement()
    const streamUrl = `/api/plugin-runtime/audio/recordings/${encodeURIComponent(recordingId)}/stream`
    const changingTrack = this.playState.recordingId !== recordingId

    if (changingTrack) {
      el.pause()
      this.playState = {
        recordingId,
        title,
        playing: false,
        currentTime: startSec ?? 0,
        duration: fallbackDuration || 0,
        playbackRate: this.playState.playbackRate,
        loading: true,
        error: null
      }
      el.src = streamUrl
      el.playbackRate = this.playState.playbackRate
      this.emitPlayback()
    }

    if (typeof startSec === 'number' && Number.isFinite(startSec) && startSec >= 0) {
      try {
        el.currentTime = startSec
        this.playState.currentTime = startSec
      } catch {
        el.addEventListener(
          'loadedmetadata',
          () => {
            try { el.currentTime = startSec } catch { /* ignore */ }
          },
          { once: true }
        )
      }
    }

    try {
      await el.play()
    } catch (err) {
      this.playState.error = err instanceof Error ? err.message : 'Falha ao iniciar reprodução'
      this.emitPlayback()
    }
    return this.getPlaybackSnapshot()
  }

  pausePlayback(): PlaybackSnapshot {
    if (this.audioEl) {
      this.audioEl.pause()
    }
    this.playState.playing = false
    this.emitPlayback()
    return this.getPlaybackSnapshot()
  }

  seekPlayback(timeSec: number): PlaybackSnapshot {
    if (this.audioEl && Number.isFinite(timeSec) && timeSec >= 0) {
      try {
        this.audioEl.currentTime = timeSec
        this.playState.currentTime = timeSec
      } catch {
        // ignore if metadata not loaded
      }
    }
    this.emitPlayback()
    return this.getPlaybackSnapshot()
  }

  setPlaybackRate(rate: number): PlaybackSnapshot {
    const clamped = Math.max(0.5, Math.min(2.5, Number(rate) || 1))
    this.playState.playbackRate = clamped
    if (this.audioEl) this.audioEl.playbackRate = clamped
    this.emitPlayback()
    return this.getPlaybackSnapshot()
  }

  stopPlayback(): PlaybackSnapshot {
    if (this.audioEl) {
      this.audioEl.pause()
      this.audioEl.removeAttribute('src')
      this.audioEl.load()
    }
    this.playState = { ...DEFAULT_PLAYBACK, playbackRate: this.playState.playbackRate }
    this.emitPlayback()
    return this.getPlaybackSnapshot()
  }

  // ==================== STREAMING FILE IMPORTS & EXPORTS ====================

  async importAudioFile(file: File, title?: string): Promise<{ recording: unknown }> {
    const form = new FormData()
    form.append('file', file)
    if (title?.trim()) form.append('title', title.trim())
    const res = await fetchWithProfile('/api/plugin-runtime/audio/recordings/import', {
      method: 'POST',
      body: form,
      credentials: 'same-origin'
    })
    const data = await res.json().catch(() => ({}))
    if (!res.ok) throw new Error((data as { error?: string }).error || 'Falha ao importar arquivo de áudio.')
    return data as { recording: unknown }
  }

  async importWhisperModel(file: File, name?: string): Promise<{ resource: unknown }> {
    const form = new FormData()
    form.append('file', file)
    if (name?.trim()) form.append('name', name.trim())
    const res = await fetchWithProfile('/api/plugin-runtime/audio/models/import', {
      method: 'POST',
      body: form,
      credentials: 'same-origin'
    })
    const data = await res.json().catch(() => ({}))
    if (!res.ok) throw new Error((data as { error?: string }).error || 'Falha ao importar modelo Whisper.')
    return data as { resource: unknown }
  }

  triggerRecordingDownload(recordingId: string, suggestedName?: string): void {
    const a = document.createElement('a')
    a.href = `/api/plugin-runtime/audio/recordings/${encodeURIComponent(recordingId)}/download`
    if (suggestedName) a.download = suggestedName
    a.style.display = 'none'
    document.body.appendChild(a)
    a.click()
    a.remove()
  }
}

export const audioSessionManager = new CatAudioSessionManager()
