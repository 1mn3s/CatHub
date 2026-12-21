import type { Node } from '@tiptap/pm/model'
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

function countWords(text: string) {
  const words = /\S+/g
  let count = 0
  while (words.test(text)) count++
  return count
}

// Compute both totals in one walk. Formatting marks may split a single word.
export function computeDocMetrics(doc: NoteDoc | null | undefined): DocMetrics {
  const result: DocMetrics = { chars: 0, words: 0, headings: [] }
  let headingIdx = 0
  let line = ''
  const finishLine = () => {
    if (line) result.words += countWords(line)
    line = ''
  }
  function walk(node: NoteDoc) {
    const text = node.text ?? (node.type === 'inlineMath' && typeof node.attrs?.formula === 'string'
      ? node.attrs.formula : '')
    result.chars += text.length
    line += text
    const start = line.length
    if (node.content) for (const child of node.content) walk(child)
    if (node.type === 'heading') {
      const level = Number(node.attrs?.level || 1)
      if (level >= 1 && level <= 3) {
        const title = line.slice(start).trim()
        if (title) result.headings.push({ level, text: title, index: headingIdx })
        headingIdx++
      }
    }
    if (node.type === 'paragraph' || node.type === 'heading' || node.type === 'listItem' ||
        node.type === 'blockquote' || node.type === 'codeBlock' || node.type === 'detailsSummary') finishLine()
  }
  if (doc) walk(doc)
  finishLine()
  return result
}

type BlockMetrics = { chars: number; words: number; title?: string }
const metricsByBlock = new WeakMap<Node, BlockMetrics>()

export function computeEditorMetrics(doc: Node): DocMetrics {
  const totals: DocMetrics = { chars: 0, words: 0, headings: [] }
  let index = 0
  doc.descendants(block => {
    if (!block.isTextblock) return
    let metrics = metricsByBlock.get(block)
    if (!metrics) {
      let text = ''
      block.descendants(child => {
        if (child.text) text += child.text
        else if (child.type.name === 'inlineMath' && typeof child.attrs.formula === 'string')
          text += child.attrs.formula
      })
      metrics = { chars: text.length, words: countWords(text) }
      if (block.type.name === 'heading') metrics.title = text.trim()
      metricsByBlock.set(block, metrics)
    }
    totals.chars += metrics.chars
    totals.words += metrics.words
    if (metrics.title !== undefined) {
      const level = Number(block.attrs.level || 1)
      if (level >= 1 && level <= 3) {
        if (metrics.title) totals.headings.push({ level, text: metrics.title, index })
        index++
      }
    }
    return false
  })
  return totals
}

export function estimateReadingMinutes(words: number): number {
  return Math.max(1, Math.ceil(Math.max(0, words) / 200))
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`
}
