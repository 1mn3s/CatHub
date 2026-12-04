export type NasaApod = {
  title: string
  date: string
  explanation: string
  url: string
  mediaType: string
  copyright?: string
}

export type NasaMediaItem = {
  nasaId: string
  title: string
  description: string
  dateCreated: string
  previewUrl?: string
}

export function parseNasaApod(jsonText: string): NasaApod {
  const d = JSON.parse(jsonText) as Record<string, string>
  return {
    title: d.title || 'Astronomy Picture of the Day',
    date: d.date || '',
    explanation: d.explanation || '',
    url: d.url || '',
    mediaType: d.media_type || 'image',
    copyright: d.copyright
  }
}

export function parseNasaLibraryResponse(jsonText: string): NasaMediaItem[] {
  const parsed = JSON.parse(jsonText) as {
    collection?: {
      items?: Array<{
        data?: Array<{ nasa_id?: string; title?: string; description?: string; date_created?: string }>
        links?: Array<{ href?: string; rel?: string }>
      }>
    }
  }
  return (parsed.collection?.items ?? []).slice(0, 12).map((item, idx) => {
    const meta = item.data?.[0]
    const img = item.links?.find((l) => l.rel === 'preview')?.href
    return {
      nasaId: meta?.nasa_id || `nasa-${idx}`,
      title: meta?.title || 'Sem título',
      description: meta?.description || '',
      dateCreated: (meta?.date_created || '').slice(0, 10),
      previewUrl: img
    }
  })
}
