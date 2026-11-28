import { memo, useMemo } from 'react'
import { X } from 'lucide-react'
import type { PageMeta } from '../../types'

export const DocumentTabs = memo(function DocumentTabs({
  ids,
  pages,
  selected,
  dirtyId,
  onSelect,
  onPrefetch,
  onClose
}: {
  ids: string[]
  pages: PageMeta[]
  selected: string | null
  dirtyId?: string | null
  onSelect: (id: string) => void
  onPrefetch?: (id: string) => void
  onClose: (id: string) => void
}) {
  const titleById = useMemo(() => new Map(pages.map((p) => [p.id, p.title])), [pages])
  return (
    <div className="document-tabs" role="tablist" aria-label="Documentos abertos">
      {ids.map((id) => {
        const title = titleById.get(id) || 'Documento'
        const isDirty = dirtyId === id
        return (
          <div key={id} className={`document-tab ${selected === id ? 'active' : ''}`}>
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
              onAuxClick={(event) => {
                if (event.button === 1) {
                  event.preventDefault()
                  onClose(id)
                }
              }}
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
