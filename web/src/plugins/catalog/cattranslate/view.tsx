import { useEffect, useState } from 'react'
import { ArrowLeftRight, FilePlus2, Languages, Layers } from 'lucide-react'
import type { PluginViewProps } from '../../sdk/types'
import {
  TRANSLATE_LANGUAGES,
  parseLibreTranslateResponse,
  parseMyMemoryResponse
} from './service'

export default function CatTranslateView({ config, host }: PluginViewProps) {
  const [sourceLang, setSourceLang] = useState('en')
  const [targetLang, setTargetLang] = useState(String(config.defaultTargetLang || 'pt'))
  const [input, setInput] = useState(host.initialQuery || '')
  const [output, setOutput] = useState('')
  const [engineUsed, setEngineUsed] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  const endpointBase = String(config.endpointUrl || 'http://127.0.0.1:5000').replace(/\/$/, '')
  const allowFallback = config.allowPublicFallback !== false

  const translate = async (textToTranslate = input) => {
    const clean = textToTranslate.trim()
    if (!clean) return
    setLoading(true)
    setError('')
    setEngineUsed('')
    try {
      // 1. Tenta servidor local Argos / LibreTranslate primeiro (offline-first!)
      try {
        const res = await host.proxyFetch({
          url: `${endpointBase}/translate`,
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            q: clean,
            source: sourceLang,
            target: targetLang,
            format: 'text'
          })
        })
        if (res.ok) {
          setOutput(parseLibreTranslateResponse(res.body))
          setEngineUsed(`LibreTranslate / Argos (${endpointBase})`)
          return
        }
      } catch {
        if (!allowFallback) {
          throw new Error(
            `Instância local LibreTranslate/Argos não encontrada em ${endpointBase}. Inicie o servidor local ou habilite o fallback aberto nas configurações.`
          )
        }
      }

      // 2. Fallback público sem chave de API (MyMemory) quando autorizado
      const src = sourceLang === 'auto' ? 'en' : sourceLang
      const mmRes = await host.proxyFetch({
        url: `https://api.mymemory.translated.net/get?q=${encodeURIComponent(clean.slice(0, 500))}&langpair=${encodeURIComponent(`${src}|${targetLang}`)}`
      })
      if (!mmRes.ok) throw new Error(`Serviço de tradução retornou HTTP ${mmRes.status}`)
      setOutput(parseMyMemoryResponse(mmRes.body))
      setEngineUsed('MyMemory Fallback (sem chave de API)')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Falha na tradução.')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    if (host.initialQuery) {
      setInput(host.initialQuery)
      void translate(host.initialQuery)
    }
  }, [host.initialQuery])

  const swapLangs = () => {
    if (sourceLang === 'auto') return
    setSourceLang(targetLang)
    setTargetLang(sourceLang)
    setInput(output)
    setOutput(input)
  }

  return (
    <div className="eco-stack">
      <section className="hub-card eco-stack">
        <div className="fin-filters">
          <select className="fin-select" value={sourceLang} onChange={(e) => setSourceLang(e.target.value)}>
            {TRANSLATE_LANGUAGES.map((l) => (
              <option key={l.code} value={l.code}>{l.label}</option>
            ))}
          </select>
          <button type="button" className="hub-btn sm" onClick={swapLangs} title="Inverter idiomas">
            <ArrowLeftRight size={14} />
          </button>
          <select className="fin-select" value={targetLang} onChange={(e) => setTargetLang(e.target.value)}>
            {TRANSLATE_LANGUAGES.filter((l) => l.code !== 'auto').map((l) => (
              <option key={l.code} value={l.code}>{l.label}</option>
            ))}
          </select>
          <button type="button" className="hub-btn primary" disabled={loading} onClick={() => void translate()}>
            <Languages size={15} /> {loading ? 'Traduzindo…' : 'Traduzir'}
          </button>
          {engineUsed && <span className="hub-badge accent">{engineUsed}</span>}
        </div>

        <div className="eco-split">
          <label className="hub-field">
            <span>Texto original</span>
            <textarea
              rows={7}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="Cole ou digite um texto para traduzir…"
            />
          </label>
          <label className="hub-field">
            <span>Tradução</span>
            <textarea
              rows={7}
              value={output}
              readOnly
              placeholder="A tradução aparecerá aqui…"
            />
          </label>
        </div>

        {error && <div className="hub-alert">{error}</div>}

        <div className="hub-actions">
          <button
            type="button"
            className="hub-btn sm"
            disabled={!output}
            onClick={() =>
              void host.createNote(
                `Tradução (${sourceLang}→${targetLang})`,
                `# Tradução (${sourceLang} → ${targetLang})\n\n## Original\n\n${input}\n\n## Tradução\n\n${output}`
              )
            }
          >
            <FilePlus2 size={14} /> Salvar em Nota
          </button>
          <button
            type="button"
            className="hub-btn sm"
            disabled={!output}
            onClick={() => void host.createFlashcard(input.trim(), output.trim(), 'Traduções')}
          >
            <Layers size={14} /> Criar Flashcard Bilíngue
          </button>
        </div>
      </section>
    </div>
  )
}
