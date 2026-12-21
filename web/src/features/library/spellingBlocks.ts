import type { Node } from '@tiptap/pm/model'

export type SpellingHit = { word: string; offset: number }
export type SpellingBlock = { node: Node; pos: number }

// Keep ProseMirror UTF-16 offsets, including excluded marks, atoms and hard breaks.
export function spellingText(block: Node): string {
  let text = ''
  block.descendants((node, offset) => {
    if (node.type.spec.code || node.type.name === 'inlineMath') return false
    if (node.isText && node.text && !node.marks.some(mark => mark.type.spec.code || mark.type.name === 'link')) {
      text += ' '.repeat(offset - text.length) + node.text
    }
  })
  return text
}

// Immutable PM nodes survive unrelated edits. Cache relative offsets, never absolute positions.
export function collectSpellingBlocks(doc: Node, checked: WeakMap<Node, SpellingHit[]>,
  cursor: number, visible: { from: number; to: number } | null,
  reuse: (pos: number, hits: SpellingHit[]) => void) {
  const active: SpellingBlock[] = [], onscreen: SpellingBlock[] = [], rest: SpellingBlock[] = []
  doc.descendants((node, pos) => {
    if (node.type.spec.code || node.type.name === 'inlineMath') return false
    if (!node.isTextblock) return
    const hits = checked.get(node)
    if (hits) {
      if (hits.length) reuse(pos, hits)
    } else if (cursor >= pos && cursor < pos + node.nodeSize) active.push({ node, pos })
    else if (visible && pos <= visible.to && pos + node.nodeSize >= visible.from) onscreen.push({ node, pos })
    else rest.push({ node, pos })
    return false
  })
  return active.concat(onscreen, rest)
}
