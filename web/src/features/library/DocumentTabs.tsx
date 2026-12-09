import { memo, useMemo } from 'react'
import { X } from 'lucide-react'
import type { PageMeta } from '../../types'
import { PAGE_DRAG_TYPE } from './organization'

export const DocumentTabs = memo(function DocumentTabs({
  ids,
  pages,
  selected,
  splitId,
  dirtyId,
  onSelect,
  onPrefetch,
  onClose,
  onContextMenu
}: {
  ids: string[]
  pages: PageMeta[]
  selected: string | null
  splitId?: string | null
  dirtyId?: string | null
  onSelect: (id: string) => void
  onPrefetch?: (id: string) => void
  onClose: (id: string) => void
  onContextMenu?: (id: string, x: number, y: number) => void
}) {
  const titleById = useMemo(() => new Map(pages.map((p) => [p.id, p.title])), [pages])
  return (
    <div className="document-tabs" role="tablist" aria-label="Documentos abertos">
      {ids.map((id) => {
        const title = titleById.get(id) || 'Documento'
        const isDirty = dirtyId === id
        const isSplit = splitId === id && selected !== id
        return (
          <div
            key={id}
            className={`document-tab ${selected === id ? 'active' : ''} ${isSplit ? 'is-split' : ''}`}
            draggable
            onDragStart={(event) => {
              event.dataTransfer.effectAllowed = 'move'
              event.dataTransfer.setData(PAGE_DRAG_TYPE, JSON.stringify([id]))
            }}
            onMouseDown={(event) => {
              if (event.button === 1) {
                event.preventDefault()
              }
            }}
            onAuxClick={(event) => {
              if (event.button === 1) {
                event.preventDefault()
                event.stopPropagation()
                onClose(id)
              }
            }}
            onContextMenu={(event) => {
              if (!onContextMenu) return
              event.preventDefault()
              event.stopPropagation()
              onContextMenu(id, event.clientX, event.clientY)
            }}
          >
            <button
              type="button"
              role="tab"
              id={`tab-${id}`}
              aria-selected={selected === id}
              aria-controls="main-content"
              tabIndex={selected === id ? 0 : -1}
              title={title}
              onClick={() => onSelect(id)}
              onMouseEnter={() => onPrefetch?.(id)}
              onKeyDown={(event) => {
                const offset = { ArrowLeft: -1, ArrowRight: 1 }[event.key]
                const next =
                  event.key === 'Home'
                    ? 0
                    : event.key === 'End'
                      ? ids.length - 1
                      : offset !== undefined
                        ? (ids.indexOf(id) + offset + ids.length) % ids.length
                        : -1
                if (next >= 0) {
                  event.preventDefault()
                  onSelect(ids[next])
                  document.getElementById(`tab-${ids[next]}`)?.focus()
                }
              }}
            >
              {isDirty && <span className="tab-dirty-dot" aria-hidden="true" title="Alterações pendentes" />}
              {isSplit && <span className="tab-split-dot" aria-hidden="true" title="Aberta ao lado" />}
              {title}
            </button>
            <button
              type="button"
              className="tab-close"
              aria-label={`Fechar aba ${title}`}
              onClick={() => onClose(id)}
            >
              <X size={13} />
            </button>
          </div>
        )
      })}
    </div>
  )
})
