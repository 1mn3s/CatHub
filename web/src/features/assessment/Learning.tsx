import { useEffect, useState } from 'react'
import { api } from '../../api'
import { EditorPane } from '../../EditorPane'
import { View } from '../exercises/Exercises'
import type { Item } from '../curriculum/types'
import type { NoteDoc } from '../../types'
const empty = (): NoteDoc => ({ type: 'doc', content: [{ type: 'paragraph' }] })
function RunItem({
  item,
  run,
  reload,
  error
}: {
  item: any
  run: any
  reload: (r: any) => void
  error: (s: string) => void
}) {
  const [content, setContent] = useState<NoteDoc>(item.answer?.content || empty()),
    [selection, setSelection] = useState(String(item.answer?.selection ?? '')),
    [score, setScore] = useState(String(item.score ?? 0)),
    [feedback, setFeedback] = useState(''),
    [busy, setBusy] = useState(false)
  const objective = ['choice', 'boolean'].includes(item.question.type)
  async function save(grade = false) {
    setBusy(true)
    try {
      const result = await api<any>(
        `/learning/runs/${run.id}/items/${item.id}${grade ? '/grade' : ''}`,
        {
          method: grade ? 'POST' : 'PUT',
          body: JSON.stringify(
            grade
              ? { score: Number(score), feedback }
              : {
                  content,
                  selection: selection === '' ? null : Number(selection)
                }
          )
        }
      )
      if (grade) reload(result)
      else {
        error('Resposta salva')
        reload(await api('/learning/runs/' + run.id))
      }
    } catch (e) {
      error(e instanceof Error ? e.message : 'Falha')
    } finally {
      setBusy(false)
    }
  }
  return (
    <article className="surface-section" style={{ marginTop: 16 }}>
      <h3>
        {item.position + 1}. {item.question.title}
      </h3>
      <View doc={item.question.prompt} />
      {!run.finished_at ? (
        <>
          {objective && (
            <label>
              Alternativa
              <select
                aria-label="Alternativa da avaliação"
                value={selection}
                onChange={(e) => setSelection(e.target.value)}
              >
                <option value="">Selecione</option>
                {item.question.options.map((o: string, i: number) => (
                  <option key={i} value={i}>
                    {o}
                  </option>
                ))}
              </select>
            </label>
          )}
          <EditorPane content={content} onChange={setContent} onError={error} />
          <button disabled={busy} className="btn primary" onClick={() => void save()}>
            Salvar resposta
          </button>
        </>
      ) : (
        <>
          <h4>Resposta registrada</h4>
          {item.answer?.selection != null && <p>{item.question.options[item.answer.selection]}</p>}
          {item.answer?.content && <View doc={item.answer.content} />}
          <p>Nota: {item.score === null ? 'Pendente de avaliação manual' : item.score}</p>
          <h4>Resposta esperada</h4>
          {objective && <p>{item.question.options[item.question.correctIndex]}</p>}
          <View doc={item.question.expected} />
          <h4>Explicação</h4>
          <View doc={item.question.solution} />
          {!objective && (
            <div className="curr-form">
              <label>
                Nota manual (0 a 1)
                <input
                  type="number"
                  min="0"
                  max="1"
                  step="0.1"
                  value={score}
                  onChange={(e) => setScore(e.target.value)}
                />
              </label>
              <label>
                Feedback
                <textarea value={feedback} onChange={(e) => setFeedback(e.target.value)} />
              </label>
              <button disabled={busy} className="btn secondary" onClick={() => void save(true)}>
                Registrar avaliação manual
              </button>
              {item.grades.map((g: any) => (
                <p key={g.id}>
                  {g.created_at} · {g.score} · {g.feedback}
                </p>
              ))}
            </div>
          )}
        </>
      )}
    </article>
  )
}
function Review({
  plan,
  onDone,
  error
}: {
  plan: any
  onDone: () => Promise<void>
  error: (s: string) => void
}) {
  const [result, setResult] = useState('80'),
    [eventId, setEvent] = useState(() => crypto.randomUUID()),
    [busy, setBusy] = useState(false)
  return (
    <div className="curr-form surface-section">
      <strong>{plan.title}</strong>
      <span>Prevista: {plan.due || 'Ciclo concluído'}</span>
      {plan.due && (
        <>
          <label>
            Resultado da revisão (%)
            <input
              type="number"
              min="0"
              max="100"
              value={result}
              onChange={(e) => setResult(e.target.value)}
            />
          </label>
          <button
            disabled={busy}
            className="btn secondary"
            onClick={() => {
              setBusy(true)
              void api('/learning/reviews/' + plan.id + '/complete', {
                method: 'POST',
                body: JSON.stringify({ eventId, result: Number(result) })
              })
                .then(async () => {
                  setEvent(crypto.randomUUID())
                  await onDone()
                })
                .catch((e) => error(e.message))
                .finally(() => setBusy(false))
            }}
          >
            Concluir revisão (somente na data ou após)
          </button>
        </>
      )}
    </div>
  )
}
export function Learning({ items, onChange }: { items: Item[]; onChange?: () => Promise<void> }) {
  const [templates, setTemplates] = useState<any[]>([]),
    [dashboard, setDashboard] = useState<any>(null),
    [questions, setQuestions] = useState<any[]>([]),
    [run, setRun] = useState<any>(null),
    [message, setMessage] = useState(''),
    [busy, setBusy] = useState(false),
    [title, setTitle] = useState('Simulado'),
    [context, setContext] = useState(''),
    [count, setCount] = useState('5'),
    [minutes, setMinutes] = useState(''),
    [selected, setSelected] = useState<string[]>([]),
    [type, setType] = useState(''),
    [difficulty, setDifficulty] = useState(''),
    [tag, setTag] = useState(''),
    [topicFilter, setTopicFilter] = useState(''),
    [intervals, setIntervals] = useState('1,7,30,90'),
    [zone, setZone] = useState('America/Sao_Paulo'),
    [topic, setTopic] = useState(''),
    [status, setStatus] = useState('review'),
    [clock, setClock] = useState(Date.now())
  async function load() {
    const [a, d, q] = await Promise.all([
      api<any>('/learning/assessments'),
      api<any>('/learning/dashboard'),
      api<any>('/exercises')
    ])
    setTemplates(a.assessments)
    setDashboard(d)
    setQuestions(q.exercises)
    setIntervals(d.settings.intervals.join(','))
    setZone(d.settings.timezone)
    await onChange?.()
  }
  useEffect(() => {
    void load().catch((e) => setMessage(e.message))
  }, [])
  useEffect(() => {
    if (!run || run.finished_at || !run.deadline) return
    const timer = window.setInterval(() => {
      setClock(Date.now())
      if (Date.now() >= Date.parse(run.deadline))
        void api('/learning/runs/' + run.id)
          .then(setRun)
          .catch((e: any) => setMessage(e.message))
    }, 1000)
    return () => window.clearInterval(timer)
  }, [run?.id, run?.finished_at, run?.deadline])
  async function action(work: () => Promise<void>) {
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
  const name = (id: string) => items.find((i) => i.id === id)?.title || 'Tópico removido'
  return (
    <section className="surface-section learning-module" style={{ marginTop: 25 }}>
      <h2>Avaliações e revisão espaçada</h2>
      <p>
        Meta sugerida: 80%. Resultados de simulados não equivalem a certificação profissional.
        Revisão por regras, sem IA.
      </p>
      {message && <p role="status">{message}</p>}
      <details>
        <summary>Criar avaliação / simulado</summary>
        <div className="curr-form">
          <label>
            Título
            <input value={title} onChange={(e) => setTitle(e.target.value)} />
          </label>
          <label>
            Disciplina, curso ou módulo
            <select value={context} onChange={(e) => setContext(e.target.value)}>
              <option value="">Selecione</option>
              {items
                .filter((i) => ['subject', 'course', 'module'].includes(i.kind))
                .map((i) => (
                  <option key={i.id} value={i.id}>
                    {i.title}
                  </option>
                ))}
            </select>
          </label>
          <label>
            Quantidade
            <input
              type="number"
              min="1"
              max="100"
              value={count}
              onChange={(e) => setCount(e.target.value)}
            />
          </label>
          <label>
            Limite em minutos (vazio = sem limite)
            <input
              type="number"
              min="1"
              value={minutes}
              onChange={(e) => setMinutes(e.target.value)}
            />
          </label>
          <label>
            Dificuldade
            <select value={difficulty} onChange={(e) => setDifficulty(e.target.value)}>
              <option value="">Todas</option>
              {['beginner', 'intermediate', 'advanced'].map((v) => (
                <option key={v}>{v}</option>
              ))}
            </select>
          </label>
          <label>
            Tipo
            <select value={type} onChange={(e) => setType(e.target.value)}>
              <option value="">Todos</option>
              {['choice', 'boolean', 'short', 'essay', 'code', 'math', 'image'].map((v) => (
                <option key={v}>{v}</option>
              ))}
            </select>
          </label>
          <label>
            Tag
            <input value={tag} onChange={(e) => setTag(e.target.value)} />
          </label>
          <label>
            Tópico
            <select value={topicFilter} onChange={(e) => setTopicFilter(e.target.value)}>
              <option value="">Todos</option>
              {items
                .filter((i) => i.kind === 'topic')
                .map((i) => (
                  <option key={i.id} value={i.id}>
                    {i.title}
                  </option>
                ))}
            </select>
          </label>
          <label>
            Seleção manual opcional (senão usa filtros)
            <select
              multiple
              value={selected}
              onChange={(e) => setSelected(Array.from(e.target.selectedOptions, (o) => o.value))}
            >
              {questions
                .filter((q) => !q.archived)
                .map((q) => (
                  <option key={q.id} value={q.id}>
                    {q.title}
                  </option>
                ))}
            </select>
          </label>
          <p>
            A quantidade e os filtros são validados no escopo escolhido, incluindo seus
            descendentes.
          </p>
          <button
            disabled={busy}
            className="btn primary"
            onClick={() =>
              void action(async () => {
                await api('/learning/assessments', {
                  method: 'POST',
                  body: JSON.stringify({
                    title,
                    contextId: context,
                    count: Number(count),
                    minutes: minutes ? Number(minutes) : null,
                    filters: { type, difficulty, tag, topicId: topicFilter },
                    ...(selected.length ? { questionIds: selected } : {})
                  })
                })
                await load()
              })
            }
          >
            Criar avaliação
          </button>
        </div>
      </details>
      <h3>Avaliações disponíveis</h3>
      {templates.map((t) => (
        <div key={t.id} className="curr-actions">
          <strong>{t.title}</strong>
          <button
            disabled={busy}
            className="btn secondary"
            onClick={() =>
              void action(async () =>
                setRun(
                  await api('/learning/assessments/' + t.id + '/start', {
                    method: 'POST'
                  })
                )
              )
            }
          >
            Iniciar nova tentativa
          </button>
        </div>
      ))}
      {run && (
        <>
          <h3>Tentativa iniciada em {run.started_at}</h3>
          {run.deadline && !run.finished_at && (
            <p>
              Tempo restante: {Math.max(0, Math.ceil((Date.parse(run.deadline) - clock) / 1000))}{' '}
              segundos
            </p>
          )}
          {!run.finished_at && (
            <>
              <p>Salve cada resposta antes de encerrar. Itens não respondidos recebem zero.</p>
              <button
                disabled={busy}
                className="btn primary"
                onClick={() =>
                  void action(async () => {
                    setRun(
                      await api('/learning/runs/' + run.id + '/finish', {
                        method: 'POST'
                      })
                    )
                    await load()
                  })
                }
              >
                Encerrar tentativa
              </button>
            </>
          )}
          {run.summary && (
            <>
              <h4>
                {run.summary.percent.toFixed(1)}%{' '}
                {run.summary.final
                  ? run.summary.passed
                    ? '· Meta atingida'
                    : '· Abaixo da meta'
                  : '· Provisório: avaliações manuais pendentes'}
              </h4>
              {run.summary.topics.map((t: any) => (
                <p key={t.topicId}>
                  {name(t.topicId)}: {t.percent.toFixed(1)}% acertos, {t.errorPercent.toFixed(1)}%
                  erros, {t.pending} pendentes
                </p>
              ))}
            </>
          )}
          {run.items.map((item: any) => (
            <RunItem
              key={item.id}
              item={item}
              run={run}
              reload={(r) => {
                setRun(r)
                void load()
              }}
              error={setMessage}
            />
          ))}
        </>
      )}
      {dashboard && (
        <>
          <h3>Histórico de avaliações</h3>
          {dashboard.history.map((h: any) => (
            <p key={h.id}>
              <button
                className="btn secondary"
                onClick={() => void action(async () => setRun(await api('/learning/runs/' + h.id)))}
              >
                {h.title} · {h.started_at} ·{' '}
                {h.summary ? h.summary.percent.toFixed(1) + '%' : 'Em andamento'}
              </button>
            </p>
          ))}
          <h3>Evolução por disciplina</h3>
          {dashboard.evolution.map((e: any) => (
            <div key={e.subjectId}>
              <strong>{e.title}</strong>
              {e.points.map((p: any) => (
                <p key={p.runId}>
                  {p.date}: {p.percent === null ? 'Em andamento' : p.percent.toFixed(1) + '%'}{' '}
                  {p.pending ? '(provisório)' : ''}
                </p>
              ))}
            </div>
          ))}
          <h3>Pontos fracos</h3>
          {dashboard.weakPoints.map((p: any, i: number) => (
            <p key={i}>
              {name(p.topicId)} · {p.percent.toFixed(1)}%
            </p>
          ))}
          <h3>Revisões vencidas</h3>
          {dashboard.overdue.map((p: any) => (
            <Review key={p.id} plan={p} onDone={load} error={setMessage} />
          ))}
          <h3>Revisões de hoje ({dashboard.today})</h3>
          {dashboard.todayReviews.map((p: any) => (
            <Review key={p.id} plan={p} onDone={load} error={setMessage} />
          ))}
          <h3>Próximas revisões</h3>
          {dashboard.upcoming.map((p: any) => (
            <p key={p.id}>
              {p.title} · {p.due}
            </p>
          ))}
          <details>
            <summary>Histórico de revisões</summary>
            {dashboard.events.map((e: any) => (
              <p key={e.id}>
                {e.scheduled} → realizada {e.performed} · {e.result}% · próxima{' '}
                {e.next_due || 'Ciclo concluído'}
              </p>
            ))}
          </details>
          <div className="curr-form">
            <h3>Intervalos e domínio</h3>
            <label>
              Offsets em dias desde o início do ciclo
              <input value={intervals} onChange={(e) => setIntervals(e.target.value)} />
            </label>
            <label>
              Fuso horário
              <input value={zone} onChange={(e) => setZone(e.target.value)} />
            </label>
            <button
              disabled={busy}
              className="btn secondary"
              onClick={() =>
                void action(async () => {
                  await api('/learning/settings', {
                    method: 'PUT',
                    body: JSON.stringify({
                      intervals: intervals.split(',').map(Number),
                      timezone: zone
                    })
                  })
                  await load()
                })
              }
            >
              Salvar intervalos (próximas etapas)
            </button>
            <label>
              Tópico
              <select value={topic} onChange={(e) => setTopic(e.target.value)}>
                <option value="">Selecione</option>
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
              disabled={busy || !topic}
              className="btn secondary"
              onClick={() =>
                void action(async () => {
                  await api('/learning/reviews', {
                    method: 'POST',
                    body: JSON.stringify({ topicId: topic })
                  })
                  await load()
                })
              }
            >
              Agendar revisão sem duplicar
            </button>
            <label>
              Domínio manual
              <select value={status} onChange={(e) => setStatus(e.target.value)}>
                {[
                  ['diagnose', 'A diagnosticar'],
                  ['studying', 'Estudando'],
                  ['mastered', 'Dominado'],
                  ['review', 'Revisar'],
                  ['paused', 'Em pausa']
                ].map(([v, l]) => (
                  <option key={v} value={v}>
                    {l}
                  </option>
                ))}
              </select>
            </label>
            <button
              disabled={busy || !topic}
              className="btn secondary"
              onClick={() =>
                void action(async () => {
                  await api('/learning/topics/' + topic + '/mastery', {
                    method: 'PUT',
                    body: JSON.stringify({ status })
                  })
                  await load()
                  setMessage('Domínio manual registrado; prevalece sobre evidências automáticas.')
                })
              }
            >
              Aplicar domínio manual
            </button>
          </div>
        </>
      )}
    </section>
  )
}
