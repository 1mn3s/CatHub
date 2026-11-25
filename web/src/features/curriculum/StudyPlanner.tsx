import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ArrowDown, ArrowUp, Plus, Search, Settings2, RefreshCw } from 'lucide-react'
import { api } from '../../api'
import { Dialog } from '../../components/Dialog'
import { useLearning } from '../learning/LearningContext'
import {
  planLabels,
  defaultPresentation
} from '../../../../server/src/modules/local-workspace/planning'
import type {
  PlannerPresentation,
  PlanStatus
} from '../../../../server/src/modules/local-workspace/planning'
import type { Item } from './types'
import { priorities, labels } from './types'
import { planningMetrics } from './planner'
import './planner.css'

type Props = {
  items: Item[]
  visible: Set<string>
  loading: boolean
  busy: boolean
  search: string
  onSearch: (text: string) => void
  onOpen: (id: string) => void
  onCreate: () => void
  onReload: () => Promise<void>
}
const hours = (minutes: number) =>
  minutes ? `${(minutes / 60).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} h` : '—'
export function StudyPlanner({
  items,
  visible,
  loading,
  busy,
  search,
  onSearch,
  onOpen,
  onCreate,
  onReload
}: Props) {
  const { data: learning } = useLearning()
  const [presentation, setPresentation] = useState<PlannerPresentation>(defaultPresentation)
  const [ready, setReady] = useState(false),
    [saving, setSaving] = useState(false),
    [error, setError] = useState('')
  const [view, setView] = useState<'list' | 'board'>(() => {
    try {
      return localStorage.getItem('cathub.planner.view.v1') === 'list' ? 'list' : 'board'
    } catch {
      return 'board'
    }
  })
  const [status, setStatus] = useState(''),
    [priority, setPriority] = useState(''),
    [sort, setSort] = useState('order')
  const [settings, setSettings] = useState<PlannerPresentation['columns'] | null>(null)
  const inFlight = useRef(false)
  const reload = useCallback(async () => {
    const result = await api<PlannerPresentation>('/workspace/planner')
    setPresentation(result)
    setReady(true)
  }, [])
  useEffect(() => {
    void reload().catch((error) => setError(error.message))
  }, [reload])
  const update = async (body: object) => {
    if (inFlight.current) return false
    inFlight.current = true
    setSaving(true)
    setError('')
    try {
      setPresentation(
        await api<PlannerPresentation>('/workspace/planner', {
          method: 'PATCH',
          body: JSON.stringify({ revision: presentation.revision, ...body })
        })
      )
      return true
    } catch (error) {
      await reload().catch(() => {})
      setError(error instanceof Error ? error.message : 'Não foi possível salvar o planejamento')
      return false
    } finally {
      inFlight.current = false
      setSaving(false)
    }
  }
  const roots = items.filter((item) => !item.parentId)
  const metricsById = useMemo(
    () =>
      new Map(
        items
          .filter((item) => !item.parentId)
          .map((item) => [item.id, planningMetrics(item.id, items, learning?.sessions || [])])
      ),
    [items, learning?.sessions]
  )
  const state = (id: string) => presentation.cards[id]?.status || 'planned'
  const order = (item: Item) => presentation.cards[item.id]?.order ?? item.position
  const displayed = roots
    .filter(
      (item) =>
        visible.has(item.id) &&
        (!status || state(item.id) === status) &&
        (!priority || item.priority === priority)
    )
    .sort((a, b) =>
      sort === 'title'
        ? a.title.localeCompare(b.title, 'pt-BR')
        : sort === 'updated'
          ? b.updatedAt.localeCompare(a.updatedAt)
          : order(a) - order(b) || a.id.localeCompare(b.id)
    )
  const disabled = busy || saving || !ready
  const move = (id: string, target: PlanStatus, beforeId?: string) =>
    update({ action: 'move', id, status: target, beforeId })
  const reorder = (id: string, direction: number) => {
    const column = roots
      .filter((item) => state(item.id) === state(id))
      .sort((a, b) => order(a) - order(b) || a.id.localeCompare(b.id))
    const index = column.findIndex((item) => item.id === id),
      target = index + direction
    if (target < 0 || target >= column.length) return
    void move(id, state(id), direction < 0 ? column[target].id : column[target + 1]?.id)
  }
  const drop = (event: React.DragEvent, target: PlanStatus, beforeId?: string) => {
    event.preventDefault()
    event.stopPropagation()
    const id = event.dataTransfer.getData('application/x-cathub-plan')
    if (!disabled && roots.some((item) => item.id === id) && id !== beforeId)
      void move(id, target, beforeId)
  }
  const setPreferredView = (value: 'list' | 'board') => {
    setView(value)
    try {
      localStorage.setItem('cathub.planner.view.v1', value)
    } catch {
      /* Optional preference. */
    }
  }
  const chooseStatus = (item: Item) => (
    <select
      aria-label={`Status de ${item.title}`}
      value={state(item.id)}
      disabled={disabled}
      onChange={(event) => void move(item.id, event.target.value as PlanStatus)}
    >
      {presentation.columns.map((column) => (
        <option key={column.id} value={column.id}>
          {column.title}
        </option>
      ))}
    </select>
  )
  const mastery = (item: Item) => (
    <span title={`${item.progress.mastered} de ${item.progress.total} tópicos dominados`}>
      {item.progress.total ? `${item.progress.percent}%` : 'Sem tópicos'}
    </span>
  )
  const plannedTasks = learning?.tasks.filter((task) => !task.completed) || []
  return (
    <section className="study-planner" aria-label="Study Planner" aria-busy={loading || saving}>
      <header className="planner-heading">
        <div>
          <h1>Meu planejamento</h1>
          <p>Organize seus estudos e escolha o próximo passo.</p>
        </div>
        <button className="btn primary" disabled={busy} onClick={onCreate}>
          <Plus size={17} />
          Novo planejamento
        </button>
      </header>
      <div className="planner-toolbar">
        <label className="planner-search">
          <Search size={18} />
          <input
            aria-label="Pesquisar planejamentos"
            data-global-search
            placeholder="Pesquisar títulos, objetivos e conteúdos…"
            value={search}
            onChange={(event) => onSearch(event.target.value)}
          />
        </label>
        <label>
          Status
          <select
            aria-label="Filtrar status do planejamento"
            value={status}
            onChange={(event) => setStatus(event.target.value)}
          >
            <option value="">Todos</option>
            {presentation.columns.map((column) => (
              <option key={column.id} value={column.id}>
                {column.title}
              </option>
            ))}
          </select>
        </label>
        <label>
          Prioridade
          <select
            aria-label="Filtrar prioridade do planejamento"
            value={priority}
            onChange={(event) => setPriority(event.target.value)}
          >
            <option value="">Todas</option>
            {Object.entries(priorities).map(([id, title]) => (
              <option key={id} value={id}>
                {title}
              </option>
            ))}
          </select>
        </label>
        <label>
          Visualização
          <select
            aria-label="Visualização do planejamento"
            value={view}
            onChange={(event) => setPreferredView(event.target.value as 'list' | 'board')}
          >
            <option value="board">Quadro Kanban</option>
            <option value="list">Lista</option>
          </select>
        </label>
        <label>
          Ordenação
          <select
            aria-label="Ordenar planejamentos"
            value={sort}
            onChange={(event) => setSort(event.target.value)}
          >
            <option value="order">Ordem manual</option>
            <option value="title">Nome</option>
            <option value="updated">Atualização</option>
          </select>
        </label>
        <button
          className="icon-btn"
          aria-label="Configurar planejamento"
          disabled={!ready}
          onClick={() => setSettings(presentation.columns.map((column) => ({ ...column })))}
        >
          <Settings2 size={19} />
        </button>
        <button
          className="icon-btn"
          aria-label="Atualizar planejamentos"
          disabled={disabled}
          onClick={() =>
            void Promise.all([reload(), onReload()]).catch((error) => setError(error.message))
          }
        >
          <RefreshCw size={18} />
        </button>
      </div>
      <div className="planner-summary" aria-label="Resumo do planejamento">
        <span>
          <strong>
            {roots.filter((item) => ['studying', 'review'].includes(state(item.id))).length}
          </strong>{' '}
          ativos
        </span>
        <span>
          <strong>{roots.filter((item) => state(item.id) === 'completed').length}</strong>{' '}
          concluídos
        </span>
        <span>
          <strong>{plannedTasks.length}</strong> tarefas pendentes no acompanhamento
        </span>
        <span>
          Meta semanal:{' '}
          {learning?.goals.revision ? hours(learning.goals.weeklyMinutes) : 'defina no painel'}
        </span>
      </div>
      {error && (
        <p role="alert" className="error-banner">
          {error}
        </p>
      )}
      {(loading || !ready) && !error ? (
        <p role="status">Carregando planejamentos…</p>
      ) : (
        <>
          {view === 'board' ? (
            <div className="planner-board">
              {presentation.columns
                .filter((column) => column.visible)
                .map((column) => (
                  <section
                    className="planner-column"
                    key={column.id}
                    aria-label={`Coluna ${column.title}`}
                    onDragOver={(event) => event.preventDefault()}
                    onDrop={(event) => drop(event, column.id)}
                  >
                    <h2>
                      {column.title}
                      <span>{displayed.filter((item) => state(item.id) === column.id).length}</span>
                    </h2>
                    <div className="planner-column-body">
                      {displayed
                        .filter((item) => state(item.id) === column.id)
                        .map((item) => {
                          const metrics = metricsById.get(item.id)!
                          return (
                            <article
                              className="planner-card"
                              key={item.id}
                              data-plan-id={item.id}
                              draggable={!disabled && sort === 'order'}
                              onDragStart={(event) => {
                                event.dataTransfer.setData('application/x-cathub-plan', item.id)
                                event.dataTransfer.effectAllowed = 'move'
                              }}
                              onDragOver={(event) => event.preventDefault()}
                              onDrop={(event) => drop(event, column.id, item.id)}
                            >
                              <button
                                className="planner-open"
                                onClick={() => onOpen(item.id)}
                                disabled={busy}
                              >
                                {item.title}
                              </button>
                              {item.description && (
                                <p className="planner-description">{item.description}</p>
                              )}
                              <div className="planner-card-metrics">
                                <span>Domínio: {mastery(item)}</span>
                                <span>Previsto: {hours(metrics.plannedMinutes)}</span>
                                <span>Realizado: {hours(metrics.performedMinutes)}</span>
                              </div>
                              {metrics.next && (
                                <button
                                  className="planner-next"
                                  onClick={() => onOpen(metrics.next!.id)}
                                >
                                  Próximo conteúdo: {metrics.next.title}
                                </button>
                              )}
                              <div className="planner-card-controls">
                                {chooseStatus(item)}
                                <button
                                  className="icon-btn"
                                  aria-label={`Subir ${item.title}`}
                                  disabled={disabled || sort !== 'order'}
                                  onClick={() => reorder(item.id, -1)}
                                >
                                  <ArrowUp size={16} />
                                </button>
                                <button
                                  className="icon-btn"
                                  aria-label={`Descer ${item.title}`}
                                  disabled={disabled || sort !== 'order'}
                                  onClick={() => reorder(item.id, 1)}
                                >
                                  <ArrowDown size={16} />
                                </button>
                              </div>
                            </article>
                          )
                        })}
                      {!displayed.some((item) => state(item.id) === column.id) && (
                        <p className="planner-empty">
                          Arraste um planejamento ou altere seu status.
                        </p>
                      )}
                    </div>
                  </section>
                ))}
            </div>
          ) : (
            <div className="planner-table-scroll">
              <table className="planner-table">
                <caption>Planejamentos na estrutura atual</caption>
                <thead>
                  <tr>
                    {[
                      'Nome',
                      'Tipo',
                      'Status',
                      'Prioridade',
                      'Domínio',
                      'Prazo',
                      'Tempo planejado',
                      'Tempo realizado'
                    ].map((label) => (
                      <th scope="col" key={label}>
                        {label}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {displayed.map((item) => {
                    const metrics = metricsById.get(item.id)!
                    return (
                      <tr key={item.id} data-plan-id={item.id}>
                        <th scope="row">
                          <button className="planner-open" onClick={() => onOpen(item.id)}>
                            {item.title}
                          </button>
                        </th>
                        <td>{labels[item.kind]}</td>
                        <td>{chooseStatus(item)}</td>
                        <td>
                          <select
                            aria-label={`Prioridade de ${item.title}`}
                            value={item.priority}
                            disabled={disabled}
                            onChange={(event) => {
                              const value = event.target.value
                              if (inFlight.current) return
                              inFlight.current = true
                              setSaving(true)
                              void api(`/curriculum/items/${item.id}`, {
                                method: 'PATCH',
                                body: JSON.stringify({ priority: value })
                              })
                                .then(onReload)
                                .catch((error) => setError(error.message))
                                .finally(() => {
                                  inFlight.current = false
                                  setSaving(false)
                                })
                            }}
                          >
                            {Object.entries(priorities).map(([id, label]) => (
                              <option value={id} key={id}>
                                {label}
                              </option>
                            ))}
                          </select>
                        </td>
                        <td>{mastery(item)}</td>
                        <td>—</td>
                        <td>{hours(metrics.plannedMinutes)}</td>
                        <td>{hours(metrics.performedMinutes)}</td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          )}
          {!displayed.length && (
            <p className="planner-empty">
              Nenhum planejamento encontrado. Ajuste os filtros ou crie um planejamento com um
              título.
            </p>
          )}
        </>
      )}
      <p className="planner-footnote">
        Status organiza seus planejamentos e não altera o domínio dos tópicos. Tempo realizado
        considera sessões vinculadas às disciplinas deste planejamento.
      </p>
      {settings && (
        <Dialog
          labelledBy="planner-settings-title"
          className="settings-modal"
          busy={saving}
          onClose={() => setSettings(null)}
        >
          <div className="modal-heading">
            <h2 id="planner-settings-title">Configurar planejamento</h2>
            <button className="btn secondary" disabled={saving} onClick={() => setSettings(null)}>
              Fechar
            </button>
          </div>
          <p>
            Personalize nomes, ordem e visibilidade. Ocultar uma coluna preserva seus cartões. Use a
            lista para consultar todos os status.
          </p>
          <form
            className="planner-settings"
            onSubmit={(event) => {
              event.preventDefault()
              void update({ action: 'columns', columns: settings }).then((ok) => {
                if (ok) setSettings(null)
              })
            }}
          >
            {settings.map((column, index) => (
              <div className="planner-setting-row" key={column.id}>
                <label>
                  <input
                    type="checkbox"
                    checked={column.visible}
                    onChange={(event) =>
                      setSettings(
                        settings.map((value) =>
                          value.id === column.id
                            ? { ...value, visible: event.target.checked }
                            : value
                        )
                      )
                    }
                  />
                  {planLabels[column.id]}
                </label>
                <input
                  aria-label={`Nome da coluna ${planLabels[column.id]}`}
                  required
                  maxLength={50}
                  value={column.title}
                  onChange={(event) =>
                    setSettings(
                      settings.map((value) =>
                        value.id === column.id ? { ...value, title: event.target.value } : value
                      )
                    )
                  }
                />
                <button
                  type="button"
                  className="icon-btn"
                  aria-label={`Mover coluna ${planLabels[column.id]} para cima`}
                  disabled={!index}
                  onClick={() => {
                    const next = [...settings]
                    ;[next[index - 1], next[index]] = [next[index], next[index - 1]]
                    setSettings(next)
                  }}
                >
                  <ArrowUp size={16} />
                </button>
                <button
                  type="button"
                  className="icon-btn"
                  aria-label={`Mover coluna ${planLabels[column.id]} para baixo`}
                  disabled={index === settings.length - 1}
                  onClick={() => {
                    const next = [...settings]
                    ;[next[index + 1], next[index]] = [next[index], next[index + 1]]
                    setSettings(next)
                  }}
                >
                  <ArrowDown size={16} />
                </button>
              </div>
            ))}
            {error && <p role="alert">{error}</p>}
            <button className="btn primary" disabled={saving}>
              Salvar organização
            </button>
          </form>
        </Dialog>
      )}
    </section>
  )
}
