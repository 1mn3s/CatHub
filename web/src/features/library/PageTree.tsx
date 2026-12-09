import { memo, useEffect, useMemo, useRef, useState } from 'react'
import { ChevronRight, ChevronDown, Lock, LockOpen, MoreHorizontal, Pin, Plus } from 'lucide-react'
import type { PageMeta } from '../../api'
import { libraryIcon } from './LibraryHome'
import type { LibraryMetadata } from './LibraryHome'
import { PAGE_DRAG_TYPE, readDraggedPages, canMoveTo, hasExternalFiles } from './organization'

export const TreeItem = memo(function TreeItem({
  page,
  pages,
  childrenMap,
  metadata = {},
  depth,
  selected,
  multiSelected,
  selectionMode = false,
  onSelect,
  onToggleCheck,
  onPrefetch,
  onAdd,
  onMove,
  onDropFiles,
  onContextMenu,
  collapsed,
  setCollapsed
}: {
  page: PageMeta
  pages: PageMeta[]
  childrenMap?: Map<string | null, PageMeta[]>
  metadata?: LibraryMetadata
  depth: number
  selected: string | null
  multiSelected?: Set<string>
  selectionMode?: boolean
  onSelect: (id: string, event?: React.MouseEvent) => void
  onToggleCheck?: (id: string, shiftKey?: boolean) => void
  onPrefetch?: (id: string) => void
  onAdd: (parentId: string) => void
  onMove: (ids: string[], parentId: string | null) => void
  onDropFiles?: (transfer: DataTransfer, parentId: string) => void
  onContextMenu?: (page: PageMeta, x: number, y: number) => void
  collapsed: Set<string>
  setCollapsed: (val: Set<string>) => void
}) {
  const [dropTarget, setDropTarget] = useState(false)
  const expandTimer = useRef<number | undefined>(undefined)
  const isMultiSelected = !!multiSelected?.has(page.id)
  const showCheckbox = selectionMode || (multiSelected ? multiSelected.size > 0 : false)
  const children = useMemo(() => {
    if (childrenMap) return childrenMap.get(page.id) || []
    return pages
      .filter((p) => p.parentId === page.id)
      .sort((a, b) => Number(b.pinned) - Number(a.pinned) || a.title.localeCompare(b.title))
  }, [childrenMap, pages, page.id])
  const isSealed = Boolean(page.locked && !page.unlocked)
  const folded = isSealed || collapsed.has(page.id),
    Icon = libraryIcon(page, metadata)

  useEffect(() => () => window.clearTimeout(expandTimer.current), [])

  useEffect(() => {
    if (!dropTarget) return
    const reset = () => {
      setDropTarget(false)
      clearExpandTimer()
    }
    window.addEventListener('dragend', reset, true)
    window.addEventListener('drop', reset, true)
    window.addEventListener('blur', reset)
    return () => {
      window.removeEventListener('dragend', reset, true)
      window.removeEventListener('drop', reset, true)
      window.removeEventListener('blur', reset)
    }
  }, [dropTarget])

  const clearExpandTimer = () => {
    window.clearTimeout(expandTimer.current)
    expandTimer.current = undefined
  }

  return (
    <div className="tree-subtree">
      <div
        className={`tree-item ${selected === page.id ? 'selected' : ''} ${isMultiSelected ? 'is-multi-selected' : ''} ${dropTarget ? 'is-drop-target' : ''}`}
        style={{ paddingLeft: 10 + depth * 16 }}
        draggable
        onContextMenu={(event) => {
          if (!onContextMenu) return
          event.preventDefault()
          event.stopPropagation()
          onContextMenu(page, event.clientX, event.clientY)
        }}
        onDragStart={(event) => {
          event.stopPropagation()
          const ids =
            isMultiSelected && multiSelected && multiSelected.size > 1
              ? [...multiSelected]
              : [page.id]
          event.dataTransfer.effectAllowed = 'move'
          event.dataTransfer.setData(PAGE_DRAG_TYPE, JSON.stringify(ids))
          if (ids.length > 1 && typeof document !== 'undefined') {
            const badge = document.createElement('div')
            badge.className = 'library-drag-badge'
            badge.textContent = `Movendo ${ids.length} itens`
            document.body.appendChild(badge)
            event.dataTransfer.setDragImage(badge, 16, 16)
            window.setTimeout(() => badge.remove(), 0)
          }
        }}
        onDragOver={(event) => {
          const isInternal = event.dataTransfer.types.includes(PAGE_DRAG_TYPE)
          const isExternal = hasExternalFiles(event.dataTransfer)
          if (!isInternal && !isExternal) return
          event.preventDefault()
          event.stopPropagation()
          event.dataTransfer.dropEffect = isExternal ? 'copy' : 'move'
          setDropTarget(true)
          if (folded && children.length && expandTimer.current === undefined) {
            expandTimer.current = window.setTimeout(() => {
              const next = new Set(collapsed)
              next.delete(page.id)
              setCollapsed(next)
              expandTimer.current = undefined
            }, 600)
          }
        }}
        onDragLeave={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
            setDropTarget(false)
            clearExpandTimer()
          }
        }}
        onDrop={(event) => {
          setDropTarget(false)
          clearExpandTimer()
          event.preventDefault()
          event.stopPropagation()
          const ids = readDraggedPages(event.dataTransfer)
          if (ids.length) {
            if (canMoveTo(ids, page.id, pages)) {
              onMove(ids, page.id)
              const next = new Set(collapsed)
              next.delete(page.id)
              setCollapsed(next)
            }
            return
          }
          if (onDropFiles && (event.dataTransfer.items?.length || event.dataTransfer.files?.length)) {
            onDropFiles(event.dataTransfer, page.id)
            const next = new Set(collapsed)
            next.delete(page.id)
            setCollapsed(next)
          }
        }}
      >
        <button
          className="fold-btn"
          aria-label={isSealed ? 'Pasta protegida por senha' : folded ? 'Expandir' : 'Recolher'}
          onClick={() => {
            if (isSealed) {
              onSelect(page.id)
              return
            }
            const next = new Set(collapsed)
            next.has(page.id) ? next.delete(page.id) : next.add(page.id)
            setCollapsed(next)
          }}
          disabled={!children.length && !isSealed}
        >
          {children.length ? (
            folded ? (
              <ChevronRight size={14} />
            ) : (
              <ChevronDown size={14} />
            )
          ) : (
            <span className="fold-spacer" />
          )}
        </button>
        {showCheckbox && onToggleCheck && (
          <input
            type="checkbox"
            className="tree-check"
            aria-label={`Selecionar ${page.title} no menu`}
            checked={isMultiSelected}
            onClick={(event) => event.stopPropagation()}
            onChange={(event) =>
              onToggleCheck(page.id, (event.nativeEvent as MouseEvent).shiftKey)
            }
          />
        )}
        <button
          className="tree-select"
          onClick={(event) => onSelect(page.id, event)}
          onMouseEnter={() => { if (!isSealed) onPrefetch?.(page.id) }}
        >
          <Icon size={16} strokeWidth={1.8} />
          <span>{page.title}</span>
          {page.locked && (
            page.unlocked ? (
              <LockOpen size={12} className="pin-icon" style={{ color: '#10b981' }} aria-label="Desbloqueada" />
            ) : (
              <Lock size={12} className="pin-icon" style={{ color: 'var(--orange, #d97706)' }} aria-label="Protegida por senha" />
            )
          )}
          {page.pinned && <Pin size={12} className="pin-icon" />}
        </button>
        <div className="tree-item-actions">
          <button
            className="tree-add"
            title={`Criar subpágina em ${page.title}`}
            aria-label="Criar subpágina"
            onClick={() => onAdd(page.id)}
          >
            <Plus size={15} />
          </button>
          {onContextMenu && (
            <button
              className="tree-add"
              title={`Mais ações de ${page.title}`}
              aria-label={`Mais ações de ${page.title}`}
              onClick={(event) => {
                event.stopPropagation()
                const rect = event.currentTarget.getBoundingClientRect()
                onContextMenu(page, rect.right, rect.bottom)
              }}
            >
              <MoreHorizontal size={15} />
            </button>
          )}
        </div>
      </div>
      {!folded &&
        children.map((child) => (
          <TreeItem
            key={child.id}
            page={child}
            pages={pages}
            childrenMap={childrenMap}
            metadata={metadata}
            depth={depth + 1}
            selected={selected}
            multiSelected={multiSelected}
            selectionMode={selectionMode}
            onSelect={onSelect}
            onToggleCheck={onToggleCheck}
            onPrefetch={onPrefetch}
            onAdd={onAdd}
            onMove={onMove}
            onDropFiles={onDropFiles}
            onContextMenu={onContextMenu}
            collapsed={collapsed}
            setCollapsed={setCollapsed}
          />
        ))}
    </div>
  )
})
