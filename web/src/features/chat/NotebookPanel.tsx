import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { BookOpen, CheckSquare, FileCode2, FilePlus2, FileText, LoaderCircle, RefreshCw, Search, Square, Trash2, Upload, X } from 'lucide-react'
import { api } from '../../api'
import type { PageMeta } from '../../types'
import { useAI } from '../ai/AIContext'
import { Dialog } from '../../components/Dialog'
import './notebooks.css'

type Summary = { id: string; title: string; sourceCount: number }
type Source = { id: string; title: string; kind: string; enabled: boolean; status: string; charCount: number; chunkCount: number; progress: number; semanticStatus: string; error: string; originalId: string | null }
type Notebook = { id: string; title: string; embeddingEndpoint: string; embeddingModel: string; sources: Source[] }
type SearchHit = { id: string; title: string; page: number | null; line: number; url: string; quote: string }
type SearchResponse = { sources?: Array<{ id: string; title: string; snippet?: string; citations?: SearchHit[] }>; notice?: string }
const statusNames: Record<string, string> = { queued: 'Na fila', indexing: 'Processando', ready: 'Pronto', error: 'Falha', blocked: 'Bloqueado', off: 'Desativado' }

function sourceIcon(kind: string) {
  if (kind === 'pdf' || kind === 'document') return <FileText size={13} className="notebook-kind-icon" />
  if (kind === 'note') return <BookOpen size={13} className="notebook-kind-icon" />
  return <FileCode2 size={13} className="notebook-kind-icon" />
}

