import { useEffect, useRef, useState } from 'react'
import { FilePlus2, Mic, Square, Volume2 } from 'lucide-react'
import type { PluginViewProps, RuntimeCapabilities } from '../../sdk/types'
import { formatTranscriptNote, getBrowserSpeechRecognitionCtor } from './service'
import type { SpeechRecognitionLike } from './service'

export default function CatVoiceView({ config, host }: PluginViewProps) {
  const [language, setLanguage] = useState(String(config.language || 'pt-BR'))
  const [ttsText, setTtsText] = useState('Olá! O CatVoice lê suas anotações localmente sem enviar áudio para servidores externos.')
  const [rate, setRate] = useState(Number(config.speechRate || 1))
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([])
  const [selectedVoice, setSelectedVoice] = useState('')
  const [transcript, setTranscript] = useState('')
  const [listening, setListening] = useState(false)
  const [recording, setRecording] = useState(false)
  const [audioUrl, setAudioUrl] = useState<string | null>(null)
  const [caps, setCaps] = useState<RuntimeCapabilities | null>(null)
  const [error, setError] = useState('')

  const recogRef = useRef<SpeechRecognitionLike | null>(null)
  const recorderRef = useRef<MediaRecorder | null>(null)
  const chunksRef = useRef<Blob[]>([])

  useEffect(() => {
    void host.getCapabilities().then(setCaps).catch(() => {})
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      const load = () => setVoices(window.speechSynthesis.getVoices())
      load()
      window.speechSynthesis.onvoiceschanged = load
    }
    return () => {
      recogRef.current?.stop()
      if (audioUrl) URL.revokeObjectURL(audioUrl)
    }
  }, [])

  const speak = () => {
    setError('')
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
      setError('Síntese de voz (SpeechSynthesis) não disponível neste navegador.')
      return
    }
    window.speechSynthesis.cancel()
    const utter = new SpeechSynthesisUtterance(ttsText)
    utter.lang = language
    utter.rate = Math.max(0.5, Math.min(2, rate))
    const found = voices.find((v) => v.name === selectedVoice)
    if (found) utter.voice = found
    window.speechSynthesis.speak(utter)
  }

  const stopSpeak = () => {
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel()
    }
  }

  const toggleSpeechRecognition = () => {
    setError('')
    if (listening) {
      recogRef.current?.stop()
      setListening(false)
      return
    }
    const Ctor = getBrowserSpeechRecognitionCtor()
    if (!Ctor) {
      setError('Reconhecimento de voz nativo (Web Speech API) indisponível neste navegador. Use a gravação de áudio + Whisper.cpp local.')
      return
    }
    const rec = new Ctor()
    rec.lang = language
    rec.continuous = true
    rec.interimResults = true
    rec.onresult = (ev) => {
      let full = ''
      for (let i = 0; i < ev.results.length; i++) {
        full += ev.results[i][0].transcript + ' '
      }
      setTranscript(full.trim())
    }
    rec.onerror = (ev) => {
      setError(`Erro no reconhecimento de voz: ${ev.error}`)
      setListening(false)
    }
    rec.onend = () => setListening(false)
    recogRef.current = rec
    rec.start()
    setListening(true)
  }

  const toggleRecord = async () => {
    setError('')
    if (recording && recorderRef.current) {
      recorderRef.current.stop()
      setRecording(false)
      return
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
      const mr = new MediaRecorder(stream)
      chunksRef.current = []
      mr.ondataavailable = (e) => {
        if (e.data.size > 0) chunksRef.current.push(e.data)
      }
      mr.onstop = () => {
        const blob = new Blob(chunksRef.current, { type: 'audio/webm' })
        if (audioUrl) URL.revokeObjectURL(audioUrl)
        setAudioUrl(URL.createObjectURL(blob))
        stream.getTracks().forEach((t) => t.stop())
      }
      recorderRef.current = mr
      mr.start()
      setRecording(true)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Permissão de microfone negada ou indisponível.')
    }
  }

  return (
    <div className="eco-stack">
      <section className="hub-card">
        <div className="hub-card-head">
          <h3>Motores Locais Detectados</h3>
          <div className="hub-actions">
            <span className={`hub-badge ${caps?.binaries.whisper?.available ? 'ok' : 'warn'}`}>
              Whisper.cpp: {caps?.binaries.whisper?.available ? 'Detectado' : 'Não instalado no PATH'}
            </span>
            <span className={`hub-badge ${caps?.binaries.piper?.available ? 'ok' : 'warn'}`}>
              Piper TTS: {caps?.binaries.piper?.available ? 'Detectado' : 'Não instalado no PATH'}
            </span>
            <span className="hub-badge ok">Web Speech / MediaRecorder: Pronto</span>
          </div>
        </div>
        <p className="plugin-desc">
          Modelos offline de Whisper.cpp (<code>ggml-tiny.bin</code>), Vosk (<code>vosk-model-small-pt</code>) e Piper TTS (<code>pt_BR-faber.onnx</code>) podem ser gerenciados na aba Recursos deste plugin.
        </p>
      </section>

      {error && <div className="hub-alert">{error}</div>}

      <div className="eco-split">
        <section className="hub-card eco-stack">
          <div className="hub-card-head">
            <h3><Volume2 size={16} /> Síntese de Voz (TTS Local)</h3>
          </div>
          <div className="fin-filters">
            <input type="text" className="fin-input" style={{ width: 100 }} value={language} onChange={(e) => setLanguage(e.target.value)} />
            <select className="fin-select" style={{ flex: 1 }} value={selectedVoice} onChange={(e) => setSelectedVoice(e.target.value)}>
              <option value="">Voz padrão do sistema</option>
              {voices.map((v) => (
                <option key={v.name} value={v.name}>{v.name} ({v.lang})</option>
              ))}
            </select>
            <input type="number" step="0.1" min="0.5" max="2" className="fin-input" style={{ width: 80 }} value={rate} onChange={(e) => setRate(Number(e.target.value))} />
          </div>
          <textarea rows={5} className="fin-input" style={{ height: 'auto', padding: 10 }} value={ttsText} onChange={(e) => setTtsText(e.target.value)} />
          <div className="hub-actions">
            <button type="button" className="hub-btn primary sm" onClick={speak}>
              <Volume2 size={14} /> Falar
            </button>
            <button type="button" className="hub-btn sm" onClick={stopSpeak}>
              <Square size={14} /> Parar
            </button>
          </div>
        </section>

        <section className="hub-card eco-stack">
          <div className="hub-card-head">
            <h3><Mic size={16} /> Ditado e Gravação para Notas</h3>
          </div>
          <div className="hub-actions">
            <button type="button" className={`hub-btn sm ${listening ? 'danger-ghost' : 'primary'}`} onClick={toggleSpeechRecognition}>
              <Mic size={14} /> {listening ? 'Parar ditado' : 'Iniciar ditado (STT)'}
            </button>
            <button type="button" className="hub-btn sm" onClick={() => void toggleRecord()}>
              {recording ? 'Parar gravação' : 'Gravar áudio (.webm)'}
            </button>
          </div>
          {audioUrl && <audio controls src={audioUrl} style={{ width: '100%' }} />}
          <textarea
            rows={5}
            className="fin-input"
            style={{ height: 'auto', padding: 10 }}
            value={transcript}
            onChange={(e) => setTranscript(e.target.value)}
            placeholder="A transcrição aparecerá aqui…"
          />
          <button
            type="button"
            className="hub-btn sm"
            disabled={!transcript.trim()}
            onClick={() => void host.createNote('Transcrição CatVoice', formatTranscriptNote(transcript, language))}
          >
            <FilePlus2 size={14} /> Salvar Transcrição em Nota
          </button>
        </section>
      </div>
    </div>
  )
}
