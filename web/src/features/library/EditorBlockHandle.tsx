import { useEffect, useRef, useState } from 'react'
import type { RefObject } from 'react'
import type { Editor } from '@tiptap/core'
import { TextSelection } from '@tiptap/pm/state'
import { ArrowDown, ArrowUp, Copy, GripVertical, Plus, Trash2 } from 'lucide-react'

function getTopLevelPos(editor: Editor, index: number): number {
  let pos = 0
  const { doc } = editor.state
  const limit = Math.min(index, doc.childCount)
  for (let i = 0; i < limit; i++) {
    pos += doc.child(i).nodeSize
  }
  return pos
}

export function reorderTopLevelBlock(editor: Editor, fromIndex: number, toSlot: number): boolean {
  const { state, view } = editor
  const { doc } = state
  if (fromIndex < 0 || fromIndex >= doc.childCount) return false
  if (toSlot < 0 || toSlot > doc.childCount) return false
  if (toSlot === fromIndex || toSlot === fromIndex + 1) return false

  const node = doc.child(fromIndex)
  const fromStart = getTopLevelPos(editor, fromIndex)
  const fromEnd = fromStart + node.nodeSize
  const rawInsertPos = toSlot === doc.childCount ? doc.content.size : getTopLevelPos(editor, toSlot)

  const tr = state.tr.delete(fromStart, fromEnd)
  const mappedPos = tr.mapping.map(rawInsertPos)
  tr.insert(mappedPos, node)
  tr.setSelection(TextSelection.near(tr.doc.resolve(Math.min(mappedPos + 1, tr.doc.content.size))))
  view.dispatch(tr.scrollIntoView())
  view.focus()
  return true
}

