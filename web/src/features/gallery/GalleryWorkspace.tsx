import { useEffect, useMemo, useRef, useState } from 'react'
import {
  CheckSquare,
  ChevronLeft,
  ChevronRight,
  Download,
  File,
  Film,
  FolderOpen,
  Image,
  Music,
  RefreshCw,
  Search,
  Square,
  X,
  ZoomIn,
  ZoomOut
} from 'lucide-react'
import { api, download } from '../../api'
import { HeaderNav } from '../../components/AppSidebar'
import { ContextMenu } from '../../components/ContextMenu'
import { Dialog } from '../../components/Dialog'
import { extractAttachmentIdFromSrc } from '../github-sync/api'
import { GitHubAttachmentPolicy } from '../github-sync/GitHubAttachmentPolicy'
import './gallery.css'

type Item = {
  id: string
  name: string
  size: number
  mime: string
  url: string
  notes: Array<{ id: string; title: string; path: string }>
}
type Kind = 'all' | 'image' | 'video' | 'audio' | 'document'
type SortKey = 'name-asc' | 'name-desc' | 'size-desc' | 'size-asc' | 'kind'

function kind(item: Item): Kind {
  if (item.mime.startsWith('image/') || /\.(png|jpe?g|gif|webp|avif)$/i.test(item.name)) return 'image'
  if (item.mime.startsWith('video/') || /\.(mp4|webm|mov|m4v|ogv|mkv|avi|ts|3gp|flv)$/i.test(item.name)) return 'video'
  if (item.mime.startsWith('audio/') || /\.(mp3|wav|ogg|m4a|flac|aac|opus)$/i.test(item.name)) return 'audio'
  return 'document'
}
function bytes(size: number) {
  if (size >= 1024 * 1024 * 1024) return `${(size / 1024 / 1024 / 1024).toFixed(2)} GB`
  return size < 1024 * 1024
    ? `${(size / 1024).toFixed(1)} KB`
    : `${(size / 1024 / 1024).toFixed(1)} MB`
}

