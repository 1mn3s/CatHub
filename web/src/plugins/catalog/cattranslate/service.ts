export const TRANSLATE_LANGUAGES = [
  { code: 'auto', label: 'Detectar automaticamente' },
  { code: 'pt', label: 'Português' },
  { code: 'en', label: 'English' },
  { code: 'es', label: 'Español' },
  { code: 'fr', label: 'Français' },
  { code: 'de', label: 'Deutsch' },
  { code: 'it', label: 'Italiano' },
  { code: 'ja', label: '日本語 (Japonês)' },
  { code: 'zh', label: '中文 (Chinês)' }
] as const

export function parseLibreTranslateResponse(jsonText: string): string {
  const parsed = JSON.parse(jsonText) as { translatedText?: string; error?: string }
  if (parsed.error) throw new Error(parsed.error)
  if (typeof parsed.translatedText !== 'string') {
    throw new Error('Resposta inválida do servidor LibreTranslate/Argos.')
  }
  return parsed.translatedText
}

export function parseMyMemoryResponse(jsonText: string): string {
  const parsed = JSON.parse(jsonText) as {
    responseData?: { translatedText?: string }
    responseStatus?: number
    responseDetails?: string
  }
  if (parsed.responseStatus && parsed.responseStatus !== 200) {
    throw new Error(parsed.responseDetails || `MyMemory erro ${parsed.responseStatus}`)
  }
  return parsed.responseData?.translatedText || ''
}
