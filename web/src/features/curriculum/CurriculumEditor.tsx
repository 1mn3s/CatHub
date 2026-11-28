import { useCallback, useEffect, useRef, useState } from 'react'
import type { MutableRefObject } from 'react'
import { Save, Link2, X, ExternalLink, Play } from 'lucide-react'
import { EditorPane } from '../../EditorPane'
import { useLearning } from '../learning/LearningContext'
import { api } from '../../api'
import type { NoteDoc, PageMeta } from '../../types'
import type { Detail } from './types'
import { labels, statuses, priorities, difficulties } from './types'

type Props = {
  item: Detail
  pages: PageMeta[]
  guard: MutableRefObject<() => Promise<boolean>>
  onSaved: (item: Detail) => Promise<void>
  onLink: (id: string, remove: boolean) => Promise<void>
  onOpenNote: (id: string) => void
  onError: (message: string) => void
}
export function CurriculumEditor({
  item,
  pages,
  guard,
  onSaved,
  onLink,
  onOpenNote,
  onError
}: Props) {
  const { startQuickSession } = useLearning()
  const [draft, setDraft] = useState(() => ({
    title: item.title,
    description: item.description,
    priority: item.priority,
    difficulty: item.difficulty,
    hours: String(item.estimatedMinutes / 60),
    status: item.status || 'diagnose',
    topicType: item.topicType || 'topic',
    content: item.content
  }))
  const [dirty, setDirty] = useState(false),
    [saving, setSaving] = useState(false),
    [noteId, setNoteId] = useState(''),
    [linkBusy, setLinkBusy] = useState(false)
  const revision = useRef(0),
    inFlight = useRef<Promise<boolean> | null>(null)
  const change = (partial: Partial<typeof draft>) => {
    revision.current++
    setDraft((previous) => ({ ...previous, ...partial }))
    setDirty(true)
  }
  const save = useCallback(async (): Promise<boolean> => {
    if (inFlight.current) {
      const ok = await inFlight.current
      if (!ok) return false
    }
    if (!dirty) return true
    const currentRevision = revision.current
    const work = (async () => {
      setSaving(true)
      try {
        const hours = Number(draft.hours)
        if (!Number.isFinite(hours) || hours < 0 || hours > 10000)
          throw Error('Informe uma carga horária entre 0 e 10 mil horas')
        const payload = {
          title: draft.title,
          description: draft.description,
          priority: draft.priority,
          difficulty: draft.difficulty,
          estimatedMinutes: Math.round(hours * 60),
          ...(item.kind === 'topic' ? { status: draft.status, topicType: draft.topicType } : {}),
          ...(item.kind === 'lesson' ? { content: draft.content } : {})
        }
        const result = await api<{ item: Detail }>(`/curriculum/items/${item.id}`, {
          method: 'PATCH',
          body: JSON.stringify(payload)
        })
        await onSaved(result.item)
        if (revision.current !== currentRevision) {
          onError('Há novas alterações. Salve novamente antes de navegar.')
          return false
        }
        setDirty(false)
        return true
      } catch (error) {
        onError(error instanceof Error ? error.message : 'Falha ao salvar')
        return false
      } finally {
        setSaving(false)
      }
    })()
    inFlight.current = work
    try {
      return await work
    } finally {
      if (inFlight.current === work) inFlight.current = null
    }
  }, [dirty, draft, item.id, item.kind, onError, onSaved])
  useEffect(() => {
    guard.current = save
    return () => {
      guard.current = async () => true
    }
  }, [guard, save])
  useEffect(() => {
    if (!dirty || saving) return
    const hours = Number(draft.hours)
    if (!draft.title.trim() || !Number.isFinite(hours) || hours < 0 || hours > 10000) return
    const timer = window.setTimeout(() => {
      void save()
    }, 1500)
    return () => window.clearTimeout(timer)
  }, [dirty, saving, draft, save])
  useEffect(() => {
    const handler = (event: BeforeUnloadEvent) => {
      if (dirty || inFlight.current) {
        event.preventDefault()
        event.returnValue = ''
      }
    }
    window.addEventListener('beforeunload', handler)
    return () => window.removeEventListener('beforeunload', handler)
  }, [dirty])
  useEffect(() => {
    const keyboard = (event: KeyboardEvent) => {
      if (
        (event.ctrlKey || event.metaKey) &&
        event.key.toLowerCase() === 's' &&
        !document.querySelector('dialog[open]')
      ) {
        event.preventDefault()
        void save()
      }
    }
    window.addEventListener('keydown', keyboard)
    return () => window.removeEventListener('keydown', keyboard)
  }, [save])
  async function link(id: string, remove: boolean) {
    if (!(await save())) return
    setLinkBusy(true)
    try {
      await onLink(id, remove)
      setNoteId('')
    } catch (error) {
      onError(error instanceof Error ? error.message : 'Falha ao vincular nota')
    } finally {
      setLinkBusy(false)
    }
  }
  return (
    <section className="curr-edit-section">
      <div className="curr-kicker" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        <span>
          {labels[item.kind]}
          {item.topicType === 'activity' ? ' · Atividade' : ''}
        </span>
        <button
          type="button"
          className="btn secondary sm curr-quick-study-btn"
          title="Iniciar Pomodoro de 25 min vinculado a este conteúdo"
          onClick={() =>
            void startQuickSession({
              source: 'pomodoro',
              minutes: 25,
              subjectId: item.id,
              subjectTitle: draft.title || item.title
            })
          }
        >
          <Play size={13} /> Estudar agora (25m)
        </button>
      </div>
      <label className="curr-title-label">
        <span className="curr-sr-only">Título</span>
        <input
          className="note-title curr-title"
          aria-label="Título do conteúdo"
          value={draft.title}
          onChange={(event) => change({ title: event.target.value })}
          maxLength={160}
        />
      </label>
      <div className="curr-save-row">
        <span role="status">
          {saving ? 'Salvando…' : dirty ? 'Alterações não salvas' : 'Tudo salvo'} · salve ou navegue
          para salvar
        </span>
        <button
          type="button"
          className="btn primary"
          disabled={saving || !dirty}
          onClick={() => void save()}
        >
          <Save size={16} /> Salvar alterações
        </button>
      </div>
      <details className="curr-options" open={item.kind === 'topic' ? true : undefined}>
        <summary>Objetivo e opções do conteúdo (opcionais)</summary>
        <div className="curr-form curr-metadata">
          <label className="curr-description">
            {item.kind === 'topic' ? 'Objetivo / instruções da atividade' : 'Descrição e objetivos'}
            <textarea
              rows={3}
              value={draft.description}
              onChange={(event) => change({ description: event.target.value })}
              maxLength={10000}
            />
          </label>
          {item.kind === 'topic' && (
            <>
              <label>
                Status
                <select
                  aria-label="Status"
                  value={draft.status}
                  onChange={(event) =>
                    change({ status: event.target.value as typeof draft.status })
                  }
                >
                  {Object.entries(statuses).map(([value, label]) => (
                    <option key={value} value={value}>
                      {label}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Tipo
                <select
                  aria-label="Tipo"
                  value={draft.topicType}
                  onChange={(event) =>
                    change({ topicType: event.target.value as typeof draft.topicType })
                  }
                >
                  <option value="topic">Tópico</option>
                  <option value="activity">Atividade</option>
                </select>
              </label>
            </>
          )}
          <label>
            Prioridade
            <select
              aria-label="Prioridade"
              value={draft.priority}
              onChange={(event) =>
                change({ priority: event.target.value as typeof draft.priority })
              }
            >
              {Object.entries(priorities).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <label>
            Dificuldade
            <select
              aria-label="Dificuldade"
              value={draft.difficulty}
              onChange={(event) =>
                change({ difficulty: event.target.value as typeof draft.difficulty })
              }
            >
              {Object.entries(difficulties).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <label>
            Carga horária estimada (h)
            <input
              type="number"
              min={0}
              max={10000}
              step="any"
              value={draft.hours}
              onChange={(event) => change({ hours: event.target.value })}
            />
          </label>
        </div>
      </details>
      {item.kind === 'lesson' && (
        <>
          <div className="curr-lesson-editor">
            <h2>Conteúdo da aula</h2>
            <EditorPane
              content={draft.content!}
              onChange={(content: NoteDoc) => change({ content })}
              onError={onError}
            />
          </div>
          <section className="curr-linked">
            <h2>
              <Link2 size={18} /> Notas da biblioteca vinculadas
            </h2>
            <p>
              O vínculo mantém a nota original. Editar o conteúdo da aula não altera essas notas.
            </p>
            <div className="curr-link-form">
              <label className="curr-sr-only" htmlFor="curr-link-note">
                Nota existente
              </label>
              <select
                id="curr-link-note"
                value={noteId}
                onChange={(event) => setNoteId(event.target.value)}
              >
                <option value="">Escolha uma nota existente</option>
                {pages
                  .filter((page) => !item.linkedNotes.some((note) => note.id === page.id))
                  .map((page) => (
                    <option key={page.id} value={page.id}>
                      {page.title}
                    </option>
                  ))}
              </select>
              <button
                type="button"
                className="btn secondary"
                disabled={!noteId || linkBusy || saving}
                onClick={() => void link(noteId, false)}
              >
                Vincular
              </button>
            </div>
            {item.linkedNotes.map((note) => (
              <div key={note.id} className="curr-linked-row">
                <button type="button" onClick={() => onOpenNote(note.id)}>
                  <ExternalLink size={16} />
                  {note.title}
                </button>
                <button
                  type="button"
                  className="icon-btn"
                  aria-label={`Desvincular ${note.title}`}
                  disabled={linkBusy || saving}
                  onClick={() => void link(note.id, true)}
                >
                  <X size={16} />
                </button>
              </div>
            ))}
          </section>
        </>
      )}
    </section>
  )
}
