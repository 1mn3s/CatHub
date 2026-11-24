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
  X
} from 'lucide-react'
import { api, uploadImage } from '../../api'
import type { NoteDoc, Page, PageMeta } from '../../types'
import { Dialog } from '../../components/Dialog'
import './library.css'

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
  loading: boolean
}) {
  const [view, setView] = useState(() => initialPreference('cathub.library.view.v1', 'grid'))
  const [sort, setSort] = useState(() => initialPreference('cathub.library.sort.v1', 'updated'))
  const [filter, setFilter] = useState('all'),
    [busy, setBusy] = useState(false)
  const [menu, setMenu] = useState<{ id: string; x: number; y: number } | null>(null)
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
    setBusy(true)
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
  const move = (id: string, parentId: string | null) =>
    work(async () => {
      if (!pages.some((page) => page.id === id)) throw Error('Documento não encontrado')
      if (id === parentId) throw Error('Escolha outra pasta de destino')
      await patch(id, { parentId })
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
    metadata[page.id]?.kind === 'folder' ? onFolder(page.id) : onOpen(page.id)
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
        if (event.key === 'Escape') setMenu(null)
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
              onChange={(event) => onQuery(event.target.value)}
            />
          </label>
          <select
            aria-label="Filtrar biblioteca"
            value={filter}
            onChange={(event) => setFilter(event.target.value)}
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
          <button onClick={() => onFolder(null)}>Biblioteca</button>
          {crumbs.map((page) => (
            <button key={page.id} onClick={() => onFolder(page.id)}>
              / {page.title}
            </button>
          ))}
        </nav>
        <section
          className={`knowledge-entries ${view}`}
          aria-label="Áreas de conhecimento e documentos"
          aria-busy={busy}
          onDragOver={(event) => event.preventDefault()}
          onDrop={(event) => {
            event.preventDefault()
            const id = event.dataTransfer.getData('application/x-cathub-page')
            if (id) void move(id, folder)
            else if (event.dataTransfer.files.length) void importFiles(event.dataTransfer.files)
          }}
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
                className="knowledge-entry"
                draggable
                onDragStart={(event) =>
                  event.dataTransfer.setData('application/x-cathub-page', page.id)
                }
                onContextMenu={(event) => {
                  event.preventDefault()
                  setMenu({ id: page.id, x: event.clientX, y: event.clientY })
                }}
                onDragOver={(event) => {
                  if (isFolder) event.preventDefault()
                }}
                onDrop={(event) => {
                  if (!isFolder) return
                  event.stopPropagation()
                  event.preventDefault()
                  const id = event.dataTransfer.getData('application/x-cathub-page')
                  if (id) void move(id, page.id)
                }}
              >
                <button className="knowledge-open" onClick={() => open(page)}>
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
                void move(selected.id, null)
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
                  if (event.target.value) void move(selected.id, event.target.value)
                  setMenu(null)
                }}
              >
                <option value="">Escolha o destino</option>
                {pages
                  .filter((page) => page.id !== selected.id && metadata[page.id]?.kind === 'folder')
                  .map((page) => (
                    <option key={page.id} value={page.id}>
                      {page.title}
                    </option>
                  ))}
              </select>
            </label>
          </div>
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
