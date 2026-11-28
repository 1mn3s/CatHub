import type { NoteDoc } from '../../types'

export type DocHeading = {
  level: number
  text: string
  index: number
}

export type DocMetrics = {
  chars: number
  words: number
  headings: DocHeading[]
}

function collectText(node: unknown): string {
  if (!node || typeof node !== 'object') return ''
  const record = node as { text?: unknown; type?: unknown; attrs?: { formula?: unknown }; content?: unknown }
  const own =
    typeof record.text === 'string'
      ? record.text
      : record.type === 'inlineMath' && typeof record.attrs?.formula === 'string'
        ? record.attrs.formula
        : ''
  const children = Array.isArray(record.content) ? record.content.map(collectText).join('') : ''
  return own + children
}

export function computeDocMetrics(doc: NoteDoc | null | undefined): DocMetrics {
  if (!doc) return { chars: 0, words: 0, headings: [] }
  const parts: string[] = []
  const headings: DocHeading[] = []
  let headingIdx = 0

  const walk = (node: unknown) => {
    if (!node || typeof node !== 'object') return
    const record = node as {
      type?: unknown
      text?: unknown
      attrs?: { level?: unknown; formula?: unknown }
      content?: unknown
    }
    if (record.type === 'heading') {
      const level = Number(record.attrs?.level || 1)
      if (level >= 1 && level <= 3) {
        const text = collectText(record).trim()
        if (text) headings.push({ level, text, index: headingIdx })
        headingIdx++
      }
    }
    if (record.type === 'inlineMath' && typeof record.attrs?.formula === 'string') {
      parts.push(record.attrs.formula)
    }
    if (typeof record.text === 'string') parts.push(record.text)
    if (Array.isArray(record.content)) {
      for (const child of record.content) walk(child)
      if (
        typeof record.type === 'string' &&
        ['paragraph', 'heading', 'listItem', 'blockquote', 'codeBlock'].includes(record.type)
      ) {
        parts.push(' ')
      }
    }
  }

  walk(doc)
  const raw = collectText(doc)
  const trimmed = parts.join('').trim()
  return {
    chars: raw.length,
    words: trimmed ? trimmed.split(/\s+/).length : 0,
    headings
  }
}

export function estimateReadingMinutes(words: number): number {
  return Math.max(1, Math.ceil(Math.max(0, words) / 200))
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`
}
