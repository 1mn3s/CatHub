import { ChevronRight, ChevronDown, Pin, Plus } from 'lucide-react'
import type { PageMeta } from '../../api'
import { iconFor } from './presentation'

export function TreeItem({
  page,
  pages,
  depth,
  selected,
  onSelect,
  onAdd,
  collapsed,
  setCollapsed
}: {
  page: PageMeta
  pages: PageMeta[]
  depth: number
  selected: string | null
  onSelect: (id: string) => void
  onAdd: (parentId: string) => void
  collapsed: Set<string>
  setCollapsed: (val: Set<string>) => void
}) {
  const children = pages
    .filter((p) => p.parentId === page.id)
    .sort((a, b) => Number(b.pinned) - Number(a.pinned) || a.title.localeCompare(b.title))
  const folded = collapsed.has(page.id),
    Icon = iconFor(page.title)
  return (
    <div className="tree-subtree">
      <div
        className={`tree-item ${selected === page.id ? 'selected' : ''}`}
        style={{ paddingLeft: 12 + depth * 17 }}
      >
        <button
          className="fold-btn"
          aria-label={folded ? 'Expandir' : 'Recolher'}
          onClick={() => {
            const next = new Set(collapsed)
            next.has(page.id) ? next.delete(page.id) : next.add(page.id)
            setCollapsed(next)
          }}
          disabled={!children.length}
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
        <button className="tree-select" onClick={() => onSelect(page.id)}>
          <Icon size={16} strokeWidth={1.8} />
          <span>{page.title}</span>
          {page.pinned && <Pin size={12} className="pin-icon" />}
        </button>
        <button
          className="tree-add"
          title={`Criar subpágina em ${page.title}`}
          aria-label="Criar subpágina"
          onClick={() => onAdd(page.id)}
        >
          <Plus size={15} />
        </button>
      </div>
      {!folded &&
        children.map((child) => (
          <TreeItem
            key={child.id}
            page={child}
            pages={pages}
            depth={depth + 1}
            selected={selected}
            onSelect={onSelect}
            onAdd={onAdd}
            collapsed={collapsed}
            setCollapsed={setCollapsed}
          />
        ))}
    </div>
  )
}
