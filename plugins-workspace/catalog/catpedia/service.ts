export type ZimHeaderInfo = {
  magicHex: string
  majorVersion: number
  minorVersion: number
  uuid: string
  articleCount: number
  clusterCount: number
  urlPtrPos: bigint
  titlePtrPos: bigint
  clusterPtrPos: bigint
  mimeListPos: bigint
  mainPage: number
  layoutPage: number
  checksumPos: bigint
  fileSizeBytes: number
}

export const ZIM_MAGIC = 0x044d495a // "ZIM\x04" little-endian (72173914)

export function parseZimHeader(buffer: ArrayBuffer, totalFileSize = buffer.byteLength): ZimHeaderInfo {
  if (buffer.byteLength < 80) {
    throw new Error('Arquivo muito pequeno para ser um pacote ZIM válido (mínimo 80 bytes).')
  }
  const view = new DataView(buffer)
  const magic = view.getUint32(0, true)
  if (magic !== ZIM_MAGIC) {
    throw new Error(`Assinatura ZIM inválida (obtido 0x${magic.toString(16)}, esperado 0x44d495a).`)
  }
  const majorVersion = view.getUint16(4, true)
  const minorVersion = view.getUint16(6, true)
  const uuidBytes = new Uint8Array(buffer, 8, 16)
  const hex = Array.from(uuidBytes, (b) => b.toString(16).padStart(2, '0')).join('')
  const uuid = `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`

  return {
    magicHex: `0x${magic.toString(16)}`,
    majorVersion,
    minorVersion,
    uuid,
    articleCount: view.getUint32(24, true),
    clusterCount: view.getUint32(28, true),
    urlPtrPos: view.getBigUint64(32, true),
    titlePtrPos: view.getBigUint64(40, true),
    clusterPtrPos: view.getBigUint64(48, true),
    mimeListPos: view.getBigUint64(56, true),
    mainPage: view.getUint32(64, true),
    layoutPage: view.getUint32(68, true),
    checksumPos: view.getBigUint64(72, true),
    fileSizeBytes: totalFileSize
  }
}

export type WikiSearchHit = {
  title: string
  snippet: string
  pageId: number
}

export type WikiSummary = {
  title: string
  description: string
  extract: string
  url: string
  thumbnail?: string
}

export function buildWikiSearchUrl(lang: string, query: string): string {
  const safeLang = /^[a-z]{2,3}$/.test(lang) ? lang : 'pt'
  return `https://${safeLang}.wikipedia.org/w/api.php?action=query&list=search&utf8=1&format=json&srlimit=10&srsearch=${encodeURIComponent(query)}`
}

export function buildWikiSummaryUrl(lang: string, title: string): string {
  const safeLang = /^[a-z]{2,3}$/.test(lang) ? lang : 'pt'
  return `https://${safeLang}.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(title.replace(/ /g, '_'))}`
}

export function stripHtmlTags(raw: string): string {
  return raw.replace(/<[^>]*>/g, '').replace(/&quot;/g, '"').replace(/&amp;/g, '&').trim()
}

export function parseWikiSearchResponse(jsonText: string): WikiSearchHit[] {
  const parsed = JSON.parse(jsonText) as {
    query?: { search?: Array<{ title?: string; snippet?: string; pageid?: number }> }
  }
  return (parsed.query?.search ?? []).map((item) => ({
    title: item.title || '',
    snippet: stripHtmlTags(item.snippet || ''),
    pageId: item.pageid || 0
  }))
}

export function parseWikiSummaryResponse(jsonText: string): WikiSummary {
  const parsed = JSON.parse(jsonText) as {
    title?: string
    description?: string
    extract?: string
    content_urls?: { desktop?: { page?: string } }
    thumbnail?: { source?: string }
  }
  return {
    title: parsed.title || 'Artigo',
    description: parsed.description || '',
    extract: parsed.extract || '',
    url: parsed.content_urls?.desktop?.page || '',
    thumbnail: parsed.thumbnail?.source
  }
}
