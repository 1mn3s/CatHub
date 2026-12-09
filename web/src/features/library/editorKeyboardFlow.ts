import { Extension, InputRule } from '@tiptap/core'
import { Plugin, PluginKey, TextSelection } from '@tiptap/pm/state'
import type { Editor } from '@tiptap/core'
import type { EditorView } from '@tiptap/pm/view'

export type CodeIndentResult = {
  text: string
  selStart: number
  selEnd: number
  changed: boolean
}

export function normalizeSearchText(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim()
}

export function looksLikeMarkdown(raw: string): boolean {
  const text = raw.replace(/\r\n?/g, '\n')
  const trimmed = text.trim()
  if (!trimmed) return false
  // Never hijack a single pasted URL
  if (/^https?:\/\/\S+$/i.test(trimmed)) return false

  // Block-level Markdown signals
  if (/(?:^|\n)```[a-zA-Z0-9_+-]*\s*\n[\s\S]*?\n```(?:\s*$|\n)/.test(text)) return true
  if (/(?:^|\n)#{1,6}\s+\S/.test(text)) return true
  if (/(?:^|\n)\|.*\|\s*\n\|[\s:|-]+\|/.test(text)) return true
  if (/(?:^|\n)\s*[-*]\s+\[[ xX]\]\s+\S/.test(text)) return true
  if (
    /(?:^|\n)>\s*\[!(?:note|nota|info|tip|dica|warning|aviso|caution|important|importante|definition|definicao|definição)\]/i.test(
      text
    )
  )
    return true
  if (/(?:^|\n)>\s+\S/.test(text)) return true
  if (/(?:^|\n)\s*(?:[-*+]|\d+\.)\s+\S[^\n]*\n\s*(?:[-*+]|\d+\.)\s+\S/.test(text)) return true

  // Unambiguous inline Markdown signals
  if (/\*\*[^\s*](?:[^*\n]*[^\s*])?\*\*/.test(text)) return true
  if (/\[[^\]]+\]\(https?:\/\/[^)\s]+\)/i.test(text)) return true
  if (/==[^\s=](?:[^=\n]*[^\s=])?==/.test(text)) return true
  if (/~~[^\s~](?:[^~\n]*[^\s~])?~~/.test(text)) return true
  if (/`[^`\n]{1,120}`/.test(text)) return true

  return false
}

export function indentCodeLines(
  text: string,
  selStart: number,
  selEnd: number,
  indent = '  '
): CodeIndentResult {
  const from = Math.max(0, Math.min(selStart, text.length))
  const to = Math.max(from, Math.min(selEnd, text.length))
  if (from === to) {
    return {
      text: text.slice(0, from) + indent + text.slice(to),
      selStart: from + indent.length,
      selEnd: to + indent.length,
      changed: true
    }
  }
  const lineStart = text.lastIndexOf('\n', from - 1) + 1
  const effectiveEnd = to > from && text[to - 1] === '\n' ? to - 1 : to
  const segment = text.slice(lineStart, effectiveEnd)
  const lines = segment.split('\n')
  const indented = lines.map((line) => indent + line).join('\n')
  const nextText = text.slice(0, lineStart) + indented + text.slice(effectiveEnd)
  const addedTotal = lines.length * indent.length
  return {
    text: nextText,
    selStart: from + indent.length,
    selEnd: to + addedTotal,
    changed: true
  }
}

export function unindentCodeLines(
  text: string,
  selStart: number,
  selEnd: number,
  indentSize = 2
): CodeIndentResult {
  const from = Math.max(0, Math.min(selStart, text.length))
  const to = Math.max(from, Math.min(selEnd, text.length))
  const lineStart = text.lastIndexOf('\n', from - 1) + 1
  const effectiveEnd = to > from && text[to - 1] === '\n' ? to - 1 : to
  const lineEndIdx = text.indexOf('\n', effectiveEnd)
  const sliceEnd = lineEndIdx === -1 ? text.length : lineEndIdx
  const segment = text.slice(lineStart, sliceEnd)
  const lines = segment.split('\n')

  let removedFirst = 0
  let removedBeforeEnd = 0
  let cursor = lineStart
  let changed = false

  const nextLines = lines.map((line, index) => {
    let remove = 0
    if (line.startsWith('\t')) {
      remove = 1
    } else {
      while (remove < indentSize && line[remove] === ' ') remove++
    }
    if (remove > 0) {
      changed = true
      if (index === 0) removedFirst = Math.min(remove, Math.max(0, from - lineStart))
      if (cursor < to) {
        removedBeforeEnd += Math.min(remove, Math.max(0, to - cursor))
      }
    }
    cursor += line.length + 1
    return line.slice(remove)
  })

  if (!changed) {
    return { text, selStart: from, selEnd: to, changed: false }
  }

  const nextText = text.slice(0, lineStart) + nextLines.join('\n') + text.slice(sliceEnd)
  const nextStart = Math.max(lineStart, from - removedFirst)
  const nextEnd = Math.max(nextStart, to - removedBeforeEnd)
  return {
    text: nextText,
    selStart: nextStart,
    selEnd: nextEnd,
    changed: true
  }
}

export function findLeadingUnindentLength(text: string): number {
  if (!text) return 0
  if (text.startsWith('\t')) return 1
  let spaces = 0
  while (spaces < 4 && text[spaces] === ' ') spaces++
  return spaces
}

const ESCAPABLE_CONTAINERS = new Set([
  'codeBlock',
  'table',
  'callout',
  'blockquote',
  'details',
  'columns'
])

const MOVABLE_PARENTS = new Set([
  'doc',
  'callout',
  'blockquote',
  'column',
  'detailsContent',
  'tableCell',
  'tableHeader'
])

const WRAP_PAIRS: Record<string, string> = {
  '"': '"',
  "'": "'",
  '(': ')',
  '[': ']',
  '{': '}'
}

const autoWrapPluginKey = new PluginKey('editorAutoWrapSelection')

function findNearestAncestor(
  editor: Editor,
  names: Set<string>
): { depth: number; name: string } | null {
  const { $from } = editor.state.selection
  for (let d = $from.depth; d >= 1; d--) {
    const name = $from.node(d).type.name
    if (names.has(name)) return { depth: d, name }
  }
  return null
}

function findMovableBlockDepth(editor: Editor): number {
  const { $from } = editor.state.selection
  for (let d = $from.depth; d >= 1; d--) {
    const name = $from.node(d).type.name
    if (name === 'listItem' || name === 'taskItem') return d
    const parentName = $from.node(d - 1).type.name
    if (MOVABLE_PARENTS.has(parentName)) return d
  }
  return -1
}

function moveCurrentBlock(editor: Editor, direction: -1 | 1): boolean {
  const { state, view } = editor
  const { selection } = state
  const { $from } = selection
  const moveDepth = findMovableBlockDepth(editor)
  if (moveDepth < 1) return false

  const parentDepth = moveDepth - 1
  const parent = $from.node(parentDepth)
  const index = $from.index(parentDepth)
  const targetIndex = index + direction
  if (targetIndex < 0 || targetIndex >= parent.childCount) return true

  const currNode = parent.child(index)
  const currStart = $from.before(moveDepth)
  const currEnd = currStart + currNode.nodeSize
  const relFrom = Math.max(1, Math.min(selection.from - currStart, currNode.nodeSize - 1))
  const relTo = Math.max(relFrom, Math.min(selection.to - currStart, currNode.nodeSize - 1))

  const tr = state.tr
  let nextBlockStart = currStart
  if (direction === -1) {
    const prevNode = parent.child(index - 1)
    const prevStart = currStart - prevNode.nodeSize
    tr.replaceWith(prevStart, currEnd, [currNode, prevNode])
    nextBlockStart = prevStart
  } else {
    const nextNode = parent.child(index + 1)
    const nextEnd = currEnd + nextNode.nodeSize
    tr.replaceWith(currStart, nextEnd, [nextNode, currNode])
    nextBlockStart = currStart + nextNode.nodeSize
  }

  const maxPos = tr.doc.content.size
  const selFrom = Math.min(maxPos, nextBlockStart + relFrom)
  const selTo = Math.min(maxPos, nextBlockStart + relTo)
  tr.setSelection(TextSelection.create(tr.doc, selFrom, selTo))
  view.dispatch(tr.scrollIntoView())
  return true
}

function duplicateCurrentBlock(editor: Editor): boolean {
  const { state, view } = editor
  const { $from } = state.selection
  const moveDepth = findMovableBlockDepth(editor)
  if (moveDepth < 1) return false

  const currNode = $from.node(moveDepth)
  const afterPos = $from.after(moveDepth)
  const copy = currNode.copy(currNode.content)
  const tr = state.tr.insert(afterPos, copy)
  tr.setSelection(TextSelection.near(tr.doc.resolve(Math.min(afterPos + 1, tr.doc.content.size))))
  view.dispatch(tr.scrollIntoView())
  return true
}

function handleCodeBlockIndent(editor: Editor, outdent: boolean): boolean {
  const { state, view } = editor
  const { selection } = state
  const { $from, $to } = selection
  let codeDepth = -1
  for (let d = $from.depth; d >= 1; d--) {
    if ($from.node(d).type.name === 'codeBlock') {
      codeDepth = d
      break
    }
  }
  if (codeDepth < 0) return false
  if ($to.depth < codeDepth || $to.node(codeDepth) !== $from.node(codeDepth)) return true

  const codeNode = $from.node(codeDepth)
  const startPos = $from.start(codeDepth)
  const endPos = $from.end(codeDepth)
  const raw = codeNode.textContent
  const relStart = selection.from - startPos
  const relEnd = selection.to - startPos

  const result = outdent
    ? unindentCodeLines(raw, relStart, relEnd, 2)
    : indentCodeLines(raw, relStart, relEnd, '  ')

  if (!result.changed) return true

  const tr = state.tr
  if (result.text.length > 0) {
    tr.replaceWith(startPos, endPos, state.schema.text(result.text))
  } else {
    tr.delete(startPos, endPos)
  }
  tr.setSelection(TextSelection.create(tr.doc, startPos + result.selStart, startPos + result.selEnd))
  view.dispatch(tr.scrollIntoView())
  return true
}

function handleTextblockTab(editor: Editor, outdent: boolean): boolean {
  const { state, view } = editor
  const { selection } = state
  const { $from, $to } = selection

  if (!$from.parent.isTextblock) {
    return true
  }

  const multiBlock = $from.parent !== $to.parent
  const wholeSingleBlock =
    !selection.empty &&
    !multiBlock &&
    $from.parentOffset === 0 &&
    $to.parentOffset === $to.parent.content.size

  if (!outdent) {
    if (multiBlock || wholeSingleBlock) {
      const starts: number[] = []
      state.doc.nodesBetween(selection.from, selection.to, (node, pos) => {
        if (node.isTextblock) {
          starts.push(pos + 1)
          return false
        }
        return true
      })
      if (!starts.length) return true
      const tr = state.tr
      for (let i = starts.length - 1; i >= 0; i--) {
        tr.insertText('\t', starts[i], starts[i])
      }
      view.dispatch(tr.scrollIntoView())
      return true
    }
    const tr = state.tr.insertText('\t', selection.from, selection.to)
    view.dispatch(tr.scrollIntoView())
    return true
  }

  const removals: Array<{ from: number; to: number }> = []
  state.doc.nodesBetween(selection.from, selection.to, (node, pos) => {
    if (node.isTextblock) {
      const len = findLeadingUnindentLength(node.textContent)
      if (len > 0) {
        removals.push({ from: pos + 1, to: pos + 1 + len })
      }
      return false
    }
    return true
  })

  if (removals.length > 0) {
    const tr = state.tr
    for (let i = removals.length - 1; i >= 0; i--) {
      tr.delete(removals[i].from, removals[i].to)
    }
    view.dispatch(tr.scrollIntoView())
    return true
  }

  if (selection.empty && $from.parentOffset > 0) {
    const before = $from.parent.textBetween($from.parentOffset - 1, $from.parentOffset)
    if (before === '\t') {
      const tr = state.tr.delete(selection.from - 1, selection.from)
      view.dispatch(tr.scrollIntoView())
    }
  }
  return true
}

const LIST_OR_CELL = new Set(['taskItem', 'listItem', 'tableCell', 'tableHeader'])

export function handleEditorTab(editor: Editor, outdent: boolean): boolean {
  if (!editor || editor.isDestroyed) return false
  const nearest = findNearestAncestor(editor, LIST_OR_CELL)
  if (nearest && (nearest.name === 'taskItem' || nearest.name === 'listItem')) {
    const ok = outdent
      ? editor.commands.liftListItem(nearest.name)
      : editor.commands.sinkListItem(nearest.name)
    if (ok) return true
    // On the first item of a list, sinkListItem cannot nest; indent text inline instead of doing nothing.
    return handleTextblockTab(editor, outdent)
  }
  if (editor.isActive('table')) {
    if (outdent) editor.commands.goToPreviousCell()
    else editor.commands.goToNextCell()
    return true
  }
  if (editor.isActive('codeBlock')) {
    return handleCodeBlockIndent(editor, outdent)
  }
  const { state, view } = editor
  const { selection } = state
  const { $from } = selection
  if (
    ($from.parent.type.name === 'paragraph' || $from.parent.type.name === 'heading') &&
    ($from.parentOffset === 0 || !selection.empty || (outdent && Number($from.parent.attrs.indent || 0) > 0))
  ) {
    const delta = outdent ? -1 : 1
    let changed = false
    const tr = state.tr
    state.doc.nodesBetween(selection.from, selection.to, (node, pos) => {
      if (node.type.name === 'paragraph' || node.type.name === 'heading') {
        const cur = typeof node.attrs.indent === 'number' ? node.attrs.indent : 0
        const next = Math.max(0, Math.min(6, cur + delta))
        if (next !== cur) {
          tr.setNodeMarkup(pos, undefined, { ...node.attrs, indent: next })
          changed = true
        }
        return false
      }
      return true
    })
    if (changed) {
      view.dispatch(tr.scrollIntoView())
      return true
    }
    if (!outdent) return true
  }
  return handleTextblockTab(editor, outdent)
}

function exitEnclosingBlock(editor: Editor): boolean {
  const { state, view } = editor
  const { $from } = state.selection
  const target = findNearestAncestor(editor, ESCAPABLE_CONTAINERS)
  if (!target) return false

  const paragraph = state.schema.nodes.paragraph
  if (!paragraph) return false

  let insertDepth = target.depth
  while (insertDepth > 1) {
    const parent = $from.node(insertDepth - 1)
    if (parent.type.contentMatch.matchType(paragraph)) break
    insertDepth--
  }

  const afterPos = $from.after(insertDepth)
  const tr = state.tr.insert(afterPos, paragraph.create())
  tr.setSelection(TextSelection.near(tr.doc.resolve(afterPos + 1)))
  view.dispatch(tr.scrollIntoView())
  return true
}

function isAtDocumentTop(view: EditorView): boolean {
  const { selection } = view.state
  if (!selection.empty) return false
  const { $from } = selection
  for (let d = $from.depth; d >= 1; d--) {
    if ($from.index(d - 1) !== 0) return false
  }
  return view.endOfTextblock('up')
}

export interface EditorKeyboardFlowOptions {
  onFocusTitle?: () => void
}

export const EditorKeyboardFlow = Extension.create<EditorKeyboardFlowOptions>({
  name: 'editorKeyboardFlow',
  priority: 120,

  addOptions() {
    return {
      onFocusTitle: undefined
    }
  },

  addProseMirrorPlugins() {
    const editor = this.editor
    return [
      new Plugin({
        key: autoWrapPluginKey,
        props: {
          handleTextInput(view, from, to, text) {
            if (from >= to || text.length !== 1) return false
            const { state } = view
            let wrapFrom = from
            let wrapTo = to
            let $from = state.doc.resolve(wrapFrom)
            let $to = state.doc.resolve(wrapTo)
            if (
              !$from.parent.isTextblock &&
              wrapFrom === 0 &&
              wrapTo === state.doc.content.size &&
              state.doc.childCount === 1 &&
              state.doc.firstChild?.isTextblock
            ) {
              wrapFrom = 1
              wrapTo = Math.max(1, state.doc.content.size - 1)
              if (wrapFrom >= wrapTo) return false
              $from = state.doc.resolve(wrapFrom)
              $to = state.doc.resolve(wrapTo)
            }
            if (!$from.parent.isTextblock || $from.parent !== $to.parent) return false

            if (text === '`') {
              if ($from.parent.type.name === 'codeBlock') {
                const tr = state.tr.insertText('`', wrapTo, wrapTo).insertText('`', wrapFrom, wrapFrom)
                tr.setSelection(TextSelection.create(tr.doc, wrapFrom + 1, wrapTo + 1))
                view.dispatch(tr)
                return true
              }
              return editor.chain().setTextSelection({ from: wrapFrom, to: wrapTo }).toggleCode().run()
            }

            const closing = WRAP_PAIRS[text]
            if (!closing) return false
            const tr = state.tr.insertText(closing, wrapTo, wrapTo).insertText(text, wrapFrom, wrapFrom)
            tr.setSelection(TextSelection.create(tr.doc, wrapFrom + 1, wrapTo + 1))
            view.dispatch(tr)
            return true
          }
        }
      })
    ]
  },

  addInputRules() {
    return [
      new InputRule({
        find: /^\[\]\s$/,
        handler: ({ state, range }) => {
          const { $from } = state.selection
          if ($from.parent.type.name !== 'paragraph') return null
          const taskList = state.schema.nodes.taskList
          const taskItem = state.schema.nodes.taskItem
          const paragraph = state.schema.nodes.paragraph
          if (!taskList || !taskItem || !paragraph) return null
          if ($from.depth > 1 && $from.node($from.depth - 1).type.name === 'taskItem') return null
          const before = $from.before($from.depth)
          const after = $from.after($from.depth)
          const node = taskList.create(null, [
            taskItem.create({ checked: false }, [paragraph.create()])
          ])
          state.tr.replaceWith(before, Math.max(after, range.to), node)
          state.tr.setSelection(TextSelection.near(state.tr.doc.resolve(before + 3)))
        }
      }),
      new InputRule({
        find: /^\$\$\s$/,
        handler: ({ state, range }) => {
          const { $from } = state.selection
          if ($from.parent.type.name !== 'paragraph') return null
          const codeBlock = state.schema.nodes.codeBlock
          if (!codeBlock) return null
          const before = $from.before($from.depth)
          const after = $from.after($from.depth)
          const node = codeBlock.create({ language: 'latex' })
          state.tr.replaceWith(before, Math.max(after, range.to), node)
          state.tr.setSelection(TextSelection.near(state.tr.doc.resolve(before + 1)))
        }
      })
    ]
  },

  addKeyboardShortcuts() {
    return {
      Tab: () => handleEditorTab(this.editor, false),

      'Shift-Tab': () => handleEditorTab(this.editor, true),

      'Alt-ArrowUp': () => moveCurrentBlock(this.editor, -1),
      'Alt-ArrowDown': () => moveCurrentBlock(this.editor, 1),
      'Mod-Shift-d': () => duplicateCurrentBlock(this.editor),

      'Mod-Enter': () => exitEnclosingBlock(this.editor),

      Enter: () => {
        const { state, view } = this.editor
        const { selection } = state
        if (!selection.empty) return false
        const { $from } = selection
        if (
          $from.depth >= 2 &&
          $from.parent.type.name === 'paragraph' &&
          $from.parent.content.size === 0
        ) {
          const parentDepth = $from.depth - 1
          const parentNode = $from.node(parentDepth)
          if (parentNode.type.name === 'callout' || parentNode.type.name === 'blockquote') {
            const childIndex = $from.index(parentDepth)
            if (childIndex === parentNode.childCount - 1 && parentNode.childCount > 1) {
              const paragraph = state.schema.nodes.paragraph
              if (!paragraph) return false
              const emptyParaFrom = $from.before($from.depth)
              const emptyParaTo = $from.after($from.depth)
              const tr = state.tr.delete(emptyParaFrom, emptyParaTo)
              const afterParent = tr.mapping.map($from.after(parentDepth))
              tr.insert(afterParent, paragraph.create())
              tr.setSelection(TextSelection.near(tr.doc.resolve(afterParent + 1)))
              view.dispatch(tr.scrollIntoView())
              return true
            }
          }
        }
        return false
      },

      Backspace: () => {
        const { state, view } = this.editor
        const { selection } = state
        if (!selection.empty) return false
        const { $from } = selection
        if (
          $from.depth >= 2 &&
          $from.parentOffset === 0 &&
          $from.parent.type.name === 'paragraph' &&
          $from.parent.content.size === 0
        ) {
          const parentDepth = $from.depth - 1
          const parentNode = $from.node(parentDepth)
          if (parentNode.type.name === 'callout' && parentNode.childCount === 1) {
            const paragraph = state.schema.nodes.paragraph
            if (!paragraph) return false
            const before = $from.before(parentDepth)
            const after = $from.after(parentDepth)
            const tr = state.tr.replaceWith(before, after, paragraph.create())
            tr.setSelection(TextSelection.near(tr.doc.resolve(before + 1)))
            view.dispatch(tr.scrollIntoView())
            return true
          }
        }
        return false
      },

      ArrowUp: () => {
        if (!this.options.onFocusTitle) return false
        if (isAtDocumentTop(this.editor.view)) {
          this.options.onFocusTitle()
          return true
        }
        return false
      }
    }
  }
})
