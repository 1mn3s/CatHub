import { useState } from 'react'
import { Download, FilePlus2, FileText, Sparkles, Upload } from 'lucide-react'
import { loadPdfDocument } from '../../../features/ocr/ocrEngine'
import type { PluginViewProps } from '../../sdk/types'
import { extractPdfPageRange, mergePdfBuffers } from './service'

function triggerDownload(bytes: Uint8Array, name: string) {
  const blob = new Blob([new Uint8Array(bytes)], { type: 'application/pdf' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = name
  a.click()
  URL.revokeObjectURL(url)
}

export default function CatPDFView({ config, host }: PluginViewProps) {
  const [mainFile, setMainFile] = useState<File | null>(null)
  const [pageCount, setPageCount] = useState(0)
  const [previewUrl, setPreviewUrl] = useState<string | null>(null)
  const [extractedText, setExtractedText] = useState('')
  const [fromPage, setFromPage] = useState(1)
  const [toPage, setToPage] = useState(1)
  const [rotateDeg, setRotateDeg] = useState(0)
  const [mergeFiles, setMergeFiles] = useState<File[]>([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const openPdf = async (file: File | undefined) => {
    if (!file) return
    setBusy(true)
    setError('')
    try {
      const session = await loadPdfDocument(file)
      try {
        setMainFile(file)
        setPageCount(session.numPages)
        setFromPage(1)
        setToPage(session.numPages)
        const canvas = await session.renderPageToCanvas(1, Number(config.renderScale || 1.4))
        setPreviewUrl(canvas.toDataURL('image/png'))
        const text = await session.extractAllText()
        setExtractedText(text)
      } finally {
        session.destroy()
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao abrir PDF.')
    } finally {
      setBusy(false)
    }
  }

  const handleSplit = async () => {
    if (!mainFile) return
    setBusy(true)
    setError('')
    try {
      const bytes = await extractPdfPageRange(await mainFile.arrayBuffer(), fromPage, toPage, rotateDeg)
      triggerDownload(bytes, `${mainFile.name.replace(/\.pdf$/i, '')}-p${fromPage}-${toPage}.pdf`)
      host.notify('PDF recortado/rotacionado com pdf-lib!', 'ok')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao dividir PDF.')
    } finally {
      setBusy(false)
    }
  }

  const handleMerge = async () => {
    if (mergeFiles.length < 2) return
    setBusy(true)
    setError('')
    try {
      const bufs = await Promise.all(mergeFiles.map((f) => f.arrayBuffer()))
      const bytes = await mergePdfBuffers(bufs)
      triggerDownload(bytes, 'cathub-merged.pdf')
      host.notify(`${mergeFiles.length} PDFs mesclados com sucesso!`, 'ok')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao mesclar PDFs.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="eco-stack">
      {error && <div className="hub-alert">{error}</div>}
      <div className="eco-split">
        <section className="hub-card eco-stack">
          <div className="hub-card-head">
            <h3><FileText size={16} /> Abrir, Extrair & Dividir (PDF.js + pdf-lib)</h3>
            <label className="hub-btn primary sm" style={{ cursor: 'pointer' }}>
              <Upload size={14} /> {busy ? 'Lendo…' : 'Abrir PDF'}
              <input type="file" accept=".pdf" hidden onChange={(e) => void openPdf(e.target.files?.[0])} />
            </label>
          </div>
          {mainFile && (
            <>
              <div className="hub-actions">
                <span className="hub-badge accent">{mainFile.name}</span>
                <span className="hub-badge ok">{pageCount} páginas</span>
              </div>
              <div className="fin-filters">
                <label className="hub-field"><span>De pág.</span><input type="number" min="1" max={pageCount} style={{ width: 80 }} value={fromPage} onChange={(e) => setFromPage(Number(e.target.value))} /></label>
                <label className="hub-field"><span>Até pág.</span><input type="number" min="1" max={pageCount} style={{ width: 80 }} value={toPage} onChange={(e) => setToPage(Number(e.target.value))} /></label>
                <label className="hub-field"><span>Rotação</span>
                  <select value={rotateDeg} onChange={(e) => setRotateDeg(Number(e.target.value))}>
                    <option value={0}>0°</option>
                    <option value={90}>90°</option>
                    <option value={180}>180°</option>
                    <option value={270}>270°</option>
                  </select>
                </label>
                <button type="button" className="hub-btn primary sm" disabled={busy} onClick={() => void handleSplit()}>
                  <Download size={14} /> Extrair PDF
                </button>
              </div>
              {previewUrl && <img src={previewUrl} alt="Página 1 do PDF" style={{ maxWidth: '100%', maxHeight: 320, objectFit: 'contain', borderRadius: 8, border: '1px solid var(--border)' }} />}
            </>
          )}
        </section>

        <section className="hub-card eco-stack">
          <div className="hub-card-head">
            <h3>Mesclar Múltiplos PDFs (pdf-lib)</h3>
            <label className="hub-btn sm" style={{ cursor: 'pointer' }}>
              Selecionar 2+ PDFs
              <input
                type="file"
                accept=".pdf"
                multiple
                hidden
                onChange={(e) => setMergeFiles(Array.from(e.target.files ?? []))}
              />
            </label>
          </div>
          {mergeFiles.length > 0 && (
            <div className="eco-stack">
              <div className="hub-actions">
                {mergeFiles.map((f, i) => <span key={i} className="hub-badge">{i + 1}. {f.name}</span>)}
              </div>
              <button type="button" className="hub-btn primary sm" disabled={busy || mergeFiles.length < 2} onClick={() => void handleMerge()}>
                <Download size={14} /> Mesclar {mergeFiles.length} PDFs
              </button>
            </div>
          )}

          <div className="hub-card-head" style={{ marginTop: 12 }}>
            <h3>Texto Extraído</h3>
            <div className="hub-actions">
              <button
                type="button"
                className="hub-btn sm"
                disabled={!extractedText}
                onClick={() => void host.createNote(`PDF: ${mainFile?.name || 'Documento'}`, extractedText)}
              >
                <FilePlus2 size={14} /> Nota
              </button>
              <button
                type="button"
                className="hub-btn sm"
                disabled={!extractedText}
                onClick={() =>
                  void host.indexKnowledgeForAI({
                    title: mainFile?.name || 'Documento PDF',
                    extractedText,
                    kind: 'pdf'
                  })
                }
              >
                <Sparkles size={14} /> IA Local
              </button>
            </div>
          </div>
          <textarea rows={9} className="fin-input" style={{ height: 'auto', padding: 10 }} value={extractedText} onChange={(e) => setExtractedText(e.target.value)} />
        </section>
      </div>
    </div>
  )
}
