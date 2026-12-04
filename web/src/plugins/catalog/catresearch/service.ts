export type ResearchPaper = {
  id: string
  title: string
  authors: string[]
  year: number | null
  venue: string
  doi?: string
  url?: string
  abstract: string
  citations?: number
  source: 'openalex' | 'arxiv' | 'crossref'
}

export function reconstructOpenAlexAbstract(inv?: Record<string, number[]> | null): string {
  if (!inv || typeof inv !== 'object') return ''
  const words: string[] = []
  for (const [word, positions] of Object.entries(inv)) {
    for (const pos of positions) {
      words[pos] = word
    }
  }
  return words.filter(Boolean).join(' ')
}

export function parseOpenAlexResponse(jsonText: string): ResearchPaper[] {
  const data = JSON.parse(jsonText) as {
    results?: Array<{
      id: string
      title?: string
      publication_year?: number
      doi?: string
      cited_by_count?: number
      primary_location?: { source?: { display_name?: string }; landing_page_url?: string }
      authorships?: Array<{ author?: { display_name?: string } }>
      abstract_inverted_index?: Record<string, number[]>
    }>
  }
  return (data.results ?? []).map((w) => ({
    id: w.id,
    title: w.title || 'Sem título',
    authors: (w.authorships ?? []).map((a) => a.author?.display_name || '').filter(Boolean),
    year: w.publication_year ?? null,
    venue: w.primary_location?.source?.display_name || 'OpenAlex',
    doi: w.doi?.replace(/^https?:\/\/doi\.org\//i, ''),
    url: w.primary_location?.landing_page_url || w.doi || w.id,
    abstract: reconstructOpenAlexAbstract(w.abstract_inverted_index),
    citations: w.cited_by_count,
    source: 'openalex'
  }))
}

export function parseArxivAtomXml(xml: string): ResearchPaper[] {
  const entries = xml.match(/<entry>[\s\S]*?<\/entry>/g) ?? []
  return entries.map((entry, idx) => {
    const pick = (tag: string) => {
      const m = entry.match(new RegExp(`<${tag}[^>]*>([\\s\\S]*?)<\\/${tag}>`))
      return m ? m[1].replace(/\s+/g, ' ').trim() : ''
    }
    const authors = Array.from(entry.matchAll(/<name>([\s\S]*?)<\/name>/g)).map((m) => m[1].trim())
    const published = pick('published')
    const year = published ? Number(published.slice(0, 4)) || null : null
    const idUrl = pick('id')
    return {
      id: idUrl || `arxiv-${idx}`,
      title: pick('title') || 'Sem título',
      authors,
      year,
      venue: 'arXiv Preprint',
      url: idUrl,
      abstract: pick('summary'),
      source: 'arxiv'
    }
  })
}

export function parseCrossrefResponse(jsonText: string): ResearchPaper[] {
  const data = JSON.parse(jsonText) as {
    message?: {
      items?: Array<{
        DOI?: string
        title?: string[]
        author?: Array<{ given?: string; family?: string }>
        published?: { 'date-parts'?: number[][] }
        'container-title'?: string[]
        URL?: string
        'is-referenced-by-count'?: number
        abstract?: string
      }>
    }
  }
  return (data.message?.items ?? []).map((item, idx) => ({
    id: item.DOI || `crossref-${idx}`,
    title: item.title?.[0] || 'Sem título',
    authors: (item.author ?? []).map((a) => [a.given, a.family].filter(Boolean).join(' ')).filter(Boolean),
    year: item.published?.['date-parts']?.[0]?.[0] ?? null,
    venue: item['container-title']?.[0] || 'Crossref',
    doi: item.DOI,
    url: item.URL || (item.DOI ? `https://doi.org/${item.DOI}` : undefined),
    abstract: (item.abstract || '').replace(/<[^>]*>/g, '').trim(),
    citations: item['is-referenced-by-count'],
    source: 'crossref'
  }))
}

export function formatCitation(paper: ResearchPaper, style: 'abnt' | 'apa' | 'bibtex'): string {
  const year = paper.year ?? 's.d.'
  if (style === 'bibtex') {
    const firstSurname = (paper.authors[0]?.split(/\s+/).pop() || 'author').replace(/[^a-zA-Z0-9]/g, '').toLowerCase()
    return `@article{${firstSurname}${year},\n  title = {${paper.title}},\n  author = {${paper.authors.join(' and ')}},\n  journal = {${paper.venue}},\n  year = {${year}}${paper.doi ? `,\n  doi = {${paper.doi}}` : ''}\n}`
  }
  if (style === 'apa') {
    const authors = paper.authors.slice(0, 3).join(', ') + (paper.authors.length > 3 ? ', et al.' : '')
    return `${authors || 'Unknown'}. (${year}). ${paper.title}. ${paper.venue}.${paper.doi ? ` https://doi.org/${paper.doi}` : ''}`
  }
  // ABNT
  const abntAuthors = paper.authors
    .slice(0, 3)
    .map((a) => {
      const parts = a.trim().split(/\s+/)
      const last = parts.pop() || a
      return `${last.toUpperCase()}, ${parts.join(' ')}`
    })
    .join('; ')
  return `${abntAuthors || 'AUTOR DESCONHECIDO'}. ${paper.title}. ${paper.venue}, ${year}.${paper.doi ? ` DOI: ${paper.doi}.` : ''}`
}
