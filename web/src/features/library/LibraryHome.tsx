import { useRef, useState } from 'react'
import {
  BookOpen,
  Brain,
  Code2,
  FileText,
  Folder,
  Globe,
  MoreHorizontal,
  Network,
  Plus,
  Search,
  Star,
  Upload,
  FolderInput,
  Trash2,
  X
} from 'lucide-react'
import { api, uploadImage } from '../../api'
import type { NoteDoc, Page, PageMeta } from '../../types'
import { Dialog } from '../../components/Dialog'
import './library.css'
import { PAGE_DRAG_TYPE, readDraggedPages, canMoveTo, folderPath } from './organization'
import type { LibraryBatch } from './organization'

export type LibraryMetadata = Record<string, { kind: 'folder' | 'document'; icon: string }>
export const libraryIcons = {
  folder: Folder,
  book: BookOpen,
  code: Code2,
  brain: Brain,
  network: Network,
  globe: Globe,
  file: FileText
}
export function libraryIcon(page: PageMeta, metadata: LibraryMetadata) {
  return (
    libraryIcons[metadata[page.id]?.icon as keyof typeof libraryIcons] ||
    (metadata[page.id]?.kind === 'folder' ? Folder : FileText)
  )
}
const date = (value: string) => new Date(value).toLocaleDateString('pt-BR')
const initialPreference = (key: string, fallback: string) => {
  try {
    return localStorage.getItem(key) || fallback
  } catch {
    return fallback
  }
}
export function LibraryHome({
  pages,
  metadata,
  folder,
  onFolder,
  query,
  onQuery,
  searchResults,
  favoritesOnly,
  onOpen,
  onAdd,
  onRefresh,
  onError,
  onBatch,
  loading
}: {
  pages: PageMeta[]
  metadata: LibraryMetadata
  folder: string | null
  onFolder: (id: string | null) => void
  query: string
  onQuery: (query: string) => void
  searchResults: PageMeta[]
  favoritesOnly: boolean
  onOpen: (id: string) => void
  onAdd: (parent: string | null) => void
  onRefresh: () => Promise<void>
  onError: (text: string) => void
  onBatch: (batch: LibraryBatch) => Promise<void>
  loading: boolean
}) {
  const [view, setView] = useState(() => initialPreference('cathub.library.view.v1', 'grid'))
  const [sort, setSort] = useState(() => initialPreference('cathub.library.sort.v1', 'updated'))
  const [filter, setFilter] = useState('all'),
    [busy, setBusy] = useState(false)
  const [menu, setMenu] = useState<{ id: string; x: number; y: number } | null>(null)
  const [checked, setChecked] = useState<Set<string>>(new Set())
  const [batchDialog, setBatchDialog] = useState<{
    action: 'move' | 'delete'
    ids: string[]
  } | null>(null)
  const [destination, setDestination] = useState('')
  const [dropTarget, setDropTarget] = useState<string | null>(null)
  const [notice, setNotice] = useState('')
  const anchor = useRef<string | null>(null)
  const [dialog, setDialog] = useState<{ kind: 'folder' | 'edit'; id?: string } | null>(null)
  const [name, setName] = useState(''),
    [icon, setIcon] = useState('folder')
  const importRef = useRef<HTMLInputElement>(null)
  const preference = (key: string, value: string, update: (value: string) => void) => {
    update(value)
    try {
      localStorage.setItem(key, value)
    } catch {
      /* Optional view preference. */
    }
  }
  const work = async (action: () => Promise<void>) => {
    if (busy) return
    setBusy(true)
    setNotice('')
    try {
      await action()
      await onRefresh()
    } catch (error) {
      onError(error instanceof Error ? error.message : 'Não foi possível concluir')
    } finally {
      setBusy(false)
    }
  }
  const patch = (id: string, partial: object) =>
    api(`/pages/${id}`, { method: 'PATCH', body: JSON.stringify(partial) })
  const move = (ids: string[], parentId: string | null) =>
    work(async () => {
      if (!canMoveTo(ids, parentId, pages))
        throw Error('Uma pasta não pode ser movida para dentro dela mesma ou de suas subpastas.')
      await onBatch({ action: 'move', ids, parentId })
      setChecked(new Set())
      setBatchDialog(null)
      setNotice(`${ids.length} ${ids.length === 1 ? 'item movido' : 'itens movidos'} com sucesso.`)
    })
  const importFiles = (files: FileList | File[]) =>
    work(async () => {
      for (const file of Array.from(files)) {
        if (file.size > 20 * 1024 * 1024) throw Error(`${file.name}: limite de 20 MB por arquivo`)
        let content: NoteDoc
        if (/\.(txt|md|markdown)$/i.test(file.name)) {
          const text = await file.text()
          content = {
            type: 'doc',
            content: [{ type: 'paragraph', content: text ? [{ type: 'text', text }] : [] }]
          }
        } else if (file.type.startsWith('image/')) {
          const src = await uploadImage(file)
          content = {
            type: 'doc',
            content: [{ type: 'image', attrs: { src, alt: file.name } }, { type: 'paragraph' }]
          }
        } else {
          const body = new FormData()
          body.append('file', file)
          const attachment = await api<{ id: string }>('/workspace/assets', {
            method: 'POST',
            body
          })
          content = {
            type: 'doc',
            content: [
              {
                type: 'paragraph',
                content: [
                  {
                    type: 'text',
                    text: file.name,
                    marks: [
                      { type: 'link', attrs: { href: `/api/workspace/assets/${attachment.id}` } }
                    ]
                  }
                ]
              }
            ]
          }
        }
        await api('/pages', {
          method: 'POST',
          body: JSON.stringify({
            title: file.name.replace(/\.(md|markdown|txt)$/i, ''),
            parentId: folder,
            content
          })
        })
      }
    })
  const open = (page: PageMeta) =>
    metadata[page.id]?.kind === 'folder' ? changeFolder(page.id) : onOpen(page.id)
  const selected = menu ? pages.find((page) => page.id === menu.id) : null
  const shown = (
    query.trim()
      ? searchResults
      : favoritesOnly || filter === 'favorites'
        ? pages
        : pages.filter((page) => page.parentId === folder)
  )
    .filter((page) => !(favoritesOnly || filter === 'favorites') || page.pinned)
    .sort((a, b) =>
      sort === 'name'
        ? a.title.localeCompare(b.title, 'pt-BR')
        : sort === 'created'
          ? b.createdAt.localeCompare(a.createdAt)
          : b.updatedAt.localeCompare(a.updatedAt)
    )
  const recent = [...pages]
    .filter((page) => metadata[page.id]?.kind !== 'folder')
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
    .slice(0, 6)
  // Keep selection scoped to the current search, filter and folder.
  const selectedIds = shown.filter((page) => checked.has(page.id)).map((page) => page.id)
  const allChecked = shown.length > 0 && selectedIds.length === shown.length
  const toggle = (id: string, range = false) => {
    const next = new Set(selectedIds)
    const start = shown.findIndex((page) => page.id === anchor.current)
    const end = shown.findIndex((page) => page.id === id)
    if (range && start >= 0) {
      shown
        .slice(Math.min(start, end), Math.max(start, end) + 1)
        .forEach((page) => next.add(page.id))
    } else if (next.has(id)) next.delete(id)
    else next.add(id)
    anchor.current = id
    setChecked(next)
  }
  const changeFolder = (id: string | null) => {
    setChecked(new Set())
    onQuery('')
    setFilter('all')
    onFolder(id)
  }
  const requestBatch = (action: 'move' | 'delete', ids = selectedIds) => {
    setDestination('')
    setBatchDialog({ action, ids })
    setMenu(null)
  }
  const drop = (event: React.DragEvent, parentId: string | null) => {
    event.preventDefault()
    event.stopPropagation()
    setDropTarget(null)
    if (busy) return
    const ids = readDraggedPages(event.dataTransfer)
    if (ids.length) void move(ids, parentId)
    else if (event.dataTransfer.files.length && parentId === folder)
      void importFiles(event.dataTransfer.files)
  }
  const crumbs: PageMeta[] = []
  let ancestor = pages.find((page) => page.id === folder)
  const visited = new Set<string>()
  while (ancestor && !visited.has(ancestor.id)) {
    visited.add(ancestor.id)
    crumbs.unshift(ancestor)
    ancestor = pages.find((page) => page.id === ancestor!.parentId)
  }
  if (loading && !pages.length)
    return (
      <main id="main-content" className="library-home">
        <p role="status">Carregando documentos…</p>
      </main>
    )
  return (
    <main
      id="main-content"
      tabIndex={-1}
      className="dashboard-main library-home"
      onClick={() => setMenu(null)}
      onKeyDown={(event) => {
        if (
          (event.target as HTMLElement).closest(
            'input:not([type="checkbox"]), textarea, select, [contenteditable], dialog'
          )
        )
          return
        if (event.key === 'Escape') {
          setMenu(null)
          setChecked(new Set())
        }
        if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'a') {
          event.preventDefault()
          setChecked(new Set(shown.map((page) => page.id)))
        }
        if (event.key === 'Delete' && selectedIds.length && !busy) {
          event.preventDefault()
          requestBatch('delete')
        }
      }}
    >
      <div className="library-workspace">
        <header className="welcome-row library-heading">
          <div>
            <h1>Sua biblioteca</h1>
            <p>Conhecimento organizado do seu jeito.</p>
          </div>
          <div className="library-actions">
            <button
              className="btn secondary"
              disabled={busy}
              onClick={() => {
                setName('')
                setIcon('folder')
                setDialog({ kind: 'folder' })
              }}
            >
              <Folder size={17} /> Nova pasta
            </button>
            <button className="btn primary" onClick={() => onAdd(folder)}>
              <Plus size={17} /> Nova página
            </button>
          </div>
        </header>
        <div className="library-toolbar">
          <label className="library-search">
            <Search size={18} />
            <input
              aria-label="Pesquisa global da biblioteca"
              placeholder="Pesquisar nomes e conteúdo…"
              value={query}
              onChange={(event) => {
                setChecked(new Set())
                onQuery(event.target.value)
              }}
            />
          </label>
          <select
            aria-label="Filtrar biblioteca"
            value={filter}
            onChange={(event) => {
              setChecked(new Set())
              setFilter(event.target.value)
            }}
          >
            <option value="all">Todos os documentos</option>
            <option value="favorites">Favoritos</option>
          </select>
          <select
            aria-label="Ordenar biblioteca"
            value={sort}
            onChange={(event) => preference('cathub.library.sort.v1', event.target.value, setSort)}
          >
            <option value="updated">Última edição</option>
            <option value="name">Nome</option>
            <option value="created">Data de criação</option>
          </select>
          <button
            className="btn secondary"
            aria-pressed={view === 'grid'}
            onClick={() =>
              preference('cathub.library.view.v1', view === 'grid' ? 'list' : 'grid', setView)
            }
          >
            {view === 'grid' ? 'Ver como lista' : 'Ver como grade'}
          </button>
          <button
            className="btn secondary"
            disabled={busy}
            onClick={() => importRef.current?.click()}
          >
            <Upload size={17} /> Importar arquivos
          </button>
          <input
            type="file"
            multiple
            ref={importRef}
            hidden
            aria-label="Arquivos para a biblioteca"
            onChange={(event) => {
              if (event.target.files) void importFiles(event.target.files)
              event.target.value = ''
            }}
          />
        </div>
        <nav className="library-crumbs" aria-label="Pastas da biblioteca">
          <button
            className={dropTarget === 'root' ? 'is-drop-target' : ''}
            onClick={() => changeFolder(null)}
            onDragOver={(event) => {
              event.preventDefault()
              setDropTarget('root')
            }}
            onDragLeave={() => setDropTarget(null)}
            onDrop={(event) => drop(event, null)}
          >
            Biblioteca
          </button>
          {crumbs.map((page) => (
            <button
              key={page.id}
              className={dropTarget === `crumb-${page.id}` ? 'is-drop-target' : ''}
              onClick={() => changeFolder(page.id)}
              onDragOver={(event) => {
                event.preventDefault()
                setDropTarget(`crumb-${page.id}`)
              }}
              onDragLeave={() => setDropTarget(null)}
              onDrop={(event) => drop(event, page.id)}
            >
              / {page.title}
            </button>
          ))}
        </nav>
        <div
          className={`library-selection-bar ${selectedIds.length ? 'has-selection' : ''}`}
          role="region"
          aria-label="Ações da seleção"
        >
          <label className="library-select-all">
            <input
              type="checkbox"
              checked={allChecked}
              disabled={busy || !shown.length}
              ref={(node) => {
                if (node) node.indeterminate = selectedIds.length > 0 && !allChecked
              }}
              onChange={() =>
                setChecked(allChecked ? new Set() : new Set(shown.map((page) => page.id)))
              }
            />
            {selectedIds.length ? `${selectedIds.length} selecionado(s)` : 'Selecionar todos'}
          </label>
          {selectedIds.length > 0 ? (
            <>
              <button
                className="btn secondary"
                disabled={busy}
                onClick={() => requestBatch('move')}
              >
                <FolderInput size={16} /> Mover
              </button>
              <button
                className="btn secondary danger-text"
                disabled={busy}
                onClick={() => requestBatch('delete')}
              >
                <Trash2 size={16} /> Excluir
              </button>
              <button
                className="icon-btn"
                aria-label="Limpar seleção"
                disabled={busy}
                onClick={() => setChecked(new Set())}
              >
                <X size={17} />
              </button>
            </>
          ) : (
            <span className="library-selection-hint">
              Arraste para pastas · Shift para selecionar um intervalo
            </span>
          )}
        </div>
        <p className="library-operation-status" role="status" aria-live="polite">
          {busy ? 'Organizando biblioteca…' : notice}
        </p>
        <section
          className={`knowledge-entries ${view}`}
          aria-label="Áreas de conhecimento e documentos"
          aria-busy={busy}
          onDragOver={(event) => event.preventDefault()}
          onDrop={(event) => drop(event, folder)}
        >
          {!shown.length && (
            <div className="library-empty">
              <Folder size={30} />
              <h2>
                {query ? 'Nenhum documento encontrado' : 'Este espaço está pronto para suas ideias'}
              </h2>
              <p>Crie uma página, uma pasta ou arraste arquivos para importar.</p>
            </div>
          )}
          {shown.map((page) => {
            const Icon = libraryIcon(page, metadata)
            const isFolder = metadata[page.id]?.kind === 'folder'
            const children = pages.filter((child) => child.parentId === page.id).length
            return (
              <article
                key={page.id}
                className={`knowledge-entry ${selectedIds.includes(page.id) ? 'is-checked' : ''} ${dropTarget === page.id ? 'is-drop-target' : ''}`}
                draggable={!busy}
                onDragStart={(event) => {
                  const ids = selectedIds.includes(page.id) ? selectedIds : [page.id]
                  event.dataTransfer.effectAllowed = 'move'
                  event.dataTransfer.setData(PAGE_DRAG_TYPE, JSON.stringify(ids))
                }}
                onDragEnd={() => setDropTarget(null)}
                onContextMenu={(event) => {
                  event.preventDefault()
                  setMenu({ id: page.id, x: event.clientX, y: event.clientY })
                }}
                onDragOver={(event) => {
                  if (isFolder) {
                    event.preventDefault()
                    event.stopPropagation()
                    event.dataTransfer.dropEffect = 'move'
                    setDropTarget(page.id)
                  }
                }}
                onDragLeave={(event) => {
                  if (!event.currentTarget.contains(event.relatedTarget as Node | null))
                    setDropTarget(null)
                }}
                onDrop={(event) => {
                  if (!isFolder) return
                  drop(event, page.id)
                }}
              >
                <label className="knowledge-checkbox" title="Selecionar item">
                  <input
                    type="checkbox"
                    aria-label={`Selecionar ${page.title}`}
                    checked={selectedIds.includes(page.id)}
                    disabled={busy}
                    onChange={(event) =>
                      toggle(page.id, (event.nativeEvent as MouseEvent).shiftKey)
                    }
                  />
                </label>
                <button
                  className="knowledge-open"
                  disabled={busy}
                  onClick={(event) => {
                    if (event.ctrlKey || event.metaKey || event.shiftKey || selectedIds.length)
                      toggle(page.id, event.shiftKey)
                    else {
                      setChecked(new Set())
                      open(page)
                    }
                  }}
                >
                  <Icon size={26} />
                  <span>
                    <strong>{page.title}</strong>
                    <small>
                      {isFolder ? `${children} itens` : page.preview || 'Documento vazio'}
                    </small>
                  </span>
                </button>
                <div className="knowledge-entry-footer">
                  <small>{date(page.updatedAt)}</small>
                  <button
                    className="icon-btn"
                    disabled={busy}
                    aria-label={`${page.pinned ? 'Desfavoritar' : 'Favoritar'} ${page.title}`}
                    onClick={() =>
                      void work(async () => {
                        await patch(page.id, { pinned: !page.pinned })
                      })
                    }
                  >
                    <Star size={16} fill={page.pinned ? 'currentColor' : 'none'} />
                  </button>
                  <button
                    className="icon-btn"
                    aria-label={`Opções de ${page.title}`}
                    onClick={(event) => {
                      event.stopPropagation()
                      setMenu({ id: page.id, x: event.clientX, y: event.clientY })
                    }}
                  >
                    <MoreHorizontal size={18} />
                  </button>
                </div>
              </article>
            )
          })}
        </section>
        <section className="home-content-grid library-recent">
          <h2>Documentos recentes</h2>
          <div className="library-recent-list">
            {recent.length ? (
              recent.map((page) => (
                <button className="recent-item" key={page.id} onClick={() => onOpen(page.id)}>
                  <FileText size={17} />
                  <span>{page.title}</span>
                  <small>{date(page.updatedAt)}</small>
                </button>
              ))
            ) : (
              <p>Nenhum documento aberto ainda. Crie sua primeira página.</p>
            )}
          </div>
        </section>
        {menu && selected && (
          <div
            className="library-context-menu"
            role="menu"
            aria-label={`Ações de ${selected.title}`}
            style={{
              left: Math.min(menu.x, Math.max(8, innerWidth - 240)),
              top: Math.min(menu.y, Math.max(8, innerHeight - 260))
            }}
            onClick={(event) => event.stopPropagation()}
          >
            <button
              role="menuitem"
              onClick={() => {
                open(selected)
                setMenu(null)
              }}
            >
              Abrir
            </button>
            <button
              role="menuitem"
              onClick={() => {
                setName(selected.title)
                setIcon(metadata[selected.id]?.icon || 'file')
                setDialog({ kind: 'edit', id: selected.id })
                setMenu(null)
              }}
            >
              Renomear ou escolher ícone
            </button>
            <button
              role="menuitem"
              onClick={() => {
                void move([selected.id], null)
                setMenu(null)
              }}
            >
              Mover para a raiz
            </button>
            <label>
              Mover para pasta
              <select
                aria-label="Mover para pasta"
                value=""
                onChange={(event) => {
                  if (event.target.value) void move([selected.id], event.target.value)
                  setMenu(null)
                }}
              >
                <option value="">Escolha o destino</option>
                {pages
                  .filter(
                    (page) =>
                      metadata[page.id]?.kind === 'folder' &&
                      canMoveTo([selected.id], page.id, pages)
                  )
                  .map((page) => (
                    <option key={page.id} value={page.id}>
                      {folderPath(page.id, pages)}
                    </option>
                  ))}
              </select>
            </label>
            <button
              role="menuitem"
              className="danger-text"
              onClick={() => requestBatch('delete', [selected.id])}
            >
              Excluir
            </button>
          </div>
        )}
        {batchDialog && (
          <Dialog
            labelledBy="library-batch-title"
            className="settings-modal library-batch-dialog"
            busy={busy}
            onClose={() => setBatchDialog(null)}
          >
            <div className="modal-heading">
              <h2 id="library-batch-title">
                {batchDialog.action === 'move' ? 'Mover' : 'Excluir'} {batchDialog.ids.length}{' '}
                {batchDialog.ids.length === 1 ? 'item' : 'itens'}
              </h2>
              <button
                className="icon-btn"
                aria-label="Fechar ação em lote"
                disabled={busy}
                onClick={() => setBatchDialog(null)}
              >
                <X size={18} />
              </button>
            </div>
            {batchDialog.action === 'delete' ? (
              <>
                <p>
                  Esta exclusão é permanente. Subpáginas e documentos dentro das pastas excluídas
                  serão preservados na raiz da biblioteca, exceto os que também estiverem
                  selecionados.
                </p>
                <div className="library-dialog-actions">
                  <button
                    className="btn secondary"
                    disabled={busy}
                    onClick={() => setBatchDialog(null)}
                  >
                    Cancelar
                  </button>
                  <button
                    className="btn danger"
                    disabled={busy}
                    onClick={() =>
                      void work(async () => {
                        await onBatch({ action: 'delete', ids: batchDialog.ids })
                        setChecked(new Set())
                        setBatchDialog(null)
                        setNotice(
                          'Itens excluídos. As subpáginas não selecionadas foram preservadas.'
                        )
                      })
                    }
                  >
                    <Trash2 size={16} /> Excluir permanentemente
                  </button>
                </div>
              </>
            ) : (
              <form
                className="library-edit-form"
                onSubmit={(event) => {
                  event.preventDefault()
                  void move(batchDialog.ids, destination || null)
                }}
              >
                <p>Escolha o destino. As subpastas acompanham suas pastas.</p>
                <label>
                  Pasta de destino
                  <select
                    value={destination}
                    onChange={(event) => setDestination(event.target.value)}
                    disabled={busy}
                  >
                    <option value="">Biblioteca (raiz)</option>
                    {pages
                      .filter(
                        (page) =>
                          metadata[page.id]?.kind === 'folder' &&
                          canMoveTo(batchDialog.ids, page.id, pages)
                      )
                      .sort((a, b) =>
                        folderPath(a.id, pages).localeCompare(folderPath(b.id, pages), 'pt-BR')
                      )
                      .map((page) => (
                        <option key={page.id} value={page.id}>
                          {folderPath(page.id, pages)}
                        </option>
                      ))}
                  </select>
                </label>
                <div className="library-dialog-actions">
                  <button
                    type="button"
                    className="btn secondary"
                    disabled={busy}
                    onClick={() => setBatchDialog(null)}
                  >
                    Cancelar
                  </button>
                  <button className="btn primary" disabled={busy}>
                    <FolderInput size={16} /> Mover para cá
                  </button>
                </div>
              </form>
            )}
          </Dialog>
        )}
        {dialog && (
          <Dialog
            labelledBy="library-edit-title"
            className="settings-modal"
            busy={busy}
            onClose={() => setDialog(null)}
          >
            <div className="modal-heading">
              <h2 id="library-edit-title">
                {dialog.kind === 'folder' ? 'Nova pasta' : 'Personalizar documento'}
              </h2>
              <button
                className="icon-btn"
                aria-label="Fechar personalização"
                disabled={busy}
                onClick={() => setDialog(null)}
              >
                <X size={18} />
              </button>
            </div>
            <form
              className="library-edit-form"
              onSubmit={(event) => {
                event.preventDefault()
                void work(async () => {
                  let id = dialog.id
                  if (!id) {
                    id = (
                      await api<{ page: Page }>('/pages', {
                        method: 'POST',
                        body: JSON.stringify({ title: name, parentId: folder })
                      })
                    ).page.id
                    setDialog((previous) => previous && { ...previous, id })
                  } else await patch(id, { title: name })
                  await api('/workspace/library', {
                    method: 'PATCH',
                    body: JSON.stringify({
                      id,
                      kind: dialog.kind === 'folder' ? 'folder' : metadata[id]?.kind || 'document',
                      icon
                    })
                  })
                  setDialog(null)
                })
              }}
            >
              <label>
                Nome
                <input
                  autoFocus
                  value={name}
                  required
                  maxLength={160}
                  onChange={(event) => setName(event.target.value)}
                />
              </label>
              <label>
                Ícone
                <select
                  aria-label="Ícone"
                  value={icon}
                  onChange={(event) => setIcon(event.target.value)}
                >
                  {Object.keys(libraryIcons).map((name) => (
                    <option key={name}>{name}</option>
                  ))}
                </select>
              </label>
              <button className="btn primary" disabled={busy}>
                Salvar
              </button>
            </form>
          </Dialog>
        )}
      </div>
    </main>
  )
}
