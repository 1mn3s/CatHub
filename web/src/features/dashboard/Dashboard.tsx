import { useCallback, useEffect, useState } from 'react'
import { Menu, Sun, Moon, RefreshCw } from 'lucide-react'
import { AppSidebar, SidebarProfile } from '../../components/AppSidebar'
import { api } from '../../api'
import { Chart } from './Chart'
import { DonutChart } from './DonutChart'
import './dashboard.css'
type Props = {
  username: string
  theme: 'dark' | 'light'
  onTheme: () => void
  onLegacy: () => void
  onCurriculum: (id?: string) => void
}
export function Dashboard({ username, theme, onTheme, onLegacy, onCurriculum }: Props) {
  const [data, setData] = useState<any>(null),
    [error, setError] = useState(''),
    [loading, setLoading] = useState(true),
    [sidebarOpen, setSidebarOpen] = useState(false),
    [busy, setBusy] = useState(false)
  const [minutes, setMinutes] = useState('30'),
    [context, setContext] = useState(''),
    [note, setNote] = useState(''),
    [goalHours, setGoalHours] = useState('10'),
    [goalExercises, setGoalExercises] = useState('20'),
    [recordTitle, setRecordTitle] = useState(''),
    [recordKind, setRecordKind] = useState('project'),
    [recordStatus, setRecordStatus] = useState('planned'),
    [source, setSource] = useState('')
  const reload = useCallback(async () => {
    setLoading(true)
    try {
      const result: any = await api('/dashboard/stats')
      setData(result)
      if (result.goals.target) {
        setGoalHours(String(result.goals.target.minutes / 60))
        setGoalExercises(String(result.goals.target.exercises))
      }
      setError('')
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Falha ao carregar')
    } finally {
      setLoading(false)
    }
  }, [])
  useEffect(() => {
    void reload()
  }, [reload])
  async function save(path: string, body: object, method = 'POST') {
    setBusy(true)
    try {
      await api(path, { method, body: JSON.stringify(body) })
      await reload()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Falha ao salvar')
    } finally {
      setBusy(false)
    }
  }
  const n = (v: number | null | undefined) =>
    v == null ? '—' : v.toLocaleString('pt-BR', { maximumFractionDigits: 1 })
  const c = data?.counts
  // Keep the important numbers visible; secondary indicators remain available on demand.
  const summaryMetrics = c
    ? [
        ['Horas realizadas registradas', c.performedHours],
        ['Tópicos dominados', c.mastered],
        ['Acertos entre avaliadas (%)', c.accuracy],
        ['Revisões pendentes', c.reviewsPending],
        ['Cursos', c.courses],
        ['Tópicos', c.topics]
      ]
    : []
  const detailMetrics = c
    ? [
        ['Disciplinas', c.subjects],
        ['Módulos', c.modules],
        ['Estudando', c.studying],
        ['Pendentes (inclui revisar/pausa)', c.pending],
        ['Horas planejadas', c.plannedHours],
        ['Respostas registradas', c.answered],
        ['Questões com erros no histórico', c.incorrectQuestions],
        ['Revisões atrasadas', c.reviewsOverdue],
        ['Projetos cadastrados', data.records.filter((r: any) => r.kind === 'project').length],
        [
          'Certificações declaradas',
          data.records.filter((r: any) => r.kind === 'certification').length
        ]
      ]
    : []
  const links = (rows: any[], id = 'id') =>
    rows.length ? (
      rows.map((r) => (
        <button
          type="button"
          className="dash-link"
          key={r[id]}
          onClick={() => onCurriculum(r[id] || undefined)}
        >
          {r.title || 'Contexto removido'}
          {r.updated_at && <small>{new Date(r.updated_at).toLocaleDateString('pt-BR')}</small>}
          {r.priority && <small>{r.priority === 'urgent' ? 'Urgente' : 'Alta'}</small>}
        </button>
      ))
    ) : (
      <p className="dash-empty">Nenhum registro nesta seção.</p>
    )
  return (
    <div className="app-shell dash-shell">
      <AppSidebar
        onOpen={() => setSidebarOpen(true)}
        active="dashboard"
        open={sidebarOpen}
        onClose={() => setSidebarOpen(false)}
        onLibrary={onLegacy}
        onCurriculum={() => onCurriculum()}
        onDashboard={() => setSidebarOpen(false)}
        footer={<SidebarProfile username={username} />}
      >
        <div className="sidebar-help">
          <p>Acompanhe seu ritmo</p>
          <small>Seu progresso, metas e registros de estudo ficam reunidos neste painel.</small>
        </div>
      </AppSidebar>
      <div className="dash-workspace">
        <header className="dash-header">
          <button
            type="button"
            className="icon-btn mobile-only"
            aria-label="Abrir menu"
            aria-controls="app-sidebar"
            aria-expanded={sidebarOpen}
            onClick={() => setSidebarOpen(true)}
          >
            <Menu size={20} />
          </button>
          <span>Visão geral da aprendizagem</span>
          <div>
            <button
              className="icon-btn"
              onClick={() => void reload()}
              aria-label="Atualizar dashboard"
              disabled={loading}
            >
              <RefreshCw size={18} />
            </button>
            <button className="icon-btn" onClick={onTheme} aria-label="Trocar tema">
              {theme === 'dark' ? <Sun size={18} /> : <Moon size={18} />}
            </button>
          </div>
        </header>
        <main id="main-content" tabIndex={-1} className="dash-main" aria-busy={loading}>
          <div className="dash-intro">
            <div>
              <span className="dash-eyebrow">SEUS REGISTROS, SEU RITMO</span>
              <h1>Painel de aprendizagem</h1>
              <p>
                Dados registrados na sua biblioteca. Ausência de dados não é progresso estimado.
              </p>
            </div>
            {data && (
              <small>
                {data.today} · {data.timezone}
              </small>
            )}
          </div>
          {error && (
            <p role="alert" className="dash-error">
              {error}
            </p>
          )}
          {loading && !data && <p role="status">Consultando os registros…</p>}
          {data && (
            <>
              <div className="dash-metrics">
                {summaryMetrics.map(([label, value]) => (
                  <article className="dash-metric" key={String(label)}>
                    <span>{label}</span>
                    <strong>{n(value as number)}</strong>
                  </article>
                ))}
              </div>
              <details className="dash-metrics-more">
                <summary>Ver todos os indicadores</summary>
                <div className="dash-metrics dash-metrics-detail">
                  {detailMetrics.map(([label, value]) => (
                    <article className="dash-metric" key={String(label)}>
                      <span>{label}</span>
                      <strong>{n(value as number)}</strong>
                    </article>
                  ))}
                </div>
              </details>
              <section className="dash-surface">
                <h2>Estudos do dia</h2>
                <p>
                  {n(data.todayPlan.hours)} horas registradas · {data.todayPlan.answered} respostas
                  registradas hoje.
                </p>
                <p>
                  Revisões previstas até hoje. Use o currículo para realizá-las e consultar
                  avaliações.
                </p>
                {links(data.todayPlan.reviews, 'topic_id')}
                <button className="btn primary" onClick={() => onCurriculum()}>
                  Abrir estudos e revisões
                </button>
              </section>
              <div className="dash-charts">
                <Chart
                  title="Progresso por área de conhecimento"
                  unit="%"
                  rows={data.areas.map((r: any) => ({
                    label: r.title,
                    value: r.total ? (100 * r.mastered) / r.total : null
                  }))}
                  empty="Nenhum tópico dominado registrado. Áreas sem tópicos não possuem percentual."
                />
                <Chart
                  title="Horas de estudo por semana"
                  unit=" h"
                  rows={data.weekly.map((r: any) => ({
                    label: 'Semana ' + r.date,
                    value: r.hours
                  }))}
                />
                <Chart
                  title="Evolução de acertos — 30 dias"
                  unit="%"
                  rows={data.accuracy.map((r: any) => ({
                    label: r.date,
                    value: r.percent
                  }))}
                  empty="Nenhuma resposta avaliada neste período."
                />
                <DonutChart
                  title="Tempo registrado por disciplina"
                  unit="h"
                  rows={data.distribution.map((r: any) => ({
                    label: r.title,
                    value: r.hours
                  }))}
                />
                <Chart
                  title="Revisões concluídas e pendentes"
                  rows={[
                    {
                      label: 'Conclusões registradas (histórico)',
                      value: data.reviewChart.completed
                    },
                    {
                      label: 'Planos com próxima data',
                      value: data.reviewChart.pending
                    }
                  ]}
                />
                <Chart
                  title="Atividade registrada — últimos 30 dias"
                  rows={data.activity.map((r: any) => ({
                    label: r.date,
                    value: r.count
                  }))}
                />
              </div>
              <section className="dash-surface">
                <h2>Agenda semanal de revisões e estudo registrado</h2>
                <div className="dash-agenda">
                  {data.agenda.map((d: any) => (
                    <article key={d.date} className={d.date === data.today ? 'is-today' : ''}>
                      <h3>{d.date}</h3>
                      <p>{n(d.hours)} h registradas</p>
                      {d.reviews.length ? (
                        d.reviews.map((r: any) => (
                          <button
                            className="dash-link"
                            key={r.id}
                            onClick={() => onCurriculum(r.topic_id || undefined)}
                          >
                            {r.title || 'Tópico removido'}
                          </button>
                        ))
                      ) : (
                        <small>Sem revisão agendada.</small>
                      )}
                    </article>
                  ))}
                </div>
              </section>
              <section className="dash-surface">
                <h2>Metas mensais · {data.goals.month}</h2>
                {data.goals.target ? (
                  <p>
                    {n(data.goals.hours)} / {n(data.goals.target.minutes / 60)} horas ·{' '}
                    {data.goals.exercises} / {data.goals.target.exercises} respostas
                  </p>
                ) : (
                  <p className="dash-empty">Nenhuma meta definida para este mês.</p>
                )}
                <details>
                  <summary>Definir meta do mês</summary>
                  <div className="dash-form">
                    <label>
                      Meta de horas
                      <input
                        type="number"
                        min="0"
                        value={goalHours}
                        onChange={(e) => setGoalHours(e.target.value)}
                      />
                    </label>
                    <label>
                      Meta de respostas
                      <input
                        type="number"
                        min="0"
                        value={goalExercises}
                        onChange={(e) => setGoalExercises(e.target.value)}
                      />
                    </label>
                    <button
                      className="btn secondary"
                      disabled={busy}
                      onClick={() =>
                        void save(
                          '/dashboard/goals',
                          {
                            month: data.goals.month,
                            minutes: Math.round(Number(goalHours) * 60),
                            exercises: Number(goalExercises)
                          },
                          'PUT'
                        )
                      }
                    >
                      Salvar meta
                    </button>
                  </div>
                </details>
              </section>
              <div className="dash-charts">
                <section className="dash-surface">
                  <h2>Acesso rápido às disciplinas</h2>
                  {links(data.subjects)}
                </section>
                <section className="dash-surface">
                  <h2>Últimas aulas editadas</h2>
                  {links(data.recentLessons)}
                </section>
                <section className="dash-surface">
                  <h2>Prioridades</h2>
                  {links(data.priorities)}
                </section>
                <section className="dash-surface">
                  <h2>Idiomas</h2>
                  {data.languages.length ? (
                    data.languages.map((l: any) => (
                      <button className="dash-link" key={l.id} onClick={() => onCurriculum(l.id)}>
                        {l.title}
                        <small>
                          {l.mastered}/{l.total} tópicos dominados
                        </small>
                      </button>
                    ))
                  ) : (
                    <p className="dash-empty">
                      Nenhuma área com nome Português, Inglês, Alemão ou Japonês cadastrada.
                    </p>
                  )}
                </section>
                <section className="dash-surface">
                  <h2>Exercícios pendentes de correção</h2>
                  {data.pending.length ? (
                    data.pending.map((r: any) => (
                      <button
                        className="dash-link"
                        key={r.id}
                        onClick={() => onCurriculum(r.context_id || undefined)}
                      >
                        {r.title}
                      </button>
                    ))
                  ) : (
                    <p className="dash-empty">Nenhum exercício aguardando avaliação manual.</p>
                  )}
                  {data.pendingAssessments.map((r: any) => (
                    <button className="dash-link" key={r.id} onClick={() => onCurriculum()}>
                      Avaliação de {new Date(r.started_at).toLocaleDateString('pt-BR')}: {r.count}{' '}
                      correções pendentes
                    </button>
                  ))}
                </section>
                <section className="dash-surface">
                  <h2>Projetos e certificações</h2>
                  <p>
                    Registros declarados pelo estudante; não representam certificações verificadas
                    pelo aplicativo.
                  </p>
                  {data.records.length ? (
                    data.records.map((r: any) => (
                      <p key={r.id}>
                        <strong>{r.title}</strong> ·{' '}
                        {r.kind === 'project' ? 'Projeto' : 'Certificação'} ·{' '}
                        {
                          (
                            {
                              planned: 'Planejado',
                              active: 'Em andamento',
                              completed: 'Concluído'
                            } as any
                          )[r.status]
                        }
                        <br />
                        <small>{r.source}</small>
                      </p>
                    ))
                  ) : (
                    <p className="dash-empty">Nenhum projeto ou certificação registrado.</p>
                  )}
                  <details>
                    <summary>Adicionar registro</summary>
                    <div className="dash-form">
                      <label>
                        Título do registro
                        <input
                          value={recordTitle}
                          onChange={(e) => setRecordTitle(e.target.value)}
                          maxLength={160}
                        />
                      </label>
                      <label>
                        Tipo
                        <select value={recordKind} onChange={(e) => setRecordKind(e.target.value)}>
                          <option value="project">Projeto</option>
                          <option value="certification">Certificação</option>
                        </select>
                      </label>
                      <label>
                        Status
                        <select
                          value={recordStatus}
                          onChange={(e) => setRecordStatus(e.target.value)}
                        >
                          <option value="planned">Planejado</option>
                          <option value="active">Em andamento</option>
                          <option value="completed">Concluído</option>
                        </select>
                      </label>
                      <label>
                        Fonte / evidência declarada
                        <input
                          value={source}
                          onChange={(e) => setSource(e.target.value)}
                          maxLength={2000}
                        />
                      </label>
                      <button
                        disabled={busy}
                        className="btn secondary"
                        onClick={() =>
                          void save('/dashboard/records', {
                            title: recordTitle,
                            kind: recordKind,
                            status: recordStatus,
                            source
                          })
                        }
                      >
                        Adicionar registro
                      </button>
                    </div>
                  </details>
                </section>
              </div>
              <section className="dash-surface">
                <h2>Registrar estudo adicional</h2>
                <p>Não inclua tempo já registrado em uma tentativa de exercício.</p>
                <div className="dash-form">
                  <label>
                    Disciplina
                    <select value={context} onChange={(e) => setContext(e.target.value)}>
                      <option value="">Sem disciplina</option>
                      {data.subjects.map((s: any) => (
                        <option key={s.id} value={s.id}>
                          {s.title}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    Minutos estudados
                    <input
                      type="number"
                      min="1"
                      max="1440"
                      value={minutes}
                      onChange={(e) => setMinutes(e.target.value)}
                    />
                  </label>
                  <label>
                    Descrição
                    <input
                      value={note}
                      onChange={(e) => setNote(e.target.value)}
                      maxLength={1000}
                    />
                  </label>
                  <button
                    className="btn primary"
                    disabled={busy}
                    onClick={() =>
                      void save('/dashboard/sessions', {
                        contextId: context || null,
                        minutes: Number(minutes),
                        note,
                        studiedAt: new Date().toISOString()
                      })
                    }
                  >
                    Registrar estudo
                  </button>
                </div>
              </section>
              <details className="dash-surface">
                <summary>Como os números são calculados</summary>
                {Object.entries(data.methodology).map(([key, value]) => (
                  <p key={key}>{String(value)}</p>
                ))}
                <p>
                  Projetos e certificações refletem somente registros declarados. Idiomas são as
                  áreas com os nomes Português, Inglês, Alemão e Japonês. Não inferimos
                  proficiência.
                </p>
              </details>
            </>
          )}
        </main>
      </div>
    </div>
  )
}
