import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  AlertTriangle,
  AudioWaveform,
  BookmarkPlus,
  CheckCircle2,
  Copy,
  Cpu,
  Download,
  Edit3,
  FileAudio,
  FilePlus2,
  FileText,
  FolderOpen,
  HardDrive,
  Laptop,
  Mic,
  Pause,
  Play,
  RefreshCw,
  RotateCcw,
  Save,
  Settings2,
  Shield,
  ShieldCheck,
  Square,
  Trash2,
  Upload,
  Volume2,
  X
} from 'lucide-react'
import type { PluginViewProps } from '../../sdk/types'
import {
  WHISPER_LANGUAGES,
  anonymizeSegments,
  formatAudioHms,
  formatFileSize,
  formatRecordingDate,
  sourceLabel,
  transcriptionStatusLabel,
  triggerTextDownload
} from './service'
import type { AudioMarker, TranscriptSegment } from './service'

type AudioTab = 'recorder' | 'library' | 'transcriptions' | 'settings'
type AudioSource = 'mic' | 'system' | 'both'
type CaptureEngine = 'browser' | 'pipewire' | 'pulseaudio' | 'dshow' | 'wasapi'

type RecordingItem = {
  id: string
  title: string
  fileName: string
  mimeType: string
  source: string
  captureEngine: string
  durationSec: number
  sizeBytes: number
  bitrateKbps: number
  status: 'recording' | 'paused' | 'ready' | 'interrupted'
  transcriptionStatus: 'none' | 'queued' | 'transcribing' | 'done' | 'error' | 'cancelled'
  markerCount: number
  streamUrl: string
  downloadUrl: string
  createdAt: string
  updatedAt: string
}

type TranscriptionRecord = {
  recordingId: string
  modelId: string
  modelName: string
  requestedLanguage: string
  detectedLanguage: string | null
  segments: TranscriptSegment[]
  fullText: string
  personalNotes: string
  durationSec: number
  createdAt: string
  updatedAt: string
}

type TranscriptionJob = {
  recordingId: string
  status: 'queued' | 'preparing' | 'transcribing' | 'saving' | 'done' | 'error' | 'cancelled'
  progress: number
  phase: string
  modelId: string
  modelName: string
  requestedLanguage: string
  detectedLanguage: string | null
  useGpu: boolean
  threads: number
  error: string | null
}

type WhisperModelItem = {
  id: string
  name: string
  description: string
  estimatedSizeBytes: number
  installedSizeBytes: number
  installed: boolean
  verified: boolean
  installedSha256: string | null
  tier: string
  minRamGb: number
  recommendedRamGb: number
  requirementsLabel: string
  compatible: boolean
  recommended: boolean
  ggmlValid: boolean | null
  integrityNote: string | null
  transfer: {
    status: string
    downloadedBytes: number
    totalBytes: number
    percent: number
    error: string | null
  } | null
}

type AudioCapabilities = {
  os: {
    platform: string
    cpus: number
    recommendedThreads: number
    totalMemoryBytes: number
    freeMemoryBytes: number
  }
  disk: {
    dir: string
    freeBytes: number
    totalBytes: number
    lowSpace: boolean
    estimatedHoursAt64k: number
  }
  audio: {
    backend: 'pipewire' | 'pulseaudio' | 'wasapi' | 'dshow' | 'browser-only'
    backendLabel: string
    nativeMicCapture: boolean
    nativeSystemCapture: boolean
    browserSystemCaptureHint: string
    devices: Array<{ id: string; label: string; kind: 'mic' | 'monitor'; state?: string }>
    warnings: string[]
  }
  binaries: {
    ffmpeg: { available: boolean; path: string | null; version: string | null }
    ffprobe: { available: boolean; path: string | null; version: string | null }
    whisper: { available: boolean; path: string | null; version: string | null }
  }
  gpu: {
    available: boolean
    backend: string
    name: string | null
    notes: string
  }
  transcriptionReady: boolean
  storagePolicy: {
    recordingsDir: string
    syncExcluded: boolean
    note: string
  }
}

type RecordingSnapshot = {
  active: boolean
  recordingId: string | null
  title: string
  status: 'idle' | 'recording' | 'paused' | 'finalizing'
  source: AudioSource
  engine: CaptureEngine
  elapsedSec: number
  level: number
  sizeBytes: number
  micVolume: number
  systemVolume: number
  markersCount: number
  error: string | null
}

type PlaybackSnapshot = {
  recordingId: string | null
  title: string
  playing: boolean
  currentTime: number
  duration: number
  playbackRate: number
  loading: boolean
  error: string | null
}

type BrowserDevice = { deviceId: string; label: string; kind: 'audioinput' }

type CatAudioBridge = {
  runtimeRequest<T>(path: string, method?: string, body?: string): Promise<T>
  onAudioRecordingChange(cb: (snap: RecordingSnapshot) => void): () => void
  onAudioPlaybackChange(cb: (snap: PlaybackSnapshot) => void): () => void
  audioListDevices(): Promise<BrowserDevice[]>
  audioRequestMicPermission(): Promise<BrowserDevice[]>
  audioStartSession(params: {
    title?: string
    source: AudioSource
    captureEngine: CaptureEngine
    micDeviceId?: string
    systemDeviceId?: string
    micVolume?: number
    systemVolume?: number
    bitrateKbps?: number
  }): Promise<RecordingSnapshot>
  audioPauseSession(): Promise<RecordingSnapshot>
  audioResumeSession(): Promise<RecordingSnapshot>
  audioStopSession(title?: string): Promise<{ recording: RecordingItem }>
  audioSetVolumes(micVolume: number, systemVolume: number): Promise<RecordingSnapshot>
  audioAddLiveMarker(label?: string): Promise<AudioMarker>
  audioGetRecordingState(): Promise<RecordingSnapshot>
  audioPlay(recordingId: string, title: string, startSec?: number, durationSec?: number): Promise<PlaybackSnapshot>
  audioPause(): Promise<PlaybackSnapshot>
  audioSeek(timeSec: number): Promise<PlaybackSnapshot>
  audioSetRate(rate: number): Promise<PlaybackSnapshot>
  audioStopPlayback(): Promise<PlaybackSnapshot>
  audioGetPlaybackState(): Promise<PlaybackSnapshot>
  audioImportFile(file: File, title?: string): Promise<{ recording: RecordingItem }>
  audioImportModel(file: File, label?: string): Promise<{ resource: unknown }>
  audioDownloadRecording(recordingId: string, fileName?: string): Promise<{ ok: boolean }>
}

function getBridge(): CatAudioBridge {
  return (window as unknown as { CatHub: CatAudioBridge }).CatHub
}

const SPEED_OPTIONS = [0.5, 0.75, 1, 1.25, 1.5, 1.75, 2]

