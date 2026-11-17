import { ChevronDown, ChevronRight } from 'lucide-react'
import { iconForCurriculum } from '../../components/icons'
import type { Item } from './types'
import { sortItems, statuses } from './types'

type Props = {
  items: Item[]
  visible: Set<string>
  matches: Set<string>
  selected: string | null
  expanded: Set<string>
  filtering: boolean
  onSelect: (id: string) => void
  onToggle: (id: string) => void
}
export function CurriculumTree({
  items,
  visible,
  matches,
  selected,
  expanded,
  filtering,
  onSelect,
  onToggle
}: Props) {
  const children = new Map<string | null, Item[]>()
  for (const item of items)
    if (visible.has(item.id))
      children.set(item.parentId, [...(children.get(item.parentId) || []), item])
  function branch(item: Item, depth: number) {
    const nested = (children.get(item.id) || []).sort(sortItems),
      open = filtering || expanded.has(item.id)
    const Icon = iconForCurriculum(item.kind, item.title)
    return (
      <div key={item.id}>
        <div
          className={`curr-tree-row ${selected === item.id ? 'selected' : ''} ${filtering && !matches.has(item.id) ? 'curr-context' : ''}`}
          style={{ paddingLeft: depth * 14 + 4 }}
        >
          <button
            type="button"
            className="curr-fold"
            aria-label={`${open ? 'Recolher' : 'Expandir'} ${item.title}`}
            aria-expanded={nested.length ? open : undefined}
            disabled={!nested.length}
            onClick={() => onToggle(item.id)}
          >
            {nested.length ? (
              open ? (
                <ChevronDown size={14} />
              ) : (
                <ChevronRight size={14} />
              )
            ) : (
              <span />
            )}
          </button>
          <button
            type="button"
            className="curr-tree-select"
            onClick={() => onSelect(item.id)}
            aria-current={selected === item.id ? 'page' : undefined}
            aria-description={
              item.kind === 'topic' ? statuses[item.status || 'diagnose'] : undefined
            }
          >
            <Icon size={16} />
            <span>{item.title}</span>
            {item.kind === 'topic' && (
              <i
                aria-hidden="true"
                className={`curr-status-dot ${item.status}`}
                title={statuses[item.status || 'diagnose']}
              />
            )}
          </button>
        </div>
        {open && nested.map((child) => branch(child, depth + 1))}
      </div>
    )
  }
  return (
    <nav aria-label="Árvore do currículo">
      {(children.get(null) || []).sort(sortItems).map((item) => branch(item, 0))}
      {!visible.size && <p className="empty-mini">Nenhum conteúdo encontrado.</p>}
    </nav>
  )
}
