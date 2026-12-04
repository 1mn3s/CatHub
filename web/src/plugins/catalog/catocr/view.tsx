import { useState } from 'react'
import { FilePlus2, ScanText, Sparkles, Upload } from 'lucide-react'
import type { PluginViewProps } from '../../sdk/types'
import { loadImageToCanvas, loadPdfDocument, preprocessCanvas, runLocalOcr } from './service'

export default function CatOCRView({ config, host }: PluginViewProps) {
  const [lang, setLang] = useState<'por' | 'eng' | 'por+eng'>(
    (config.defaultLang as 'por' | 'eng' | 'por+eng') || 'por'
  )
  const [enhance, setEnhance] = useState(config.enhanceContrast !== false)
  const [fileName, setFileName] = useState('')
  const [previewUrl, setPreviewUrl] = useState<string | null>(null)
  const [progress, setProgress] = useState<{ pct: number; text: string } | null>(null)
  const [extracted, setExtracted] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  const processFile = async (file: File | undefined) => {
    if (!file) return
    setBusy(true)
    setError('')
    setFileName(file.name)
    setExtracted('')
    try {
      let canvas: HTMLCanvasElement
      if (file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf')) {
        setProgress({ pct: 10, text: 'Renderizando página 1 do PDF…' })
        const pdf = await loadPdfDocument(file)
        try {
          canvas = await pdf.renderPageToCanvas(1, 2)
        } finally {
          pdf.destroy()
        }
      } else {
        canvas = await loadImageToCanvas(file)
      }
      const prep = preprocessCanvas(canvas, null, enhance)
      setPreviewUrl(prep.dataUrl)
      const text = await runLocalOcr(prep.canvas, lang, (pct, statusText) => {
        setProgress({ pct, text: statusText })
      })
      setExtracted(text)
      setProgress(null)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Falha no reconhecimento OCR.')
      setProgress(null)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="eco-stack">
      <section className="hub-card eco-stack">
        <div className="fin-filters">
          <select className="fin-select" value={lang} onChange={(e) => setLang(e.target.value as 'por' | 'eng' | 'por+eng')}>
            <option value="por">Português (por)</option>
            <option value="eng">English (eng)</option>
            <option value="por+eng">Português + English</option>
          </select>
          <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: '0.86rem' }}>
            <input type="checkbox" checked={enhance} onChange={(e) => setEnhance(e.target.checked)} />
            <span>Realçar contraste (B&W)</span>
          </label>
          <label className="hub-btn primary" style={{ cursor: 'pointer' }}>
            <Upload size={15} /> {busy ? 'Processando OCR…' : 'Selecionar Imagem ou PDF'}
            <input type="file" accept="image/*,.pdf" hidden disabled={busy} onChange={(e) => void processFile(e.target.files?.[0])} />
          </label>
        </div>

        {progress && (
          <div>
            <div className="fin-progress-meta">
              <span>{progress.text}</span>
              <span>{progress.pct}%</span>
            </div>
            <div className="fin-track">
              <div className="fin-fill" style={{ width: `${progress.pct}%`, background: 'var(--accent)' }} />
            </div>
          </div>
        )}
        {error && <div className="hub-alert">{error}</div>}
      </section>

      <div className="eco-split">
        <section className="hub-card">
          <h3 style={{ marginTop: 0 }}><ScanText size={16} /> Prévia Pré-processada</h3>
          {previewUrl ? (
            <img src={previewUrl} alt="Prévia OCR" style={{ maxWidth: '100%', maxHeight: 380, borderRadius: 10, border: '1px solid var(--border)' }} />
          ) : (
            <p className="plugin-desc">Reutiliza integralmente o motor Tesseract.js + PDF.js já presente no CatHub.</p>
          )}
        </section>

        <section className="hub-card eco-stack">
          <div className="hub-card-head">
            <h3>Texto Extraído</h3>
            <div className="hub-actions">
              <button
                type="button"
                className="hub-btn sm"
                disabled={!extracted}
                onClick={() => void host.createNote(`OCR: ${fileName || 'Documento'}`, extracted)}
              >
                <FilePlus2 size={14} /> Nota
              </button>
              <button
                type="button"
                className="hub-btn sm"
                disabled={!extracted}
                onClick={() =>
                  void host.indexKnowledgeForAI({
                    title: `OCR: ${fileName || 'Documento'}`,
                    extractedText: extracted,
                    kind: 'image'
                  })
                }
              >
                <Sparkles size={14} /> IA Local
              </button>
            </div>
          </div>
          <textarea rows={12} className="fin-input" style={{ height: 'auto', padding: 10 }} value={extracted} onChange={(e) => setExtracted(e.target.value)} />
        </section>
      </div>
    </div>
  )
}
