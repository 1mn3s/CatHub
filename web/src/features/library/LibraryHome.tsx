import { ContextMenu } from '../../components/ContextMenu'
import { useEffect, useMemo, useRef, useState } from 'react'
import {
  Atom,
  Bookmark,
  BookOpen,
  Brain,
  Code2,
  Coffee,
  Compass,
  Copy,
  Cpu,
  Database,
  Download,
  FileText,
  Flame,
  FlaskConical,
  Folder,
  FolderUp,
  Gamepad2,
  Globe,
  GraduationCap,
  Heart,
  KeyRound,
  LayoutGrid,
  List,
  Lock,
  LockOpen,
  MoreHorizontal,
  Music,
  Network,
  Palette,
  Plus,
  Rocket,
  Search,
  ShieldCheck,
  Sigma,
  Sparkles,
  Star,
  Terminal,
  Upload,
  FolderInput,
  Trash2,
  Wrench,
  X
} from 'lucide-react'
import { api } from '../../api'
import type { Page, PageMeta } from '../../types'
import { Dialog } from '../../components/Dialog'
import { ActionMenu } from '../../components/ActionMenu'
import { DOCUMENT_VIEW_ICONS, DOCUMENT_VIEW_LABELS } from './documentViews'
import type { DocumentView } from './documentViews'
import { DocumentViewSelect } from './DocumentViewSelect'
import {
  loadSmartFolders,
  matchesSmartFolder,
  saveCustomSmartFolders,
  type SmartFolder
} from './smartFolders'
import './library.css'
import {
  PAGE_DRAG_TYPE,
  attachmentBadge,
  canMoveTo,
  countDescendants,
  folderPath,
  hasExternalFiles,
  readDraggedPages
} from './organization'
import type { LibraryBatch } from './organization'
import {
  collectDroppedTree,
  collectInputTree,
  downloadLibraryItem,
  uploadLibraryTree
} from './fileImport'
import type { DroppedNode } from './fileImport'

export type LibraryMetadata = Record<string, { kind: 'folder' | 'document'; icon: string }>
export const libraryIcons = {
  folder: Folder,
  book: BookOpen,
  code: Code2,
  brain: Brain,
  network: Network,
  globe: Globe,
  file: FileText,
  terminal: Terminal,
  database: Database,
  cpu: Cpu,
  atom: Atom,
  flask: FlaskConical,
  sigma: Sigma,
  palette: Palette,
  music: Music,
  gamepad: Gamepad2,
  rocket: Rocket,
  flame: Flame,
  sparkles: Sparkles,
  star: Star,
  heart: Heart,
  bookmark: Bookmark,
  shield: ShieldCheck,
  graduation: GraduationCap,
  compass: Compass,
  coffee: Coffee,
  wrench: Wrench
}
export function libraryIcon(page: PageMeta, metadata: LibraryMetadata) {
  const viewIcon = page.documentView && page.documentView !== 'note' && metadata[page.id]?.kind !== 'folder'
    ? DOCUMENT_VIEW_ICONS[page.documentView] : undefined
  return (
    libraryIcons[(viewIcon || metadata[page.id]?.icon) as keyof typeof libraryIcons] ||
    (metadata[page.id]?.kind === 'folder' ? Folder : FileText)
  )
}
const ptDateFormatter = new Intl.DateTimeFormat('pt-BR')
const date = (value: string) => ptDateFormatter.format(new Date(value))
const initialPreference = (key: string, fallback: string) => {
  try {
    return localStorage.getItem(key) || fallback
  } catch {
    return fallback
  }
}

