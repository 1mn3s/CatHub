export type BookItem = {
  id: string
  title: string
  authors: string[]
  source: 'gutendex' | 'openlibrary' | 'openstax'
  languages: string[]
  year?: number
  downloadCount?: number
  readUrl?: string
  epubUrl?: string
  textUrl?: string
  subjects: string[]
}

export const OPENSTAX_CATALOG: readonly BookItem[] = [
  {
    id: 'openstax-calculus-1',
    title: 'Calculus Volume 1',
    authors: ['Gilbert Strang', 'Edwin Herman'],
    source: 'openstax',
    languages: ['en'],
    readUrl: 'https://openstax.org/details/books/calculus-volume-1',
    subjects: ['Matemática', 'Cálculo']
  },
  {
    id: 'openstax-university-physics-1',
    title: 'University Physics Volume 1',
    authors: ['Samuel J. Ling', 'Jeff Sanny', 'William Moebs'],
    source: 'openstax',
    languages: ['en'],
    readUrl: 'https://openstax.org/details/books/university-physics-volume-1',
    subjects: ['Física', 'Mecânica']
  },
  {
    id: 'openstax-chemistry-2e',
    title: 'Chemistry 2e',
    authors: ['Paul Flowers', 'Klaus Theopold', 'Richard Langley'],
    source: 'openstax',
    languages: ['en'],
    readUrl: 'https://openstax.org/details/books/chemistry-2e',
    subjects: ['Química']
  },
  {
    id: 'openstax-biology-2e',
    title: 'Biology 2e',
    authors: ['Mary Ann Clark', 'Matthew Douglas', 'Jung Choi'],
    source: 'openstax',
    languages: ['en'],
    readUrl: 'https://openstax.org/details/books/biology-2e',
    subjects: ['Biologia']
  },
  {
    id: 'openstax-intro-python',
    title: 'Introduction to Python Programming',
    authors: ['Udayan Das', 'Aubrey Lawson', 'Chris Mayfield'],
    source: 'openstax',
    languages: ['en'],
    readUrl: 'https://openstax.org/details/books/introduction-python-programming',
    subjects: ['Computação', 'Programação']
  },
  {
    id: 'openstax-intro-stats',
    title: 'Introductory Statistics 2e',
    authors: ['Barbara Illowsky', 'Susan Dean'],
    source: 'openstax',
    languages: ['en'],
    readUrl: 'https://openstax.org/details/books/introductory-statistics-2e',
    subjects: ['Estatística', 'Matemática']
  }
]

export function parseGutendexResponse(jsonText: string): BookItem[] {
  const data = JSON.parse(jsonText) as {
    results?: Array<{
      id: number
      title: string
      authors?: Array<{ name: string }>
      languages?: string[]
      download_count?: number
      subjects?: string[]
      formats?: Record<string, string>
    }>
  }
  return (data.results ?? []).map((b) => ({
    id: `gutenberg-${b.id}`,
    title: b.title,
    authors: (b.authors ?? []).map((a) => a.name),
    source: 'gutendex',
    languages: b.languages ?? [],
    downloadCount: b.download_count,
    readUrl: b.formats?.['text/html'] || `https://www.gutenberg.org/ebooks/${b.id}`,
    epubUrl: b.formats?.['application/epub+zip'],
    textUrl: b.formats?.['text/plain; charset=utf-8'] || b.formats?.['text/plain'],
    subjects: (b.subjects ?? []).slice(0, 4)
  }))
}

export function parseOpenLibraryResponse(jsonText: string): BookItem[] {
  const data = JSON.parse(jsonText) as {
    docs?: Array<{
      key: string
      title: string
      author_name?: string[]
      language?: string[]
      first_publish_year?: number
      subject?: string[]
    }>
  }
  return (data.docs ?? []).slice(0, 15).map((doc) => ({
    id: doc.key,
    title: doc.title,
    authors: doc.author_name ?? [],
    source: 'openlibrary',
    languages: (doc.language ?? []).slice(0, 3),
    year: doc.first_publish_year,
    readUrl: `https://openlibrary.org${doc.key}`,
    subjects: (doc.subject ?? []).slice(0, 4)
  }))
}
