import { useEffect, useState } from 'react'
import { api } from '../../api'
import type { Page } from '../../api'
import { Dialog } from '../../components/Dialog'
import './knowledge.css'
type Revision = {
  id: string
  kind: string
  createdAt: string
  title: string
  plain_text: string
  content: Page['content']
  tags_json: string
  pinned: number
}
export function KnowledgeDialog({
  page,
  onClose,
  onChanged
}: {
  page: Page | null
  onClose: () => void
  onChanged: () => Promise<void>
}) {
  const [current, setCurrent] = useState(page)
  const [items, setItems] = useState<Revision[]>([])
  const [trash, setTrash] = useState<(Page & { deleted_at: string })[]>([])
  const [selected, setSelected] = useState<Revision | null>(null)
  const [busy, setBusy] = useState(false),
    [error, setError] = useState('')
  async function load() {
    if (page) {
      const [p, r] = await Promise.all([
        api<{ page: Page }>(`/pages/${page.id}`),
        api<{ revisions: Revision[] }>(`/pages/${page.id}/revisions`)
      ])
      setCurrent(p.page)
      setItems(r.revisions)
    } else setTrash((await api<{ pages: (Page & { deleted_at: string })[] }>('/trash')).pages)
  }
  useEffect(() => {
    void load().catch((e) => setError(e.message))
  }, [])
  async function run(action: () => Promise<unknown>) {
    setBusy(true)
    setError('')
    try {
      await action()
      setSelected(null)
      await load()
      await onChanged()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Falha na operação')
    } finally {
      setBusy(false)
    }
  }
  return (
    <Dialog labelledBy="knowledge-title" className="knowledge-dialog" busy={busy} onClose={onClose}>
      <div className="modal-heading">
        <h2 id="knowledge-title">{page ? 'Histórico da página' : 'Lixeira'}</h2>
        <button className="btn" disabled={busy} onClick={onClose}>
          Fechar
        </button>
      </div>
      {error && <p role="alert">{error}</p>}
      {page && current ? (
        <>
          <button
            className="btn"
            disabled={busy}
            onClick={() =>
              void run(() =>
                api(`/pages/${page.id}/revisions`, {
                  method: 'POST',
                  body: JSON.stringify({ expectedUpdatedAt: current.updatedAt })
                })
              )
            }
          >
            Criar revisão manual
          </button>
          <div className="knowledge-list">
            {items.map((r) => (
              <button
                className="option-line"
                disabled={busy}
                key={r.id}
                onClick={() => setSelected(r)}
              >
                {new Date(r.createdAt).toLocaleString()} · {({manual:'Manual',periodic:'Automatica',recovery:'Recuperacao',trash:'Lixeira',imported:'Importada'} as Record<string,string>)[r.kind] || 'Revisao'} · {r.title}
              </button>
            ))}
            {!items.length && <p>Nenhuma revisão salva.</p>}
          </div>
          {selected && (
            <>
              <div className="knowledge-compare">
                <section>
                  <h3>Revisão: {selected.title}</h3>
                  <pre>{selected.plain_text}</pre>
                  <p>
                    Etiquetas: {selected.tags_json} · Fixada: {selected.pinned ? 'Sim' : 'Não'}
                  </p>
                  <details>
                    <summary>Documento Tiptap</summary>
                    <pre>{JSON.stringify(selected.content, null, 2)}</pre>
                  </details>
                </section>
                <section>
                  <h3>Atual: {current.title}</h3>
                  <pre>{current.plainText}</pre>
                  <p>
                    Etiquetas: {current.tags.join(', ')} · Fixada: {current.pinned ? 'Sim' : 'Não'}
                  </p>
                  <details>
                    <summary>Documento Tiptap</summary>
                    <pre>{JSON.stringify(current.content, null, 2)}</pre>
                  </details>
                </section>
              </div>
              <button
                className="btn primary"
                disabled={busy}
                onClick={() => {
                  if (
                    confirm('Restaurar esta revisão? O estado atual será preservado no histórico.')
                  )
                    void run(() =>
                      api(`/pages/${page.id}/revisions/${selected.id}/restore`, {
                        method: 'POST',
                        body: JSON.stringify({ expectedUpdatedAt: current.updatedAt })
                      })
                    )
                }}
              >
                Restaurar revisão
              </button>
            </>
          )}
        </>
      ) : (
        <>
          <p>
            Restaurar recupera o grupo de páginas enviado à lixeira junto. Anexos são preservados.
          </p>
          {trash.map((p) => (
            <div key={p.id} className="knowledge-trash-row">
              <span>
                {p.title} · {new Date(p.deleted_at).toLocaleString()}
              </span>
              <button
                className="btn"
                disabled={busy}
                onClick={() => void run(() => api(`/trash/${p.id}/restore`, { method: 'POST' }))}
              >
                Restaurar
              </button>
              <button
                className="btn danger"
                disabled={busy}
                onClick={() => {
                  const confirmation = prompt(
                    'Excluir esta página e todas as subpáginas definitivamente? Digite EXCLUIR.'
                  )
                  if (confirmation === 'EXCLUIR')
                    void run(() =>
                      api(`/trash/${p.id}`, {
                        method: 'DELETE',
                        body: JSON.stringify({ confirmation })
                      })
                    )
                }}
              >
                Excluir definitivamente
              </button>
            </div>
          ))}
          {!trash.length && <p>Lixeira vazia.</p>}
        </>
      )}
    </Dialog>
  )
}