export function NotebookPanel({ pages }: { pages: PageMeta[] }) {
  const ai = useAI()
  const [items, setItems] = useState<Summary[]>([])
  const [book, setBook] = useState<Notebook | null>(null)
  const [title, setTitle] = useState('')
  const [rename, setRename] = useState('')
  const [sourceTitle, setSourceTitle] = useState('')
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const [adding, setAdding] = useState(false)
  const [dragOver, setDragOver] = useState(false)
  const [sourceFilter, setSourceFilter] = useState('')
  const [searchQuery, setSearchQuery] = useState('')
  const [searching, setSearching] = useState(false)
  const [searchHits, setSearchHits] = useState<SearchHit[] | null>(null)
  const [searchNotice, setSearchNotice] = useState('')
  const [libraryId, setLibraryId] = useState('')
  const [documents, setDocuments] = useState<Array<{ id: string; title: string }>>([])
  const [embeddingModel, setEmbeddingModel] = useState('')
  const [embeddingEndpoint, setEmbeddingEndpoint] = useState('http://127.0.0.1:11434')
  const operation = useRef<AbortController | null>(null)
  const mutationRevision = useRef(0)
  const selection = useRef(ai.notebookId)
  selection.current = ai.notebookId

  const needsPolling = useMemo(() => {
    if (!book) return false
    return book.sources.some(s =>
      s.status === 'queued' || s.status === 'indexing' ||
      (Boolean(book.embeddingModel) && (s.semanticStatus === 'queued' || s.semanticStatus === 'indexing'))
    )
  }, [book])

  const filteredSources = useMemo(() => {
    if (!book) return []
    const q = sourceFilter.trim().toLowerCase()
    if (!q) return book.sources
    return book.sources.filter(s => s.title.toLowerCase().includes(q))
  }, [book, sourceFilter])

  const refreshList = useCallback(async () => {
    const data = await api<{ notebooks: Summary[] }>('/notebooks')
    setItems(data.notebooks)
  }, [])
  useEffect(() => {
    let alive = true
    api<{ notebooks: Summary[] }>('/notebooks').then(data => { if (alive) setItems(data.notebooks) }).catch(err => { if (alive) setError(String(err.message)) })
    return () => { alive = false; operation.current?.abort() }
  }, [])
  useEffect(() => {
    const id = ai.notebookId
    setBook(null)
    setSourceFilter('')
    setSearchQuery('')
    setSearchHits(null)
    setSearchNotice('')
    if (!id) return
    let alive = true, running = false, initialized = false
    const refresh = async () => {
      if (running) return
      running = true
      const revision = mutationRevision.current
      try {
        const data = await api<{ notebook: Notebook }>(`/notebooks/${id}`)
        if (!alive || revision !== mutationRevision.current || operation.current) return
        setBook(data.notebook)
        if (!initialized) {
          initialized = true
          setRename(data.notebook.title)
          setEmbeddingModel(data.notebook.embeddingModel)
          setEmbeddingEndpoint(data.notebook.embeddingEndpoint || 'http://127.0.0.1:11434')
        }
      } catch (err) { if (alive) setError(err instanceof Error ? err.message : 'Falha ao carregar caderno') }
      finally { running = false }
    }
    void refresh()
    const onFocus = () => { void refresh() }
    window.addEventListener('focus', onFocus)
    return () => { alive = false; window.removeEventListener('focus', onFocus) }
  }, [ai.notebookId])

  useEffect(() => {
    const id = ai.notebookId
    if (!id || !needsPolling) return
    let alive = true, running = false
    const timer = window.setInterval(async () => {
      if (running || operation.current) return
      running = true
      const revision = mutationRevision.current
      try {
        const data = await api<{ notebook: Notebook }>(`/notebooks/${id}`)
        if (alive && revision === mutationRevision.current && !operation.current) setBook(data.notebook)
      } catch { /* silent during background poll */ }
      finally { running = false }
    }, 1500)
    return () => { alive = false; window.clearInterval(timer) }
  }, [ai.notebookId, needsPolling])

  useEffect(() => {
    if (!adding) return
    let alive = true
    void api<{ documents: Array<{ id: string; title: string }> }>('/knowledge/documents')
      .then(data => { if (alive) setDocuments(data.documents) })
      .catch(err => { if (alive) setError(err instanceof Error ? err.message : 'Falha ao listar documentos') })
    return () => { alive = false }
  }, [adding])

  async function work(task: (signal: AbortSignal) => Promise<void>) {
    if (operation.current) return
    const controller = new AbortController()
    mutationRevision.current++
    operation.current = controller
    setBusy(true); setError('')
    try { await task(controller.signal) }
    catch (err) { if (!controller.signal.aborted) setError(err instanceof Error ? err.message : 'Falha na operação') }
    finally { if (operation.current === controller) { operation.current = null; setBusy(false); setMessage('') } }
  }
  function select(id: string | null) {
    if (ai.busy || busy || id === ai.notebookId) return
    ai.newConversation()
    ai.setNotebookId(id)
    setError('')
  }
  async function mutate(path: string, method: string, body: unknown, signal: AbortSignal) {
    const id = selection.current
    const data = await api<{ notebook: Notebook }>(path, { method, signal, ...(body === undefined ? {} : { body: JSON.stringify(body) }) })
    if (selection.current === id && data.notebook) setBook(data.notebook)
    await refreshList()
  }
  async function importFiles(files: File[], id: string, signal: AbortSignal) {
    const failures: string[] = []
    for (const file of files) {
      signal.throwIfAborted()
      try {
        if (file.size > 50 * 1024 * 1024) throw new Error('arquivo acima de 50 MB')
        let content = ''
        const pdf = /\.pdf$/i.test(file.name)
        if (pdf) {
          const { loadPdfDocument, runLocalOcr } = await import('../ocr/ocrEngine')
          const session = await loadPdfDocument(file)
          try {
            const parts: string[] = []
            for (let page = 1; page <= session.numPages; page++) {
              signal.throwIfAborted()
              setMessage(`${file.name}: página ${page}/${session.numPages}`)
              let extracted = await session.extractPageText(page)
              if (!extracted.trim()) {
                setMessage(`${file.name}: OCR da página ${page}/${session.numPages}`)
                extracted = await runLocalOcr(await session.renderPageToCanvas(page), 'por+eng', undefined, signal)
              }
              parts.push(`--- Página ${page} ---\n${extracted}`)
            }
            content = parts.join('\n\n')
            if (!parts.some(part => part.replace(/--- Página \d+ ---/, '').trim())) throw new Error('nenhum texto reconhecido no PDF')
          } finally { session.destroy() }
        } else {
          if (!/\.(txt|md|markdown|csv|tsv|json|log|html|xml|ya?ml|[cm]?[jt]sx?|py|css|sql)$/i.test(file.name)) throw new Error('formato não suportado; use PDF ou texto')
          content = await file.text()
          if (content.includes('\u0000')) throw new Error('arquivo binário não suportado')
        }
        signal.throwIfAborted()
        setMessage(`Salvando ${file.name}…`)
        await mutate(`/notebooks/${id}/sources`, 'POST', { kind: pdf ? 'pdf' : 'text', title: file.name.slice(0, 180), text: content }, signal)
      } catch (err) {
        signal.throwIfAborted()
        failures.push(`${file.name}: ${err instanceof Error ? err.message : 'falha na importação'}`)
      }
    }
    if (failures.length) throw new Error(failures.join(' · '))
  }

  return <section className="notebook-panel" aria-label="Cadernos de análise">
    <p className="empty-mini">Reúna documentos e textos. As fontes ficam salvas neste computador.</p>
    <label>Caderno ativo
      <select value={ai.notebookId || ''} disabled={ai.busy || busy} onChange={e => select(e.target.value || null)}>
        <option value="">Conversa geral</option>
        {items.map(item => <option key={item.id} value={item.id}>{item.title} ({item.sourceCount})</option>)}
      </select>
    </label>
    <form onSubmit={e => { e.preventDefault(); void work(async signal => {
      const data = await api<{ notebook: Notebook }>('/notebooks', { method: 'POST', signal, body: JSON.stringify({ title }) })
      ai.newConversation(); ai.setNotebookId(data.notebook.id); setTitle(''); await refreshList()
    }) }}>
      <label>Novo caderno<input value={title} maxLength={180} onChange={e => setTitle(e.target.value)} placeholder="Ex.: História do Brasil" required /></label>
      <button className="btn" disabled={busy || ai.busy || !title.trim()}><BookOpen size={14} /> Criar caderno</button>
    </form>
    {error && <p className="notebook-error" role="alert">{error}</p>}
    {message && <p role="status"><LoaderCircle size={14} className="spin" /> {message}</p>}
    {busy && <button className="btn" onClick={() => operation.current?.abort()}>Interromper importação/operação</button>}
    {book && <>
      <form onSubmit={e => { e.preventDefault(); void work(signal => mutate(`/notebooks/${book.id}`, 'PATCH', { title: rename }, signal)) }}>
        <label>Título<input value={rename} maxLength={180} onChange={e => setRename(e.target.value)} required /></label>
        <button className="btn" disabled={busy || ai.busy}>Renomear</button>
      </form>
      <div className="notebook-actions">
        <button className="btn primary" disabled={busy || ai.busy} onClick={() => setAdding(true)}><FilePlus2 size={14} /> Adicionar fontes</button>
        <button className="icon-btn" title="Excluir caderno" aria-label="Excluir caderno" disabled={busy || ai.busy} onClick={() => {
          if (window.confirm(`Excluir o caderno “${book.title}” e seus índices? As fontes originais da biblioteca serão preservadas.`)) void work(async signal => {
            await api(`/notebooks/${book.id}`, { method: 'DELETE', signal }); ai.newConversation(); ai.setNotebookId(null); setBook(null); await refreshList()
          })
        }}><Trash2 size={15} /></button>
      </div>
      <div className="notebook-sources-bar">
        <p className="empty-mini">{book.sources.filter(s => s.enabled).length}/{book.sources.length} fontes selecionadas · até 100 por caderno</p>
        {book.sources.length > 1 && (() => {
          const allEnabled = book.sources.every(s => s.enabled)
          return <button type="button" className="notebook-link-btn" disabled={busy || ai.busy} onClick={() => {
            const target = !allEnabled
            const toChange = book.sources.filter(s => s.enabled !== target)
            if (!toChange.length) return
            void work(async signal => {
              for (const s of toChange) {
                signal.throwIfAborted()
                await mutate(`/notebooks/${book.id}/sources/${s.id}`, 'PATCH', { enabled: target }, signal)
              }
            })
          }}>{allEnabled ? <><Square size={12} /> Desmarcar todas</> : <><CheckSquare size={12} /> Selecionar todas</>}</button>
        })()}
      </div>
      {book.sources.length >= 4 && (
        <input className="notebook-filter-input" type="search" value={sourceFilter} onChange={e => setSourceFilter(e.target.value)} placeholder="Filtrar fontes pelo título…" aria-label="Filtrar fontes" />
      )}
      <div className="notebook-sources">
        {!book.sources.length && <p className="empty-mini">Adicione PDFs, arquivos de texto ou fontes da biblioteca para começar.</p>}
        {book.sources.length > 0 && !filteredSources.length && <p className="empty-mini">Nenhuma fonte corresponde ao filtro.</p>}
        {filteredSources.map(source => <article className={`notebook-source${source.enabled ? '' : ' is-disabled'}`} key={source.id}>
          <label><input type="checkbox" checked={source.enabled} disabled={busy || ai.busy} onChange={e => {
            const enabled = e.target.checked
            setBook(current => current ? { ...current, sources: current.sources.map(item => item.id === source.id ? { ...item, enabled } : item) } : current)
            void work(async signal => {
              try { await mutate(`/notebooks/${book.id}/sources/${source.id}`, 'PATCH', { enabled }, signal) }
              catch (error) {
                setBook(current => current ? { ...current, sources: current.sources.map(item => item.id === source.id ? { ...item, enabled: source.enabled } : item) } : current)
                throw error
              }
            })
          }} /> <span className="notebook-source-title">{sourceIcon(source.kind)} {source.title}</span></label>
          <div className="notebook-source-meta">
            <span className={`notebook-badge is-${source.status}`}>{statusNames[source.status] || source.status}</span>
            <small>{source.charCount.toLocaleString('pt-BR')} chars · {source.chunkCount} trechos</small>
          </div>
          {['queued', 'indexing'].includes(source.status) && <progress max={100} value={source.progress} aria-label={`Processamento de ${source.title}`} />}
          {book.embeddingModel && <small>Busca semântica: <span className={`notebook-badge is-${source.semanticStatus}`}>{statusNames[source.semanticStatus] || source.semanticStatus}</span></small>}
          {source.error && <small className="notebook-error">{source.error}</small>}
          <div className="notebook-actions">
            {source.status !== 'blocked' && <a href={`/api/notebooks/${book.id}/sources/${source.id}/text`} target="_blank" rel="noreferrer">Ver texto</a>}
            <button className="icon-btn sm" title="Atualizar e reprocessar fonte" aria-label={`Reprocessar ${source.title}`} disabled={busy || ai.busy} onClick={() => { void work(signal => mutate(`/notebooks/${book.id}/sources/${source.id}`, 'PATCH', { retry: true }, signal)) }}><RefreshCw size={13} /></button>
            <button className="icon-btn sm" title="Remover fonte do caderno" aria-label={`Remover ${source.title}`} disabled={busy || ai.busy} onClick={() => {
              if (window.confirm(`Remover “${source.title}” deste caderno?`)) void work(signal => mutate(`/notebooks/${book.id}/sources/${source.id}`, 'DELETE', undefined, signal))
            }}><X size={13} /></button>
          </div>
        </article>)}
      </div>
      {book.sources.some(s => s.enabled && s.status === 'ready') && (
        <details className="notebook-details">
          <summary><Search size={13} /> Buscar trechos nas fontes</summary>
          <form onSubmit={async e => {
            e.preventDefault()
            const q = searchQuery.trim()
            if (!q || searching) return
            setSearching(true); setError(''); setSearchNotice('')
            try {
              const res = await api<SearchResponse>(`/notebooks/${book.id}/search`, { method: 'POST', body: JSON.stringify({ query: q }) })
              const hits = (res.sources || []).flatMap(s => s.citations || [])
              setSearchHits(hits)
              setSearchNotice(res.notice || '')
            } catch (err) {
              setError(err instanceof Error ? err.message : 'Falha ao buscar nas fontes')
            } finally {
              setSearching(false)
            }
          }}>
            <div className="notebook-search-row">
              <input type="search" value={searchQuery} onChange={e => setSearchQuery(e.target.value)} placeholder="Pesquisar sem usar IA…" aria-label="Pesquisar nas fontes" maxLength={400} />
              <button className="btn" disabled={searching || !searchQuery.trim()}>{searching ? <LoaderCircle size={13} className="spin" /> : <Search size={13} />}</button>
            </div>
          </form>
          {searchNotice && <small>{searchNotice}</small>}
          {searchHits && (
            <div className="notebook-search-results">
              {!searchHits.length && <p className="empty-mini">Nenhum trecho correspondente encontrado.</p>}
              {searchHits.slice(0, 8).map(hit => (
                <a key={hit.id} className="notebook-search-hit" href={hit.url} target="_blank" rel="noreferrer">
                  <strong>{hit.title}</strong>
                  <small>{hit.page ? `Pág. ${hit.page}` : 'Sem pág.'} · linha {hit.line}</small>
                  <span>{hit.quote.slice(0, 180)}{hit.quote.length > 180 ? '…' : ''}</span>
                </a>
              ))}
            </div>
          )}
        </details>
      )}
      <details className="notebook-details">
        <summary>Busca semântica local (opcional)</summary>
        <p className="empty-mini">A busca textual funciona sem configuração. Para buscar por significado, instale um modelo de embeddings no Ollama e informe seu nome. Ao salvar, os vetores serão gerados em segundo plano.</p>
        <form onSubmit={e => { e.preventDefault(); void work(signal => mutate(`/notebooks/${book.id}`, 'PATCH', { embeddingModel: embeddingModel.trim(), embeddingEndpoint: embeddingEndpoint.trim() }, signal)) }}>
          <label>Servidor Ollama<input value={embeddingEndpoint} onChange={e => setEmbeddingEndpoint(e.target.value)} placeholder="http://127.0.0.1:11434" /></label>
          <label>Modelo de embeddings<input value={embeddingModel} maxLength={160} onChange={e => setEmbeddingModel(e.target.value)} placeholder="Ex.: embeddinggemma" /></label>
          <button className="btn" disabled={busy || ai.busy}>Salvar busca semântica</button>
          <small>Deixe o modelo vazio para desativar. Só são aceitos servidores locais aprovados nas configurações do CatHub.</small>
        </form>
      </details>
    </>}
    {adding && book && <Dialog labelledBy="notebook-add-title" className="notebook-dialog" busy={busy} onClose={() => setAdding(false)}>
      <div className="notebook-dialog-head"><h2 id="notebook-add-title">Adicionar fontes a {book.title}</h2><button className="icon-btn" disabled={busy} aria-label="Fechar" onClick={() => setAdding(false)}><X size={18} /></button></div>
      <div
        className={`notebook-dropzone${dragOver ? ' is-dragover' : ''}`}
        onDragOver={e => { e.preventDefault(); if (!busy) setDragOver(true) }}
        onDragLeave={() => setDragOver(false)}
        onDrop={e => {
          e.preventDefault(); setDragOver(false)
          if (busy) return
          const files = Array.from(e.dataTransfer.files || [])
          if (files.length) void work(signal => importFiles(files, book.id, signal))
        }}
      >
        <Upload size={18} />
        <label>PDFs e arquivos de texto<input type="file" multiple accept=".pdf,.txt,.md,.markdown,.csv,.tsv,.json,.log,.html,.xml,.yaml,.yml,.js,.ts,.tsx,.jsx,.py,.css,.sql" disabled={busy} onChange={e => {
          const files = Array.from(e.target.files || []); e.target.value = ''
          if (files.length) void work(signal => importFiles(files, book.id, signal))
        }} /></label>
        <small>Arraste e solte arquivos aqui ou selecione acima.</small>
      </div>
      <p className="empty-mini">Até 50 MB por arquivo e 20 milhões de caracteres por fonte, sem corte de texto. PDFs sem texto passam por OCR local. A extração exige esta aba aberta; após salvar, o servidor continua a indexação e retoma do último lote. O caderno guarda o texto extraído; mantenha seu PDF original.</p>
      <form onSubmit={e => { e.preventDefault(); void work(async signal => {
        await mutate(`/notebooks/${book.id}/sources`, 'POST', { kind: 'text', title: sourceTitle, text }, signal); setSourceTitle(''); setText('')
      }) }}>
        <label>Título do texto<input value={sourceTitle} maxLength={180} onChange={e => setSourceTitle(e.target.value)} required /></label>
        <label>Colar texto<textarea value={text} rows={7} onChange={e => setText(e.target.value)} required /></label>
        <button className="btn" disabled={busy || !sourceTitle.trim() || !text.trim()}>Adicionar texto</button>
      </form>
      <form onSubmit={e => { e.preventDefault(); void work(async signal => {
        const [kind, ...rest] = libraryId.split(':')
        await mutate(`/notebooks/${book.id}/sources`, 'POST', { kind, originalId: rest.join(':') }, signal)
      }) }}>
        <label>Fonte da biblioteca<select value={libraryId} onChange={e => setLibraryId(e.target.value)}>
          <option value="">Selecione uma nota ou documento…</option>
          <optgroup label="Notas">{pages.map(page => <option key={page.id} value={`note:${page.id}`}>{page.title || 'Sem título'}</option>)}</optgroup>
          <optgroup label="PDFs e OCR indexados">{documents.map(doc => <option key={doc.id} value={`document:${doc.id}`}>{doc.title}</option>)}</optgroup>
        </select></label>
        <button className="btn" disabled={busy || !libraryId}>Vincular fonte</button>
      </form>
      {message && <p role="status">{message}</p>}
      {error && <p className="notebook-error" role="alert">{error}</p>}
      {busy && <button className="btn" onClick={() => operation.current?.abort()}>Interromper</button>}
    </Dialog>}
  </section>
}
