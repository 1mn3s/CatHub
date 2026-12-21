import { useCallback, useEffect, useRef, useState } from 'react'
import {
  BookOpen,
  ClipboardPaste,
  Copy,
  Crop,
  Database,
  FilePlus2,
  FileText,
  Layers,
  ScanText,
  Search,
  Sparkles,
  Trash2,
  Upload,
  X
} from 'lucide-react'
import { api } from '../../api'
import { Dialog } from '../../components/Dialog'
import { useAI } from '../ai/AIContext'
import {
  analyzeImageWithVisionAI,
  loadImageToCanvas,
  loadPdfDocument,
  preprocessCanvas,
  runLocalOcr
} from './ocrEngine'
import type { CropRect, PdfSession } from './ocrEngine'
import './ocr.css'

type IndexedDoc = {
  id: string
  kind: string
  title: string
  assetUrl: string
  textOrigin: string
  charCount: number
  snippet: string
  updatedAt: string
}

const VISION_PRESETS = [
  {
    id: 'transcribe',
    label: 'Transcrever texto fiel',
    prompt:
      'Transcreva fielmente todo o texto visível nesta imagem ou página de livro, preservando parágrafos, títulos e listas em Markdown limpo. Retorne apenas a transcrição.'
  },
  {
    id: 'latex',
    label: 'Fórmulas em LaTeX',
    prompt:
      'Transcreva o texto e converta todas as fórmulas matemáticas visíveis para notação LaTeX ($...$ para inline e ```latex para blocos). Retorne em Markdown limpo.'
  },
  {
    id: 'table',
    label: 'Tabela em Markdown',
    prompt:
      'Extraia os dados e tabelas visíveis nesta imagem em formato de tabela Markdown bem estruturada.'
  },
  {
    id: 'explain',
    label: 'Resumir / Explicar página',
    prompt:
      'Analise esta imagem ou página de livro (incluindo diagramas, gráficos e texto) e faça um resumo estruturado e objetivo dos pontos principais em português.'
  }
] as const

