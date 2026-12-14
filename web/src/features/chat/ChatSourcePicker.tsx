import { useEffect, useState } from 'react'
import { api } from '../../api'
import { Dialog } from '../../components/Dialog'
import { useCatChat } from './ChatContext'
import type { SourcePreview } from './types'
import '../knowledge/knowledge.css'
export function ChatSourcePicker({ onClose }: { onClose: () => void }) {
  const chat = useCatChat(),
    [items, setItems] = useState<{ key: string; title: string }[]>([]),
    [pages, setPages] = useState<{ id: string; title: string }[]>([]),
    [ids, setIds] = useState<string[]>([]),
    [query, setQuery] = useState(''),
    [folder, setFolder] = useState(''),
    [maxChars, setMaxChars] = useState(200),
    [preview, setPreview] = useState<SourcePreview | null>(null),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [docOffset, setDocOffset] = useState(0),
    [hasMore, setHasMore] = useState(false)
  useEffect(() => {
    void Promise.all([
      api<{ pages: typeof pages }>('/pages'),
      api<{ documents: { id: string; title: string }[]; total: number }>(
        '/knowledge/documents?limit=100'
      )
    ])
      .then(([p, d]) => {
        setPages(p.pages)
        setItems([
          ...p.pages.map((p) => ({ key: 'note:' + p.id, title: 'Página: ' + p.title })),
          ...d.documents.map((d) => ({ key: 'document:' + d.id, title: 'Documento: ' + d.title }))
        ])
        setHasMore(d.total > 100)
        setDocOffset(d.documents.length)
      })
      .catch((e) => setError(e.message))
  }, [])
  async function run(fn: () => Promise<void>) {
    setBusy(true)
    setError('')
    try {
      await fn()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Falha nas fontes')
    } finally {
      setBusy(false)
    }
  }
  return (
    <Dialog
      labelledBy="chat-sources-title"
      className="intelligence-dialog"
      onClose={onClose}
      busy={busy}
    >
      <div className="modal-heading">
        <h2 id="chat-sources-title">Usar fontes do Cat Study</h2>
        <button className="btn" disabled={busy} onClick={onClose}>
          Fechar fontes
        </button>
      </div>
      <p>
        Selecione, confira os trechos e aprove. O envio só ocorre na próxima geração autorizada.
        Capturas são dados não confiáveis; respostas do modelo não são verificadas.
      </p>
      <label>
        Pesquisar dentro das fontes selecionadas
        <input
          value={query}
          maxLength={200}
          onChange={(e) => {
            setQuery(e.target.value)
            setPreview(null)
          }}
        />
      </label>
      <label>
        Pasta ou coleção de páginas
        <select
          value={folder}
          onChange={(e) => {
            setFolder(e.target.value)
            setPreview(null)
          }}
        >
          <option value="">Somente seleção manual</option>
          {pages.map((p) => (
            <option value={p.id} key={p.id}>
              {p.title}
            </option>
          ))}
        </select>
      </label>
      <fieldset>
        <legend>Páginas e documentos</legend>
        {items
          .filter(
            (i) =>
              !query || i.title.toLowerCase().includes(query.toLowerCase()) || ids.includes(i.key)
          )
          .map((i) => (
            <label key={i.key}>
              <input
                type="checkbox"
                checked={ids.includes(i.key)}
                onChange={(e) => {
                  setIds((v) => (e.target.checked ? [...v, i.key] : v.filter((id) => id !== i.key)))
                  setPreview(null)
                }}
              />
              {i.title}
            </label>
          ))}
      </fieldset>
      {hasMore && (
        <button
          className="btn"
          disabled={busy}
          onClick={() =>
            void run(async () => {
              const d = await api<{ documents: { id: string; title: string }[]; total: number }>(
                `/knowledge/documents?limit=100&offset=${docOffset}`
              )
              setItems((v) => [
                ...v,
                ...d.documents.map((d) => ({
                  key: 'document:' + d.id,
                  title: 'Documento: ' + d.title
                }))
              ])
              setDocOffset((v) => v + d.documents.length)
              setHasMore(docOffset + d.documents.length < d.total)
            })
          }
        >
          Carregar mais documentos
        </button>
      )}
      <label>
        Caracteres por trecho (100–1200)
        <input
          type="number"
          min={100}
          max={1200}
          value={maxChars}
          onChange={(e) => {
            setMaxChars(Number(e.target.value))
            setPreview(null)
          }}
        />
      </label>
      <button
        className="btn"
        disabled={busy || (!ids.length && !folder)}
        onClick={() =>
          void run(async () =>
            setPreview(
              await api<SourcePreview>('/knowledge/sources/preview', {
                method: 'POST',
                body: JSON.stringify({ ids, folder: folder || undefined, query, maxChars })
              })
            )
          )
        }
      >
        Visualizar trechos que serão enviados
      </button>
      {error && <p role="alert">{error}</p>}
      {preview && (
        <>
          <p>
            {preview.characters} caracteres de trechos. Ajuste a seleção ou o perfil de contexto se
            o modelo não comportar o envio.
          </p>
          {preview.sources.map((s) => (
            <section key={s.key}>
              <h3>
                [{s.key}] {s.title}
              </h3>
              <pre style={{ whiteSpace: 'pre-wrap', fontFamily: 'var(--font-ui)' }}>
                {s.excerpt}
              </pre>
            </section>
          ))}
          <button
            className="btn primary"
            disabled={busy}
            onClick={() => {
              chat.setSourcePreview(preview)
              onClose()
            }}
          >
            Aprovar estes trechos para a próxima geração
          </button>
        </>
      )}
      <button
        className="btn"
        disabled={busy}
        onClick={() => {
          chat.setSourcePreview(null)
          onClose()
        }}
      >
        Remover todas as fontes da conversa
      </button>
    </Dialog>
  )
}
