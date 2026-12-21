import { fetchWithProfile } from '../../api'
import { registerActiveWorker } from '../../diagnostics/clientLogger'
export type CropRect = { x: number; y: number; w: number; h: number } // Normalized 0..1

export type PdfSession = {
  numPages: number
  renderPageToCanvas: (pageNum: number, scale?: number) => Promise<HTMLCanvasElement>
  extractPageText: (pageNum: number) => Promise<string>
  extractAllText: (onProgress?: (done: number, total: number) => void) => Promise<string>
  destroy: () => void
}

let pdfWorkerConfigured = false

async function getPdfJs() {
  const [pdfjs, workerUrlMod] = await Promise.all([
    import('pdfjs-dist'),
    import('pdfjs-dist/build/pdf.worker.min.mjs?url')
  ])
  if (!pdfWorkerConfigured) {
    pdfjs.GlobalWorkerOptions.workerSrc = workerUrlMod.default
    pdfWorkerConfigured = true
  }
  return pdfjs
}

export async function loadPdfDocument(source: File | string): Promise<PdfSession> {
  const pdfjs = await getPdfJs()
  let data: ArrayBuffer
  if (typeof source === 'string') {
    const res = await fetchWithProfile(source, { credentials: 'same-origin' })
    if (!res.ok) throw new Error('Não foi possível carregar o PDF.')
    data = await res.arrayBuffer()
  } else {
    data = await source.arrayBuffer()
  }
  const loadingTask = pdfjs.getDocument({ data: new Uint8Array(data) })
  const pdf = await loadingTask.promise

  const extractPageText = async (pageNum: number) => {
    const page = await pdf.getPage(pageNum)
    try {
      const content = await page.getTextContent()
      const lines: string[] = []
      let currentLine = ''
      for (const item of content.items) {
        if (!('str' in item)) continue
        currentLine += item.str
        if ('hasEOL' in item && item.hasEOL) {
          lines.push(currentLine.trimEnd())
          currentLine = ''
        } else {
          currentLine += ' '
        }
      }
      if (currentLine.trim()) lines.push(currentLine.trimEnd())
      return lines
        .join('\n')
        .replace(/[ \t]{2,}/g, ' ')
        .replace(/\n{3,}/g, '\n\n')
        .trim()
    } finally {
      try { page.cleanup() } catch { /* ignore */ }
    }
  }

  const renderPageToCanvas = async (pageNum: number, scale = 1.75) => {
    const page = await pdf.getPage(pageNum)
    try {
      const viewport = page.getViewport({ scale })
      const canvas = document.createElement('canvas')
      canvas.width = Math.max(1, Math.floor(viewport.width))
      canvas.height = Math.max(1, Math.floor(viewport.height))
      const ctx = canvas.getContext('2d')
      if (!ctx) throw new Error('Canvas 2D indisponível no navegador.')
      await page.render({ canvas, canvasContext: ctx, viewport }).promise
      return canvas
    } finally {
      try { page.cleanup() } catch { /* ignore */ }
    }
  }

  const extractAllText = async (onProgress?: (done: number, total: number) => void) => {
    const maxPages = pdf.numPages
    const pages: string[] = []
    for (let p = 1; p <= maxPages; p++) {
      const text = await extractPageText(p)
      if (text) pages.push(`--- Página ${p} ---\n${text}`)
      onProgress?.(p, maxPages)
    }
    return pages.join('\n\n')
  }

  let destroyed = false
  let unregisterPdf: (() => void) | null = null
  const destroy = () => {
    if (destroyed) return
    destroyed = true
    unregisterPdf?.()
    unregisterPdf = null
    void loadingTask.destroy().catch(() => {})
  }
  unregisterPdf = registerActiveWorker('pdfjs', destroy)

  return {
    numPages: pdf.numPages,
    renderPageToCanvas,
    extractPageText,
    extractAllText,
    destroy
  }
}

export async function loadImageToCanvas(source: File | string): Promise<HTMLCanvasElement> {
  const url = typeof source === 'string' ? source : URL.createObjectURL(source)
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image()
      el.crossOrigin = 'anonymous'
      el.onload = () => resolve(el)
      el.onerror = () => reject(new Error('Não foi possível abrir a imagem.'))
      el.src = url
    })
    const maxDim = 2200
    const ratio = Math.min(1, maxDim / Math.max(img.naturalWidth || 1, img.naturalHeight || 1))
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(img.naturalWidth * ratio))
    canvas.height = Math.max(1, Math.round(img.naturalHeight * ratio))
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error('Canvas 2D indisponível.')
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height)
    return canvas
  } finally {
    if (typeof source !== 'string') URL.revokeObjectURL(url)
  }
}

