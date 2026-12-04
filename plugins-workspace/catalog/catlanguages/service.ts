export type TatoebaSentence = {
  id: number
  text: string
  lang: string
  translations: string[]
}

export type JmdictEntry = {
  slug: string
  word: string
  reading: string
  meanings: string[]
  jlpt: string[]
}

export function kanjiToKanjiVgCode(char: string): string {
  const trimmed = char.trim()
  if (!trimmed) throw new Error('Informe um caractere Kanji ou Kana.')
  const cp = trimmed.codePointAt(0)
  if (!cp) throw new Error('Caractere inválido.')
  return cp.toString(16).toLowerCase().padStart(5, '0')
}

export function parseTatoebaResponse(jsonText: string): TatoebaSentence[] {
  const data = JSON.parse(jsonText) as {
    results?: Array<{
      id: number
      text: string
      lang: string
      translations?: Array<Array<{ text?: string }>>
    }>
  }
  return (data.results ?? []).slice(0, 12).map((r) => ({
    id: r.id,
    text: r.text,
    lang: r.lang,
    translations: (r.translations ?? [])
      .flat()
      .map((t) => t.text || '')
      .filter(Boolean)
      .slice(0, 3)
  }))
}

export function parseJishoResponse(jsonText: string): JmdictEntry[] {
  const data = JSON.parse(jsonText) as {
    data?: Array<{
      slug: string
      japanese?: Array<{ word?: string; reading?: string }>
      senses?: Array<{ english_definitions?: string[] }>
      jlpt?: string[]
    }>
  }
  return (data.data ?? []).slice(0, 12).map((item) => ({
    slug: item.slug,
    word: item.japanese?.[0]?.word || item.japanese?.[0]?.reading || item.slug,
    reading: item.japanese?.[0]?.reading || '',
    meanings: (item.senses ?? [])
      .flatMap((s) => s.english_definitions ?? [])
      .slice(0, 6),
    jlpt: item.jlpt ?? []
  }))
}
