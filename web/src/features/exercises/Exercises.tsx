import { useEffect, useMemo, useState } from 'react'
import { Search } from 'lucide-react'
import { EditorPane } from '../../EditorPane'
import { NoteDocView } from '../../components/NoteDocView'
import { api } from '../../api'
import type { NoteDoc } from '../../types'
import type { Item } from '../curriculum/types'
import './study-ux.css'
const empty = (): NoteDoc => ({ type: 'doc', content: [{ type: 'paragraph' }] })
function hasDocContent(doc: NoteDoc | undefined): boolean {
  if (!doc || !Array.isArray(doc.content)) return false
  if (doc.content.length > 1) return true
  const first = doc.content[0]
  if (!first) return false
  return first.type !== 'paragraph' || (Array.isArray(first.content) && first.content.length > 0)
}
function DeferredEditor({
  editorKey,
  label,
  content,
  onChange,
  onError
}: {
  editorKey: string
  label: string
  content: NoteDoc
  onChange: (next: NoteDoc) => void
  onError: (msg: string) => void
}) {
  const [active, setActive] = useState(() => hasDocContent(content))
  useEffect(() => {
    setActive(hasDocContent(content))
  }, [editorKey])
  if (!active) {
    return (
      <button type="button" className="btn secondary sm" onClick={() => setActive(true)}>
        {label}
      </button>
    )
  }
  return <EditorPane key={editorKey} documentId={editorKey} content={content} onChange={onChange} onError={onError} />
}
const diffLabels: Record<string, string> = {
  beginner: 'Inicial',
  intermediate: 'Intermediário',
  advanced: 'Avançado'
}
const names: Record<string, string> = {
  choice: 'Múltipla escolha',
  boolean: 'Verdadeiro ou falso',
  short: 'Resposta curta',
  essay: 'Discursiva',
  code: 'Código',
  math: 'Matemática',
  image: 'Imagem / diagrama'
}
export function View({ doc }: { doc: NoteDoc }) {
  return <NoteDocView doc={doc} />
}
export function Exercises({ contextId, items }: { contextId: string | null; items: Item[] }) {
  const [list, setList] = useState<any[]>([]),
    [current, setCurrent] = useState<any>(null),
    [editing, setEditing] = useState(false),
    [errors, setErrors] = useState(false),
    [history, setHistory] = useState<any[]>([]),
    [message, setMessage] = useState(''),
    [busy, setBusy] = useState(false),
    [selected, setSelected] = useState<string[]>([]),
    [searchText, setSearchText] = useState(''),
    [filterType, setFilterType] = useState(''),
    [filterDiff, setFilterDiff] = useState('')
  const [draft, setDraft] = useState<any>({}),
    [answer, setAnswer] = useState(empty),
    [selection, setSelection] = useState(''),
    [seconds, setSeconds] = useState('0'),
    [started, setStarted] = useState(Date.now())
  const [correction, setCorrection] = useState<string | null>(null),
    [assessment, setAssessment] = useState('incorrect'),
    [status, setStatus] = useState('review'),
    [detail, setDetail] = useState(empty),
    [where, setWhere] = useState(''),
    [why, setWhy] = useState(''),
    [how, setHow] = useState(empty)
  async function load() {
    setList(
      (await api<{ exercises: any[] }>(`/exercises${contextId ? '?contextId=' + contextId : ''}`))
        .exercises
    )
  }
  useEffect(() => {
    void load().catch((e) => setMessage(e.message))
  }, [contextId])
  async function run(work: () => Promise<void>) {
    setBusy(true)
    setMessage('')
    try {
      await work()
    } catch (e) {
      setMessage(e instanceof Error ? e.message : 'Falha')
    } finally {
      setBusy(false)
    }
  }
  async function open(q: any) {
    setCurrent(q)
    setEditing(false)
    setCorrection(null)
    setSelected([])
    setAnswer(empty())
    setSelection('')
    setStarted(Date.now())
    setHistory((await api<{ attempts: any[] }>(`/exercises/${q.id}/attempts`)).attempts)
  }
  function edit(q?: any) {
    setDraft(
      q
        ? { ...q, contextId: q.context_id }
        : {
            title: '',
            contextId: contextId || '',
            type: 'choice',
            prompt: empty(),
            expected: empty(),
            solution: empty(),
            options: ['', ''],
            correctIndex: 0,
            difficulty: 'beginner',
            tags: [],
            source: '',
            topicIds: []
          }
    )
    setCurrent(q || null)
    setEditing(true)
  }
  const filteredList = useMemo(() => {
    const q = searchText.trim().toLocaleLowerCase('pt-BR')
    return list.filter((item) => {
      if (filterType && item.type !== filterType) return false
      if (filterDiff && item.difficulty !== filterDiff) return false
      if (q && !String(item.title || '').toLocaleLowerCase('pt-BR').includes(q)) return false
      return true
    })
  }, [list, searchText, filterType, filterDiff])

  return (
    <section className="surface-section exercises-module" style={{ marginTop: 25 }}>
      <div className="curr-actions">
        <h2>Exercícios e correções</h2>
        <button className="btn secondary" onClick={() => edit()}>
          Nova questão
        </button>
        <button
          className="btn secondary"
          onClick={() =>
            void run(async () => {
              setErrors(!errors)
              setCurrent(null)
              setEditing(false)
              setHistory(
                errors ? [] : (await api<{ attempts: any[] }>('/exercises/errors')).attempts
              )
            })
          }
        >
          {errors ? 'Questões' : 'Biblioteca de erros'}
        </button>
      </div>
      {message && <p role="alert">{message}</p>}
      {!editing && !errors && (
        <>
          {list.length > 0 && (
            <div className="study-ux-toolbar">
              <label className="study-ux-search">
                <Search size={15} />
                <input
                  aria-label="Filtrar questões por título"
                  placeholder="Buscar questões…"
                  value={searchText}
                  onChange={(e) => setSearchText(e.target.value)}
                />
              </label>
              <select
                aria-label="Filtrar por tipo de questão"
                value={filterType}
                onChange={(e) => setFilterType(e.target.value)}
              >
                <option value="">Todos os tipos</option>
                {Object.entries(names).map(([key, label]) => (
                  <option key={key} value={key}>
                    {label}
                  </option>
                ))}
              </select>
              <select
                aria-label="Filtrar por dificuldade"
                value={filterDiff}
                onChange={(e) => setFilterDiff(e.target.value)}
              >
                <option value="">Todas dificuldades</option>
                {Object.entries(diffLabels).map(([key, label]) => (
                  <option key={key} value={key}>
                    {label}
                  </option>
                ))}
              </select>
            </div>
          )}
          <div className="study-ux-grid">
            {filteredList.map((q) => (
              <button
                type="button"
                className={`study-ux-card ${current?.id === q.id ? 'is-active' : ''}`}
                key={q.id}
                onClick={() => void run(() => open(q))}
              >
                <strong>
                  {q.title}
                  {q.archived ? ' (arquivada)' : ''}
                </strong>
                <div className="study-ux-badges">
                  <span className="study-ux-badge">{names[q.type] || q.type}</span>
                  {q.difficulty && (
                    <span className={`study-ux-badge diff-${q.difficulty}`}>
                      {diffLabels[q.difficulty] || q.difficulty}
                    </span>
                  )}
                </div>
              </button>
            ))}
          </div>
        </>
      )}
      {editing && (
        <div className="curr-form">
          <label>
            Título
            <input
              value={draft.title}
              onChange={(e) => setDraft({ ...draft, title: e.target.value })}
            />
          </label>
          <label>
            Disciplina, curso ou aula
            <select
              value={draft.contextId}
              onChange={(e) => setDraft({ ...draft, contextId: e.target.value })}
            >
              <option value="">Selecione</option>
              {items
                .filter((i) => ['subject', 'course', 'lesson'].includes(i.kind))
                .map((i) => (
                  <option key={i.id} value={i.id}>
                    {i.title}
                  </option>
                ))}
            </select>
          </label>
          <label>
            Tipo
            <select
              value={draft.type}
              onChange={(e) => setDraft({ ...draft, type: e.target.value, correctIndex: 0 })}
            >
              {Object.entries(names).map(([key, name]) => (
                <option key={key} value={key}>
                  {name}
                </option>
              ))}
            </select>
          </label>
          <h3>Enunciado e anexos</h3>
          <EditorPane
            key={'prompt' + (current?.id || 'new')}
            documentId={'prompt' + (current?.id || 'new')}
            content={draft.prompt}
            onChange={(prompt) => setDraft((d: any) => ({ ...d, prompt }))}
            onError={setMessage}
          />
          {draft.type === 'choice' && (
            <label>
              Alternativas (uma por linha)
              <textarea
                value={draft.options.join('\n')}
                onChange={(e) => setDraft({ ...draft, options: e.target.value.split('\n') })}
              />
            </label>
          )}
          {['choice', 'boolean'].includes(draft.type) && (
            <label>
              Alternativa correta
              <select
                value={draft.correctIndex}
                onChange={(e) => setDraft({ ...draft, correctIndex: Number(e.target.value) })}
              >
                {(draft.type === 'boolean' ? ['Verdadeiro', 'Falso'] : draft.options).map(
                  (o: string, i: number) => (
                    <option key={i} value={i}>
                      {i + 1}. {o}
                    </option>
                  )
                )}
              </select>
            </label>
          )}
          <h3>Resposta esperada / rubrica</h3>
          <DeferredEditor
            editorKey={'expected' + (current?.id || 'new')}
            label="Adicionar resposta esperada / rubrica"
            content={draft.expected}
            onChange={(expected) => setDraft((d: any) => ({ ...d, expected }))}
            onError={setMessage}
          />
          <h3>Resolução comentada</h3>
          <DeferredEditor
            editorKey={'solution' + (current?.id || 'new')}
            label="Adicionar resolução comentada"
            content={draft.solution}
            onChange={(solution) => setDraft((d: any) => ({ ...d, solution }))}
            onError={setMessage}
          />
          <label>
            Dificuldade
            <select
              value={draft.difficulty}
              onChange={(e) => setDraft({ ...draft, difficulty: e.target.value })}
            >
              <option value="beginner">Inicial</option>
              <option value="intermediate">Intermediário</option>
              <option value="advanced">Avançado</option>
            </select>
          </label>
          <label>
            Fonte
            <input
              value={draft.source}
              onChange={(e) => setDraft({ ...draft, source: e.target.value })}
            />
          </label>
          <label>
            Tópicos associados
            <select
              multiple
              value={draft.topicIds}
              onChange={(e) =>
                setDraft({
                  ...draft,
                  topicIds: Array.from(e.target.selectedOptions, (o) => o.value)
                })
              }
            >
              {items
                .filter((i) => i.kind === 'topic')
                .map((i) => (
                  <option key={i.id} value={i.id}>
                    {i.title}
                  </option>
                ))}
            </select>
          </label>
          <button
            disabled={busy}
            className="btn primary"
            onClick={() =>
              void run(async () => {
                const { id, context_id, revisionId, archived, created_at, ...data } = draft
                const result = await api<{ exercise: any }>(
                  `/exercises${current ? '/' + current.id : ''}`,
                  {
                    method: current ? 'PUT' : 'POST',
                    body: JSON.stringify({
                      ...data,
                      tags: data.tags.map((s: string) => s.trim()).filter(Boolean)
                    })
                  }
                )
                await load()
                await open(result.exercise)
              })
            }
          >
            Salvar questão
          </button>
          <button className="btn secondary" onClick={() => setEditing(false)}>
            Cancelar edição
          </button>
        </div>
      )}
      {current && !editing && !errors && (
        <>
          <h3>{current.title}</h3>
          <View key={current.revisionId} doc={current.prompt} />
          <div className="curr-actions">
            <button className="btn secondary" onClick={() => edit(current)}>
              Editar questão
            </button>
            <button
              disabled={busy || !!current.archived}
              className="btn secondary"
              onClick={() =>
                void run(async () => {
                  await api('/exercises/' + current.id, { method: 'DELETE' })
                  await load()
                  setCurrent({ ...current, archived: 1 })
                })
              }
            >
              Arquivar
            </button>
          </div>
          <h3>Nova tentativa</h3>
          {['choice', 'boolean'].includes(current.type) && (
            <div>
              <div className="study-option-cards" role="radiogroup" aria-label="Opções da questão">
                {current.options.map((o: string, i: number) => {
                  const chosen = selection === String(i)
                  const letter = String.fromCharCode(65 + i)
                  return (
                    <button
                      type="button"
                      key={i}
                      role="radio"
                      aria-checked={chosen}
                      className={`study-option-card ${chosen ? 'is-selected' : ''}`}
                      onClick={() => setSelection(String(i))}
                    >
                      <span className="study-option-letter">{letter}</span>
                      <span>{o}</span>
                    </button>
                  )
                })}
              </div>
              <label className="study-sr-select">
                Minha alternativa
                <select value={selection} onChange={(e) => setSelection(e.target.value)}>
                  <option value="">Selecione</option>
                  {current.options.map((o: string, i: number) => (
                    <option key={i} value={i}>
                      {o}
                    </option>
                  ))}
                </select>
              </label>
            </div>
          )}
          <EditorPane
            key={'answer' + current.id + started}
            content={answer}
            onChange={setAnswer}
            onError={setMessage}
          />
          <label>
            Tempo gasto em segundos (opcional)
            <input
              type="number"
              min="0"
              value={seconds}
              onChange={(e) => setSeconds(e.target.value)}
            />
          </label>
          <button
            className="btn primary"
            disabled={busy || !!current.archived}
            onClick={() =>
              void run(async () => {
                await api(`/exercises/${current.id}/attempts`, {
                  method: 'POST',
                  body: JSON.stringify({
                    answer,
                    selection: selection === '' ? null : Number(selection),
                    seconds: Number(seconds) || Math.round((Date.now() - started) / 1000)
                  })
                })
                await open(current)
              })
            }
          >
            Registrar tentativa
          </button>
        </>
      )}
      {!editing && (
        <>
          <h3>{errors ? 'Biblioteca de erros' : 'Tentativas'}</h3>
          {selected.length > 0 && (
            <button className="btn secondary" onClick={() => setSelected([])}>
              Mostrar todas
            </button>
          )}
          {history.map((a) => (
            <div key={a.id}>
              <label>
                <input
                  type="checkbox"
                  checked={selected.includes(a.id)}
                  onChange={(e) =>
                    setSelected(
                      e.target.checked ? [...selected, a.id] : selected.filter((id) => id !== a.id)
                    )
                  }
                />
                {a.exerciseTitle || a.question.title} · {a.created_at} · {a.seconds}s
              </label>
            </div>
          ))}
          <div className="curr-cards">
            {history
              .filter((a) => !selected.length || selected.includes(a.id))
              .map((a) => (
                <article className="curr-card" key={a.id}>
                  <h3>{a.question.title}</h3>
                  <span>
                    {a.created_at} ·{' '}
                    {a.result === 'manual'
                      ? a.corrections.length
                        ? 'Avaliação manual: ' + a.corrections[0].assessment
                        : 'Avaliação manual pendente'
                      : a.result === 'correct'
                        ? 'Correta (objetiva)'
                        : 'Incorreta (objetiva)'}
                  </span>
                  <h4>Enunciado da tentativa</h4>
                  <View doc={a.question.prompt} />
                  <h4>Minha resposta</h4>
                  {a.answer.selection !== null && <p>{a.question.options[a.answer.selection]}</p>}
                  <View doc={a.answer.content} />
                  <h4>Resposta esperada</h4>
                  {a.question.correctIndex !== null && (
                    <p>{a.question.options[a.question.correctIndex]}</p>
                  )}
                  <View doc={a.question.expected} />
                  <h4>Resolução</h4>
                  <View doc={a.question.solution} />
                  {a.corrections.map((c: any) => (
                    <section key={c.id}>
                      <h4>
                        {c.status === 'mastered'
                          ? 'Dominado'
                          : c.status === 'review'
                            ? 'Revisar'
                            : 'Corrigido'}{' '}
                        · {c.assessment}
                      </h4>
                      <View doc={c.detail} />
                      <p>Onde errei: {c.where}</p>
                      <p>Por que errei: {c.why}</p>
                      <View doc={c.how} />
                    </section>
                  ))}
                  <button
                    className="btn secondary"
                    onClick={() => {
                      setCorrection(a.id)
                      setDetail(empty())
                      setHow(empty())
                      setWhere('')
                      setWhy('')
                    }}
                  >
                    Registrar correção manual
                  </button>
                </article>
              ))}
          </div>
        </>
      )}
      {correction && (
        <div className="curr-form">
          <h3>Correção manual da tentativa</h3>
          <label>
            Avaliação
            <select value={assessment} onChange={(e) => setAssessment(e.target.value)}>
              <option value="correct">Correta</option>
              <option value="incorrect">Incorreta</option>
              <option value="partial">Parcial</option>
            </select>
          </label>
          <label>
            Status
            <select value={status} onChange={(e) => setStatus(e.target.value)}>
              <option value="corrected">Corrigido</option>
              <option value="review">Revisar</option>
              <option value="mastered">Dominado</option>
            </select>
          </label>
          <h4>Correção detalhada e evidências</h4>
          <DeferredEditor
            editorKey={'detail' + correction}
            label="Adicionar correção detalhada"
            content={detail}
            onChange={setDetail}
            onError={setMessage}
          />
          <label>
            Onde errei
            <textarea value={where} onChange={(e) => setWhere(e.target.value)} />
          </label>
          <label>
            Por que errei
            <textarea value={why} onChange={(e) => setWhy(e.target.value)} />
          </label>
          <h4>Como resolver corretamente</h4>
          <DeferredEditor
            editorKey={'how' + correction}
            label="Adicionar como resolver corretamente"
            content={how}
            onChange={setHow}
            onError={setMessage}
          />
          <button
            disabled={busy}
            className="btn primary"
            onClick={() =>
              void run(async () => {
                await api(`/exercises/attempts/${correction}/corrections`, {
                  method: 'POST',
                  body: JSON.stringify({ assessment, status, detail, where, why, how })
                })
                setCorrection(null)
                if (errors)
                  setHistory((await api<{ attempts: any[] }>('/exercises/errors')).attempts)
                else await open(current)
              })
            }
          >
            Salvar correção
          </button>
        </div>
      )}
    </section>
  )
}