export function preprocessCanvas(
  source: HTMLCanvasElement,
  crop: CropRect | null,
  enhanceContrast: boolean,
  encodeJpeg = true
): { canvas: HTMLCanvasElement; jpegBase64: string; dataUrl: string } {
  const sx = crop ? Math.max(0, Math.round(crop.x * source.width)) : 0
  const sy = crop ? Math.max(0, Math.round(crop.y * source.height)) : 0
  const sw = crop ? Math.max(16, Math.round(crop.w * source.width)) : source.width
  const sh = crop ? Math.max(16, Math.round(crop.h * source.height)) : source.height

  const maxOut = 1800
  const ratio = Math.min(1, maxOut / Math.max(sw, sh))
  const out = document.createElement('canvas')
  out.width = Math.max(1, Math.round(sw * ratio))
  out.height = Math.max(1, Math.round(sh * ratio))
  const ctx = out.getContext('2d')!
  ctx.fillStyle = '#ffffff'
  ctx.fillRect(0, 0, out.width, out.height)
  ctx.drawImage(source, sx, sy, sw, sh, 0, 0, out.width, out.height)

  if (enhanceContrast) {
    const imgData = ctx.getImageData(0, 0, out.width, out.height)
    const d = imgData.data
    const factor = 1.65
    for (let i = 0; i < d.length; i += 4) {
      const gray = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]
      const boosted = Math.max(0, Math.min(255, (gray - 128) * factor + 132))
      d[i] = boosted
      d[i + 1] = boosted
      d[i + 2] = boosted
    }
    ctx.putImageData(imgData, 0, 0)
  }

  if (!encodeJpeg) {
    return { canvas: out, jpegBase64: '', dataUrl: '' }
  }
  let quality = 0.86
  let dataUrl = out.toDataURL('image/jpeg', quality)
  while (dataUrl.length > 1_400_000 && quality > 0.4) {
    quality -= 0.12
    dataUrl = out.toDataURL('image/jpeg', quality)
  }
  const jpegBase64 = dataUrl.replace(/^data:image\/jpeg;base64,/, '')
  return { canvas: out, jpegBase64, dataUrl }
}

export async function fileToCompressedJpegBase64(file: File): Promise<{
  base64: string
  dataUrl: string
}> {
  const canvas = await loadImageToCanvas(file)
  const res = preprocessCanvas(canvas, null, false)
  return { base64: res.jpegBase64, dataUrl: res.dataUrl }
}

export async function runLocalOcr(
  canvas: HTMLCanvasElement,
  lang: 'por' | 'eng' | 'por+eng',
  onProgress?: (percent: number, statusText: string) => void,
  signal?: AbortSignal
): Promise<string> {
  signal?.throwIfAborted()
  const { createWorker } = await import('tesseract.js')
  const worker = await createWorker(lang, 1, {
    logger: (msg) => {
      if (typeof msg.progress === 'number') {
        const pct = Math.round(msg.progress * 100)
        const label =
          msg.status === 'recognizing text'
            ? `Reconhecendo texto (${pct}%)…`
            : msg.status === 'loading language traineddata'
              ? `Carregando idioma ${lang} (${pct}%)…`
              : `Preparando OCR (${pct}%)…`
        onProgress?.(pct, label)
      }
    }
  })
  let terminatePromise: Promise<void> | null = null
  const terminateOnce = () => {
    if (!terminatePromise) {
      terminatePromise = worker.terminate().then(() => undefined).catch(() => undefined)
    }
    return terminatePromise
  }
  const unregisterOcr = registerActiveWorker('tesseract-ocr', () => {
    void terminateOnce()
  })
  const abort = () => {
    void terminateOnce()
  }
  signal?.addEventListener('abort', abort, { once: true })
  try {
    signal?.throwIfAborted()
    const result = await worker.recognize(canvas)
    signal?.throwIfAborted()
    return (result.data.text || '').trim()
  } finally {
    signal?.removeEventListener('abort', abort)
    unregisterOcr()
    await terminateOnce()
  }
}

export async function analyzeImageWithVisionAI(
  jpegBase64: string,
  instruction: string,
  onChunk: (fullText: string) => void,
  signal?: AbortSignal
): Promise<string> {
  const requestId = crypto.randomUUID()
  const res = await fetchWithProfile('/api/ai/chat', {
    method: 'POST',
    credentials: 'same-origin',
    signal,
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      requestId,
      action: 'chat',
      messages: [{ role: 'user', content: instruction }],
      images: [jpegBase64],
      promptModeOverride: 'unrestricted'
    })
  })
  if (!res.ok || !res.body) {
    const errBody = await res.json().catch(() => ({}))
    throw new Error(
      (errBody as { error?: string }).error ||
        'IA local indisponível. Verifique se um modelo de visão (ex.: qwen2.5vl:3b ou gemma3:4b) está ativo.'
    )
  }
  const reader = res.body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''
  let full = ''
  try {
    while (true) {
      const { done, value } = await reader.read()
      if (value) buffer += decoder.decode(value, { stream: true })
      if (done) buffer += decoder.decode()
      const lines = buffer.split('\n')
      buffer = lines.pop() || ''
      for (const line of lines) {
        if (!line.trim()) continue
        const ev = JSON.parse(line) as { type?: string; text?: string; error?: string }
        if (ev.type === 'token' && typeof ev.text === 'string') {
          full += ev.text
          onChunk(full)
        } else if (ev.type === 'error') {
          throw new Error(ev.error || 'Erro na análise de visão IA.')
        }
      }
      if (done) break
    }
  } finally {
    reader.releaseLock()
  }
  return full.trim()
}