export function GalleryWorkspace({
  onLibrary,
  onOpenNote,
  onChat,
  onGraph
}: {
  onLibrary: () => void
  onOpenNote: (id: string) => void
  onChat: () => void
  onGraph: () => void
}) {
  const [items, setItems] = useState<Item[]>([])
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState<Kind>('all')
  const [folder, setFolder] = useState('')
  const [sortBy, setSortBy] = useState<SortKey>('name-asc')
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set())
  const [preview, setPreview] = useState<Item | null>(null)
  const [zoom, setZoom] = useState(1)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [downloadProgress, setDownloadProgress] = useState<{ loaded: number; total: number; label: string } | null>(null)
  const downloadAbortRef = useRef<AbortController | null>(null)
  const [revision, setRevision] = useState(0)
  const [imageMenu, setImageMenu] = useState<{ x: number; y: number; attachmentId: string } | null>(null)

  useEffect(() => {
    const controller = new AbortController()
    setLoading(true)
    setError('')
    api<{ items: Item[] }>('/gallery', { signal: controller.signal })
      .then((data) => {
        setItems(data.items)
        setSelectedIds(new Set())
      })
      .catch((e) => {
        if (!controller.signal.aborted) setError(e.message)
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false)
      })
    return () => controller.abort()
  }, [revision])

  useEffect(() => {
    setZoom(1)
  }, [preview])

  const folders = useMemo(
    () => [...new Set(items.flatMap((item) => item.notes.map((note) => note.path)))].sort(),
    [items]
  )

  const visible = useMemo(() => {
    const filtered = items.filter(
      (item) =>
        (filter === 'all' || kind(item) === filter) &&
        (!folder ||
          (folder === '__unlinked'
            ? !item.notes.length
            : item.notes.some((note) => note.path === folder))) &&
        `${item.name} ${item.notes.map((note) => note.path).join(' ')}`
          .toLocaleLowerCase()
          .includes(query.toLocaleLowerCase())
    )
    return [...filtered].sort((a, b) => {
      if (sortBy === 'name-asc') return a.name.localeCompare(b.name, 'pt-BR')
      if (sortBy === 'name-desc') return b.name.localeCompare(a.name, 'pt-BR')
      if (sortBy === 'size-desc') return b.size - a.size
      if (sortBy === 'size-asc') return a.size - b.size
      return kind(a).localeCompare(kind(b)) || a.name.localeCompare(b.name, 'pt-BR')
    })
  }, [items, query, folder, filter, sortBy])

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  const allVisibleSelected =
    visible.length > 0 && visible.every((item) => selectedIds.has(item.id))

  const toggleSelectAllVisible = () => {
    setSelectedIds((prev) => {
      const next = new Set(prev)
      if (allVisibleSelected) {
        for (const item of visible) next.delete(item.id)
      } else {
        for (const item of visible) next.add(item.id)
      }
      return next
    })
  }

  const kindCounts = useMemo(() => {
    const counts = { image: 0, video: 0, audio: 0, document: 0 }
    for (const item of items) {
      const k = kind(item)
      if (k !== 'all') counts[k]++
    }
    return counts
  }, [items])

  const selectedBytes = useMemo(
    () => items.filter((item) => selectedIds.has(item.id)).reduce((sum, item) => sum + item.size, 0),
    [items, selectedIds]
  )

  const previewIndex = preview ? visible.findIndex((item) => item.id === preview.id) : -1

  useEffect(() => {
    if (!preview) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'ArrowRight' && previewIndex >= 0 && previewIndex < visible.length - 1) {
        event.preventDefault()
        setPreview(visible[previewIndex + 1])
      } else if (event.key === 'ArrowLeft' && previewIndex > 0) {
        event.preventDefault()
        setPreview(visible[previewIndex - 1])
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [preview, previewIndex, visible])

  useEffect(() => {
    return () => {
      downloadAbortRef.current?.abort()
    }
  }, [])

  const hasActiveFilter = Boolean(query.trim() || filter !== 'all' || folder)

  const save = async (options?: {
    item?: Item
    ids?: string[]
    folderPath?: string
    kindFilter?: Kind
  }) => {
    downloadAbortRef.current?.abort()
    const controller = new AbortController()
    downloadAbortRef.current = controller
    setBusy(true)
    setError('')
    const label = options?.item
      ? options.item.name
      : options?.ids?.length
        ? `Seleção (${options.ids.length} arquivos)`
        : options?.folderPath
          ? `Pasta ${options.folderPath === '__unlinked' ? 'Sem nota' : options.folderPath}`
          : options?.kindFilter && options.kindFilter !== 'all'
            ? `Filtro (${options.kindFilter})`
            : 'Galeria completa (ZIP)'
    const estimatedBytes = options?.item
      ? options.item.size
      : options?.ids?.length
        ? items.filter((it) => options.ids!.includes(it.id)).reduce((s, it) => s + it.size, 0)
        : options?.folderPath || (options?.kindFilter && options.kindFilter !== 'all')
          ? visible.reduce((s, it) => s + it.size, 0)
          : items.reduce((s, it) => s + it.size, 0)
    setDownloadProgress({ loaded: 0, total: estimatedBytes, label })
    const dlOpts = {
      signal: controller.signal,
      estimatedBytes,
      onProgress: (p: { loaded: number; total: number }) =>
        setDownloadProgress({ loaded: p.loaded, total: p.total || estimatedBytes, label })
    }
    try {
      if (options?.item) {
        await download(options.item.url.slice(4), options.item.name, dlOpts)
      } else if (options?.ids?.length) {
        if (estimatedBytes > 128 * 1024 * 1024) {
          const prepared = await api<{ token: string }>('/gallery/download/prepare', {
            method: 'POST',
            signal: controller.signal,
            body: JSON.stringify({ ids: options.ids })
          })
          await download(
            `/gallery/download?token=${encodeURIComponent(prepared.token)}`,
            'cathub-galeria-selecao.zip',
            { ...dlOpts, estimatedBytes: Math.max(estimatedBytes, 300 * 1024 * 1024) }
          )
        } else {
          await download('/gallery/download', 'cathub-galeria-selecao.zip', {
            ...dlOpts,
            method: 'POST',
            body: { ids: options.ids }
          })
        }
      } else if (options?.folderPath) {
        const qs = new URLSearchParams({ folder: options.folderPath })
        if (options.kindFilter && options.kindFilter !== 'all') qs.set('kind', options.kindFilter)
        await download(`/gallery/download?${qs.toString()}`, 'cathub-galeria-pasta.zip', dlOpts)
      } else if (options?.kindFilter && options.kindFilter !== 'all') {
        const qs = new URLSearchParams({ kind: options.kindFilter })
        await download(`/gallery/download?${qs.toString()}`, `cathub-galeria-${options.kindFilter}.zip`, dlOpts)
      } else {
        await download('/gallery/download', 'cathub-galeria.zip', dlOpts)
      }
    } catch (e) {
      if (controller.signal.aborted) {
        setError('Download cancelado.')
      } else {
        setError(e instanceof Error ? e.message : 'Falha ao baixar arquivo')
      }
    } finally {
      if (downloadAbortRef.current === controller) downloadAbortRef.current = null
      setBusy(false)
      setDownloadProgress(null)
    }
  }

  const renderThumbIcon = (item: Item) => {
    const k = kind(item)
    const ext = item.name.split('.').pop()?.toUpperCase()
    if (k === 'audio')
      return (
        <div>
          <Music size={40} />
          <span>{ext || 'ÁUDIO'}</span>
        </div>
      )
    if (k === 'video')
      return (
        <div>
          <Film size={40} />
          <span>{ext || 'VÍDEO'}</span>
        </div>
      )
    return (
      <div>
        <File size={40} />
        <span>{ext}</span>
      </div>
    )
  }

  return (
    <div className="gallery-workspace">
      <header className="gallery-header">
        <HeaderNav
          active="gallery"
          onLibrary={onLibrary}
          onCurriculum={onLibrary}
          onDashboard={onLibrary}
          onChat={onChat}
          onGraph={onGraph}
        />
      </header>
      <main id="main-content" className="gallery-main">
        <div className="gallery-heading">
          <div>
            <h1>
              <Image size={26} /> Galeria
            </h1>
            <p>Imagens, áudios, vídeos e documentos das suas notas.</p>
          </div>
          <div className="gallery-actions">
            <button
              type="button"
              className="btn"
              disabled={loading}
              onClick={() => {
                setPreview(null)
                setRevision((n) => n + 1)
              }}
            >
              <RefreshCw size={16} /> Atualizar
            </button>
            {hasActiveFilter && visible.length > 0 && visible.length < items.length && (
              <button
                type="button"
                className="btn secondary"
                disabled={busy || loading}
                onClick={() =>
                  void save(
                    query.trim()
                      ? { ids: visible.map((v) => v.id) }
                      : folder
                        ? { folderPath: folder, kindFilter: filter }
                        : { kindFilter: filter }
                  )
                }
              >
                <Download size={16} /> Baixar filtrados ({visible.length})
              </button>
            )}
            <button
              type="button"
              className="btn primary"
              disabled={busy || loading || !items.length}
              onClick={() => void save()}
            >
              <Download size={16} /> {busy ? 'Preparando…' : 'Baixar galeria (ZIP)'}
            </button>
          </div>
        </div>

        <details className="gallery-how">
          <summary>Como funciona</summary>
          <p>
            O ZIP organiza os arquivos pela pasta e pela nota de origem, com nomes legíveis. Extraia
            para usar pelo Explorador. Arquivos compartilhados ficam na primeira nota de origem. Os
            backups das notas preservam textos e links; os arquivos da galeria ficam de fora (ou são
            sincronizados separadamente quando ativado nas Configurações). Notas bloqueadas precisam
            ser desbloqueadas na Biblioteca.
          </p>
        </details>

        <div className="gallery-toolbar">
          <label className="gallery-search">
            <Search size={17} />
            <input
              aria-label="Buscar na galeria"
              placeholder="Buscar arquivo, nota ou pasta na galeria…"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </label>
          <select
            aria-label="Tipo de arquivo"
            value={filter}
            onChange={(e) => setFilter(e.target.value as Kind)}
          >
            <option value="all">Todos os tipos ({items.length})</option>
            <option value="image">Imagens ({kindCounts.image})</option>
            <option value="video">Vídeos ({kindCounts.video})</option>
            <option value="audio">Áudios ({kindCounts.audio})</option>
            <option value="document">Documentos e outros ({kindCounts.document})</option>
          </select>
          <select
            aria-label="Pasta ou nota de origem"
            value={folder}
            onChange={(e) => setFolder(e.target.value)}
          >
            <option value="">Todas as pastas e notas</option>
            <option value="__unlinked">Sem nota vinculada</option>
            {folders.map((path) => (
              <option key={path} value={path}>
                {path}
              </option>
            ))}
          </select>
          <select
            aria-label="Ordenar galeria"
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as SortKey)}
          >
            <option value="name-asc">Nome (A → Z)</option>
            <option value="name-desc">Nome (Z → A)</option>
            <option value="size-desc">Maior tamanho</option>
            <option value="size-asc">Menor tamanho</option>
            <option value="kind">Tipo de arquivo</option>
          </select>
        </div>

        {downloadProgress && (
          <div className="gallery-progress-banner" role="status" aria-live="polite">
            <div className="gallery-progress-info">
              <strong>Baixando {downloadProgress.label}…</strong>
              <span>
                {bytes(downloadProgress.loaded)}
                {downloadProgress.total > 0
                  ? ` / ${bytes(downloadProgress.total)} (${Math.min(
                      100,
                      Math.round((downloadProgress.loaded / downloadProgress.total) * 100)
                    )}%)`
                  : ''}
              </span>
            </div>
            <progress
              max={downloadProgress.total > 0 ? downloadProgress.total : undefined}
              value={downloadProgress.total > 0 ? Math.min(downloadProgress.loaded, downloadProgress.total) : undefined}
            />
            <button
              type="button"
              className="btn secondary sm"
              onClick={() => downloadAbortRef.current?.abort()}
            >
              <X size={14} /> Cancelar download
            </button>
          </div>
        )}

        {error && (
          <p role="alert" className="gallery-notice">
            {error}
          </p>
        )}

        <div className="gallery-status-bar">
          <p role="status">
            {loading
              ? 'Carregando arquivos…'
              : `${visible.length} de ${items.length} arquivos · ${bytes(
                  visible.reduce((sum, item) => sum + item.size, 0)
                )}`}
          </p>
          {visible.length > 0 && (
            <div className="gallery-selection-actions">
              <button
                type="button"
                className="btn quiet sm"
                onClick={toggleSelectAllVisible}
              >
                {allVisibleSelected ? <CheckSquare size={14} /> : <Square size={14} />}{' '}
                {allVisibleSelected ? 'Desmarcar visíveis' : 'Selecionar visíveis'}
              </button>
              {selectedIds.size > 0 && (
                <>
                  <button
                    type="button"
                    className="btn primary sm"
                    disabled={busy}
                    onClick={() => void save({ ids: [...selectedIds] })}
                  >
                    <Download size={14} /> Baixar selecionados ({selectedIds.size} · {bytes(selectedBytes)})
                  </button>
                  <button
                    type="button"
                    className="btn quiet sm"
                    onClick={() => setSelectedIds(new Set())}
                  >
                    Limpar seleção
                  </button>
                </>
              )}
            </div>
          )}
        </div>

        {!loading && !visible.length && (
          <div className="gallery-empty">
            <FolderOpen size={40} />
            <h2>{items.length ? 'Nenhum arquivo encontrado' : 'Sua galeria começa nas notas'}</h2>
            <p>
              {items.length
                ? 'Ajuste a busca ou os filtros.'
                : 'Adicione imagens e arquivos nas notas. Eles aparecem aqui automaticamente.'}
            </p>
          </div>
        )}

        <div className="gallery-grid">
          {visible.map((item) => {
            const isSelected = selectedIds.has(item.id)
            const isImage = kind(item) === 'image'
            const attachmentId = isImage ? extractAttachmentIdFromSrc(item.url) || item.id : null
            return (
              <article
                className={`gallery-card ${isSelected ? 'is-selected' : ''}`}
                key={item.url}
                onContextMenu={(event) => {
                  if (!attachmentId) return
                  event.preventDefault()
                  setImageMenu({ x: event.clientX, y: event.clientY, attachmentId })
                }}
              >
                <div className="gallery-card-media">
                  <label className="gallery-select-check" title="Selecionar arquivo">
                    <input
                      type="checkbox"
                      aria-label={`Selecionar ${item.name}`}
                      checked={isSelected}
                      onChange={() => toggleSelect(item.id)}
                    />
                  </label>
                  <button
                    type="button"
                    className="gallery-thumbnail"
                    aria-label={`Visualizar ${item.name}`}
                    onClick={() => setPreview(item)}
                  >
                    {kind(item) === 'image' ? (
                      <img
                        loading="lazy"
                        src={item.url + (item.url.includes('/workspace/') ? '?inline=1' : '')}
                        alt={item.name}
                      />
                    ) : (
                      renderThumbIcon(item)
                    )}
                  </button>
                </div>
                <div className="gallery-card-body">
                  <strong title={item.name}>{item.name}</strong>
                  <small>{bytes(item.size)}</small>
                  <div className="gallery-origins">
                    {item.notes.length ? (
                      item.notes.map((note) => (
                        <button
                          type="button"
                          key={note.id}
                          title={note.path}
                          onClick={() => onOpenNote(note.id)}
                        >
                          <FolderOpen size={13} /> {note.path}
                        </button>
                      ))
                    ) : (
                      <small>Sem nota vinculada</small>
                    )}
                  </div>
                  <button
                    type="button"
                    className="btn"
                    disabled={busy}
                    onClick={() => void save({ item })}
                  >
                    <Download size={15} /> Baixar arquivo
                  </button>
                </div>
              </article>
            )
          })}
        </div>

        {imageMenu && (
          <ContextMenu
            x={imageMenu.x}
            y={imageMenu.y}
            label="Opções da imagem"
            onClose={() => setImageMenu(null)}
          >
            <GitHubAttachmentPolicy attachmentId={imageMenu.attachmentId} />
          </ContextMenu>
        )}

        {preview && (
          <Dialog
            className="gallery-preview"
            labelledBy="gallery-preview-title"
            onClose={() => setPreview(null)}
          >
            <div className="gallery-preview-header">
              <strong id="gallery-preview-title">
                {preview.name}
                {previewIndex >= 0 ? ` (${previewIndex + 1}/${visible.length})` : ''}
              </strong>
              <div className="gallery-preview-controls">
                {visible.length > 1 && (
                  <div className="gallery-zoom-controls" role="group" aria-label="Navegar na galeria">
                    <button
                      type="button"
                      className="btn sm"
                      aria-label="Arquivo anterior"
                      disabled={previewIndex <= 0}
                      onClick={() => setPreview(visible[previewIndex - 1])}
                    >
                      <ChevronLeft size={15} />
                    </button>
                    <button
                      type="button"
                      className="btn sm"
                      aria-label="Próximo arquivo"
                      disabled={previewIndex < 0 || previewIndex >= visible.length - 1}
                      onClick={() => setPreview(visible[previewIndex + 1])}
                    >
                      <ChevronRight size={15} />
                    </button>
                  </div>
                )}
                {kind(preview) === 'image' && (
                  <div className="gallery-zoom-controls" role="group" aria-label="Zoom da imagem">
                    <button
                      type="button"
                      className="btn sm"
                      aria-label="Diminuir zoom"
                      disabled={zoom <= 0.5}
                      onClick={() => setZoom((z) => Math.max(0.5, Number((z - 0.25).toFixed(2))))}
                    >
                      <ZoomOut size={15} />
                    </button>
                    <button
                      type="button"
                      className="btn sm"
                      aria-label="Restaurar zoom para 100%"
                      onClick={() => setZoom(1)}
                    >
                      {Math.round(zoom * 100)}%
                    </button>
                    <button
                      type="button"
                      className="btn sm"
                      aria-label="Aumentar zoom"
                      disabled={zoom >= 3}
                      onClick={() => setZoom((z) => Math.min(3, Number((z + 0.25).toFixed(2))))}
                    >
                      <ZoomIn size={15} />
                    </button>
                  </div>
                )}
                <button type="button" className="btn" autoFocus onClick={() => setPreview(null)}>
                  Fechar prévia
                </button>
              </div>
            </div>
            {kind(preview) === 'image' ? (
              <div className="gallery-image-stage">
                <img
                  src={`${preview.url}${preview.url.includes('/workspace/') ? '?inline=1' : ''}`}
                  alt={preview.name}
                  style={{
                    transform: `scale(${zoom})`,
                    transformOrigin: 'center top',
                    cursor: zoom > 1 ? 'zoom-out' : 'zoom-in'
                  }}
                  onClick={() => setZoom((z) => (z === 1 ? 2 : 1))}
                />
              </div>
            ) : kind(preview) === 'video' ? (
              <video src={`${preview.url}?inline=1`} controls preload="metadata" playsInline />
            ) : kind(preview) === 'audio' ? (
              <div className="gallery-audio-stage">
                <Music size={52} />
                <audio src={`${preview.url}?inline=1`} controls />
              </div>
            ) : /\.pdf$/i.test(preview.name) ? (
              <iframe title={preview.name} src={`${preview.url}?inline=1`} />
            ) : (
              <p>Baixe este arquivo para abrir no aplicativo correspondente.</p>
            )}
            <button
              type="button"
              className="btn"
              disabled={busy}
              onClick={() => void save({ item: preview })}
            >
              <Download size={15} /> Baixar arquivo
            </button>
          </Dialog>
        )}
      </main>
    </div>
  )
}