export function OcrStudioDialog({
  open,
  initialAsset,
  activePageId,
  onClose,
  onInsertIntoNote,
  onCreateNote,
  onCreateFlashcard,
  onMessage
}: {
  open: boolean
  initialAsset?: { href: string; name: string } | null
  activePageId: string | null
  onClose: () => void
  onInsertIntoNote?: (text: string) => void
  onCreateNote: (title: string, text: string) => Promise<void>
  onCreateFlashcard: (text: string) => void
  onMessage: (text: string) => void
}) {
  const ai = useAI()
  const aiMode = ai.info?.settings.mode
  const aiReady =
    (aiMode === 'LOCAL_SERVER' || aiMode === 'GEMINI' || aiMode === 'CLOUD') &&
    !!ai.info?.settings.consent &&
    !!ai.info?.settings.model

  const [tab, setTab] = useState<'extract' | 'search'>('extract')
  const [sourceKind, setSourceKind] = useState<'pdf' | 'image' | null>(null)
  const [sourceTitle, setSourceTitle] = useState('')
  const [sourceAssetUrl, setSourceAssetUrl] = useState('')
  const [pdfSession, setPdfSession] = useState<PdfSession | null>(null)
  const [pdfPage, setPdfPage] = useState(1)
  const [previewUrl, setPreviewUrl] = useState('')
  const [enhanceContrast, setEnhanceContrast] = useState(false)
  const [ocrLang, setOcrLang] = useState<'por' | 'eng' | 'por+eng'>('por')
  const [visionPreset, setVisionPreset] = useState<string>('transcribe')
  const [crop, setCrop] = useState<CropRect | null>(null)
  const [outputText, setOutputText] = useState('')
  const [textOrigin, setTextOrigin] = useState<'pdf-text' | 'ocr-local' | 'ai-vision'>('ocr-local')
  const [status, setStatus] = useState('')
  const [busy, setBusy] = useState(false)
  const [dragOver, setDragOver] = useState(false)

  // FTS5 Indexed Search state
  const [searchQuery, setSearchQuery] = useState('')
  const [indexedDocs, setIndexedDocs] = useState<IndexedDoc[]>([])
  const [searchLoading, setSearchLoading] = useState(false)

  const rawCanvasRef = useRef<HTMLCanvasElement | null>(null)
  const imgStageRef = useRef<HTMLImageElement | null>(null)
  const dragStartRef = useRef<{ x: number; y: number } | null>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)
  const abortRef = useRef<AbortController | null>(null)
  const pdfSessionRef = useRef<PdfSession | null>(null)
  const mountedRef = useRef(true)

  const clearPdf = useCallback(() => {
    pdfSessionRef.current?.destroy()
    pdfSessionRef.current = null
    setPdfSession(null)
  }, [])

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
      abortRef.current?.abort()
      abortRef.current = null
      pdfSessionRef.current?.destroy()
      pdfSessionRef.current = null
    }
  }, [])

  const renderPreviewFromRaw = useCallback((canvas: HTMLCanvasElement) => {
    rawCanvasRef.current = canvas
    setPreviewUrl(canvas.toDataURL('image/jpeg', 0.85))
    setCrop(null)
  }, [])

  const formatPastedTitle = () => {
    const now = new Date()
    const hh = String(now.getHours()).padStart(2, '0')
    const mm = String(now.getMinutes()).padStart(2, '0')
    return `Captura ${hh}h${mm}`
  }

  const openFileOrUrl = useCallback(
    async (input: File | { href: string; name: string }, overrideTitle?: string) => {
      setBusy(true)
      setStatus('Carregando arquivo…')
      clearPdf()
      setOutputText('')
      setPreviewUrl('')
      setCrop(null)
      rawCanvasRef.current = null
      try {
        const isFile = input instanceof File
        const name = isFile ? input.name : input.name
        const isPdf = isFile
          ? input.type === 'application/pdf' || name.toLowerCase().endsWith('.pdf')
          : name.toLowerCase().endsWith('.pdf')
        const rawBase = name.replace(/\.[^.]+$/, '')
        setSourceTitle(
          overrideTitle ||
            (rawBase && rawBase.toLowerCase() !== 'image' ? rawBase : formatPastedTitle())
        )
        setSourceAssetUrl(isFile ? '' : input.href)

        if (isPdf) {
          setSourceKind('pdf')
          const session = await loadPdfDocument(isFile ? input : `${input.href}?inline=1`)
          if (!mountedRef.current) {
            session.destroy()
            return
          }
          pdfSessionRef.current?.destroy()
          pdfSessionRef.current = session
          setPdfSession(session)
          setPdfPage(1)
          const canvas = await session.renderPageToCanvas(1)
          if (!mountedRef.current) return
          renderPreviewFromRaw(canvas)
          const native = await session.extractPageText(1)
          if (!mountedRef.current) return
          if (native) {
            setOutputText(`--- Página 1 ---\n${native}`)
            setTextOrigin('pdf-text')
            setStatus(`PDF (${session.numPages} pág.) · texto extraído.`)
          } else {
            setStatus(`PDF (${session.numPages} pág.) · página escaneada.`)
          }
        } else {
          setSourceKind('image')
          const canvas = await loadImageToCanvas(isFile ? input : `${input.href}?inline=1`)
          if (!mountedRef.current) return
          renderPreviewFromRaw(canvas)
          setStatus('Imagem carregada.')
        }
      } catch (err) {
        setStatus(err instanceof Error ? err.message : 'Falha ao abrir arquivo.')
      } finally {
        setBusy(false)
      }
    },
    [clearPdf, renderPreviewFromRaw]
  )

  const pasteFromClipboardButton = useCallback(async () => {
    if (busy) return
    try {
      if (navigator.clipboard && 'read' in navigator.clipboard) {
        const items = await navigator.clipboard.read()
        for (const item of items) {
          const imgType = item.types.find((t) => t.startsWith('image/'))
          if (imgType) {
            const blob = await item.getType(imgType)
            const ext = imgType.split('/')[1]?.replace(/[^a-z0-9]/gi, '') || 'png'
            const file = new File([blob], `captura.${ext}`, { type: imgType })
            setTab('extract')
            await openFileOrUrl(file, formatPastedTitle())
            return
          }
        }
        setStatus('Nenhuma imagem na área de transferência.')
        return
      }
      setStatus('Use Ctrl+V para colar a imagem.')
    } catch {
      setStatus('Use Ctrl+V para colar a imagem.')
    }
  }, [busy, openFileOrUrl])

  useEffect(() => {
    if (!open) {
      abortRef.current?.abort()
      clearPdf()
      return
    }
    if (initialAsset) {
      setTab('extract')
      void openFileOrUrl(initialAsset)
    }
  }, [open, initialAsset, openFileOrUrl, clearPdf])

  useEffect(() => {
    if (!open) return
    const onPaste = (e: ClipboardEvent) => {
      const cd = e.clipboardData
      if (!cd) return
      let file: File | null = null
      if (cd.items?.length) {
        for (const item of Array.from(cd.items)) {
          if (item.kind === 'file' && (item.type.startsWith('image/') || item.type === 'application/pdf')) {
            file = item.getAsFile()
            if (file) break
          }
        }
      }
      if (!file && cd.files?.length) {
        file =
          Array.from(cd.files).find(
            (f) => f.type.startsWith('image/') || f.type === 'application/pdf'
          ) || null
      }
      if (file) {
        e.preventDefault()
        e.stopPropagation()
        setTab('extract')
        void openFileOrUrl(file, file.type.startsWith('image/') ? formatPastedTitle() : undefined)
      }
    }
    window.addEventListener('paste', onPaste, true)
    return () => window.removeEventListener('paste', onPaste, true)
  }, [open, openFileOrUrl])

  const loadIndexedDocs = useCallback(async (q = '') => {
    setSearchLoading(true)
    try {
      const res = await api<{ documents: IndexedDoc[] }>(
        `/knowledge/documents${q.trim() ? `?q=${encodeURIComponent(q.trim())}` : ''}`
      )
      setIndexedDocs(res.documents || [])
    } catch (e) {
      onMessage(e instanceof Error ? e.message : 'Falha ao consultar índice de PDFs/livros')
    } finally {
      setSearchLoading(false)
    }
  }, [onMessage])

  useEffect(() => {
    if (open && tab === 'search') {
      const timer = window.setTimeout(() => void loadIndexedDocs(searchQuery), 180)
      return () => window.clearTimeout(timer)
    }
  }, [open, tab, searchQuery, loadIndexedDocs])

  if (!open) return null

  const goToPdfPage = async (nextPage: number) => {
    if (!pdfSession || busy) return
    const clamped = Math.max(1, Math.min(pdfSession.numPages, nextPage))
    setPdfPage(clamped)
    setBusy(true)
    setStatus(`Renderizando página ${clamped}…`)
    try {
      const canvas = await pdfSession.renderPageToCanvas(clamped)
      renderPreviewFromRaw(canvas)
      setStatus(`Página ${clamped} de ${pdfSession.numPages} pronta.`)
    } catch (e) {
      setStatus(e instanceof Error ? e.message : 'Falha ao abrir página')
    } finally {
      setBusy(false)
    }
  }

  const runPdfNativeExtract = async (allPages: boolean) => {
    if (!pdfSession || busy) return
    setBusy(true)
    try {
      const text = allPages
        ? await pdfSession.extractAllText((done, total) =>
            setStatus(`Extraindo texto nativo do PDF (${done}/${total})…`)
          )
        : await pdfSession.extractPageText(pdfPage)
      if (!text.trim()) {
        setStatus('Nenhum texto selecionável nesta página.')
      } else {
        const locatedText = allPages ? text : `--- Página ${pdfPage} ---\n${text}`
        setOutputText(locatedText)
        setTextOrigin('pdf-text')
        await indexExtractedText(locatedText, 'pdf-text')
        setStatus(
          allPages
            ? `Texto extraído e disponível para a IA (${text.length.toLocaleString('pt-BR')} caracteres).`
            : `Texto da página ${pdfPage} extraído e disponível para a IA.`
        )
      }
    } catch (e) {
      setStatus(e instanceof Error ? e.message : 'Erro ao extrair texto do PDF')
    } finally {
      setBusy(false)
    }
  }

  const runOfflineOcrAction = async () => {
    if (!rawCanvasRef.current || busy) return
    abortRef.current?.abort()
    const controller = new AbortController()
    abortRef.current = controller
    setBusy(true)
    setStatus('Inicializando OCR offline…')
    try {
      const processed = preprocessCanvas(rawCanvasRef.current, crop, enhanceContrast, false)
      const text = await runLocalOcr(
        processed.canvas,
        ocrLang,
        (_pct, label) => {
          if (mountedRef.current) setStatus(label)
        },
        controller.signal
      )
      if (!mountedRef.current || controller.signal.aborted) return
      const locatedText = text && sourceKind === 'pdf' ? `--- Página ${pdfPage} ---\n${text}` : text
      setOutputText(locatedText)
      setTextOrigin('ocr-local')
      if (locatedText.trim()) await indexExtractedText(locatedText, 'ocr-local')
      if (!mountedRef.current) return
      setStatus(
        text
          ? `OCR concluído e disponível para a IA (${text.length.toLocaleString('pt-BR')} caracteres).`
          : 'Nenhum texto reconhecido.'
      )
    } catch (e) {
      if (!mountedRef.current || controller.signal.aborted) return
      setStatus(e instanceof Error ? e.message : 'Falha no OCR offline')
    } finally {
      if (abortRef.current === controller) abortRef.current = null
      if (mountedRef.current) setBusy(false)
    }
  }

  const runVisionAiAction = async () => {
    if (!rawCanvasRef.current || busy || !aiReady) return
    setBusy(true)
    abortRef.current?.abort()
    const controller = new AbortController()
    abortRef.current = controller
    const preset = VISION_PRESETS.find((p) => p.id === visionPreset) || VISION_PRESETS[0]
    setStatus(`Analisando com Visão IA local (${ai.info?.settings.model})…`)
    try {
      const processed = preprocessCanvas(rawCanvasRef.current, crop, enhanceContrast)
      setOutputText('')
      const result = await analyzeImageWithVisionAI(
        processed.jpegBase64,
        preset.prompt,
        (partial) => {
          if (mountedRef.current && !controller.signal.aborted) setOutputText(partial)
        },
        controller.signal
      )
      if (!mountedRef.current || controller.signal.aborted) return
      setOutputText(result)
      setTextOrigin('ai-vision')
      setStatus('Análise com Visão IA concluída.')
    } catch (e) {
      if (!mountedRef.current || controller.signal.aborted) return
      setStatus(e instanceof Error ? e.message : 'Falha na Visão IA local')
    } finally {
      if (abortRef.current === controller) abortRef.current = null
      if (mountedRef.current) setBusy(false)
    }
  }

  const indexExtractedText = async (extractedText: string, origin: typeof textOrigin) => {
    await api('/knowledge/documents', {
      method: 'POST',
      body: JSON.stringify({
        kind: sourceKind === 'image' ? 'image' : 'pdf',
        title: sourceTitle.trim() || 'Documento OCR',
        extractedText,
        textOrigin: origin,
        assetUrl: sourceAssetUrl,
        pageId: activePageId
      })
    })
  }

  const saveToSearchIndex = async () => {
    if (!outputText.trim() || busy) return
    setBusy(true)
    try {
      await indexExtractedText(outputText, textOrigin)
      setStatus('Salvo no índice.')
      onMessage('Documento salvo no índice.')
    } catch (e) {
      setStatus(e instanceof Error ? e.message : 'Falha ao indexar documento')
    } finally {
      setBusy(false)
    }
  }

  const onStagePointerDown = (e: React.PointerEvent) => {
    const img = imgStageRef.current
    if (!img) return
    const rect = img.getBoundingClientRect()
    const x = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width))
    const y = Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height))
    dragStartRef.current = { x, y }
    setCrop(null)
  }

  const onStagePointerMove = (e: React.PointerEvent) => {
    const start = dragStartRef.current
    const img = imgStageRef.current
    if (!start || !img) return
    const rect = img.getBoundingClientRect()
    const cx = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width))
    const cy = Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height))
    const x = Math.min(start.x, cx)
    const y = Math.min(start.y, cy)
    const w = Math.abs(cx - start.x)
    const h = Math.abs(cy - start.y)
    if (w > 0.02 && h > 0.02) setCrop({ x, y, w, h })
  }

  const onStagePointerUp = () => {
    dragStartRef.current = null
  }

  const openIndexedForEdit = async (doc: IndexedDoc) => {
    setBusy(true)
    try {
      const res = await api<{ document: IndexedDoc & { extractedText: string } }>(
        `/knowledge/documents/${doc.id}`
      )
      setSourceTitle(res.document.title)
      setOutputText(res.document.extractedText)
      setTab('extract')
      setStatus(`Texto de "${res.document.title}" carregado do índice local.`)
    } catch (e) {
      onMessage(e instanceof Error ? e.message : 'Falha ao abrir documento indexado')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog
      className="ocr-studio-dialog"
      labelledBy="ocr-studio-title"
      busy={busy}
      onClose={onClose}
    >
      <div className="modal-heading">
        <span className="modal-icon">
          <ScanText size={20} />
        </span>
        <div>
          <h2 id="ocr-studio-title">OCR &amp; PDF</h2>
        </div>
        <button
          type="button"
          className="icon-btn"
          aria-label="Fechar estúdio OCR"
          onClick={() => {
            abortRef.current?.abort()
            onClose()
          }}
        >
          <X size={18} />
        </button>
      </div>

      <div className="ocr-tabs" role="tablist">
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'extract'}
          className={`btn sm ${tab === 'extract' ? 'primary' : 'secondary'}`}
          onClick={() => setTab('extract')}
        >
          <ScanText size={14} /> Extrair
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'search'}
          className={`btn sm ${tab === 'search' ? 'primary' : 'secondary'}`}
          onClick={() => setTab('search')}
        >
          <BookOpen size={14} /> Documentos indexados
        </button>
      </div>

      {tab === 'extract' ? (
        <div className="ocr-grid">
          <div
            className={`ocr-pane ${dragOver ? 'is-drag-over' : ''}`}
            onDragOver={(e) => {
              e.preventDefault()
              setDragOver(true)
            }}
            onDragLeave={(e) => {
              if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDragOver(false)
            }}
            onDrop={(e) => {
              e.preventDefault()
              setDragOver(false)
              const file = e.dataTransfer.files?.[0]
              if (file) void openFileOrUrl(file)
            }}
          >
            {!previewUrl ? (
              <div
                className="ocr-dropzone"
                onClick={() => fileInputRef.current?.click()}
              >
                <Upload size={28} />
                <strong>Cole, arraste ou escolha uma imagem ou PDF</strong>
                <div className="ocr-controls-row" style={{ marginTop: 8 }}>
                  <button
                    type="button"
                    className="btn primary sm"
                    disabled={busy}
                    onClick={(e) => {
                      e.stopPropagation()
                      void pasteFromClipboardButton()
                    }}
                  >
                    <ClipboardPaste size={14} /> Colar imagem (Ctrl+V)
                  </button>
                  <button
                    type="button"
                    className="btn secondary sm"
                    disabled={busy}
                    onClick={(e) => {
                      e.stopPropagation()
                      fileInputRef.current?.click()
                    }}
                  >
                    <Upload size={14} /> Escolher arquivo
                  </button>
                </div>
              </div>
            ) : (
              <>
                <div
                  className="ocr-canvas-stage"
                  title="Arraste para recortar"
                  onPointerDown={onStagePointerDown}
                  onPointerMove={onStagePointerMove}
                  onPointerUp={onStagePointerUp}
                >
                  <img ref={imgStageRef} src={previewUrl} alt="Prévia para OCR" />
                  {crop && imgStageRef.current && (
                    <div
                      className="ocr-crop-box"
                      style={{
                        left: `${crop.x * 100}%`,
                        top: `${crop.y * 100}%`,
                        width: `${crop.w * 100}%`,
                        height: `${crop.h * 100}%`
                      }}
                    />
                  )}
                </div>
                <div className="ocr-controls-row">
                  <button
                    type="button"
                    className="btn secondary sm"
                    disabled={busy}
                    onClick={() => void pasteFromClipboardButton()}
                    title="Colar imagem (Ctrl+V)"
                  >
                    <ClipboardPaste size={14} /> Colar imagem
                  </button>
                  <button
                    type="button"
                    className="btn secondary sm"
                    disabled={busy}
                    onClick={() => fileInputRef.current?.click()}
                  >
                    <Upload size={14} /> Subir arquivo
                  </button>
                  {crop && (
                    <button
                      type="button"
                      className="btn quiet sm"
                      onClick={() => setCrop(null)}
                    >
                      <Crop size={14} /> Limpar recorte
                    </button>
                  )}
                  <label style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: 12.5 }}>
                    <input
                      type="checkbox"
                      checked={enhanceContrast}
                      onChange={(e) => setEnhanceContrast(e.target.checked)}
                    />
                    Alto contraste
                  </label>
                  {pdfSession && (
                    <span className="ocr-controls-row" style={{ marginLeft: 'auto' }}>
                      <button
                        type="button"
                        className="btn secondary sm"
                        disabled={busy || pdfPage <= 1}
                        onClick={() => void goToPdfPage(pdfPage - 1)}
                      >
                        ‹
                      </button>
                      <small>
                        Pág. {pdfPage}/{pdfSession.numPages}
                      </small>
                      <button
                        type="button"
                        className="btn secondary sm"
                        disabled={busy || pdfPage >= pdfSession.numPages}
                        onClick={() => void goToPdfPage(pdfPage + 1)}
                      >
                        ›
                      </button>
                    </span>
                  )}
                </div>
              </>
            )}

            <input
              ref={fileInputRef}
              hidden
              type="file"
              accept="image/*,application/pdf,.pdf"
              onChange={(e) => {
                const file = e.target.files?.[0]
                if (file) void openFileOrUrl(file)
                e.target.value = ''
              }}
            />

            {previewUrl && (
              <>
                {pdfSession && (
                  <div className="ocr-controls-row">
                    <button
                      type="button"
                      className="btn secondary sm"
                      disabled={busy}
                      onClick={() => void runPdfNativeExtract(false)}
                    >
                      <FileText size={14} /> Texto da pág. {pdfPage}
                    </button>
                    <button
                      type="button"
                      className="btn secondary sm"
                      disabled={busy}
                      onClick={() => void runPdfNativeExtract(true)}
                    >
                      <BookOpen size={14} /> Extrair PDF inteiro
                    </button>
                  </div>
                )}

                <div className="ocr-controls-row">
                  <select
                    aria-label="Idioma do OCR offline"
                    value={ocrLang}
                    onChange={(e) => setOcrLang(e.target.value as 'por' | 'eng' | 'por+eng')}
                  >
                    <option value="por">Português</option>
                    <option value="eng">Inglês</option>
                    <option value="por+eng">PT + EN</option>
                  </select>
                  <button
                    type="button"
                    className="btn primary sm"
                    disabled={busy}
                    onClick={() => void runOfflineOcrAction()}
                  >
                    <ScanText size={14} /> OCR Offline
                  </button>
                </div>

                <div className="ocr-controls-row">
                  <select
                    aria-label="Objetivo da Visão IA"
                    value={visionPreset}
                    onChange={(e) => setVisionPreset(e.target.value)}
                  >
                    {VISION_PRESETS.map((p) => (
                      <option key={p.id} value={p.id}>
                        Visão IA: {p.label}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    className="btn secondary sm"
                    disabled={busy || !aiReady}
                    title={
                      aiReady
                        ? `Analisar com modelo local ${ai.info?.settings.model}`
                        : 'Requer modelo de visão ativo nas configurações'
                    }
                    onClick={() => void runVisionAiAction()}
                  >
                    <Sparkles size={14} /> {aiReady ? 'Analisar com Visão IA' : 'Visão IA (OFF)'}
                  </button>
                </div>
              </>
            )}
            <div className="ocr-status-line" role="status">
              {status}
            </div>
          </div>

          <div className="ocr-pane">
            <input
              type="text"
              aria-label="Título do documento extraído"
              placeholder="Título do livro, capítulo ou imagem…"
              value={sourceTitle}
              onChange={(e) => setSourceTitle(e.target.value)}
              style={{
                padding: '7px 10px',
                borderRadius: 10,
                border: '1px solid var(--border)',
                background: 'var(--surface-2, var(--bg-soft))',
                color: 'inherit'
              }}
            />
            <textarea
              className="ocr-output-area"
              aria-label="Texto extraído"
              placeholder="Texto extraído…"
              value={outputText}
              onChange={(e) => setOutputText(e.target.value)}
            />
            <div className="ocr-controls-row">
              <button
                type="button"
                className="btn secondary sm"
                disabled={!outputText.trim()}
                onClick={() => {
                  void navigator.clipboard?.writeText(outputText)
                  onMessage('Texto extraído copiado.')
                }}
              >
                <Copy size={14} /> Copiar
              </button>
              {onInsertIntoNote && activePageId && (
                <button
                  type="button"
                  className="btn secondary sm"
                  disabled={!outputText.trim()}
                  onClick={() => {
                    onInsertIntoNote(outputText)
                    onMessage('Texto inserido na nota atual.')
                    onClose()
                  }}
                >
                  <FileText size={14} /> Inserir na nota
                </button>
              )}
              <button
                type="button"
                className="btn secondary sm"
                disabled={!outputText.trim() || busy}
                onClick={() =>
                  void onCreateNote(sourceTitle.trim() || 'Texto extraído (OCR)', outputText).then(
                    () => onClose()
                  )
                }
              >
                <FilePlus2 size={14} /> Nova página
              </button>
              <button
                type="button"
                className="btn secondary sm"
                disabled={!outputText.trim()}
                onClick={() => {
                  onCreateFlashcard(outputText.slice(0, 1500))
                  onClose()
                }}
              >
                <Layers size={14} /> Flashcard
              </button>
              <button
                type="button"
                className="btn primary sm"
                disabled={!outputText.trim() || busy}
                onClick={() => void saveToSearchIndex()}
              >
                <Database size={14} /> Salvar na busca
              </button>
            </div>
          </div>
        </div>
      ) : (
        <div className="ocr-pane">
          <label className="study-ux-search">
            <Search size={15} />
            <input
              aria-label="Consultar dentro dos PDFs e livros indexados"
              placeholder="Buscar nos documentos indexados…"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
            />
          </label>
          <div className="ocr-index-list">
            {searchLoading ? (
              <p role="status">Buscando…</p>
            ) : !indexedDocs.length ? (
              <p className="empty-mini">
                {searchQuery.trim()
                  ? 'Nenhum resultado.'
                  : 'Nenhum documento indexado.'}
              </p>
            ) : (
              indexedDocs.map((doc) => (
                <article key={doc.id} className="ocr-index-item">
                  <div className="ocr-index-head">
                    <strong>{doc.title}</strong>
                    <span className="ocr-origin-badge">
                      {doc.textOrigin === 'pdf-text'
                        ? 'PDF nativo'
                        : doc.textOrigin === 'ai-vision'
                          ? 'Visão IA'
                          : 'OCR offline'}{' '}
                      · {doc.charCount.toLocaleString('pt-BR')} chars
                    </span>
                  </div>
                  <p className="ocr-snippet">{doc.snippet}</p>
                  <div className="ocr-controls-row">
                    <button
                      type="button"
                      className="btn secondary sm"
                      onClick={() => void openIndexedForEdit(doc)}
                    >
                      Abrir texto completo
                    </button>
                    <button
                      type="button"
                      className="btn quiet sm danger-text"
                      onClick={async () => {
                        if (!confirm(`Remover "${doc.title}" do índice pesquisável?`)) return
                        await api(`/knowledge/documents/${doc.id}`, { method: 'DELETE' })
                        setIndexedDocs((prev) => prev.filter((x) => x.id !== doc.id))
                      }}
                    >
                      <Trash2 size={13} /> Remover
                    </button>
                  </div>
                </article>
              ))
            )}
          </div>
        </div>
      )}
    </Dialog>
  )
}
