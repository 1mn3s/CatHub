import { useEffect, useState } from 'react'
import { api } from '../../api'
export function DocumentRelations({
  id,
  pageIds,
  onChanged
}: {
  id: string
  pageIds: string[]
  onChanged: () => Promise<void>
}) {
  const [pages, setPages] = useState<{ id: string; title: string }[]>([]),
    [selected, setSelected] = useState(pageIds),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false)
  useEffect(() => {
    setSelected(pageIds)
    void api<{ pages: typeof pages }>('/pages')
      .then((r) => setPages(r.pages))
      .catch((e) => setError(e.message))
  }, [id])
  return (
    <details>
      <summary>Páginas relacionadas</summary>
      <p>
        Documentos com relações não podem ser excluídos definitivamente. Uma cópia é compartilhada
        entre as páginas marcadas.
      </p>
      {pages.map((p) => (
        <label key={p.id}>
          <input
            type="checkbox"
            checked={selected.includes(p.id)}
            onChange={(e) =>
              setSelected((v) => (e.target.checked ? [...v, p.id] : v.filter((id) => id !== p.id)))
            }
          />
          {p.title}
        </label>
      ))}
      <button
        className="btn"
        disabled={busy || selected.length > 100}
        onClick={() => {
          setBusy(true)
          void api(`/knowledge/documents/${id}/links`, {
            method: 'PUT',
            body: JSON.stringify({ pageIds: selected })
          })
            .then(onChanged)
            .catch((e) => setError(e.message))
            .finally(() => setBusy(false))
        }}
      >
        Salvar relações
      </button>
      {error && <p role="alert">{error}</p>}
    </details>
  )
}
