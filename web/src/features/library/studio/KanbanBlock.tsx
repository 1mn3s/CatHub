import { useMemo, useState } from 'react'
import { defaultKanban, makeId, safeParseJson, type KanbanCard, type KanbanData } from './types'

export function KanbanBlock({
  source,
  onChange,
  readOnly = false
}: {
  source: string
  onChange?: (next: string) => void
  readOnly?: boolean
}) {
  const data = useMemo<KanbanData>(() => {
    const parsed = safeParseJson<Partial<KanbanData>>(source, {})
    const fallback = defaultKanban()
    return {
      title: typeof parsed.title === 'string' ? parsed.title : fallback.title,
      columns: Array.isArray(parsed.columns) && parsed.columns.length ? parsed.columns : fallback.columns
    }
  }, [source])

  const [draftByCol, setDraftByCol] = useState<Record<string, string>>({})
  const [newColTitle, setNewColTitle] = useState('')
  const [dragging, setDragging] = useState<{ fromCol: string; cardId: string } | null>(null)

  const commit = (next: KanbanData) => {
    if (readOnly) return
    onChange?.(JSON.stringify(next, null, 2))
  }

  const addCard = (colId: string) => {
    const title = (draftByCol[colId] || '').trim()
    if (!title) return
    const card: KanbanCard = { id: makeId('k'), title, tag: 'Geral', priority: 'media' }
    commit({
      ...data,
      columns: data.columns.map((c) => (c.id === colId ? { ...c, cards: [...c.cards, card] } : c))
    })
    setDraftByCol((prev) => ({ ...prev, [colId]: '' }))
  }

  const moveCard = (fromColId: string, toColId: string, cardId: string) => {
    if (fromColId === toColId) return
    const fromCol = data.columns.find((c) => c.id === fromColId)
    const card = fromCol?.cards.find((c) => c.id === cardId)
    if (!card) return
    commit({
      ...data,
      columns: data.columns.map((c) => {
        if (c.id === fromColId) return { ...c, cards: c.cards.filter((x) => x.id !== cardId) }
        if (c.id === toColId) return { ...c, cards: [...c.cards, card] }
        return c
      })
    })
  }

  const deleteCard = (colId: string, cardId: string) => {
    commit({
      ...data,
      columns: data.columns.map((c) =>
        c.id === colId ? { ...c, cards: c.cards.filter((x) => x.id !== cardId) } : c
      )
    })
  }

  const cyclePriority = (colId: string, card: KanbanCard) => {
    const order: KanbanCard['priority'][] = ['baixa', 'media', 'alta']
    const nextPriority = order[(order.indexOf(card.priority) + 1) % order.length]
    commit({
      ...data,
      columns: data.columns.map((c) =>
        c.id === colId
          ? { ...c, cards: c.cards.map((x) => (x.id === card.id ? { ...x, priority: nextPriority } : x)) }
          : c
      )
    })
  }

  const addColumn = () => {
    const title = newColTitle.trim() || `Coluna ${data.columns.length + 1}`
    commit({
      ...data,
      columns: [...data.columns, { id: makeId('col'), title, cards: [] }]
    })
    setNewColTitle('')
  }
  const editCard = (colId: string, cardId: string, patch: Partial<KanbanCard>) => commit({ ...data, columns: data.columns.map(col => col.id === colId ? { ...col, cards: col.cards.map(card => card.id === cardId ? { ...card, ...patch } : card) } : col) })
  const reorderColumn = (index: number, direction: -1 | 1) => {
    const columns = [...data.columns], target = index + direction
    if (target < 0 || target >= columns.length) return
    ;[columns[index], columns[target]] = [columns[target], columns[index]]
    commit({ ...data, columns })
  }

  return (
    <div className="studio-block" contentEditable={false} aria-label="Quadro Kanban">
      <div className="studio-header">
        <input
          className="studio-title-input"
          value={data.title}
          readOnly={readOnly}
          aria-label="Título do quadro Kanban"
          onChange={(e) => commit({ ...data, title: e.target.value })}
        />
        {!readOnly && (
          <div className="studio-toolbar">
            <input
              className="studio-input"
              placeholder="Nova coluna…"
              value={newColTitle}
              onChange={(e) => setNewColTitle(e.target.value)}
              style={{ width: 130 }}
            />
            <button type="button" className="studio-btn primary" onClick={addColumn}>
              + Coluna
            </button>
          </div>
        )}
      </div>

      <div className="studio-kanban-board">
        {data.columns.map((col, colIndex) => (
          <div
            key={col.id}
            className="studio-kanban-col"
            onDragOver={(e) => {
              if (!readOnly) e.preventDefault()
            }}
            onDrop={(e) => {
              e.preventDefault()
              if (dragging) {
                moveCard(dragging.fromCol, col.id, dragging.cardId)
                setDragging(null)
              }
            }}
          >
            <div className="studio-kanban-col-head">
              <input
                className="studio-cell-input"
                style={{ fontWeight: 600 }}
                value={col.title}
                readOnly={readOnly}
                onChange={(e) =>
                  commit({
                    ...data,
                    columns: data.columns.map((c) =>
                      c.id === col.id ? { ...c, title: e.target.value } : c
                    )
                  })
                }
              />
              <span className="studio-kanban-count">{col.cards.length}</span>
              {!readOnly && <>
                <button type="button" className="studio-btn" aria-label={`Mover coluna ${col.title} à esquerda`} disabled={colIndex === 0} onClick={() => reorderColumn(colIndex, -1)}>←</button>
                <button type="button" className="studio-btn" aria-label={`Mover coluna ${col.title} à direita`} disabled={colIndex === data.columns.length - 1} onClick={() => reorderColumn(colIndex, 1)}>→</button>
                <button type="button" className="studio-btn danger" aria-label={`Remover coluna ${col.title}`} disabled={!!col.cards.length || data.columns.length <= 1} title="Mova os cartões antes de remover a coluna" onClick={() => commit({ ...data, columns: data.columns.filter(c => c.id !== col.id) })}>×</button>
              </>}
            </div>

            {col.cards.map((card) => (
              <div
                key={card.id}
                className="studio-kanban-card"
                draggable={!readOnly}
                onDragStart={() => setDragging({ fromCol: col.id, cardId: card.id })}
                onDragEnd={() => setDragging(null)}
              >
                <textarea className="studio-kanban-card-title" aria-label={`Título do cartão ${card.id}`} value={card.title} readOnly={readOnly} onChange={e => editCard(col.id, card.id, { title: e.target.value })} />
                <div className="studio-kanban-card-meta">
                  <button
                    type="button"
                    className={`studio-priority-badge ${card.priority}`}
                    style={{ border: 'none', cursor: readOnly ? 'default' : 'pointer' }}
                    title="Clique para alternar prioridade"
                    onClick={() => !readOnly && cyclePriority(col.id, card)}
                  >
                    {card.priority}
                  </button>
                  <input className="studio-cell-input studio-card-tag" aria-label={`Etiqueta do cartão ${card.id}`} value={card.tag} readOnly={readOnly} onChange={e => editCard(col.id, card.id, { tag: e.target.value })} />
                  {!readOnly && (
                    <div style={{ display: 'flex', gap: 3, marginLeft: 'auto' }}>
                      {colIndex > 0 && (
                        <button
                          type="button"
                          className="studio-btn"
                          style={{ padding: '1px 5px' }}
                          title="Mover para coluna anterior"
                          onClick={() => moveCard(col.id, data.columns[colIndex - 1].id, card.id)}
                        >
                          ←
                        </button>
                      )}
                      {colIndex < data.columns.length - 1 && (
                        <button
                          type="button"
                          className="studio-btn"
                          style={{ padding: '1px 5px' }}
                          title="Mover para próxima coluna"
                          onClick={() => moveCard(col.id, data.columns[colIndex + 1].id, card.id)}
                        >
                          →
                        </button>
                      )}
                      <button
                        type="button"
                        className="studio-btn danger"
                        style={{ padding: '1px 5px' }}
                        aria-label="Remover cartão"
                        onClick={() => deleteCard(col.id, card.id)}
                      >
                        ×
                      </button>
                    </div>
                  )}
                </div>
                {!readOnly && <select className="studio-select" aria-label={`Coluna do cartão ${card.id}`} value={col.id} onChange={e => moveCard(col.id, e.target.value, card.id)}>{data.columns.map(c => <option key={c.id} value={c.id}>{c.title}</option>)}</select>}
              </div>
            ))}

            {!readOnly && (
              <div style={{ display: 'flex', gap: 4, marginTop: 'auto' }}>
                <input
                  className="studio-input"
                  style={{ flex: 1, minWidth: 0 }}
                  placeholder="+ Novo cartão…"
                  value={draftByCol[col.id] || ''}
                  onChange={(e) => setDraftByCol((prev) => ({ ...prev, [col.id]: e.target.value }))}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault()
                      addCard(col.id)
                    }
                  }}
                />
                <button type="button" className="studio-btn" onClick={() => addCard(col.id)}>
                  +
                </button>
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  )
}
