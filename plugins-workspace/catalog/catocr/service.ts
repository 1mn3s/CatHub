// Reutiliza integralmente a infraestrutura existente de OCR do CatHub (zero duplicação!)
export {
  loadImageToCanvas,
  loadPdfDocument,
  preprocessCanvas
} from '../../../web/src/features/ocr/ocrEngine'

// Execute the shared OCR engine through the host; an opaque iframe cannot cache its workers.
export async function runLocalOcr(canvas: HTMLCanvasElement, lang: 'por' | 'eng' | 'por+eng', onProgress?: (percent: number, status: string) => void): Promise<string> {
  const blob = await new Promise<Blob>((resolve, reject) => canvas.toBlob(blob => blob ? resolve(blob) : reject(Error('Não foi possível preparar a imagem.')), 'image/png'))
  return window.CatHub.recognizeImage(new File([blob], 'ocr.png', { type: 'image/png' }), lang, onProgress)
}