export default function CatAudioView({ config, saveConfig, host }: PluginViewProps) {
  const [tab, setTab] = useState<AudioTab>('recorder')
  const [caps, setCaps] = useState<AudioCapabilities | null>(null)
  const [recordings, setRecordings] = useState<RecordingItem[]>([])
  const [models, setModels] = useState<WhisperModelItem[]>([])
  const [hostRamGb, setHostRamGb] = useState<number>(0)
  const [browserDevices, setBrowserDevices] = useState<BrowserDevice[]>([])
  const [activeJobs, setActiveJobs] = useState<Record<string, TranscriptionJob>>({})
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  // Live host recording & playback snapshots
  const [recState, setRecState] = useState<RecordingSnapshot>({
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
  })
  const [playState, setPlayState] = useState<PlaybackSnapshot>({
    recordingId: null,
    title: '',
    playing: false,
    currentTime: 0,
    duration: 0,
    playbackRate: Number(config.defaultPlaybackRate || 1),
    loading: false,
    error: null
  })

  // Recorder form state
  const [recTitle, setRecTitle] = useState('')
  const [recSource, setRecSource] = useState<AudioSource>(
    (['mic', 'system', 'both'].includes(String(config.defaultSource)) ? String(config.defaultSource) : 'mic') as AudioSource
  )
  const [captureMode, setCaptureMode] = useState<'auto' | 'browser' | 'native'>('auto')
  const [micDeviceId, setMicDeviceId] = useState('')
  const [sysDeviceId, setSysDeviceId] = useState('')
  const [micVolume, setMicVolume] = useState(1)
  const [sysVolume, setSysVolume] = useState(1)
  const [liveMarkerInput, setLiveMarkerInput] = useState('')
  const [liveMarkers, setLiveMarkers] = useState<AudioMarker[]>([])
  const [privacyDismissed, setPrivacyDismissed] = useState(Boolean(config.privacyNoticeDismissed))

  // Library state
  const [searchQuery, setSearchQuery] = useState('')
  const [selectedRecId, setSelectedRecId] = useState<string>('')
  const [selectedMarkers, setSelectedMarkers] = useState<AudioMarker[]>([])
  const [playerMarkerLabel, setPlayerMarkerLabel] = useState('')
  const [renamingId, setRenamingId] = useState<string | null>(null)
  const [renameValue, setRenameValue] = useState('')
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null)
  const [importingAudio, setImportingAudio] = useState(false)

  // Transcription state
  const [transcriptRecId, setTranscriptRecId] = useState<string>('')
  const [transcription, setTranscription] = useState<TranscriptionRecord | null>(null)
  const [transcriptMarkers, setTranscriptMarkers] = useState<AudioMarker[]>([])
  const [editSegments, setEditSegments] = useState<TranscriptSegment[]>([])
  const [editPersonalNotes, setEditPersonalNotes] = useState('')
  const [transcriptDirty, setTranscriptDirty] = useState(false)
  const [selectedModelId, setSelectedModelId] = useState<string>(String(config.defaultModelId || ''))
  const [selectedLanguage, setSelectedLanguage] = useState<string>(String(config.defaultLanguage || 'pt'))
  const [useGpu, setUseGpu] = useState<boolean>(config.useGpu !== false)
  const [threads, setThreads] = useState<number>(Number(config.threads || 0))
  const [anonFind, setAnonFind] = useState('')
  const [anonReplace, setAnonReplace] = useState('[ANONIMIZADO]')
  const [showAnonBar, setShowAnonBar] = useState(false)

  // Settings form state
  const [bitrateKbps, setBitrateKbps] = useState<number>(Number(config.bitrateKbps || 64))
  const [whisperBinaryPath, setWhisperBinaryPath] = useState<string>(String(config.whisperBinaryPath || ''))
  const [confirmDeleteModelId, setConfirmDeleteModelId] = useState<string | null>(null)
  const [verifyingModelId, setVerifyingModelId] = useState<string | null>(null)

  const bridgeRef = useRef<CatAudioBridge | null>(null)
  if (!bridgeRef.current) bridgeRef.current = getBridge()

  const loadCapabilities = useCallback(async () => {
    try {
      const data = await bridgeRef.current!.runtimeRequest<AudioCapabilities>('/plugin-runtime/audio/capabilities')
      setCaps(data)
      setThreads((curr) => (curr > 0 ? curr : data.os.recommendedThreads))
      if (!sysDeviceId) {
        const monitor = data.audio.devices.find((d) => d.kind === 'monitor')
        if (monitor) setSysDeviceId(monitor.id)
      }
      if (!micDeviceId) {
        const mic = data.audio.devices.find((d) => d.kind === 'mic')
        if (mic) setMicDeviceId(mic.id)
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Falha ao detectar capacidades de áudio.')
    }
  }, [micDeviceId, sysDeviceId])

  const loadRecordings = useCallback(async () => {
    try {
      const data = await bridgeRef.current!.runtimeRequest<{
        recordings: RecordingItem[]
        activeJobs: TranscriptionJob[]
      }>('/plugin-runtime/audio/recordings')
      setRecordings(data.recordings || [])
      const jobMap: Record<string, TranscriptionJob> = {}
      for (const job of data.activeJobs || []) jobMap[job.recordingId] = job
      setActiveJobs(jobMap)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Falha ao carregar biblioteca de gravações.')
    }
  }, [])

  const loadModels = useCallback(async () => {
    try {
      const data = await bridgeRef.current!.runtimeRequest<{
        models: WhisperModelItem[]
        hostRamGb: number
      }>('/plugin-runtime/audio/models')
      setModels(data.models || [])
      setHostRamGb(data.hostRamGb || 0)
      setSelectedModelId((curr) => {
        if (curr && data.models.some((m) => m.id === curr && m.installed)) return curr
        const firstInstalled = data.models.find((m) => m.installed)
        return firstInstalled ? firstInstalled.id : curr
      })
    } catch {
      // ignore if models endpoint unavailable
    }
  }, [])

  const loadBrowserDevices = useCallback(async () => {
    try {
      const list = await bridgeRef.current!.audioListDevices()
      setBrowserDevices(list)
    } catch {
      // ignore
    }
  }, [])

  const loadRecordingMarkers = useCallback(async (recordingId: string) => {
    if (!recordingId) {
      setSelectedMarkers([])
      return
    }
    try {
      const data = await bridgeRef.current!.runtimeRequest<{ markers: AudioMarker[] }>(
        `/plugin-runtime/audio/recordings/${encodeURIComponent(recordingId)}/markers`
      )
      setSelectedMarkers(data.markers || [])
    } catch {
      setSelectedMarkers([])
    }
  }, [])

  const loadTranscriptionFor = useCallback(async (recordingId: string) => {
    if (!recordingId) {
      setTranscription(null)
      setEditSegments([])
      setEditPersonalNotes('')
      setTranscriptMarkers([])
      setTranscriptDirty(false)
      return
    }
    try {
      const data = await bridgeRef.current!.runtimeRequest<{
        transcription: TranscriptionRecord | null
        job: TranscriptionJob | null
        markers: AudioMarker[]
      }>(`/plugin-runtime/audio/recordings/${encodeURIComponent(recordingId)}/transcription`)
      setTranscription(data.transcription)
      setEditSegments(data.transcription?.segments || [])
      setEditPersonalNotes(data.transcription?.personalNotes || '')
      setTranscriptMarkers(data.markers || [])
      setTranscriptDirty(false)
      if (data.job) {
        setActiveJobs((prev) => ({ ...prev, [recordingId]: data.job! }))
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Falha ao carregar transcrição.')
    }
  }, [])

  // Initial bootstrap + subscribe to host audio recording & playback events
  useEffect(() => {
    const b = bridgeRef.current!
    void loadCapabilities()
    void loadRecordings()
    void loadModels()
    void loadBrowserDevices()
    void b.audioGetRecordingState().then(setRecState).catch(() => {})
    void b.audioGetPlaybackState().then(setPlayState).catch(() => {})

    const unsubRec = b.onAudioRecordingChange((snap) => {
      setRecState(snap)
      if (!snap.active) {
        void loadRecordings()
      }
    })
    const unsubPlay = b.onAudioPlaybackChange(setPlayState)
    return () => {
      unsubRec()
      unsubPlay()
    }
  }, [loadCapabilities, loadRecordings, loadModels, loadBrowserDevices])

  // Load markers for active recording session if user navigated away and returned
  useEffect(() => {
    if (recState.active && recState.recordingId) {
      void bridgeRef.current!
        .runtimeRequest<{ markers: AudioMarker[] }>(
          `/plugin-runtime/audio/recordings/${encodeURIComponent(recState.recordingId)}/markers`
        )
        .then((res) => setLiveMarkers(res.markers || []))
        .catch(() => {})
    } else {
      setLiveMarkers([])
    }
  }, [recState.active, recState.recordingId, recState.markersCount])

  // Poll active transcription jobs & downloading models ONLY while active (0 CPU when idle!)
  const hasActiveJobs = useMemo(
    () => Object.values(activeJobs).some((j) => ['queued', 'preparing', 'transcribing', 'saving'].includes(j.status)),
    [activeJobs]
  )
  const hasDownloadingModels = useMemo(
    () => models.some((m) => m.transfer && ['downloading', 'verifying'].includes(m.transfer.status)),
    [models]
  )

  useEffect(() => {
    if (!hasActiveJobs) return
    const timer = window.setInterval(() => {
      void loadRecordings()
      if (transcriptRecId) void loadTranscriptionFor(transcriptRecId)
    }, 1000)
    return () => window.clearInterval(timer)
  }, [hasActiveJobs, loadRecordings, loadTranscriptionFor, transcriptRecId])

  useEffect(() => {
    if (!hasDownloadingModels) return
    const timer = window.setInterval(() => {
      void loadModels()
    }, 1000)
    return () => window.clearInterval(timer)
  }, [hasDownloadingModels, loadModels])

  // Keep selected library recording markers synced
  useEffect(() => {
    if (selectedRecId) void loadRecordingMarkers(selectedRecId)
  }, [selectedRecId, loadRecordingMarkers])

  useEffect(() => {
    if (transcriptRecId) void loadTranscriptionFor(transcriptRecId)
  }, [transcriptRecId, loadTranscriptionFor])

  // Determine effective capture engine based on OS capabilities & selected source
  const resolvedEngine: CaptureEngine = useMemo(() => {
    const backend = caps?.audio.backend
    const isNativeBackend = backend === 'pipewire' || backend === 'pulseaudio' || backend === 'dshow' || backend === 'wasapi'
    const nativeCanHandleSource =
      isNativeBackend &&
      ((recSource === 'mic' && caps?.audio.nativeMicCapture) ||
        (recSource === 'system' && caps?.audio.nativeSystemCapture) ||
        (recSource === 'both' && caps?.audio.nativeMicCapture && caps?.audio.nativeSystemCapture))

    if (captureMode === 'native') {
      if (nativeCanHandleSource && backend) return backend
      return 'browser'
    }
    if (captureMode === 'browser') return 'browser'
    // Auto: on Linux PipeWire/PulseAudio or Windows WASAPI prefer native for system/both
    if (nativeCanHandleSource && (backend === 'pipewire' || backend === 'pulseaudio' || backend === 'wasapi') && recSource !== 'mic') {
      return backend
    }
    return 'browser'
  }, [caps, captureMode, recSource])

  const nativeSupportedForSource = useMemo(() => {
    const backend = caps?.audio.backend
    if (backend !== 'pipewire' && backend !== 'pulseaudio' && backend !== 'dshow' && backend !== 'wasapi') return false
    if (recSource === 'mic') return Boolean(caps?.audio.nativeMicCapture)
    if (recSource === 'system') return Boolean(caps?.audio.nativeSystemCapture)
    return Boolean(caps?.audio.nativeMicCapture && caps?.audio.nativeSystemCapture)
  }, [caps, recSource])

  const nativeMics = useMemo(() => (caps?.audio.devices || []).filter((d) => d.kind === 'mic'), [caps])
  const nativeMonitors = useMemo(() => (caps?.audio.devices || []).filter((d) => d.kind === 'monitor'), [caps])

  const interruptedRecordings = useMemo(
    () => recordings.filter((r) => r.status === 'interrupted'),
    [recordings]
  )
  const readyRecordings = useMemo(
    () => recordings.filter((r) => r.status === 'ready'),
    [recordings]
  )
  const filteredRecordings = useMemo(() => {
    const q = searchQuery.trim().toLowerCase()
    if (!q) return readyRecordings
    return readyRecordings.filter(
      (r) =>
        r.title.toLowerCase().includes(q) ||
        sourceLabel(r.source).toLowerCase().includes(q) ||
        transcriptionStatusLabel(r.transcriptionStatus).toLowerCase().includes(q)
    )
  }, [readyRecordings, searchQuery])

  const installedModels = useMemo(() => models.filter((m) => m.installed), [models])

  // ==================== HANDLERS ====================

  const handleStartRecording = async () => {
    setError('')
    setBusy(true)
    try {
      await bridgeRef.current!.audioStartSession({
        title: recTitle.trim() || undefined,
        source: recSource,
        captureEngine: resolvedEngine,
        micDeviceId: resolvedEngine === 'browser' ? micDeviceId || undefined : micDeviceId || nativeMics[0]?.id,
        systemDeviceId: resolvedEngine === 'browser' ? undefined : sysDeviceId || nativeMonitors[0]?.id,
        micVolume,
        systemVolume: sysVolume,
        bitrateKbps
      })
      host.notify('Gravação iniciada. Você pode navegar pelo CatHub normalmente.', 'ok')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível iniciar a gravação.')
    } finally {
      setBusy(false)
    }
  }

  const handlePauseResume = async () => {
    setError('')
    try {
      if (recState.status === 'recording') {
        await bridgeRef.current!.audioPauseSession()
      } else if (recState.status === 'paused') {
        await bridgeRef.current!.audioResumeSession()
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Falha ao pausar/retomar gravação.')
    }
  }

  const handleStopRecording = async () => {
    setError('')
    setBusy(true)
    try {
      const res = await bridgeRef.current!.audioStopSession(recTitle.trim() || undefined)
      setRecTitle('')
      await loadRecordings()
      if (res?.recording?.id) {
        setSelectedRecId(res.recording.id)
        setTranscriptRecId(res.recording.id)
      }
      host.notify('Gravação salva em disco na Biblioteca!', 'ok')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Falha ao finalizar gravação.')
    } finally {
      setBusy(false)
    }
  }

  const handleVolumeChange = (nextMic: number, nextSys: number) => {
    setMicVolume(nextMic)
    setSysVolume(nextSys)
    if (recState.active) {
      void bridgeRef.current!.audioSetVolumes(nextMic, nextSys)
    }
  }

  const handleAddLiveMarker = async () => {
    if (!recState.active) return
    setError('')
    try {
      await bridgeRef.current!.audioAddLiveMarker(liveMarkerInput.trim() || undefined)
      setLiveMarkerInput('')
      host.notify(`Marcador registrado em ${formatAudioHms(recState.elapsedSec)}`, 'ok')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Falha ao adicionar marcador.')
    }
  }

  const handleRequestMicPerm = async () => {
    setError('')
    try {
      const list = await bridgeRef.current!.audioRequestMicPermission()
      setBrowserDevices(list)
      await loadCapabilities()
      host.notify('Dispositivos de microfone atualizados.', 'ok')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Permissão de microfone negada ou indisponível.')
    }
  }

  const handleImportAudio = async (file: File | undefined) => {
    if (!file) return
    setError('')
    setImportingAudio(true)
    try {
      const res = await bridgeRef.current!.audioImportFile(file)
      await loadRecordings()
      if (res?.recording?.id) {
        setSelectedRecId(res.recording.id)
      }
      host.notify(`Áudio "${file.name}" importado para a biblioteca local.`, 'ok')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Falha ao importar arquivo de áudio.')
    } finally {
      setImportingAudio(false)
    }
  }

  const handleRecoverRecording = async (id: string) => {
    setError('')
    try {
      await bridgeRef.current!.runtimeRequest(`/plugin-runtime/audio/recordings/${encodeURIComponent(id)}/recover`, 'POST', '{}')
      await loadRecordings()
      host.notify('Gravação interrompida recuperada com sucesso!', 'ok')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Falha ao recuperar gravação.')
    }
  }

  const handleRename = async (id: string) => {
    if (!renameValue.trim()) return
    setError('')
    try {
      await bridgeRef.current!.runtimeRequest(
        `/plugin-runtime/audio/recordings/${encodeURIComponent(id)}`,
        'PATCH',
        JSON.stringify({ title: renameValue.trim() })
      )
      setRenamingId(null)
      await loadRecordings()
      host.notify('Gravação renomeada.', 'ok')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Falha ao renomear gravação.')
    }
  }

  const handleDeleteRecording = async (id: string) => {
    setError('')
    try {
      if (playState.recordingId === id) {
        await bridgeRef.current!.audioStopPlayback()
      }
      await bridgeRef.current!.runtimeRequest(`/plugin-runtime/audio/recordings/${encodeURIComponent(id)}`, 'DELETE')
      setConfirmDeleteId(null)
      if (selectedRecId === id) setSelectedRecId('')
      if (transcriptRecId === id) {
        setTranscriptRecId('')
        setTranscription(null)
      }
      await loadRecordings()
      host.notify('Gravação excluída do disco.', 'info')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Falha ao excluir gravação.')
    }
  }

  const handlePlayToggle = async (rec: RecordingItem, startSec?: number) => {
    setSelectedRecId(rec.id)
    if (playState.recordingId === rec.id && playState.playing && startSec === undefined) {
      await bridgeRef.current!.audioPause()
    } else {
      await bridgeRef.current!.audioPlay(rec.id, rec.title, startSec, rec.durationSec)
    }
  }

  const handleAddPlaybackMarker = async () => {
    if (!selectedRecId) return
    const timeSec = playState.recordingId === selectedRecId ? playState.currentTime : 0
    const label = playerMarkerLabel.trim() || `Trecho ${selectedMarkers.length + 1}`
    try {
      await bridgeRef.current!.runtimeRequest(
        `/plugin-runtime/audio/recordings/${encodeURIComponent(selectedRecId)}/markers`,
        'POST',
        JSON.stringify({ timeSec, label })
      )
      setPlayerMarkerLabel('')
      await loadRecordingMarkers(selectedRecId)
      await loadRecordings()
      host.notify(`Marcador salvo em ${formatAudioHms(timeSec)}`, 'ok')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Falha ao salvar marcador.')
    }
  }

  const handleDeleteMarker = async (recordingId: string, markerId: string) => {
    try {
      await bridgeRef.current!.runtimeRequest(
        `/plugin-runtime/audio/recordings/${encodeURIComponent(recordingId)}/markers/${encodeURIComponent(markerId)}`,
        'DELETE'
      )
      await loadRecordingMarkers(recordingId)
      if (transcriptRecId === recordingId) await loadTranscriptionFor(recordingId)
      await loadRecordings()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Falha ao remover marcador.')
    }
  }

  const handleStartTranscription = async (recordingId: string) => {
    if (!recordingId) return
    setError('')
    if (!selectedModelId) {
      setError('Nenhum modelo Whisper instalado. Baixe um modelo na aba Configurações.')
      return
    }
    try {
      const res = await bridgeRef.current!.runtimeRequest<{ job: TranscriptionJob }>(
        `/plugin-runtime/audio/recordings/${encodeURIComponent(recordingId)}/transcribe`,
        'POST',
        JSON.stringify({
          modelId: selectedModelId,
          language: selectedLanguage,
          threads: threads || caps?.os.recommendedThreads || 2,
          useGpu: Boolean(caps?.gpu.available && useGpu)
        })
      )
      setActiveJobs((prev) => ({ ...prev, [recordingId]: res.job }))
      setTranscriptRecId(recordingId)
      setTab('transcriptions')
      host.notify('Transcrição local iniciada com whisper.cpp.', 'info')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível iniciar a transcrição.')
    }
  }

  const handleCancelTranscription = async (recordingId: string) => {
    setError('')
    try {
      const res = await bridgeRef.current!.runtimeRequest<{ job: TranscriptionJob }>(
        `/plugin-runtime/audio/recordings/${encodeURIComponent(recordingId)}/transcribe`,
        'DELETE'
      )
      setActiveJobs((prev) => ({ ...prev, [recordingId]: res.job }))
      await loadRecordings()
      host.notify('Transcrição cancelada.', 'info')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Falha ao cancelar transcrição.')
    }
  }

  const handleSaveTranscriptionEdits = async () => {
    if (!transcriptRecId) return
    setError('')
    try {
      const res = await bridgeRef.current!.runtimeRequest<{ transcription: TranscriptionRecord }>(
        `/plugin-runtime/audio/recordings/${encodeURIComponent(transcriptRecId)}/transcription`,
        'PATCH',
        JSON.stringify({
          segments: editSegments,
          personalNotes: editPersonalNotes
        })
      )
      setTranscription(res.transcription)
      setEditSegments(res.transcription.segments)
      setEditPersonalNotes(res.transcription.personalNotes)
      setTranscriptDirty(false)
      host.notify('Alterações na transcrição salvas localmente.', 'ok')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Falha ao salvar edição da transcrição.')
    }
  }

  const handleApplyAnonymize = () => {
    const res = anonymizeSegments(editSegments, anonFind, anonReplace)
    if (res.count === 0) {
      host.notify('Nenhuma ocorrência encontrada para substituir.', 'info')
      return
    }
    setEditSegments(res.segments)
    setTranscriptDirty(true)
    host.notify(`${res.count} ocorrência(s) substituída(s). Clique em "Salvar alterações" para persistir.`, 'ok')
  }

  const handleCreateNoteFromTranscription = async () => {
    if (!transcriptRecId) return
    setError('')
    try {
      if (transcriptDirty) await handleSaveTranscriptionEdits()
      const exported = await bridgeRef.current!.runtimeRequest<{ content: string; fileName: string }>(
        `/plugin-runtime/audio/recordings/${encodeURIComponent(transcriptRecId)}/export?format=md`
      )
      const rec = recordings.find((r) => r.id === transcriptRecId)
      const created = await host.createNote(rec?.title || 'Transcrição de áudio', exported.content)
      host.notify(`Nota "${created.title}" criada no CatHub!`, 'ok')
      host.openNote(created.id)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Falha ao criar nota a partir da transcrição.')
    }
  }

  const handleCopyFullText = async () => {
    const text = editSegments.map((s) => `[${formatAudioHms(s.startSec)}] ${s.text}`).join('\n')
    try {
      await navigator.clipboard.writeText(text)
      host.notify('Texto completo copiado para a área de transferência.', 'ok')
    } catch {
      host.notify('Não foi possível acessar a área de transferência.', 'error')
    }
  }

  const handleExportFormat = async (format: 'md' | 'txt' | 'srt' | 'vtt') => {
    if (!transcriptRecId) return
    setError('')
    try {
      if (transcriptDirty) await handleSaveTranscriptionEdits()
      const exported = await bridgeRef.current!.runtimeRequest<{
        content: string
        mimeType: string
        fileName: string
      }>(`/plugin-runtime/audio/recordings/${encodeURIComponent(transcriptRecId)}/export?format=${format}`)
      triggerTextDownload(exported.fileName, exported.content, exported.mimeType)
      host.notify(`Exportado como ${exported.fileName}`, 'ok')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Falha ao exportar transcrição.')
    }
  }

  const handleModelAction = async (modelId: string, action: 'download' | 'pause' | 'cancel' | 'delete' | 'verify') => {
    setError('')
    try {
      if (action === 'download') {
        await bridgeRef.current!.runtimeRequest(`/plugin-runtime/audio/models/${encodeURIComponent(modelId)}/download`, 'POST', '{}')
      } else if (action === 'pause') {
        await bridgeRef.current!.runtimeRequest(`/plugin-runtime/audio/models/${encodeURIComponent(modelId)}/pause`, 'POST', '{}')
      } else if (action === 'cancel') {
        await bridgeRef.current!.runtimeRequest(`/plugin-runtime/audio/models/${encodeURIComponent(modelId)}/cancel`, 'POST', '{}')
      } else if (action === 'delete') {
        await bridgeRef.current!.runtimeRequest(`/plugin-runtime/audio/models/${encodeURIComponent(modelId)}`, 'DELETE')
        setConfirmDeleteModelId(null)
        if (selectedModelId === modelId) setSelectedModelId('')
        host.notify('Modelo removido do disco.', 'info')
      } else if (action === 'verify') {
        setVerifyingModelId(modelId)
        const res = await bridgeRef.current!.runtimeRequest<{ valid: boolean; sha256: string; reason: string | null }>(
          `/plugin-runtime/audio/models/${encodeURIComponent(modelId)}/verify`,
          'POST',
          '{}'
        )
        host.notify(
          res.valid
            ? `Integridade GGML/SHA-256 confirmada (${res.sha256.slice(0, 12)}…).`
            : `Falha de integridade: ${res.reason || 'arquivo inválido'}`,
          res.valid ? 'ok' : 'error'
        )
      }
      await loadModels()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Falha ao operar modelo Whisper.')
    } finally {
      setVerifyingModelId(null)
    }
  }

  const handleImportWhisperModel = async (file: File | undefined) => {
    if (!file) return
    setError('')
    try {
      await bridgeRef.current!.audioImportModel(file)
      await loadModels()
      host.notify(`Modelo "${file.name}" importado e validado!`, 'ok')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Falha ao importar modelo Whisper.')
    }
  }

  const handleSaveSettings = async () => {
    setError('')
    try {
      await saveConfig({
        bitrateKbps,
        defaultSource: recSource,
        defaultLanguage: selectedLanguage,
        defaultModelId: selectedModelId,
        threads,
        useGpu,
        whisperBinaryPath: whisperBinaryPath.trim()
      })
      await loadCapabilities()
      host.notify('Configurações do CatAudio salvas.', 'ok')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Falha ao salvar configurações.')
    }
  }

  const activeTranscriptRec = useMemo(
    () => recordings.find((r) => r.id === transcriptRecId) || null,
    [recordings, transcriptRecId]
  )
  const activeTranscriptJob = transcriptRecId ? activeJobs[transcriptRecId] || null : null
  const isTranscribingCurrent = Boolean(
    activeTranscriptJob && ['queued', 'preparing', 'transcribing', 'saving'].includes(activeTranscriptJob.status)
  )
  const selectedLibraryRec = useMemo(
    () => recordings.find((r) => r.id === selectedRecId) || null,
    [recordings, selectedRecId]
  )

  return (
    <div className="eco-stack">
      {/* 4 Areas Navigation */}
      <nav className="plugin-suite-tabs" role="tablist" aria-label="Áreas do CatAudio">
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'recorder'}
          className={`plugin-suite-tab ${tab === 'recorder' ? 'active' : ''}`}
          onClick={() => setTab('recorder')}
        >
          <Mic size={15} /> Gravador
          {recState.active && <span className="hub-badge warn" style={{ marginLeft: 4 }}>REC</span>}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'library'}
          className={`plugin-suite-tab ${tab === 'library' ? 'active' : ''}`}
          onClick={() => setTab('library')}
        >
          <FileAudio size={15} /> Biblioteca ({readyRecordings.length})
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'transcriptions'}
          className={`plugin-suite-tab ${tab === 'transcriptions' ? 'active' : ''}`}
          onClick={() => {
            if (!transcriptRecId && readyRecordings[0]) setTranscriptRecId(readyRecordings[0].id)
            setTab('transcriptions')
          }}
        >
          <FileText size={15} /> Transcrições
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'settings'}
          className={`plugin-suite-tab ${tab === 'settings' ? 'active' : ''}`}
          onClick={() => setTab('settings')}
        >
          <Settings2 size={15} /> Configurações
        </button>
      </nav>

      {error && (
        <div className="hub-alert" role="alert" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10 }}>
          <span>{error}</span>
          <button type="button" className="hub-btn sm" onClick={() => setError('')}>
            <X size={13} />
          </button>
        </div>
      )}

      {/* ==================== 1. GRAVADOR ==================== */}
      {tab === 'recorder' && (
        <div className="eco-stack">
          {!privacyDismissed && (
            <section className="hub-card" style={{ borderColor: 'color-mix(in srgb, var(--accent) 40%, var(--border))' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12 }}>
                <div style={{ display: 'flex', gap: 10 }}>
                  <Shield size={18} style={{ color: 'var(--accent)', marginTop: 2 }} />
                  <div>
                    <strong style={{ display: 'block', marginBottom: 4 }}>Privacidade e consentimento</strong>
                    <p style={{ margin: 0, fontSize: '0.84rem', color: 'var(--muted)' }}>
                      Todas as gravações e transcrições são processadas e armazenadas 100% localmente no seu disco — nenhum áudio é enviado a servidores externos nem sincronizado automaticamente pelo GitHub. Ao gravar aulas, reuniões ou conversas com terceiros, obtenha consentimento prévio conforme a legislação aplicável.
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  className="hub-btn sm"
                  onClick={() => {
                    setPrivacyDismissed(true)
                    void saveConfig({ privacyNoticeDismissed: true })
                  }}
                >
                  Entendi
                </button>
              </div>
            </section>
          )}

          <section className="hub-card eco-stack">
            <div className="hub-card-head">
              <h3><AudioWaveform size={16} /> Gravador Local (Opus incremental em disco)</h3>
              <div className="hub-actions">
                {caps?.disk && caps.disk.freeBytes > 0 && (
                  <span className={`hub-badge ${caps.disk.lowSpace ? 'warn' : 'ok'}`}>
                    <HardDrive size={12} /> {formatFileSize(caps.disk.freeBytes)} livres (~{caps.disk.estimatedHoursAt64k}h)
                  </span>
                )}
                <button type="button" className="hub-btn sm" onClick={() => void handleRequestMicPerm()}>
                  <RefreshCw size={13} /> Dispositivos
                </button>
              </div>
            </div>

            {/* Title & Source */}
            <div className="fin-filters">
              <label className="hub-field" style={{ flex: 2, minWidth: 220 }}>
                <span>Título da gravação</span>
                <input
                  type="text"
                  className="fin-input"
                  value={recTitle}
                  onChange={(e) => setRecTitle(e.target.value)}
                  placeholder="Ex.: Aula 04 — Álgebra Linear (opcional)"
                />
              </label>

              <div className="hub-field" style={{ flex: 1, minWidth: 240 }}>
                <span>Fonte de áudio</span>
                <div className="hub-actions" style={{ gap: 6 }}>
                  <button
                    type="button"
                    className={`hub-btn sm ${recSource === 'mic' ? 'primary' : ''}`}
                    disabled={recState.active}
                    onClick={() => setRecSource('mic')}
                  >
                    <Mic size={13} /> Microfone
                  </button>
                  <button
                    type="button"
                    className={`hub-btn sm ${recSource === 'system' ? 'primary' : ''}`}
                    disabled={recState.active}
                    onClick={() => setRecSource('system')}
                  >
                    <Laptop size={13} /> Áudio interno
                  </button>
                  <button
                    type="button"
                    className={`hub-btn sm ${recSource === 'both' ? 'primary' : ''}`}
                    disabled={recState.active}
                    onClick={() => setRecSource('both')}
                  >
                    <Volume2 size={13} /> Ambos
                  </button>
                </div>
              </div>
            </div>

            {/* Engine & Devices */}
            <div className="fin-filters">
              <label className="hub-field" style={{ minWidth: 210 }}>
                <span>Motor de captura</span>
                <select
                  value={captureMode}
                  disabled={recState.active}
                  onChange={(e) => setCaptureMode(e.target.value as 'auto' | 'browser' | 'native')}
                >
                  <option value="auto">Automático ({resolvedEngine === 'browser' ? 'Navegador WebAudio' : `Nativo · ${resolvedEngine}`})</option>
                  <option value="browser">Navegador (WebAudio · Mic / Compartilhar áudio)</option>
                  {nativeSupportedForSource && (
                    <option value="native">Nativo do SO ({caps?.audio.backendLabel})</option>
                  )}
                </select>
              </label>

              {(recSource === 'mic' || recSource === 'both') && (
                <label className="hub-field" style={{ flex: 1, minWidth: 200 }}>
                  <span>Dispositivo de microfone</span>
                  <select
                    value={micDeviceId}
                    disabled={recState.active}
                    onChange={(e) => setMicDeviceId(e.target.value)}
                  >
                    <option value="">Padrão do sistema</option>
                    {resolvedEngine === 'browser'
                      ? browserDevices.map((d) => (
                          <option key={d.deviceId} value={d.deviceId}>{d.label}</option>
                        ))
                      : nativeMics.map((d) => (
                          <option key={d.id} value={d.id}>{d.label}</option>
                        ))}
                  </select>
                </label>
              )}

              {(recSource === 'system' || recSource === 'both') && resolvedEngine !== 'browser' && (
                <label className="hub-field" style={{ flex: 1, minWidth: 220 }}>
                  <span>Dispositivo de áudio interno (Monitor/Loopback)</span>
                  <select
                    value={sysDeviceId}
                    disabled={recState.active}
                    onChange={(e) => setSysDeviceId(e.target.value)}
                  >
                    {nativeMonitors.length === 0 ? (
                      <option value="">Nenhum dispositivo monitor detectado</option>
                    ) : (
                      nativeMonitors.map((d) => (
                        <option key={d.id} value={d.id}>{d.label}</option>
                      ))
                    )}
                  </select>
                </label>
              )}
            </div>

            {(recSource === 'system' || recSource === 'both') && resolvedEngine === 'browser' && (
              <div style={{ padding: '8px 12px', borderRadius: 10, background: 'var(--surface2)', border: '1px solid var(--border)', fontSize: '0.82rem', color: 'var(--muted)' }}>
                <strong>Captura de áudio interno via navegador:</strong> ao clicar em Iniciar, selecione a tela ou guia e marque a caixa <em>"Compartilhar áudio"</em>.{' '}
                {caps?.audio.browserSystemCaptureHint}
              </div>
            )}

            {/* Independent Volume Controls */}
            <div className="fin-filters">
              {(recSource === 'mic' || recSource === 'both') && (
                <label className="hub-field" style={{ flex: 1 }}>
                  <span>Volume do microfone ({Math.round(micVolume * 100)}%)</span>
                  <input
                    type="range"
                    min="0"
                    max="2"
                    step="0.05"
                    value={micVolume}
                    onChange={(e) => handleVolumeChange(Number(e.target.value), sysVolume)}
                  />
                </label>
              )}
              {(recSource === 'system' || recSource === 'both') && (
                <label className="hub-field" style={{ flex: 1 }}>
                  <span>Volume do áudio interno ({Math.round(sysVolume * 100)}%)</span>
                  <input
                    type="range"
                    min="0"
                    max="2"
                    step="0.05"
                    value={sysVolume}
                    onChange={(e) => handleVolumeChange(micVolume, Number(e.target.value))}
                  />
                </label>
              )}
            </div>

            {/* Chronometer, VU Meter & Controls */}
            <div
              style={{
                display: 'flex',
                flexWrap: 'wrap',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 16,
                padding: '18px 20px',
                borderRadius: 12,
                background: 'var(--surface2)',
                border: '1px solid var(--border)'
              }}
            >
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6, minWidth: 210 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                  <span
                    style={{
                      fontSize: '2rem',
                      fontWeight: 700,
                      fontVariantNumeric: 'tabular-nums',
                      letterSpacing: '0.03em'
                    }}
                  >
                    {formatAudioHms(recState.elapsedSec)}
                  </span>
                  {recState.active && (
                    <span className={`hub-badge ${recState.status === 'paused' ? 'warn' : 'accent'}`}>
                      {recState.status === 'paused'
                        ? 'PAUSADO'
                        : recState.status === 'finalizing'
                          ? 'FINALIZANDO…'
                          : 'GRAVANDO'}
                    </span>
                  )}
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                  <div
                    aria-label="Nível de áudio"
                    style={{
                      flex: 1,
                      minWidth: 160,
                      height: 10,
                      borderRadius: 99,
                      background: 'var(--surface)',
                      border: '1px solid var(--border)',
                      overflow: 'hidden'
                    }}
                  >
                    <div
                      style={{
                        width: `${Math.round(recState.level * 100)}%`,
                        height: '100%',
                        background: recState.level > 0.85 ? 'var(--danger, #ef4444)' : 'var(--accent)',
                        transition: 'width 90ms linear'
                      }}
                    />
                  </div>
                  <span style={{ fontSize: '0.78rem', color: 'var(--muted)', minWidth: 62 }}>
                    {recState.active ? formatFileSize(recState.sizeBytes) : `${bitrateKbps} kbps`}
                  </span>
                </div>
              </div>

              <div className="hub-actions">
                {!recState.active ? (
                  <button
                    type="button"
                    className="hub-btn primary"
                    disabled={busy}
                    onClick={() => void handleStartRecording()}
                  >
                    <Mic size={15} /> Iniciar gravação
                  </button>
                ) : (
                  <>
                    <button
                      type="button"
                      className="hub-btn"
                      disabled={busy || recState.status === 'finalizing'}
                      onClick={() => void handlePauseResume()}
                    >
                      {recState.status === 'paused' ? <Play size={15} /> : <Pause size={15} />}
                      {recState.status === 'paused' ? 'Retomar' : 'Pausar'}
                    </button>
                    <button
                      type="button"
                      className="hub-btn primary"
                      disabled={busy || recState.status === 'finalizing'}
                      onClick={() => void handleStopRecording()}
                    >
                      <Square size={15} /> Finalizar gravação
                    </button>
                  </>
                )}
              </div>
            </div>

            {recState.error && <div className="hub-alert" role="alert">{recState.error}</div>}
          </section>

          {/* Live Markers during active recording */}
          <section className="hub-card eco-stack">
            <div className="hub-card-head">
              <h3><BookmarkPlus size={16} /> Marcadores durante a gravação ({liveMarkers.length})</h3>
              <span style={{ fontSize: '0.8rem', color: 'var(--muted)' }}>
                Anote pontos importantes enquanto grava — os marcadores entram na nota Markdown final.
              </span>
            </div>
            <div className="fin-filters">
              <input
                type="text"
                className="fin-input"
                style={{ flex: 1 }}
                disabled={!recState.active}
                value={liveMarkerInput}
                onChange={(e) => setLiveMarkerInput(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && void handleAddLiveMarker()}
                placeholder={recState.active ? 'Descreva o momento e pressione Enter…' : 'Inicie uma gravação para adicionar marcadores em tempo real'}
              />
              <button
                type="button"
                className="hub-btn primary sm"
                disabled={!recState.active}
                onClick={() => void handleAddLiveMarker()}
              >
                <BookmarkPlus size={14} /> Marcar {formatAudioHms(recState.elapsedSec)}
              </button>
            </div>
            {liveMarkers.length > 0 && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                {liveMarkers.map((m) => (
                  <div
                    key={m.id}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      padding: '6px 10px',
                      borderRadius: 8,
                      border: '1px solid var(--border)',
                      background: 'var(--surface2)'
                    }}
                  >
                    <span>
                      <span className="hub-badge accent eco-mono">{formatAudioHms(m.timeSec)}</span> {m.label}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      )}

      {/* ==================== 2. BIBLIOTECA ==================== */}
      {tab === 'library' && (
        <div className="eco-stack">
          {interruptedRecordings.length > 0 && (
            <section className="hub-card" style={{ borderColor: 'color-mix(in srgb, var(--orange, #f59e0b) 55%, var(--border))' }}>
              <div className="hub-card-head">
                <h3><AlertTriangle size={16} /> Gravações interrompidas recuperáveis ({interruptedRecordings.length})</h3>
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {interruptedRecordings.map((rec) => (
                  <div
                    key={rec.id}
                    style={{
                      display: 'flex',
                      flexWrap: 'wrap',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 10,
                      padding: '8px 12px',
                      borderRadius: 8,
                      background: 'var(--surface2)',
                      border: '1px solid var(--border)'
                    }}
                  >
                    <div>
                      <strong>{rec.title}</strong>
                      <div style={{ fontSize: '0.8rem', color: 'var(--muted)' }}>
                        {formatRecordingDate(rec.createdAt)} · {formatAudioHms(rec.durationSec)} · {formatFileSize(rec.sizeBytes)}
                      </div>
                    </div>
                    <div className="hub-actions">
                      <button type="button" className="hub-btn primary sm" onClick={() => void handleRecoverRecording(rec.id)}>
                        <RotateCcw size={13} /> Recuperar gravação
                      </button>
                      <button type="button" className="hub-btn sm danger-ghost" onClick={() => void handleDeleteRecording(rec.id)}>
                        <Trash2 size={13} /> Descartar
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </section>
          )}

          {/* Streaming Player Card */}
          {selectedLibraryRec && (
            <section className="hub-card eco-stack">
              <div className="hub-card-head">
                <h3>
                  <AudioWaveform size={16} /> {selectedLibraryRec.title}
                </h3>
                <div className="hub-actions">
                  <button
                    type="button"
                    className="hub-btn primary sm"
                    onClick={() => void handlePlayToggle(selectedLibraryRec)}
                  >
                    {playState.recordingId === selectedLibraryRec.id && playState.playing ? (
                      <><Pause size={14} /> Pausar</>
                    ) : (
                      <><Play size={14} /> Reproduzir</>
                    )}
                  </button>
                  <button
                    type="button"
                    className="hub-btn sm"
                    onClick={() => {
                      setTranscriptRecId(selectedLibraryRec.id)
                      setTab('transcriptions')
                    }}
                  >
                    <FileText size={14} /> Transcrição
                  </button>
                </div>
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <span className="eco-mono" style={{ fontSize: '0.82rem', minWidth: 68 }}>
                  {formatAudioHms(playState.recordingId === selectedLibraryRec.id ? playState.currentTime : 0)}
                </span>
                <input
                  type="range"
                  aria-label="Linha do tempo da gravação"
                  style={{ flex: 1 }}
                  min={0}
                  max={Math.max(
                    1,
                    playState.recordingId === selectedLibraryRec.id && playState.duration > 0
                      ? playState.duration
                      : selectedLibraryRec.durationSec || 1
                  )}
                  step={0.5}
                  value={playState.recordingId === selectedLibraryRec.id ? playState.currentTime : 0}
                  onChange={(e) => {
                    const sec = Number(e.target.value)
                    if (playState.recordingId !== selectedLibraryRec.id) {
                      void bridgeRef.current!.audioPlay(selectedLibraryRec.id, selectedLibraryRec.title, sec, selectedLibraryRec.durationSec)
                    } else {
                      void bridgeRef.current!.audioSeek(sec)
                    }
                  }}
                />
                <span className="eco-mono" style={{ fontSize: '0.82rem', minWidth: 68, textAlign: 'right' }}>
                  {formatAudioHms(
                    playState.recordingId === selectedLibraryRec.id && playState.duration > 0
                      ? playState.duration
                      : selectedLibraryRec.durationSec
                  )}
                </span>
              </div>

              <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                  <span style={{ fontSize: '0.8rem', color: 'var(--muted)' }}>Velocidade:</span>
                  {SPEED_OPTIONS.map((sp) => (
                    <button
                      key={sp}
                      type="button"
                      className={`hub-btn sm ${playState.playbackRate === sp ? 'primary' : ''}`}
                      onClick={() => void bridgeRef.current!.audioSetRate(sp)}
                    >
                      {sp}x
                    </button>
                  ))}
                </div>
                {playState.error && <span style={{ fontSize: '0.8rem', color: 'var(--danger, #ef4444)' }}>{playState.error}</span>}
              </div>

              {/* Markers on selected recording */}
              <div style={{ borderTop: '1px solid var(--border)', paddingTop: 10, display: 'flex', flexDirection: 'column', gap: 8 }}>
                <div className="fin-filters">
                  <input
                    type="text"
                    className="fin-input"
                    style={{ flex: 1 }}
                    value={playerMarkerLabel}
                    onChange={(e) => setPlayerMarkerLabel(e.target.value)}
                    onKeyDown={(e) => e.key === 'Enter' && void handleAddPlaybackMarker()}
                    placeholder="Adicionar marcador na posição atual…"
                  />
                  <button type="button" className="hub-btn sm" onClick={() => void handleAddPlaybackMarker()}>
                    <BookmarkPlus size={13} /> Marcar {formatAudioHms(playState.recordingId === selectedLibraryRec.id ? playState.currentTime : 0)}
                  </button>
                </div>
                {selectedMarkers.length > 0 && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
                    {selectedMarkers.map((m) => (
                      <div key={m.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, padding: '5px 8px', borderRadius: 8, background: 'var(--surface2)' }}>
                        <button
                          type="button"
                          style={{ border: 0, background: 'transparent', color: 'var(--text)', textAlign: 'left', flex: 1, padding: 0 }}
                          onClick={() => void handlePlayToggle(selectedLibraryRec, m.timeSec)}
                        >
                          <span className="hub-badge accent eco-mono">{formatAudioHms(m.timeSec)}</span> {m.label}
                        </button>
                        <button
                          type="button"
                          className="hub-btn sm danger-ghost"
                          onClick={() => void handleDeleteMarker(selectedLibraryRec.id, m.id)}
                          aria-label="Excluir marcador"
                        >
                          <Trash2 size={12} />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </section>
          )}

          {/* Recordings Library List */}
          <section className="hub-card eco-stack">
            <div className="hub-card-head">
              <h3><FolderOpen size={16} /> Biblioteca local de gravações ({filteredRecordings.length})</h3>
              <div className="hub-actions">
                <input
                  type="search"
                  className="fin-input"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Filtrar gravações…"
                  style={{ width: 200 }}
                />
                <label className="hub-btn primary sm" style={{ cursor: 'pointer' }}>
                  <Upload size={14} /> {importingAudio ? 'Importando…' : 'Importar áudio'}
                  <input
                    type="file"
                    accept="audio/*,.opus,.ogg,.webm,.mp3,.wav,.m4a,.flac,.aac"
                    hidden
                    disabled={importingAudio}
                    onChange={(e) => {
                      void handleImportAudio(e.target.files?.[0])
                      e.target.value = ''
                    }}
                  />
                </label>
              </div>
            </div>

            {filteredRecordings.length === 0 ? (
              <div style={{ padding: '24px 12px', textAlign: 'center', color: 'var(--muted)' }}>
                Nenhuma gravação local encontrada. Use a aba <strong>Gravador</strong> ou clique em <strong>Importar áudio</strong>.
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {filteredRecordings.map((rec) => {
                  const isPlayingThis = playState.recordingId === rec.id && playState.playing
                  const job = activeJobs[rec.id]
                  const isBusyJob = Boolean(job && ['queued', 'preparing', 'transcribing', 'saving'].includes(job.status))

                  return (
                    <div
                      key={rec.id}
                      style={{
                        display: 'flex',
                        flexWrap: 'wrap',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: 10,
                        padding: '10px 12px',
                        borderRadius: 10,
                        border:
                          selectedRecId === rec.id
                            ? '1px solid var(--accent)'
                            : '1px solid var(--border)',
                        background: selectedRecId === rec.id ? 'color-mix(in srgb, var(--accent) 6%, var(--surface))' : 'var(--surface2)'
                      }}
                    >
                      <div style={{ flex: 1, minWidth: 220 }}>
                        {renamingId === rec.id ? (
                          <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                            <input
                              type="text"
                              value={renameValue}
                              onChange={(e) => setRenameValue(e.target.value)}
                              onKeyDown={(e) => e.key === 'Enter' && void handleRename(rec.id)}
                              autoFocus
                            />
                            <button type="button" className="hub-btn primary sm" onClick={() => void handleRename(rec.id)}>
                              Salvar
                            </button>
                            <button type="button" className="hub-btn sm" onClick={() => setRenamingId(null)}>
                              Cancelar
                            </button>
                          </div>
                        ) : (
                          <strong
                            style={{ cursor: 'pointer', display: 'block' }}
                            onClick={() => setSelectedRecId(rec.id)}
                          >
                            {rec.title}
                          </strong>
                        )}
                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 4, fontSize: '0.78rem', color: 'var(--muted)', alignItems: 'center' }}>
                          <span>{formatRecordingDate(rec.createdAt)}</span>
                          <span>·</span>
                          <span className="eco-mono">{formatAudioHms(rec.durationSec)}</span>
                          <span>·</span>
                          <span>{formatFileSize(rec.sizeBytes)}</span>
                          <span className="hub-badge">{sourceLabel(rec.source)}</span>
                          <span className={`hub-badge ${rec.transcriptionStatus === 'done' ? 'ok' : isBusyJob ? 'accent' : ''}`}>
                            {isBusyJob ? `Transcrevendo ${job.progress}%` : transcriptionStatusLabel(rec.transcriptionStatus)}
                          </span>
                          {rec.markerCount > 0 && <span className="hub-badge">{rec.markerCount} marc.</span>}
                        </div>
                      </div>

                      {confirmDeleteId === rec.id ? (
                        <div className="hub-actions">
                          <span style={{ fontSize: '0.8rem', color: 'var(--danger, #ef4444)' }}>Confirmar exclusão?</span>
                          <button type="button" className="hub-btn sm danger-ghost" onClick={() => void handleDeleteRecording(rec.id)}>
                            Excluir definitivamente
                          </button>
                          <button type="button" className="hub-btn sm" onClick={() => setConfirmDeleteId(null)}>
                            Cancelar
                          </button>
                        </div>
                      ) : (
                        <div className="hub-actions">
                          <button
                            type="button"
                            className={`hub-btn sm ${isPlayingThis ? 'primary' : ''}`}
                            onClick={() => void handlePlayToggle(rec)}
                            title={isPlayingThis ? 'Pausar' : 'Reproduzir'}
                          >
                            {isPlayingThis ? <Pause size={13} /> : <Play size={13} />}
                          </button>
                          <button
                            type="button"
                            className="hub-btn sm"
                            onClick={() => {
                              setTranscriptRecId(rec.id)
                              setTab('transcriptions')
                            }}
                            title="Abrir transcrição"
                          >
                            <FileText size={13} /> Transcrever
                          </button>
                          <button
                            type="button"
                            className="hub-btn sm"
                            onClick={() => {
                              setRenamingId(rec.id)
                              setRenameValue(rec.title)
                            }}
                            title="Renomear"
                          >
                            <Edit3 size={13} />
                          </button>
                          <button
                            type="button"
                            className="hub-btn sm"
                            onClick={() => void bridgeRef.current!.audioDownloadRecording(rec.id, rec.fileName)}
                            title="Exportar arquivo de áudio"
                          >
                            <Download size={13} />
                          </button>
                          <button
                            type="button"
                            className="hub-btn sm danger-ghost"
                            onClick={() => setConfirmDeleteId(rec.id)}
                            title="Excluir gravação"
                          >
                            <Trash2 size={13} />
                          </button>
                        </div>
                      )}
                    </div>
                  )
                })}
              </div>
            )}
          </section>
        </div>
      )}

      {/* ==================== 3. TRANSCRIÇÕES ==================== */}
      {tab === 'transcriptions' && (
        <div className="eco-stack">
          <section className="hub-card eco-stack">
            <div className="hub-card-head">
              <h3><FileText size={16} /> Transcrição Local Offline (whisper.cpp)</h3>
              <div className="hub-actions">
                <span className={`hub-badge ${caps?.transcriptionReady ? 'ok' : 'warn'}`}>
                  {caps?.transcriptionReady
                    ? `whisper.cpp pronto (${caps.gpu.available && useGpu ? caps.gpu.name || 'GPU' : `CPU ${threads || caps.os.recommendedThreads}t`})`
                    : 'Motor whisper.cpp / FFmpeg pendente'}
                </span>
              </div>
            </div>

            <div className="fin-filters">
              <label className="hub-field" style={{ flex: 2, minWidth: 220 }}>
                <span>Gravação selecionada</span>
                <select value={transcriptRecId} onChange={(e) => setTranscriptRecId(e.target.value)}>
                  <option value="">Selecione uma gravação…</option>
                  {readyRecordings.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.title} ({formatAudioHms(r.durationSec)})
                    </option>
                  ))}
                </select>
              </label>

              <label className="hub-field" style={{ flex: 1, minWidth: 180 }}>
                <span>Modelo Whisper</span>
                <select value={selectedModelId} onChange={(e) => setSelectedModelId(e.target.value)}>
                  {installedModels.length === 0 ? (
                    <option value="">Nenhum modelo instalado</option>
                  ) : (
                    installedModels.map((m) => (
                      <option key={m.id} value={m.id}>{m.name}</option>
                    ))
                  )}
                </select>
              </label>

              <label className="hub-field" style={{ minWidth: 170 }}>
                <span>Idioma</span>
                <select value={selectedLanguage} onChange={(e) => setSelectedLanguage(e.target.value)}>
                  {WHISPER_LANGUAGES.map((l) => (
                    <option key={l.code} value={l.code}>{l.label}</option>
                  ))}
                </select>
              </label>
            </div>

            {installedModels.length === 0 && (
              <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 10, padding: '10px 12px', borderRadius: 10, background: 'var(--surface2)', border: '1px solid var(--border)' }}>
                <span style={{ fontSize: '0.84rem', color: 'var(--muted)' }}>
                  Nenhum modelo Whisper instalado ainda. O gravador funciona normalmente; para transcrever offline, baixe ou importe um modelo em Configurações.
                </span>
                <button type="button" className="hub-btn primary sm" onClick={() => setTab('settings')}>
                  <Download size={13} /> Gerenciar modelos Whisper
                </button>
              </div>
            )}

            {activeTranscriptRec && (
              <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
                <div className="hub-actions">
                  {!isTranscribingCurrent ? (
                    <button
                      type="button"
                      className="hub-btn primary sm"
                      disabled={!selectedModelId || !caps?.transcriptionReady}
                      onClick={() => void handleStartTranscription(activeTranscriptRec.id)}
                    >
                      <Cpu size={14} /> {transcription ? 'Transcrever novamente' : 'Iniciar transcrição local'}
                    </button>
                  ) : (
                    <button
                      type="button"
                      className="hub-btn sm danger-ghost"
                      onClick={() => void handleCancelTranscription(activeTranscriptRec.id)}
                    >
                      <X size={14} /> Cancelar transcrição
                    </button>
                  )}

                  <button
                    type="button"
                    className="hub-btn sm"
                    onClick={() => void handlePlayToggle(activeTranscriptRec)}
                  >
                    {playState.recordingId === activeTranscriptRec.id && playState.playing ? (
                      <><Pause size={13} /> Pausar áudio</>
                    ) : (
                      <><Play size={13} /> Ouvir gravação</>
                    )}
                  </button>
                </div>

                {activeTranscriptJob && (
                  <div style={{ flex: 1, minWidth: 220 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.78rem', color: 'var(--muted)', marginBottom: 4 }}>
                      <span>{activeTranscriptJob.phase}</span>
                      <strong>{activeTranscriptJob.progress}%</strong>
                    </div>
                    <div style={{ height: 8, borderRadius: 99, background: 'var(--surface2)', overflow: 'hidden', border: '1px solid var(--border)' }}>
                      <div style={{ width: `${activeTranscriptJob.progress}%`, height: '100%', background: activeTranscriptJob.status === 'error' ? 'var(--danger, #ef4444)' : 'var(--accent)', transition: 'width 200ms ease' }} />
                    </div>
                    {activeTranscriptJob.error && (
                      <div style={{ marginTop: 4, fontSize: '0.78rem', color: 'var(--danger, #ef4444)' }}>{activeTranscriptJob.error}</div>
                    )}
                  </div>
                )}
              </div>
            )}
          </section>

          {/* Transcript Editor + Sync Navigation + Exports */}
          {activeTranscriptRec && transcription && (
            <section className="hub-card eco-stack">
              <div className="hub-card-head">
                <div>
                  <h3 style={{ marginBottom: 2 }}>{activeTranscriptRec.title}</h3>
                  <span style={{ fontSize: '0.78rem', color: 'var(--muted)' }}>
                    Modelo: {transcription.modelName} · Idioma: {transcription.detectedLanguage || transcription.requestedLanguage} · {editSegments.length} segmentos
                  </span>
                </div>
                <div className="hub-actions">
                  <button type="button" className="hub-btn primary sm" onClick={() => void handleCreateNoteFromTranscription()}>
                    <FilePlus2 size={14} /> Criar Nota no CatHub
                  </button>
                  <button type="button" className="hub-btn sm" onClick={() => void handleCopyFullText()}>
                    <Copy size={13} /> Copiar texto
                  </button>
                  <button type="button" className="hub-btn sm" onClick={() => void handleExportFormat('md')}>MD</button>
                  <button type="button" className="hub-btn sm" onClick={() => void handleExportFormat('txt')}>TXT</button>
                  <button type="button" className="hub-btn sm" onClick={() => void handleExportFormat('srt')}>SRT</button>
                  <button type="button" className="hub-btn sm" onClick={() => void handleExportFormat('vtt')}>VTT</button>
                  <button
                    type="button"
                    className="hub-btn sm"
                    onClick={() => void bridgeRef.current!.audioDownloadRecording(activeTranscriptRec.id, activeTranscriptRec.fileName)}
                  >
                    <Download size={13} /> Áudio
                  </button>
                </div>
              </div>

              {/* Synced mini audio timeline */}
              <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '8px 12px', borderRadius: 10, background: 'var(--surface2)', border: '1px solid var(--border)' }}>
                <button
                  type="button"
                  className="hub-btn sm"
                  onClick={() => void handlePlayToggle(activeTranscriptRec)}
                >
                  {playState.recordingId === activeTranscriptRec.id && playState.playing ? <Pause size={13} /> : <Play size={13} />}
                </button>
                <span className="eco-mono" style={{ fontSize: '0.78rem' }}>
                  {formatAudioHms(playState.recordingId === activeTranscriptRec.id ? playState.currentTime : 0)}
                </span>
                <input
                  type="range"
                  style={{ flex: 1 }}
                  min={0}
                  max={Math.max(1, playState.recordingId === activeTranscriptRec.id && playState.duration > 0 ? playState.duration : activeTranscriptRec.durationSec || 1)}
                  step={0.5}
                  value={playState.recordingId === activeTranscriptRec.id ? playState.currentTime : 0}
                  onChange={(e) => {
                    const sec = Number(e.target.value)
                    if (playState.recordingId !== activeTranscriptRec.id) {
                      void bridgeRef.current!.audioPlay(activeTranscriptRec.id, activeTranscriptRec.title, sec, activeTranscriptRec.durationSec)
                    } else {
                      void bridgeRef.current!.audioSeek(sec)
                    }
                  }}
                />
                <select
                  aria-label="Velocidade de reprodução"
                  value={playState.playbackRate}
                  onChange={(e) => void bridgeRef.current!.audioSetRate(Number(e.target.value))}
                  style={{ width: 78, padding: '4px 6px' }}
                >
                  {SPEED_OPTIONS.map((sp) => (
                    <option key={sp} value={sp}>{sp}x</option>
                  ))}
                </select>
              </div>

              {/* Edit & Anonymization toolbar */}
              <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                <div className="hub-actions">
                  <button
                    type="button"
                    className={`hub-btn sm ${showAnonBar ? 'primary' : ''}`}
                    onClick={() => setShowAnonBar((v) => !v)}
                  >
                    <Shield size={13} /> Anonimizar / Substituir texto
                  </button>
                </div>
                {transcriptDirty && (
                  <button type="button" className="hub-btn primary sm" onClick={() => void handleSaveTranscriptionEdits()}>
                    <Save size={13} /> Salvar alterações
                  </button>
                )}
              </div>

              {showAnonBar && (
                <div className="fin-filters" style={{ padding: '10px 12px', borderRadius: 10, background: 'var(--surface2)', border: '1px solid var(--border)' }}>
                  <input
                    type="text"
                    value={anonFind}
                    onChange={(e) => setAnonFind(e.target.value)}
                    placeholder="Nome ou termo sensível…"
                    style={{ flex: 1 }}
                  />
                  <input
                    type="text"
                    value={anonReplace}
                    onChange={(e) => setAnonReplace(e.target.value)}
                    placeholder="Substituir por (ex.: [PESSOA])"
                    style={{ flex: 1 }}
                  />
                  <button type="button" className="hub-btn primary sm" disabled={!anonFind.trim()} onClick={handleApplyAnonymize}>
                    Aplicar anonimização
                  </button>
                </div>
              )}

              {/* Clickable + Editable Segments */}
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6, maxHeight: 440, overflowY: 'auto', paddingRight: 4 }}>
                {editSegments.map((seg, idx) => {
                  const isCurrent =
                    playState.recordingId === activeTranscriptRec.id &&
                    playState.currentTime >= seg.startSec &&
                    playState.currentTime <= Math.max(seg.endSec, seg.startSec + 1)
                  return (
                    <div
                      key={seg.id}
                      style={{
                        display: 'flex',
                        alignItems: 'flex-start',
                        gap: 8,
                        padding: '6px 8px',
                        borderRadius: 8,
                        border: isCurrent ? '1px solid var(--accent)' : '1px solid var(--border)',
                        background: isCurrent ? 'color-mix(in srgb, var(--accent) 10%, var(--surface))' : 'var(--surface)'
                      }}
                    >
                      <button
                        type="button"
                        className="hub-badge accent eco-mono"
                        style={{ border: 0, cursor: 'pointer', flexShrink: 0, marginTop: 6 }}
                        title="Ir para este trecho no áudio"
                        onClick={() => void handlePlayToggle(activeTranscriptRec, seg.startSec)}
                      >
                        [{formatAudioHms(seg.startSec)}]
                      </button>
                      <textarea
                        rows={1}
                        value={seg.text}
                        style={{ flex: 1, minHeight: 34, resize: 'vertical', border: '1px solid transparent', background: 'transparent', padding: '5px 8px' }}
                        onChange={(e) => {
                          const val = e.target.value
                          setEditSegments((prev) => prev.map((s, i) => (i === idx ? { ...s, text: val } : s)))
                          setTranscriptDirty(true)
                        }}
                      />
                    </div>
                  )
                })}
              </div>

              {transcriptMarkers.length > 0 && (
                <div style={{ borderTop: '1px solid var(--border)', paddingTop: 10 }}>
                  <strong style={{ fontSize: '0.84rem', display: 'block', marginBottom: 6 }}>Marcadores da gravação ({transcriptMarkers.length})</strong>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                    {transcriptMarkers.map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        className="hub-btn sm"
                        onClick={() => void handlePlayToggle(activeTranscriptRec, m.timeSec)}
                      >
                        <span className="eco-mono">[{formatAudioHms(m.timeSec)}]</span> {m.label}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <label className="hub-field">
                <span>Observações pessoais (incluídas ao gerar nota Markdown)</span>
                <textarea
                  rows={3}
                  value={editPersonalNotes}
                  placeholder="Adicione seus próprios apontamentos, dúvidas ou referências…"
                  onChange={(e) => {
                    setEditPersonalNotes(e.target.value)
                    setTranscriptDirty(true)
                  }}
                />
              </label>

              {transcriptDirty && (
                <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                  <button type="button" className="hub-btn primary sm" onClick={() => void handleSaveTranscriptionEdits()}>
                    <Save size={14} /> Salvar alterações
                  </button>
                </div>
              )}
            </section>
          )}
        </div>
      )}

      {/* ==================== 4. CONFIGURAÇÕES ==================== */}
      {tab === 'settings' && (
        <div className="eco-stack">
          {/* System Compatibility Diagnostics */}
          <section className="hub-card eco-stack">
            <div className="hub-card-head">
              <h3><Cpu size={16} /> Diagnóstico e Compatibilidade do Sistema</h3>
              <button type="button" className="hub-btn sm" onClick={() => { void loadCapabilities(); void loadModels() }}>
                <RefreshCw size={13} /> Reavaliar
              </button>
            </div>

            {caps && (
              <>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: 10 }}>
                  <div style={{ padding: 10, borderRadius: 10, background: 'var(--surface2)', border: '1px solid var(--border)' }}>
                    <div style={{ fontSize: '0.76rem', color: 'var(--muted)' }}>Sistema & Áudio</div>
                    <strong style={{ display: 'block', marginTop: 2 }}>{caps.os.platform} · {caps.os.cpus} threads · {hostRamGb || Math.round(caps.os.totalMemoryBytes / 1e9)} GB RAM</strong>
                    <div style={{ fontSize: '0.78rem', color: 'var(--muted)', marginTop: 2 }}>{caps.audio.backendLabel}</div>
                  </div>
                  <div style={{ padding: 10, borderRadius: 10, background: 'var(--surface2)', border: '1px solid var(--border)' }}>
                    <div style={{ fontSize: '0.76rem', color: 'var(--muted)' }}>FFmpeg / FFprobe</div>
                    <strong style={{ display: 'block', marginTop: 2 }}>
                      {caps.binaries.ffmpeg.available ? 'Disponível' : 'Não encontrado'}
                    </strong>
                    <div style={{ fontSize: '0.76rem', color: 'var(--muted)', marginTop: 2, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {caps.binaries.ffmpeg.version || 'Necessário para captura nativa e transcrição'}
                    </div>
                  </div>
                  <div style={{ padding: 10, borderRadius: 10, background: 'var(--surface2)', border: '1px solid var(--border)' }}>
                    <div style={{ fontSize: '0.76rem', color: 'var(--muted)' }}>whisper.cpp (Transcrição local)</div>
                    <strong style={{ display: 'block', marginTop: 2 }}>
                      {caps.binaries.whisper.available ? `Disponível (${caps.binaries.whisper.path})` : 'Não encontrado (opcional)'}
                    </strong>
                    <div style={{ fontSize: '0.76rem', color: 'var(--muted)', marginTop: 2 }}>
                      {caps.binaries.whisper.available ? 'Transcrição offline habilitada' : 'Instale whisper-cli ou informe o caminho abaixo'}
                    </div>
                  </div>
                  <div style={{ padding: 10, borderRadius: 10, background: 'var(--surface2)', border: '1px solid var(--border)' }}>
                    <div style={{ fontSize: '0.76rem', color: 'var(--muted)' }}>Aceleração GPU & Disco</div>
                    <strong style={{ display: 'block', marginTop: 2 }}>
                      {caps.gpu.available ? `${caps.gpu.name || caps.gpu.backend}` : 'Modo CPU'}
                    </strong>
                    <div style={{ fontSize: '0.76rem', color: 'var(--muted)', marginTop: 2 }}>
                      {formatFileSize(caps.disk.freeBytes)} livres (~{caps.disk.estimatedHoursAt64k}h em Opus 64k)
                    </div>
                  </div>
                </div>

                {caps.audio.warnings.length > 0 && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                    {caps.audio.warnings.map((w, i) => (
                      <div key={i} style={{ padding: '8px 12px', borderRadius: 8, background: 'var(--surface2)', border: '1px solid var(--border)', fontSize: '0.82rem', color: 'var(--muted)' }}>
                        <AlertTriangle size={13} style={{ verticalAlign: 'middle', marginRight: 6 }} />
                        {w}
                      </div>
                    ))}
                  </div>
                )}
              </>
            )}
          </section>

          {/* Preferences */}
          <section className="hub-card eco-stack">
            <div className="hub-card-head">
              <h3><Settings2 size={16} /> Preferências de Gravação e Desempenho</h3>
              <button type="button" className="hub-btn primary sm" onClick={() => void handleSaveSettings()}>
                <Save size={13} /> Salvar preferências
              </button>
            </div>

            <div className="fin-filters">
              <label className="hub-field" style={{ flex: 1, minWidth: 190 }}>
                <span>Qualidade Opus (aulas longas)</span>
                <select value={bitrateKbps} onChange={(e) => setBitrateKbps(Number(e.target.value))}>
                  <option value={48}>48 kbps · Voz econômica (~21 MB/hora)</option>
                  <option value={64}>64 kbps · Recomendado (~28 MB/hora)</option>
                  <option value={96}>96 kbps · Alta clareza (~43 MB/hora)</option>
                  <option value={128}>128 kbps · Estéreo alto (~57 MB/hora)</option>
                </select>
              </label>

              <label className="hub-field" style={{ flex: 1, minWidth: 170 }}>
                <span>Threads CPU para whisper.cpp (máx. {caps?.os.cpus || 4})</span>
                <input
                  type="number"
                  min={1}
                  max={caps?.os.cpus || 32}
                  value={threads || caps?.os.recommendedThreads || 2}
                  onChange={(e) => setThreads(Math.max(1, Number(e.target.value) || 1))}
                />
              </label>

              <label className="hub-field" style={{ flex: 1, minWidth: 170 }}>
                <span>Idioma padrão</span>
                <select value={selectedLanguage} onChange={(e) => setSelectedLanguage(e.target.value)}>
                  {WHISPER_LANGUAGES.map((l) => (
                    <option key={l.code} value={l.code}>{l.label}</option>
                  ))}
                </select>
              </label>
            </div>

            <div className="fin-filters">
              <label className="hub-field" style={{ flex: 2, minWidth: 260 }}>
                <span>Caminho opcional do binário whisper.cpp (whisper-cli)</span>
                <input
                  type="text"
                  value={whisperBinaryPath}
                  onChange={(e) => setWhisperBinaryPath(e.target.value)}
                  placeholder="Deixe vazio para usar whisper-cli do PATH"
                />
              </label>
              <label className="hub-field" style={{ justifyContent: 'flex-end', minWidth: 210 }}>
                <span style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer', marginTop: 18 }}>
                  <input
                    type="checkbox"
                    checked={useGpu}
                    disabled={!caps?.gpu.available}
                    onChange={(e) => setUseGpu(e.target.checked)}
                  />
                  Usar aceleração GPU quando disponível
                </span>
              </label>
            </div>
          </section>

          {/* Whisper Models Manager */}
          <section className="hub-card eco-stack">
            <div className="hub-card-head">
              <div>
                <h3 style={{ marginBottom: 2 }}><HardDrive size={16} /> Gerenciador de Modelos Whisper (Opcional · Offline)</h3>
                <span style={{ fontSize: '0.78rem', color: 'var(--muted)' }}>
                  Modelos ficam separados das notas, fora do instalador do CatHub e nunca são sincronizados via GitHub.
                </span>
              </div>
              <label className="hub-btn sm" style={{ cursor: 'pointer' }}>
                <Upload size={13} /> Importar .bin local
                <input
                  type="file"
                  accept=".bin"
                  hidden
                  onChange={(e) => {
                    void handleImportWhisperModel(e.target.files?.[0])
                    e.target.value = ''
                  }}
                />
              </label>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {models.map((m) => {
                const isDownloading = m.transfer && ['downloading', 'verifying'].includes(m.transfer.status)
                const isPaused = m.transfer?.status === 'paused'
                const isSelected = selectedModelId === m.id

                return (
                  <div
                    key={m.id}
                    style={{
                      display: 'flex',
                      flexWrap: 'wrap',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 10,
                      padding: '10px 12px',
                      borderRadius: 10,
                      border: isSelected ? '1px solid var(--accent)' : '1px solid var(--border)',
                      background: 'var(--surface2)'
                    }}
                  >
                    <div style={{ flex: 1, minWidth: 240 }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                        <strong>{m.name}</strong>
                        <span className="hub-badge">{formatFileSize(m.installed ? m.installedSizeBytes : m.estimatedSizeBytes)}</span>
                        <span className={`hub-badge ${m.installed ? 'ok' : m.compatible ? '' : 'warn'}`}>
                          {m.installed ? 'Instalado' : m.compatible ? 'Compatível' : `Requer ≥ ${m.minRamGb} GB RAM`}
                        </span>
                        {isSelected && m.installed && <span className="hub-badge accent">Selecionado</span>}
                        {m.installed && m.ggmlValid === false && (
                          <span className="hub-badge warn">Integridade inválida</span>
                        )}
                      </div>
                      <div style={{ fontSize: '0.8rem', color: 'var(--muted)', marginTop: 3 }}>
                        {m.description} · {m.requirementsLabel}
                      </div>
                      {m.installedSha256 && (
                        <div style={{ fontSize: '0.73rem', color: 'var(--muted)', marginTop: 2 }} className="eco-mono">
                          <ShieldCheck size={11} style={{ verticalAlign: 'middle', marginRight: 4 }} />
                          SHA-256: {m.installedSha256.slice(0, 16)}…
                        </div>
                      )}
                      {isDownloading && m.transfer && (
                        <div style={{ marginTop: 6 }}>
                          <div style={{ fontSize: '0.76rem', color: 'var(--muted)', marginBottom: 3 }}>
                            {m.transfer.status === 'verifying' ? 'Verificando integridade…' : `Baixando ${m.transfer.percent}% (${formatFileSize(m.transfer.downloadedBytes)} / ${formatFileSize(m.transfer.totalBytes)})`}
                          </div>
                          <div style={{ height: 6, borderRadius: 99, background: 'var(--surface)', overflow: 'hidden' }}>
                            <div style={{ width: `${m.transfer.percent}%`, height: '100%', background: 'var(--accent)' }} />
                          </div>
                        </div>
                      )}
                      {m.transfer?.error && (
                        <div style={{ fontSize: '0.78rem', color: 'var(--danger, #ef4444)', marginTop: 4 }}>{m.transfer.error}</div>
                      )}
                    </div>

                    <div className="hub-actions">
                      {m.installed ? (
                        confirmDeleteModelId === m.id ? (
                          <>
                            <button type="button" className="hub-btn sm danger-ghost" onClick={() => void handleModelAction(m.id, 'delete')}>
                              Confirmar exclusão
                            </button>
                            <button type="button" className="hub-btn sm" onClick={() => setConfirmDeleteModelId(null)}>
                              Cancelar
                            </button>
                          </>
                        ) : (
                          <>
                            <button
                              type="button"
                              className={`hub-btn sm ${isSelected ? 'primary' : ''}`}
                              onClick={() => {
                                setSelectedModelId(m.id)
                                void saveConfig({ defaultModelId: m.id })
                                host.notify(`Modelo "${m.name}" selecionado.`, 'ok')
                              }}
                            >
                              <CheckCircle2 size={13} /> {isSelected ? 'Ativo' : 'Selecionar'}
                            </button>
                            <button
                              type="button"
                              className="hub-btn sm"
                              disabled={verifyingModelId === m.id}
                              onClick={() => void handleModelAction(m.id, 'verify')}
                              title="Validar integridade GGML e SHA-256"
                            >
                              <ShieldCheck size={13} /> {verifyingModelId === m.id ? 'Verificando…' : 'Validar'}
                            </button>
                            <button
                              type="button"
                              className="hub-btn sm danger-ghost"
                              onClick={() => setConfirmDeleteModelId(m.id)}
                              title="Excluir modelo"
                            >
                              <Trash2 size={13} />
                            </button>
                          </>
                        )
                      ) : isDownloading ? (
                        <>
                          <button type="button" className="hub-btn sm" onClick={() => void handleModelAction(m.id, 'pause')}>
                            <Pause size={13} /> Pausar
                          </button>
                          <button type="button" className="hub-btn sm danger-ghost" onClick={() => void handleModelAction(m.id, 'cancel')}>
                            <X size={13} /> Cancelar
                          </button>
                        </>
                      ) : (
                        <button
                          type="button"
                          className="hub-btn primary sm"
                          onClick={() => void handleModelAction(m.id, 'download')}
                        >
                          <Download size={13} /> {isPaused ? 'Retomar' : 'Baixar'}
                        </button>
                      )}
                    </div>
                  </div>
                )
              })}
            </div>
          </section>

          {/* Storage & Sync Guarantee */}
          <section className="hub-card">
            <div style={{ display: 'flex', gap: 10, alignItems: 'flex-start' }}>
              <ShieldCheck size={18} style={{ color: 'var(--accent)', marginTop: 2 }} />
              <div style={{ fontSize: '0.82rem', color: 'var(--muted)' }}>
                <strong style={{ color: 'var(--text)', display: 'block', marginBottom: 4 }}>Armazenamento local-first e sincronização</strong>
                <div>{caps?.storagePolicy.note || 'Gravações e modelos ficam salvos somente no disco local.'}</div>
                {caps?.storagePolicy.recordingsDir && (
                  <div className="eco-mono" style={{ marginTop: 4, fontSize: '0.75rem' }}>
                    Gravações: {caps.storagePolicy.recordingsDir}
                  </div>
                )}
              </div>
            </div>
          </section>
        </div>
      )}
    </div>
  )
}
