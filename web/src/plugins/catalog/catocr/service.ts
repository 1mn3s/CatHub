// Reutiliza integralmente a infraestrutura existente de OCR do CatHub (zero duplicação!)
export {
  loadImageToCanvas,
  loadPdfDocument,
  preprocessCanvas,
  runLocalOcr
} from '../../../features/ocr/ocrEngine'
