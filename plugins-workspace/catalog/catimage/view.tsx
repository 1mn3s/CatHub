import { useEffect, useRef, useState } from 'react'
import { Download, Image as ImgIcon, RotateCw, Upload } from 'lucide-react'
import type { PluginViewProps } from '../../sdk/types'
import { processPixelBuffer } from './service'
import type { ImageFilterMode } from './service'

export default function CatImageView({ config, host }: PluginViewProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const sourceImgRef = useRef<HTMLImageElement | null>(null)
  const [hasImage, setHasImage] = useState(false)
  const [filter, setFilter] = useState<ImageFilterMode>('none')
  const [brightness, setBrightness] = useState(0)
  const [contrast, setContrast] = useState(0)
  const [threshold, setThreshold] = useState(128)
  const [rotation, setRotation] = useState(0)
  const [histogram, setHistogram] = useState<number[]>([])

  const renderCanvas = () => {
    const img = sourceImgRef.current
    const canvas = canvasRef.current
    if (!img || !canvas) return
    const maxDim = 900
    const scale = Math.min(1, maxDim / Math.max(img.naturalWidth || 1, img.naturalHeight || 1))
    const w = Math.max(1, Math.round(img.naturalWidth * scale))
    const h = Math.max(1, Math.round(img.naturalHeight * scale))
    const rotated = rotation % 180 !== 0
    canvas.width = rotated ? h : w
    canvas.height = rotated ? w : h
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    ctx.save()
    ctx.translate(canvas.width / 2, canvas.height / 2)
    ctx.rotate((rotation * Math.PI) / 180)
    ctx.drawImage(img, -w / 2, -h / 2, w, h)
    ctx.restore()

    const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height)
    const { output, histogram: hist } = processPixelBuffer(imgData.data, canvas.width, canvas.height, {
      filter,
      brightness,
      contrast,
      threshold
    })
    imgData.data.set(output)
    ctx.putImageData(imgData, 0, 0)
    setHistogram(hist)
  }

  useEffect(() => {
    if (hasImage) renderCanvas()
  }, [hasImage, filter, brightness, contrast, threshold, rotation])

  const loadFile = (file: File | undefined) => {
    if (!file) return
    const url = URL.createObjectURL(file)
    const img = new Image()
    img.onload = () => {
      sourceImgRef.current = img
      setHasImage(true)
      setRotation(0)
      URL.revokeObjectURL(url)
    }
    img.onerror = () => {
      URL.revokeObjectURL(url)
    }
    img.src = url
  }

  const downloadProcessed = () => {
    const canvas = canvasRef.current
    if (!canvas) return
    const mime = String(config.exportFormat || 'image/png')
    const url = canvas.toDataURL(mime, 0.92)
    const a = document.createElement('a')
    a.href = url
    a.download = `catimage.${mime === 'image/jpeg' ? 'jpg' : 'png'}`
    a.click()
  }

  const uploadToCatHub = async () => {
    const canvas = canvasRef.current
    if (!canvas) return
    const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, 'image/png'))
    if (!blob) return
    const url = await host.uploadAttachment(new File([blob], 'catimage-edit.png', { type: 'image/png' }))
    await host.createNote('Imagem Processada (CatImage)', `# Imagem Processada\n\n![](${url})\n`)
  }

  const maxHist = Math.max(1, ...histogram)

  return (
    <div className="eco-stack">
      <section className="hub-card eco-stack">
        <div className="hub-card-head">
          <h3><ImgIcon size={16} /> Processamento de Imagens Offline (Canvas / OpenCV-ready)</h3>
          <div className="hub-actions">
            <label className="hub-btn primary sm" style={{ cursor: 'pointer' }}>
              <Upload size={14} /> Abrir Imagem
              <input type="file" accept="image/*" hidden onChange={(e) => loadFile(e.target.files?.[0])} />
            </label>
            <button type="button" className="hub-btn sm" disabled={!hasImage} onClick={() => setRotation((r) => (r + 90) % 360)}>
              <RotateCw size={14} /> Girar 90°
            </button>
            <button type="button" className="hub-btn sm" disabled={!hasImage} onClick={downloadProcessed}>
              <Download size={14} /> Exportar
            </button>
            <button type="button" className="hub-btn sm" disabled={!hasImage} onClick={() => void uploadToCatHub()}>
              Enviar para Nota
            </button>
          </div>
        </div>

        <div className="fin-filters">
          <select className="fin-select" value={filter} onChange={(e) => setFilter(e.target.value as ImageFilterMode)}>
            <option value="none">Original</option>
            <option value="grayscale">Escala de Cinza</option>
            <option value="sobel">Detecção de Bordas (Sobel)</option>
            <option value="threshold">Limiarização (Binarizar)</option>
            <option value="blur">Desfoque (Box Blur)</option>
            <option value="sepia">Sépia</option>
            <option value="invert">Inverter Cores</option>
          </select>
          <label className="hub-field">
            <span>Brilho ({brightness})</span>
            <input type="range" min="-100" max="100" value={brightness} onChange={(e) => setBrightness(Number(e.target.value))} />
          </label>
          <label className="hub-field">
            <span>Contraste ({contrast})</span>
            <input type="range" min="-100" max="100" value={contrast} onChange={(e) => setContrast(Number(e.target.value))} />
          </label>
          {filter === 'threshold' && (
            <label className="hub-field">
              <span>Limiar ({threshold})</span>
              <input type="range" min="0" max="255" value={threshold} onChange={(e) => setThreshold(Number(e.target.value))} />
            </label>
          )}
        </div>

        <div className="eco-split">
          <div style={{ textAlign: 'center', background: 'var(--surface2)', padding: 12, borderRadius: 10, border: '1px solid var(--border)' }}>
            {hasImage ? (
              <canvas ref={canvasRef} style={{ maxWidth: '100%', maxHeight: 420, borderRadius: 8 }} />
            ) : (
              <p className="plugin-desc">Selecione uma imagem PNG/JPG/WebP local para aplicar filtros e detecção de bordas 100% offline.</p>
            )}
          </div>
          <div className="eco-stack">
            <h4 style={{ margin: 0 }}>Histograma de Luminância (16 faixas)</h4>
            <div style={{ display: 'flex', alignItems: 'flex-end', gap: 4, height: 140 }}>
              {histogram.map((val, i) => (
                <div
                  key={i}
                  style={{
                    flex: 1,
                    height: `${Math.max(3, (val / maxHist) * 100)}%`,
                    background: 'var(--accent)',
                    borderRadius: '4px 4px 0 0'
                  }}
                />
              ))}
            </div>
          </div>
        </div>
      </section>
    </div>
  )
}