type MarqueeRect = {
  startX: number
  startY: number
  currentX: number
  currentY: number
  additive: boolean
  base: Set<string>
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
  onChangeView,
  onToggleFolderKind,
  onManageFolderLock,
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
  onChangeView: (id: string, view: DocumentView) => void
  onToggleFolderKind?: (page: PageMeta) => void
  onManageFolderLock?: (page: PageMeta, mode: 'set' | 'change' | 'remove' | 'relock') => void
  loading: boolean
}) {
  const [view, setView] = useState(() => initialPreference('cathub.library.view.v1', 'grid'))
  const [sort, setSort] = useState(() => initialPreference('cathub.library.sort.v1', 'updated'))
  const [filter, setFilter] = useState('all'),
    [activeTag, setActiveTag] = useState<string | null>(null),
    [smartFolders, setSmartFolders] = useState<SmartFolder[]>(() => loadSmartFolders()),
    [activeSmartId, setActiveSmartId] = useState<string | null>(null),
    [smartDialogOpen, setSmartDialogOpen] = useState(false),
    [smartName, setSmartName] = useState(''),
    [smartQuery, setSmartQuery] = useState(''),
    [smartTag, setSmartTag] = useState(''),
    [smartPeriod, setSmartPeriod] = useState<'any' | 'week' | 'stale14' | 'stale30'>('any'),
    [smartPinned, setSmartPinned] = useState(false),
    [smartWithoutTags, setSmartWithoutTags] = useState(false),
    [busy, setBusy] = useState(false)
  const [menu, setMenu] = useState<{ id: string; x: number; y: number } | null>(null)
  const [checked, setChecked] = useState<Set<string>>(new Set())
  const [batchDialog, setBatchDialog] = useState<{
    action: 'move' | 'delete'
    ids: string[]
  } | null>(null)
  const [recursiveDelete, setRecursiveDelete] = useState(false)
  const [destination, setDestination] = useState('')
  const [dropTarget, setDropTarget] = useState<string | null>(null)
  const [externalDragOver, setExternalDragOver] = useState(false)
  const [draggingIds, setDraggingIds] = useState<Set<string>>(new Set())
  const [notice, setNotice] = useState('')
  const [progressText, setProgressText] = useState('')
  const [marquee, setMarquee] = useState<MarqueeRect | null>(null)
  const anchor = useRef<string | null>(null)
  const entriesRef = useRef<HTMLElement>(null)
  const [dialog, setDialog] = useState<{ kind: 'folder' | 'edit'; id?: string } | null>(null)
  const [name, setName] = useState(''),
    [icon, setIcon] = useState('folder')
  const importRef = useRef<HTMLInputElement>(null)
  const mdImportRef = useRef<HTMLInputElement>(null)
  const folderImportRef = useRef<HTMLInputElement>(null)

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
    setProgressText('')
    try {
      await action()
      await onRefresh()
    } catch (error) {
      onError(error instanceof Error ? error.message : 'Não foi possível concluir')
    } finally {
      setBusy(false)
      setProgressText('')
    }
  }
  const patch = (id: string, partial: object) =>
    api(`/pages/${id}`, { method: 'PATCH', body: JSON.stringify(partial) })

  const pageById = useMemo(() => new Map(pages.map((p) => [p.id, p])), [pages])
  const RENDER_BATCH = 120
  const [renderLimit, setRenderLimit] = useState(RENDER_BATCH)
  useEffect(() => {
    setRenderLimit(RENDER_BATCH)
  }, [folder, filter, query, activeTag, favoritesOnly])

  const move = (ids: string[], parentId: string | null) => {
    const needsMove = ids.some((id) => (pageById.get(id)?.parentId ?? null) !== parentId)
    if (!needsMove) {
      setBatchDialog(null)
      return
    }
    return work(async () => {
      if (!canMoveTo(ids, parentId, pageById))
        throw Error('Uma pasta não pode ser movida para dentro dela mesma ou de suas subpastas.')
      await onBatch({ action: 'move', ids, parentId })
      setChecked(new Set())
      setBatchDialog(null)
      setNotice(`${ids.length} ${ids.length === 1 ? 'item movido' : 'itens movidos'} com sucesso.`)
    })
  }

  const runPinBatch = (ids: string[], pin: boolean) =>
    work(async () => {
      await onBatch({ action: pin ? 'pin' : 'unpin', ids })
      setMenu(null)
      setNotice(
        pin
          ? `${ids.length} ${ids.length === 1 ? 'item favoritado' : 'itens favoritados'}.`
          : `${ids.length} ${ids.length === 1 ? 'item removido' : 'itens removidos'} dos favoritos.`
      )
    })

  const runDuplicateBatch = (ids: string[]) =>
    work(async () => {
      await onBatch({ action: 'duplicate', ids, recursive: true })
      setChecked(new Set())
      setMenu(null)
      setNotice(
        `${ids.length} ${ids.length === 1 ? 'item duplicado' : 'itens duplicados'} com sucesso.`
      )
    })

  const runDownloadBatch = (ids: string[]) =>
    work(async () => {
      const targets = ids.filter((id) => metadata[id]?.kind !== 'folder')
      if (!targets.length) {
        setNotice('Selecione ao menos um documento ou anexo para baixar.')
        return
      }
      for (const id of targets.slice(0, 20)) {
        const meta = pageById.get(id)
        await downloadLibraryItem(id, meta?.title || 'documento')
      }
      setNotice(
        targets.length > 20
          ? 'Baixados os primeiros 20 documentos selecionados.'
          : `${targets.length} ${targets.length === 1 ? 'arquivo baixado' : 'arquivos baixados'}.`
      )
    })

  const importNodes = (nodes: DroppedNode[], targetParentId: string | null) => {
    if (!nodes.length) return
    return work(async () => {
      const summary = await uploadLibraryTree(nodes, targetParentId, (_done, _total, label) => {
        setProgressText(label)
      })
      const parts: string[] = []
      if (summary.createdFolders)
        parts.push(
          `${summary.createdFolders} ${summary.createdFolders === 1 ? 'pasta' : 'pastas'}`
        )
      if (summary.importedFiles)
        parts.push(
          `${summary.importedFiles} ${summary.importedFiles === 1 ? 'arquivo importado' : 'arquivos importados'}`
        )
      if (summary.errors.length) {
        onError(
          summary.errors.length === 1
            ? summary.errors[0]
            : `${summary.errors.length} falha(s) na importação: ${summary.errors[0]}`
        )
      }
      if (parts.length) {
        const destName = targetParentId ? pageById.get(targetParentId)?.title : 'Biblioteca'
        setNotice(`Importação concluída (${parts.join(' e ')}) em ${destName}.`)
      }
    })
  }

  const open = (page: PageMeta) =>
    metadata[page.id]?.kind === 'folder' ? changeFolder(page.id) : onOpen(page.id)

  const childCountByParent = useMemo(() => {
    const map = new Map<string, number>()
    for (const p of pages) if (p.parentId) map.set(p.parentId, (map.get(p.parentId) || 0) + 1)
    return map
  }, [pages])

  const popularTags = useMemo(() => {
    const counts = new Map<string, number>()
    for (const p of pages) {
      for (const tag of p.tags || []) {
        const clean = tag.trim()
        if (clean) counts.set(clean, (counts.get(clean) || 0) + 1)
      }
    }
    return [...counts.entries()]
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'pt-BR'))
      .slice(0, 8)
  }, [pages])

  const activeSmartFolder = useMemo(
    () => (activeSmartId ? smartFolders.find((sf) => sf.id === activeSmartId) || null : null),
    [activeSmartId, smartFolders]
  )
  const effectiveFilter = favoritesOnly ? 'favorites' : filter
  const selected = menu ? pageById.get(menu.id) || null : null
  const shown = useMemo(
    () =>
      (activeSmartFolder
        ? pages.filter((page) =>
            matchesSmartFolder(page, metadata[page.id]?.kind === 'folder', activeSmartFolder)
          )
        : query.trim()
          ? searchResults
          : activeTag
            ? pages.filter((page) => (page.tags || []).includes(activeTag))
            : effectiveFilter === 'favorites'
              ? pages.filter((page) => page.pinned)
              : effectiveFilter === 'recent'
                ? pages.filter((page) => metadata[page.id]?.kind !== 'folder')
                : pages.filter((page) => page.parentId === folder)
      ).sort((a, b) => {
        if (effectiveFilter === 'recent') {
          return b.updatedAt.localeCompare(a.updatedAt)
        }
        if (!query.trim() && !activeSmartFolder && effectiveFilter === 'all') {
          const aFolder = metadata[a.id]?.kind === 'folder' ? 0 : 1
          const bFolder = metadata[b.id]?.kind === 'folder' ? 0 : 1
          if (aFolder !== bFolder) return aFolder - bFolder
        }
        return sort === 'name'
          ? a.title.localeCompare(b.title, 'pt-BR')
          : sort === 'created'
            ? b.createdAt.localeCompare(a.createdAt)
            : b.updatedAt.localeCompare(a.updatedAt)
      }),
    [activeSmartFolder, query, searchResults, activeTag, effectiveFilter, pages, folder, sort, metadata]
  )
  const shownIdSet = useMemo(() => new Set(shown.slice(0, renderLimit).map((p) => p.id)), [shown, renderLimit])
  const recent = useMemo(
    () =>
      pages
        .filter((page) => metadata[page.id]?.kind !== 'folder' && !shownIdSet.has(page.id))
        .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
        .slice(0, 6),
    [pages, metadata, shownIdSet]
  )
  // Keep selection scoped to the current search, filter and folder.
  const selectedIds = useMemo(
    () => shown.filter((page) => checked.has(page.id)).map((page) => page.id),
    [shown, checked]
  )
  const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds])
  const allChecked = shown.length > 0 && selectedIds.length === shown.length
  const allSelectedPinned = useMemo(
    () => selectedIds.length > 0 && selectedIds.every((id) => pageById.get(id)?.pinned),
    [selectedIds, pageById]
  )
  const hasSelectedDownloadables = useMemo(
    () => selectedIds.some((id) => metadata[id]?.kind !== 'folder'),
    [selectedIds, metadata]
  )

  const toggle = (id: string, range = false) => {
    const next = new Set(selectedIds)
    const start = shown.findIndex((page) => page.id === anchor.current)
    const end = shown.findIndex((page) => page.id === id)
    if (range && start >= 0 && end >= 0) {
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
    setActiveTag(null)
    setActiveSmartId(null)
    onQuery('')
    setFilter('all')
    onFolder(id)
  }

  const requestBatch = (action: 'move' | 'delete', ids = selectedIds) => {
    setDestination('')
    setRecursiveDelete(false)
    setBatchDialog({ action, ids })
    setMenu(null)
  }

  const drop = (event: React.DragEvent, parentId: string | null) => {
    event.preventDefault()
    event.stopPropagation()
    setDropTarget(null)
    setExternalDragOver(false)
    setDraggingIds(new Set())
    if (busy) return
    const ids = readDraggedPages(event.dataTransfer)
    if (ids.length) {
      void move(ids, parentId)
      return
    }
    if (event.dataTransfer.items?.length || event.dataTransfer.files?.length) {
      void collectDroppedTree(event.dataTransfer)
        .then((nodes) => importNodes(nodes, parentId))
        .catch((error) =>
          onError(error instanceof Error ? error.message : 'Falha ao ler arquivos arrastados')
        )
    }
  }

  // Marquee / lasso selection when dragging on empty space of the library grid/list.
  useEffect(() => {
    if (!marquee) return
    const onMove = (event: MouseEvent) => {
      setMarquee((previous) => {
        if (!previous) return null
        const next = { ...previous, currentX: event.clientX, currentY: event.clientY }
        const left = Math.min(next.startX, next.currentX)
        const right = Math.max(next.startX, next.currentX)
        const top = Math.min(next.startY, next.currentY)
        const bottom = Math.max(next.startY, next.currentY)
        if (right - left > 6 || bottom - top > 6) {
          const hit = new Set<string>(next.additive ? next.base : [])
          entriesRef.current
            ?.querySelectorAll<HTMLElement>('[data-entry-id]')
            .forEach((element) => {
              const box = element.getBoundingClientRect()
              if (box.right >= left && box.left <= right && box.bottom >= top && box.top <= bottom) {
                const entryId = element.dataset.entryId
                if (entryId) hit.add(entryId)
              }
            })
          setChecked(hit)
        }
        return next
      })
    }
    const onUp = () => setMarquee(null)
    window.addEventListener('mousemove', onMove)
    window.addEventListener('mouseup', onUp)
    return () => {
      window.removeEventListener('mousemove', onMove)
      window.removeEventListener('mouseup', onUp)
    }
  }, [marquee !== null])

  const crumbs = useMemo(() => {
    const list: PageMeta[] = []
    let ancestor = folder ? pageById.get(folder) : undefined
    const visited = new Set<string>()
    while (ancestor && !visited.has(ancestor.id)) {
      visited.add(ancestor.id)
      list.unshift(ancestor)
      ancestor = ancestor.parentId ? pageById.get(ancestor.parentId) : undefined
    }
    return list
  }, [folder, pageById])

  const batchDescendantCount = useMemo(
    () =>
      batchDialog?.action === 'delete' ? countDescendants(batchDialog.ids, pages) : 0,
    [batchDialog, pages]
  )

  const libraryCounts = useMemo(() => {
    const folders = pages.reduce((count, page) => count + (metadata[page.id]?.kind === 'folder' ? 1 : 0), 0)
    return { folders, notes: pages.length - folders }
  }, [pages, metadata])
  const currentFolderName = folder ? pageById.get(folder)?.title || 'Pasta atual' : 'Biblioteca'
  const contextMultiSelected =
    !!selected && selectedSet.has(selected.id) && selectedIds.length > 1

  if (loading && !pages.length)
    return (
      <main id="main-content" className="library-home">
        <p role="status">Carregando documentos…</p>
      </main>
    )

  const marqueeStyle =
    marquee &&
    (Math.abs(marquee.currentX - marquee.startX) > 6 ||
      Math.abs(marquee.currentY - marquee.startY) > 6)
      ? {
          left: Math.min(marquee.startX, marquee.currentX),
          top: Math.min(marquee.startY, marquee.currentY),
          width: Math.abs(marquee.currentX - marquee.startX),
          height: Math.abs(marquee.currentY - marquee.startY)
        }
      : null

  return (
    <main
      id="main-content"
      tabIndex={-1}
      className={`dashboard-main library-home ${externalDragOver ? 'is-external-drag' : ''}`}
      onClick={() => setMenu(null)}
      onDragOver={(event) => {
        if (hasExternalFiles(event.dataTransfer)) {
          event.preventDefault()
          event.dataTransfer.dropEffect = 'copy'
          setExternalDragOver(true)
        }
      }}
      onDragLeave={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
          setExternalDragOver(false)
          setDropTarget(null)
        }
      }}
      onDrop={(event) => {
        if (hasExternalFiles(event.dataTransfer)) drop(event, folder)
      }}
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
            <p className="library-heading-summary">
              {libraryCounts.notes} {libraryCounts.notes === 1 ? 'nota' : 'notas'}
              {' · '}{libraryCounts.folders} {libraryCounts.folders === 1 ? 'pasta' : 'pastas'}
            </p>
          </div>
          <div className="library-actions">
            <ActionMenu label="Importar" className="library-import-menu" icon={<Upload size={17} aria-hidden="true" />}>
              <button
                className="btn secondary"
                disabled={busy}
                onClick={() => mdImportRef.current?.click()}
              >
                <Upload size={17} /> Importar .md
              </button>
              <button className="btn secondary" disabled={busy} onClick={() => importRef.current?.click()}>
                <Upload size={17} /> Importar arquivos
              </button>
              <button className="btn secondary" disabled={busy} onClick={() => folderImportRef.current?.click()}>
                <FolderUp size={17} /> Importar pasta
              </button>
            </ActionMenu>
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
            <input
              type="file"
              multiple
              accept=".md,.markdown,.txt"
              ref={mdImportRef}
              hidden
              aria-label="Importar notas Markdown"
              onChange={(event) => {
                if (event.target.files?.length)
                  void importNodes(collectInputTree(event.target.files), folder)
                event.target.value = ''
              }}
            />
          </div>
        </header>
        <div className="library-toolbar">
          <label className="library-search">
            <Search size={18} />
            <input
              data-global-search
              aria-label="Buscar por título, tag ou texto em toda a biblioteca"
              placeholder="Buscar em todas as pastas e notas…"
              title="Busca por título, tag e conteúdo em toda a biblioteca"
              value={query}
              onChange={(event) => {
                setChecked(new Set())
                onQuery(event.target.value)
              }}
            />
          </label>
          <div className="library-scope-tabs" role="tablist" aria-label="Seção da biblioteca">
            <button
              type="button"
              role="tab"
              aria-selected={effectiveFilter === 'all'}
              className={`btn sm ${effectiveFilter === 'all' ? 'primary' : 'quiet'}`}
              onClick={() => {
                setChecked(new Set())
                setFilter('all')
              }}
            >
              <Folder size={14} /> Pastas
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={effectiveFilter === 'recent'}
              className={`btn sm ${effectiveFilter === 'recent' ? 'primary' : 'quiet'}`}
              onClick={() => {
                setChecked(new Set())
                setFilter('recent')
              }}
            >
              <FileText size={14} /> Recentes
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={effectiveFilter === 'favorites'}
              className={`btn sm ${effectiveFilter === 'favorites' ? 'primary' : 'quiet'}`}
              onClick={() => {
                setChecked(new Set())
                setFilter('favorites')
              }}
            >
              <Star size={14} /> Favoritos
            </button>
          </div>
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
            className="icon-btn library-tool-icon"
            title={view === 'grid' ? 'Ver como lista' : 'Ver como grade'}
            aria-label={view === 'grid' ? 'Ver como lista' : 'Ver como grade'}
            aria-pressed={view === 'grid'}
            onClick={() =>
              preference('cathub.library.view.v1', view === 'grid' ? 'list' : 'grid', setView)
            }
          >
            {view === 'grid' ? <List size={20} /> : <LayoutGrid size={20} />}
          </button>
          <input
            type="file"
            multiple
            ref={importRef}
            hidden
            aria-label="Arquivos para a biblioteca"
            onChange={(event) => {
              if (event.target.files?.length)
                void importNodes(collectInputTree(event.target.files), folder)
              event.target.value = ''
            }}
          />
          <input
            type="file"
            multiple
            ref={(node) => {
              folderImportRef.current = node
              if (node) {
                node.setAttribute('webkitdirectory', '')
                node.setAttribute('directory', '')
              }
            }}
            hidden
            aria-label="Pasta do computador para a biblioteca"
            onChange={(event) => {
              if (event.target.files?.length)
                void importNodes(collectInputTree(event.target.files), folder)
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
              event.stopPropagation()
              event.dataTransfer.dropEffect = hasExternalFiles(event.dataTransfer) ? 'copy' : 'move'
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
                event.stopPropagation()
                event.dataTransfer.dropEffect = hasExternalFiles(event.dataTransfer)
                  ? 'copy'
                  : 'move'
                setDropTarget(`crumb-${page.id}`)
              }}
              onDragLeave={() => setDropTarget(null)}
              onDrop={(event) => drop(event, page.id)}
            >
              / {page.title}
            </button>
          ))}
        </nav>
        {!query.trim() && !folder && (
          <div className="library-tags-strip" role="group" aria-label="Pastas inteligentes">
            <span className="library-tags-label">
              <Folder size={13} aria-hidden="true" /> Pastas inteligentes
            </span>
            {smartFolders.map((sf) => {
              const count = pages.filter((p) =>
                matchesSmartFolder(p, metadata[p.id]?.kind === 'folder', sf)
              ).length
              const active = activeSmartId === sf.id
              return (
                <span key={sf.id} style={{ display: 'inline-flex', alignItems: 'center', gap: 2 }}>
                  <button
                    type="button"
                    className={`tag-pill ${active ? 'tag-active' : ''}`}
                    aria-pressed={active}
                    onClick={() => {
                      setActiveTag(null)
                      setActiveSmartId((cur) => (cur === sf.id ? null : sf.id))
                    }}
                  >
                    {sf.name} ({count})
                  </button>
                  {!sf.builtIn && (
                    <button
                      type="button"
                      className="icon-btn"
                      style={{ width: 20, height: 20, padding: 0 }}
                      aria-label={`Remover pasta inteligente ${sf.name}`}
                      onClick={() => {
                        const next = smartFolders.filter((item) => item.id !== sf.id)
                        setSmartFolders(next)
                        saveCustomSmartFolders(next)
                        if (activeSmartId === sf.id) setActiveSmartId(null)
                      }}
                    >
                      <X size={12} />
                    </button>
                  )}
                </span>
              )
            })}
            <button
              type="button"
              className="tag-pill"
              onClick={() => {
                setSmartName('')
                setSmartQuery(query)
                setSmartTag(activeTag || '')
                setSmartPeriod('any')
                setSmartPinned(false)
                setSmartDialogOpen(true)
              }}
            >
              + Salvar filtro
            </button>
            {activeSmartId && (
              <button
                type="button"
                className="tag-pill"
                onClick={() => setActiveSmartId(null)}
              >
                Limpar pasta inteligente
              </button>
            )}
          </div>
        )}
        {popularTags.length > 0 && !query.trim() && !folder && (
          <div className="library-tags-strip" role="group" aria-label="Filtrar por tags populares">
            <span className="library-tags-label">Tags</span>
            {popularTags.map(([tag, count]) => (
              <button
                key={tag}
                type="button"
                className={`tag-pill ${activeTag === tag ? 'tag-active' : ''}`}
                aria-pressed={activeTag === tag}
                onClick={() => setActiveTag((cur) => (cur === tag ? null : tag))}
              >
                #{tag} ({count})
              </button>
            ))}
            {activeTag && (
              <button
                type="button"
                className="tag-pill"
                onClick={() => setActiveTag(null)}
              >
                Limpar tag
              </button>
            )}
          </div>
        )}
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
                className="btn secondary"
                disabled={busy}
                onClick={() => void runPinBatch(selectedIds, !allSelectedPinned)}
              >
                <Star size={16} fill={allSelectedPinned ? 'currentColor' : 'none'} />{' '}
                {allSelectedPinned ? 'Desfavoritar' : 'Favoritar'}
              </button>
              <button
                className="btn secondary"
                disabled={busy}
                onClick={() => void runDuplicateBatch(selectedIds)}
              >
                <Copy size={16} /> Duplicar
              </button>
              {hasSelectedDownloadables && (
                <button
                  className="btn secondary"
                  disabled={busy}
                  onClick={() => void runDownloadBatch(selectedIds)}
                >
                  <Download size={16} /> Baixar
                </button>
              )}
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
          ) : null}
        </div>
        <p className="library-operation-status" role="status" aria-live="polite">
          {busy ? progressText || 'Organizando biblioteca…' : notice}
        </p>
        {externalDragOver && (
          <div className="library-drop-banner" aria-live="polite">
            <Upload size={18} />
            <span>
              Solte arquivos ou pastas para importar em{' '}
              <strong>
                {dropTarget && dropTarget !== 'root' && !dropTarget.startsWith('crumb-')
                  ? pageById.get(dropTarget)?.title || currentFolderName
                  : dropTarget === 'root'
                    ? 'Biblioteca'
                    : currentFolderName}
              </strong>
            </span>
          </div>
        )}
        <section
          ref={entriesRef}
          className={`knowledge-entries ${view}`}
          aria-label="Áreas de conhecimento e documentos"
          aria-busy={busy}
          onMouseDown={(event) => {
            if (event.button !== 0 || busy) return
            if ((event.target as HTMLElement).closest('.knowledge-entry, button, input, label, a'))
              return
            setMenu(null)
            setMarquee({
              startX: event.clientX,
              startY: event.clientY,
              currentX: event.clientX,
              currentY: event.clientY,
              additive: event.ctrlKey || event.metaKey || event.shiftKey,
              base: new Set(selectedIds)
            })
          }}
          onDragOver={(event) => {
            event.preventDefault()
            event.dataTransfer.dropEffect = hasExternalFiles(event.dataTransfer) ? 'copy' : 'move'
          }}
          onDrop={(event) => drop(event, folder)}
        >
          {!shown.length && (
            <div className="library-empty">
              <Folder size={30} />
              <h2>{query.trim() || activeTag || favoritesOnly || filter === 'favorites'
                ? 'Nenhum documento encontrado'
                : !pages.length ? 'Comece com uma nota.' : 'Esta pasta ainda está vazia.'}</h2>
              <p>{query.trim() || activeTag || favoritesOnly || filter === 'favorites'
                ? 'Experimente outro termo ou ajuste os filtros para encontrar seus documentos.'
                : 'Uma ideia, um trecho de livro, algo para lembrar. Escreva aqui ou traga seus arquivos.'}</p>
              {!(query.trim() || activeTag || favoritesOnly || filter === 'favorites') && (
                <button type="button" className="btn primary" disabled={busy} onClick={() => onAdd(folder)}>
                  <Plus size={17} /> {!pages.length ? 'Criar primeira nota' : 'Criar nota nesta pasta'}
                </button>
              )}
            </div>
          )}
          {shown.slice(0, renderLimit).map((page) => {
            const Icon = libraryIcon(page, metadata)
            const isFolder = metadata[page.id]?.kind === 'folder'
            const children = childCountByParent.get(page.id) || 0
            const isChecked = selectedSet.has(page.id)
            const isDragging = draggingIds.has(page.id)
            const extBadge = !isFolder ? attachmentBadge(page) : null
            return (
              <article
                key={page.id}
                data-entry-id={page.id}
                className={`knowledge-entry ${isChecked ? 'is-checked' : ''} ${isDragging ? 'is-dragging' : ''} ${dropTarget === page.id ? 'is-drop-target' : ''}`}
                draggable={!busy}
                onDragStart={(event) => {
                  const ids = isChecked ? selectedIds : [page.id]
                  setDraggingIds(new Set(ids))
                  event.dataTransfer.effectAllowed = 'move'
                  event.dataTransfer.setData(PAGE_DRAG_TYPE, JSON.stringify(ids))
                  if (ids.length > 1 && typeof document !== 'undefined') {
                    const badge = document.createElement('div')
                    badge.className = 'library-drag-badge'
                    badge.textContent = `Movendo ${ids.length} itens`
                    document.body.appendChild(badge)
                    event.dataTransfer.setDragImage(badge, 16, 16)
                    window.setTimeout(() => badge.remove(), 0)
                  }
                }}
                onDragEnd={() => {
                  setDropTarget(null)
                  setExternalDragOver(false)
                  setDraggingIds(new Set())
                }}
                onContextMenu={(event) => {
                  event.preventDefault()
                  setMenu({ id: page.id, x: event.clientX, y: event.clientY })
                }}
                onDragOver={(event) => {
                  event.preventDefault()
                  event.stopPropagation()
                  event.dataTransfer.dropEffect = hasExternalFiles(event.dataTransfer) ? 'copy' : 'move'
                  setDropTarget(page.id)
                }}
                onDragLeave={(event) => {
                  if (!event.currentTarget.contains(event.relatedTarget as Node | null))
                    setDropTarget(null)
                }}
                onDrop={(event) => {
                  drop(event, page.id)
                }}
              >
                <label className="knowledge-checkbox" title="Selecionar item">
                  <input
                    type="checkbox"
                    aria-label={`Selecionar ${page.title}`}
                    checked={isChecked}
                    disabled={busy}
                    onChange={(event) =>
                      toggle(page.id, (event.nativeEvent as MouseEvent).shiftKey)
                    }
                  />
                </label>
                <button
                  className="knowledge-open"
                  disabled={busy}
                  onDoubleClick={() => {
                    setChecked(new Set())
                    open(page)
                  }}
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
                    <strong style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                      {page.title}
                      {page.locked && (
                        page.unlocked ? (
                          <LockOpen size={13} style={{ color: '#10b981', flexShrink: 0 }} aria-label="Desbloqueada" />
                        ) : (
                          <Lock size={13} style={{ color: 'var(--orange, #d97706)', flexShrink: 0 }} aria-label="Protegida por senha" />
                        )
                      )}
                      {extBadge && <em className="knowledge-ext-badge">{extBadge}</em>}
                    </strong>
                    <small>
                      {page.locked && !page.unlocked
                        ? 'Protegida por senha'
                        : isFolder
                          ? `${children} itens`
                          : page.documentView && page.documentView !== 'note'
                            ? DOCUMENT_VIEW_LABELS[page.documentView]
                            : page.preview || 'Documento vazio'}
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
        {shown.length > renderLimit && (
          <div style={{ display: 'flex', justifyContent: 'center', padding: '12px 0' }}>
            <button
              type="button"
              className="btn ghost"
              onClick={() => setRenderLimit((n) => n + RENDER_BATCH)}
            >
              Mostrar mais ({shown.length - renderLimit} restantes)
            </button>
          </div>
        )}
        {effectiveFilter === 'all' && !query.trim() && !activeTag && recent.length > 0 && (
          <section className="home-content-grid library-recent">
            <h2>Recentes em outras pastas</h2>
            <div className="library-recent-list">
              {recent.map((page) => (
                <button className="recent-item" key={page.id} onClick={() => onOpen(page.id)}>
                  <FileText size={17} />
                  <span>{page.title}</span>
                  <small>{page.parentId ? folderPath(page.parentId, pageById) : date(page.updatedAt)}</small>
                </button>
              ))}
            </div>
          </section>
        )}
        {smartDialogOpen && (
          <Dialog
            className="modal-card"
            labelledBy="smart-folder-title"
            onClose={() => setSmartDialogOpen(false)}
          >
            <h2 id="smart-folder-title">Nova pasta inteligente</h2>
            <p className="modal-lead">
              Salve um filtro dinâmico sem mover as notas originais.
            </p>
            <form
              className="dialog-form"
              onSubmit={(event) => {
                event.preventDefault()
                const clean = smartName.trim()
                if (!clean) return
                const nextFolder: SmartFolder = {
                  id: `smart-${Date.now().toString(36)}`,
                  name: clean,
                  query: smartQuery.trim() || undefined,
                  tag: smartTag.trim().replace(/^#/, '') || undefined,
                  updatedWithinDays: smartPeriod === 'week' ? 7 : undefined,
                  notUpdatedWithinDays:
                    smartPeriod === 'stale14' ? 14 : smartPeriod === 'stale30' ? 30 : undefined,
                  pinnedOnly: smartPinned || undefined,
                  withoutTags: smartWithoutTags || undefined
                }
                const next = [...smartFolders, nextFolder]
                setSmartFolders(next)
                saveCustomSmartFolders(next)
                setActiveSmartId(nextFolder.id)
                setSmartDialogOpen(false)
              }}
            >
              <label>
                Nome do filtro
                <input
                  required
                  maxLength={60}
                  placeholder="Ex.: Notas de Biologia sem alterações recentes"
                  value={smartName}
                  onChange={(e) => setSmartName(e.target.value)}
                />
              </label>
              <label>
                Termo ou assunto (opcional)
                <input
                  maxLength={80}
                  placeholder="Ex.: biologia"
                  value={smartQuery}
                  onChange={(e) => setSmartQuery(e.target.value)}
                />
              </label>
              <label>
                Tag específica (opcional)
                <input
                  maxLength={40}
                  placeholder="Ex.: revisao"
                  value={smartTag}
                  onChange={(e) => setSmartTag(e.target.value)}
                />
              </label>
              <label>
                Período de atualização
                <select
                  value={smartPeriod}
                  onChange={(e) =>
                    setSmartPeriod(e.target.value as 'any' | 'week' | 'stale14' | 'stale30')
                  }
                >
                  <option value="any">Qualquer data</option>
                  <option value="week">Alterados nos últimos 7 dias</option>
                  <option value="stale14">Sem alterações há 14+ dias</option>
                  <option value="stale30">Sem alterações há 30+ dias</option>
                </select>
              </label>
              <label style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <input
                  type="checkbox"
                  checked={smartPinned}
                  onChange={(e) => setSmartPinned(e.target.checked)}
                />
                <span>Apenas favoritas</span>
              </label>
              <label style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <input
                  type="checkbox"
                  checked={smartWithoutTags}
                  onChange={(e) => setSmartWithoutTags(e.target.checked)}
                />
                <span>Apenas notas sem tags</span>
              </label>
              <div className="modal-actions">
                <button type="button" className="btn quiet" onClick={() => setSmartDialogOpen(false)}>
                  Cancelar
                </button>
                <button type="submit" className="btn primary">
                  Salvar pasta inteligente
                </button>
              </div>
            </form>
          </Dialog>
        )}
        {marqueeStyle && <div className="library-marquee" style={marqueeStyle} aria-hidden="true" />}
        {menu && selected && (
          <ContextMenu x={menu.x} y={menu.y} onClose={() => setMenu(null)} label={contextMultiSelected ? `Ações para ${selectedIds.length} itens selecionados` : `Ações de ${selected.title}`}>
            {contextMultiSelected ? (
              <>
                <div className="library-context-header">{selectedIds.length} itens selecionados</div>
                <button role="menuitem" onClick={() => requestBatch('move', selectedIds)}>
                  Mover {selectedIds.length} itens…
                </button>
                <button
                  role="menuitem"
                  onClick={() => void runPinBatch(selectedIds, !allSelectedPinned)}
                >
                  {allSelectedPinned ? 'Desfavoritar selecionados' : 'Favoritar selecionados'}
                </button>
                <button role="menuitem" onClick={() => void runDuplicateBatch(selectedIds)}>
                  Duplicar {selectedIds.length} itens
                </button>
                {hasSelectedDownloadables && (
                  <button
                    role="menuitem"
                    onClick={() => {
                      setMenu(null)
                      void runDownloadBatch(selectedIds)
                    }}
                  >
                    Baixar selecionados
                  </button>
                )}
                <button
                  role="menuitem"
                  className="danger-text"
                  onClick={() => requestBatch('delete', selectedIds)}
                >
                  Excluir {selectedIds.length} itens
                </button>
              </>
            ) : (
              <>
                <button
                  role="menuitem"
                  onClick={() => {
                    open(selected)
                    setMenu(null)
                  }}
                >
                  Abrir
                </button>
                {metadata[selected.id]?.kind !== 'folder' && <>
                  <DocumentViewSelect value={selected.documentView || 'note'} disabled={busy}
                    onChange={view => { onChangeView(selected.id, view); setMenu(null) }} />
                  <button role="menuitem" onClick={() => { onAdd(selected.id); setMenu(null) }}>Nova subnota</button>
                </>}
                {onToggleFolderKind && (
                  <button
                    role="menuitem"
                    onClick={() => {
                      const target = selected
                      setMenu(null)
                      onToggleFolderKind(target)
                    }}
                  >
                    {metadata[selected.id]?.kind === 'folder'
                      ? 'Transformar em nota'
                      : 'Transformar em pasta'}
                  </button>
                )}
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
                  onClick={() => void runDuplicateBatch([selected.id])}
                >
                  Duplicar
                </button>
                {onManageFolderLock && (
                  selected.locked ? (
                    <>
                      {selected.unlocked && (
                        <button
                          role="menuitem"
                          onClick={() => {
                            setMenu(null)
                            onManageFolderLock(selected, 'relock')
                          }}
                        >
                          <Lock size={14} /> Trancar pasta agora
                        </button>
                      )}
                      <button
                        role="menuitem"
                        onClick={() => {
                          setMenu(null)
                          onManageFolderLock(selected, 'change')
                        }}
                      >
                        <KeyRound size={14} /> Alterar senha
                      </button>
                      <button
                        role="menuitem"
                        onClick={() => {
                          setMenu(null)
                          onManageFolderLock(selected, 'remove')
                        }}
                      >
                        <LockOpen size={14} /> Remover senha
                      </button>
                    </>
                  ) : (
                    <button
                      role="menuitem"
                      onClick={() => {
                        setMenu(null)
                        onManageFolderLock(selected, 'set')
                      }}
                    >
                      <Lock size={14} /> Proteger com senha
                    </button>
                  )
                )}
                {metadata[selected.id]?.kind !== 'folder' && (
                  <button
                    role="menuitem"
                    onClick={() => {
                      setMenu(null)
                      void runDownloadBatch([selected.id])
                    }}
                  >
                    Baixar arquivo / Markdown
                  </button>
                )}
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
                          canMoveTo([selected.id], page.id, pageById)
                      )
                      .map((page) => (
                        <option key={page.id} value={page.id}>
                          {folderPath(page.id, pageById)}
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
              </>
            )}
          </ContextMenu>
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
                  {batchDescendantCount > 0 && recursiveDelete
                    ? `Excluir permanentemente ${batchDialog.ids.length} item(ns) e ${batchDescendantCount} subitem(ns)?`
                    : 'Excluir permanentemente? Subitens não selecionados serão mantidos na raiz.'}
                </p>
                {batchDescendantCount > 0 && (
                  <label className="library-recursive-option">
                    <input
                      type="checkbox"
                      checked={recursiveDelete}
                      disabled={busy}
                      onChange={(event) => setRecursiveDelete(event.target.checked)}
                    />
                    <span>
                      Excluir também os <strong>{batchDescendantCount}</strong>{' '}
                      {batchDescendantCount === 1
                        ? 'item dentro da pasta selecionada'
                        : 'itens dentro das pastas selecionadas'}
                    </span>
                  </label>
                )}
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
                        await onBatch({
                          action: 'delete',
                          ids: batchDialog.ids,
                          recursive: recursiveDelete
                        })
                        setChecked(new Set())
                        setBatchDialog(null)
                        setNotice(
                          recursiveDelete && batchDescendantCount > 0
                            ? 'Itens excluídos permanentemente.'
                            : 'Itens excluídos.'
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
                          canMoveTo(batchDialog.ids, page.id, pageById)
                      )
                      .sort((a, b) =>
                        folderPath(a.id, pageById).localeCompare(folderPath(b.id, pageById), 'pt-BR')
                      )
                      .map((page) => (
                        <option key={page.id} value={page.id}>
                          {folderPath(page.id, pageById)}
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
                  {Object.keys(libraryIcons).map((iconName) => (
                    <option key={iconName}>{iconName}</option>
                  ))}
                </select>
              </label>
              <div className="library-icon-grid" role="group" aria-label="Grade de ícones">
                {Object.entries(libraryIcons).map(([iconName, IconComp]) => (
                  <button
                    key={iconName}
                    type="button"
                    title={iconName}
                    aria-label={`Ícone ${iconName}`}
                    aria-pressed={icon === iconName}
                    className={`library-icon-choice ${icon === iconName ? 'active' : ''}`}
                    onClick={() => setIcon(iconName)}
                  >
                    <IconComp size={17} />
                  </button>
                ))}
              </div>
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