export function EditorBlockHandle({
  editor,
  wrapRef
}: {
  editor: Editor
  wrapRef: RefObject<HTMLDivElement | null>
}) {
  const [hovered, setHovered] = useState<{ index: number; top: number } | null>(null)
  const [menuOpen, setMenuOpen] = useState(false)
  const [dropLine, setDropLine] = useState<{ slot: number; top: number } | null>(null)
  const dragIndexRef = useRef<number | null>(null)
  const dropSlotRef = useRef<number | null>(null)
  const menuOpenRef = useRef(false)
  menuOpenRef.current = menuOpen
  const rafRef = useRef<number | null>(null)

  useEffect(() => {
    const wrap = wrapRef.current
    if (!wrap || editor.isDestroyed) return

    const resolveBlockAtY = (clientY: number) => {
      const dom = editor.view.dom
      const children = Array.from(dom.children)
      if (!children.length) return null
      const wrapRect = wrap.getBoundingClientRect()
      for (let i = 0; i < children.length; i++) {
        const rect = children[i].getBoundingClientRect()
        if (clientY >= rect.top - 6 && clientY <= rect.bottom + 6) {
          return { index: i, top: Math.max(44, rect.top - wrapRect.top + 2), rect }
        }
      }
      return null
    }

    const onMouseMove = (event: MouseEvent) => {
      if (menuOpenRef.current || dragIndexRef.current !== null) return
      if (rafRef.current !== null) return
      const y = event.clientY
      rafRef.current = requestAnimationFrame(() => {
        rafRef.current = null
        if (editor.isDestroyed) return
        const found = resolveBlockAtY(y)
        if (!found) {
          setHovered(null)
          return
        }
        setHovered((prev) =>
          prev && prev.index === found.index && Math.abs(prev.top - found.top) < 2
            ? prev
            : { index: found.index, top: found.top }
        )
      })
    }

    const onMouseLeave = () => {
      if (!menuOpenRef.current && dragIndexRef.current === null) {
        setHovered(null)
      }
    }

    const onDragOver = (event: DragEvent) => {
      if (dragIndexRef.current === null) return
      event.preventDefault()
      if (event.dataTransfer) event.dataTransfer.dropEffect = 'move'
      const dom = editor.view.dom
      const children = Array.from(dom.children)
      if (!children.length) return
      const wrapRect = wrap.getBoundingClientRect()
      let slot = children.length
      let lineTop = children[children.length - 1].getBoundingClientRect().bottom - wrapRect.top + 2
      for (let i = 0; i < children.length; i++) {
        const rect = children[i].getBoundingClientRect()
        const mid = rect.top + rect.height / 2
        if (event.clientY < mid) {
          slot = i
          lineTop = rect.top - wrapRect.top - 2
          break
        }
      }
      dropSlotRef.current = slot
      setDropLine({ slot, top: Math.max(40, lineTop) })
    }

    const onDrop = (event: DragEvent) => {
      if (dragIndexRef.current === null) return
      event.preventDefault()
      const fromIndex = dragIndexRef.current
      const targetSlot = dropSlotRef.current
      dragIndexRef.current = null
      dropSlotRef.current = null
      setDropLine(null)
      setHovered(null)
      if (targetSlot !== null) {
        reorderTopLevelBlock(editor, fromIndex, targetSlot)
      }
    }

    const onDragEnd = () => {
      dragIndexRef.current = null
      dropSlotRef.current = null
      setDropLine(null)
    }

    const onOutsideClick = (event: MouseEvent) => {
      if (!menuOpenRef.current) return
      const target = event.target as HTMLElement | null
      if (!target?.closest('.editor-block-gutter')) {
        setMenuOpen(false)
      }
    }

    const onDocUpdate = () => {
      if (!menuOpenRef.current && dragIndexRef.current === null) {
        setHovered(null)
      }
    }

    wrap.addEventListener('mousemove', onMouseMove)
    wrap.addEventListener('mouseleave', onMouseLeave)
    wrap.addEventListener('dragover', onDragOver)
    wrap.addEventListener('drop', onDrop)
    wrap.addEventListener('dragend', onDragEnd)
    document.addEventListener('mousedown', onOutsideClick)
    editor.on('update', onDocUpdate)

    return () => {
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current)
      wrap.removeEventListener('mousemove', onMouseMove)
      wrap.removeEventListener('mouseleave', onMouseLeave)
      wrap.removeEventListener('dragover', onDragOver)
      wrap.removeEventListener('drop', onDrop)
      wrap.removeEventListener('dragend', onDragEnd)
      document.removeEventListener('mousedown', onOutsideClick)
      editor.off('update', onDocUpdate)
    }
  }, [editor, wrapRef])

  const insertSlashAtBlock = (index: number) => {
    if (editor.isDestroyed) return
    const { state, view } = editor
    if (index < 0 || index >= state.doc.childCount) return
    const node = state.doc.child(index)
    const start = getTopLevelPos(editor, index)
    const end = start + node.nodeSize
    const paragraph = state.schema.nodes.paragraph
    if (!paragraph) return

    if (node.type.name === 'paragraph' && node.content.size === 0) {
      const tr = state.tr.insertText('/', start + 1, start + 1)
      tr.setSelection(TextSelection.create(tr.doc, start + 2))
      view.dispatch(tr.scrollIntoView())
      view.focus()
    } else {
      const tr = state.tr.insert(end, paragraph.create(null, state.schema.text('/')))
      tr.setSelection(TextSelection.create(tr.doc, end + 2))
      view.dispatch(tr.scrollIntoView())
      view.focus()
    }
    setMenuOpen(false)
  }

  const duplicateBlock = (index: number) => {
    if (editor.isDestroyed) return
    const { state, view } = editor
    if (index < 0 || index >= state.doc.childCount) return
    const node = state.doc.child(index)
    const end = getTopLevelPos(editor, index) + node.nodeSize
    const tr = state.tr.insert(end, node.copy(node.content))
    tr.setSelection(TextSelection.near(tr.doc.resolve(Math.min(end + 1, tr.doc.content.size))))
    view.dispatch(tr.scrollIntoView())
    view.focus()
    setMenuOpen(false)
  }

  const deleteBlock = (index: number) => {
    if (editor.isDestroyed) return
    const { state, view } = editor
    if (index < 0 || index >= state.doc.childCount) return
    const node = state.doc.child(index)
    const start = getTopLevelPos(editor, index)
    const end = start + node.nodeSize
    const tr = state.tr.delete(start, end)
    if (tr.doc.childCount === 0 && state.schema.nodes.paragraph) {
      tr.insert(0, state.schema.nodes.paragraph.create())
    }
    tr.setSelection(TextSelection.near(tr.doc.resolve(Math.min(start, tr.doc.content.size))))
    view.dispatch(tr.scrollIntoView())
    view.focus()
    setMenuOpen(false)
    setHovered(null)
  }

  const childCount = editor.state.doc.childCount
  const activeIndex = hovered?.index ?? -1

  return (
    <>
      {hovered && activeIndex >= 0 && activeIndex < childCount && (
        <div
          className="editor-block-gutter"
          style={{ top: hovered.top }}
          contentEditable={false}
        >
          <button
            type="button"
            className="block-gutter-btn"
            title="Inserir bloco (/)"
            aria-label="Inserir bloco abaixo"
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => insertSlashAtBlock(activeIndex)}
          >
            <Plus size={14} />
          </button>
          <button
            type="button"
            className="block-gutter-btn drag-grip"
            draggable
            title="Arrastar para reordenar · Clique para ações"
            aria-label="Mover ou editar bloco"
            aria-expanded={menuOpen}
            onDragStart={(event) => {
              dragIndexRef.current = activeIndex
              setMenuOpen(false)
              event.dataTransfer.effectAllowed = 'move'
              event.dataTransfer.setData('application/x-cathub-block', String(activeIndex))
            }}
            onClick={(event) => {
              event.stopPropagation()
              setMenuOpen((v) => !v)
            }}
          >
            <GripVertical size={14} />
          </button>
          {menuOpen && (
            <div className="block-action-menu" role="menu" aria-label="Ações do bloco">
              <button
                type="button"
                role="menuitem"
                disabled={activeIndex <= 0}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => {
                  reorderTopLevelBlock(editor, activeIndex, activeIndex - 1)
                  setMenuOpen(false)
                }}
              >
                <ArrowUp size={13} /> Subir bloco
              </button>
              <button
                type="button"
                role="menuitem"
                disabled={activeIndex >= childCount - 1}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => {
                  reorderTopLevelBlock(editor, activeIndex, activeIndex + 2)
                  setMenuOpen(false)
                }}
              >
                <ArrowDown size={13} /> Descer bloco
              </button>
              <button
                type="button"
                role="menuitem"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => duplicateBlock(activeIndex)}
              >
                <Copy size={13} /> Duplicar
              </button>
              <button
                type="button"
                role="menuitem"
                className="danger"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => deleteBlock(activeIndex)}
              >
                <Trash2 size={13} /> Excluir bloco
              </button>
            </div>
          )}
        </div>
      )}
      {dropLine && <div className="editor-block-drop-line" style={{ top: dropLine.top }} aria-hidden="true" />}
    </>
  )
}
