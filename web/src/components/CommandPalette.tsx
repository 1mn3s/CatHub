import { useEffect, useMemo, useRef, useState } from 'react'
import {
  AlertTriangle,
  BookOpen,
  CalendarDays,
  Clock,
  Columns2,
  Command,
  FileText,
  FolderPlus,
  Layers,
  LayoutDashboard,
  Library,
  ListTree,
  MessageSquare,
  Moon,
  Network,
  NotebookPen,
  Palette,
  Plus,
  Printer,
  RefreshCw,
  ScanText,
  Search,
  Settings2,
  Sparkles,
  Sun,
  Trash2
} from 'lucide-react'
import { Dialog } from './Dialog'
import { api } from '../api'
import { usePlugins } from '../features/plugins/PluginsContext'
import { useOptionalGitHubSync } from '../features/github-sync/useGitHubSync'
import type { PageMeta } from '../types'

type CurriculumItemLite = {
  id: string
  kind: string
  title: string
}

type ConversationLite = {
  id: string
  title: string
  updatedAt?: string
}

type PaletteEntry = {
  id: string
  group: 'Ações' | 'Páginas' | 'Currículo' | 'Chat IA' | 'Plugins'
  label: string
  subtitle?: string
  icon: typeof FileText
  run: () => void
  altRun?: () => void
  altLabel?: string
}

export function CommandPalette({
  open,
  onClose,
  pages,
  theme,
  onOpenPage,
  onOpenSplit,
  onNewPage,
  onNewFolder,
  onDailyNote,
  onLibrary,
  onCurriculum,
  onDashboard,
  onChat,
  onOpenConversation,
  onFlashcards,
  onGraph,
  onOcr,
  onTrash,
  onStartPomodoro,
  onPrint,
  onToggleTheme,
  onSettings,
  onOpenAppearance,
  onOpenSync,
  onToggleScratchpad,
  onSyncNow,
  onToggleAI,
  onToggleFocus
}: {
  open: boolean
  onClose: () => void
  pages: PageMeta[]
  theme: 'dark' | 'light'
  onOpenPage: (id: string) => void
  onOpenSplit?: (id: string) => void
  onNewPage: () => void
  onNewFolder?: () => void
  onDailyNote?: () => void
  onLibrary: () => void
  onCurriculum: (id?: string) => void
  onDashboard: () => void
  onChat?: () => void
  onOpenConversation?: (id: string) => void
  onFlashcards?: () => void
  onGraph?: () => void
  onOcr?: () => void
  onTrash?: () => void
  onStartPomodoro?: () => void
  onPrint?: () => void
  onToggleTheme: () => void
  onSettings: () => void
  onOpenAppearance?: () => void
  onOpenSync?: () => void
  onToggleScratchpad?: () => void
  onSyncNow?: () => void
  onToggleAI: () => void
  onToggleFocus?: () => void
}) {
  const [query, setQuery] = useState('')
  const { plugins, modules, openPlugin } = usePlugins()
  const githubSync = useOptionalGitHubSync()
  const [index, setIndex] = useState(0)
  const [remotePages, setRemotePages] = useState<PageMeta[] | null>(null)
  const [conversations, setConversations] = useState<ConversationLite[]>([])
  const [curriculum, setCurriculum] = useState<CurriculumItemLite[]>([])
  const curriculumLoaded = useRef(false)
  const inputRef = useRef<HTMLInputElement>(null)
  const listRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) {
      setQuery('')
      setIndex(0)
      setRemotePages(null)
      setConversations([])
      return
    }
    requestAnimationFrame(() => inputRef.current?.focus())
    if (!curriculumLoaded.current) {
      curriculumLoaded.current = true
      void api<{ items: CurriculumItemLite[] }>('/curriculum/items')
        .then((res) => setCurriculum(res.items || []))
        .catch(() => {
          curriculumLoaded.current = false
        })
    }
  }, [open])

  useEffect(() => {
    if (!open || !query.trim()) {
      setRemotePages(null)
      setConversations([])
      return
    }
    const controller = new AbortController()
    const timer = window.setTimeout(() => {
      const q = encodeURIComponent(query.trim())
      void api<{ pages: PageMeta[] }>(`/pages?search=${q}`, {
        signal: controller.signal
      })
        .then((res) => {
          if (!controller.signal.aborted) setRemotePages(res.pages)
        })
        .catch(() => {})
      void api<{ conversations: ConversationLite[] }>(`/ai/conversations?q=${q}`, {
        signal: controller.signal
      })
        .then((res) => {
          if (!controller.signal.aborted) setConversations(res.conversations || [])
        })
        .catch(() => {})
    }, 180)
    return () => {
      window.clearTimeout(timer)
      controller.abort()
    }
  }, [open, query])

  const entries = useMemo<PaletteEntry[]>(() => {
    const q = query.trim().toLocaleLowerCase('pt-BR')
    const wrap = (fn: () => void) => () => {
      onClose()
      fn()
    }
    const actions: PaletteEntry[] = [
      { id: 'act-new', group: 'Ações', label: 'Nova página', icon: Plus, run: wrap(onNewPage) },
      ...(onNewFolder
        ? [
            {
              id: 'act-folder',
              group: 'Ações' as const,
              label: 'Nova pasta',
              icon: FolderPlus,
              run: wrap(onNewFolder)
            }
          ]
        : []),
      ...(onDailyNote
        ? [
            {
              id: 'act-daily',
              group: 'Ações' as const,
              label: 'Nota de hoje',
              icon: CalendarDays,
              run: wrap(onDailyNote)
            }
          ]
        : []),
      ...(onStartPomodoro
        ? [
            {
              id: 'act-pomo',
              group: 'Ações' as const,
              label: 'Pomodoro (25 min)',
              icon: Clock,
              run: wrap(onStartPomodoro)
            }
          ]
        : []),
      { id: 'act-lib', group: 'Ações', label: 'Biblioteca', icon: Library, run: wrap(onLibrary) },
      {
        id: 'act-curr',
        group: 'Ações',
        label: 'Planejamento de estudos',
        icon: ListTree,
        run: wrap(() => onCurriculum())
      },
      {
        id: 'act-dash',
        group: 'Ações',
        label: 'Painel de aprendizagem',
        icon: LayoutDashboard,
        run: wrap(onDashboard)
      },
      ...(onFlashcards
        ? [
            {
              id: 'act-flashcards',
              group: 'Ações' as const,
              label: 'Flashcards',
              icon: Layers,
              run: wrap(onFlashcards)
            }
          ]
        : []),
      ...(onGraph
        ? [
            {
              id: 'act-graph',
              group: 'Ações' as const,
              label: 'Grafo de conhecimento',
              icon: Network,
              run: wrap(onGraph)
            }
          ]
        : []),
      ...(onOcr
        ? [
            {
              id: 'act-ocr',
              group: 'Ações' as const,
              label: 'OCR e PDFs',
              icon: ScanText,
              run: wrap(onOcr)
            }
          ]
        : []),
      ...(onChat
        ? [
            {
              id: 'act-chat',
              group: 'Ações' as const,
              label: 'Chat de IA',
              icon: MessageSquare,
              run: wrap(onChat)
            }
          ]
        : []),
      ...(onTrash
        ? [
            {
              id: 'act-trash',
              group: 'Ações' as const,
              label: 'Lixeira',
              icon: Trash2,
              run: wrap(onTrash)
            }
          ]
        : []),
      ...(onPrint
        ? [
            {
              id: 'act-print',
              group: 'Ações' as const,
              label: 'Imprimir / Salvar PDF',
              icon: Printer,
              run: wrap(onPrint)
            }
          ]
        : []),
      {
        id: 'act-theme',
        group: 'Ações',
        label: theme === 'dark' ? 'Tema claro' : 'Tema escuro',
        icon: theme === 'dark' ? Sun : Moon,
        run: wrap(onToggleTheme)
      },
      ...(onToggleFocus
        ? [
            {
              id: 'act-focus',
              group: 'Ações' as const,
              label: 'Modo foco',
              icon: Command,
              run: wrap(onToggleFocus)
            }
          ]
        : []),
      ...(onToggleScratchpad
        ? [
            {
              id: 'act-scratchpad',
              group: 'Ações' as const,
              label: 'Rascunho rápido',
              icon: NotebookPen,
              run: wrap(onToggleScratchpad)
            }
          ]
        : []),
      { id: 'act-ai', group: 'Ações', label: 'CatHub AI', icon: Sparkles, run: wrap(onToggleAI) },
      ...(onOpenAppearance
        ? [
            {
              id: 'act-appearance',
              group: 'Ações' as const,
              label: 'Aparência e temas',
              icon: Palette,
              run: wrap(onOpenAppearance)
            }
          ]
        : []),
      ...(onSyncNow || (githubSync?.status.available && githubSync.status.connected)
        ? [
            {
              id: 'act-sync',
              group: 'Ações' as const,
              label: 'Sincronizar agora',
              icon: RefreshCw,
              run: wrap(() => {
                if (onSyncNow) onSyncNow()
                else void githubSync?.syncNow(false)
              })
            }
          ]
        : []),
      ...(githubSync && (githubSync.status.conflicts > 0 || githubSync.status.state === 'conflict')
        ? [
            {
              id: 'act-sync-conflicts',
              group: 'Ações' as const,
              label: 'Resolver conflitos',
              icon: AlertTriangle,
              run: wrap(() => githubSync.openConflicts())
            }
          ]
        : []),
      ...(onOpenSync
        ? [
            {
              id: 'act-sync-settings',
              group: 'Ações' as const,
              label: 'Abrir configurações de sincronização',
              icon: RefreshCw,
              run: wrap(onOpenSync)
            }
          ]
        : []),
      { id: 'act-cfg', group: 'Ações', label: 'Configurações', icon: Settings2, run: wrap(onSettings) }
    ]
    const matchedActions = q
      ? actions.filter((a) => a.label.toLocaleLowerCase('pt-BR').includes(q))
      : actions

    const sourcePages = q && remotePages ? remotePages : pages
    const matchedPages: PaletteEntry[] = sourcePages
      .filter(
        (p) =>
          !q ||
          remotePages !== null ||
          p.title.toLocaleLowerCase('pt-BR').includes(q) ||
          (p.preview || '').toLocaleLowerCase('pt-BR').includes(q) ||
          (p.tags || []).some((t) => t.toLocaleLowerCase('pt-BR').includes(q))
      )
      .slice(0, q ? 12 : 8)
      .map((p) => ({
        id: `page-${p.id}`,
        group: 'Páginas',
        label: p.title,
        subtitle: p.preview ? p.preview.slice(0, 72) : undefined,
        icon: FileText,
        run: wrap(() => onOpenPage(p.id)),
        ...(onOpenSplit
          ? {
              altRun: wrap(() => onOpenSplit(p.id)),
              altLabel: 'Abrir lado a lado (Alt+Enter)'
            }
          : {})
      }))

    const matchedCurriculum: PaletteEntry[] = q
      ? curriculum
          .filter((item) => item.title.toLocaleLowerCase('pt-BR').includes(q))
          .slice(0, 8)
          .map((item) => ({
            id: `curr-${item.id}`,
            group: 'Currículo',
            label: item.title,
            subtitle: item.kind,
            icon: BookOpen,
            run: wrap(() => onCurriculum(item.id))
          }))
      : []

    const matchedChats: PaletteEntry[] =
      q && (onOpenConversation || onChat)
        ? conversations.slice(0, 5).map((conv) => ({
            id: `chat-${conv.id}`,
            group: 'Chat IA',
            label: conv.title,
            subtitle: 'Conversa salva',
            icon: MessageSquare,
            run: wrap(() => {
              if (onOpenConversation) onOpenConversation(conv.id)
              else onChat?.()
            })
          }))
        : []

    const matchedPlugins: PaletteEntry[] = q
      ? [...plugins, ...modules]
          .filter((p) => {
            const hay = `${p.name} ${p.id} ${p.tagline} ${p.category}`.toLocaleLowerCase('pt-BR')
            return hay.includes(q)
          })
          .slice(0, 10)
          .map((p) => ({
            id: `plugin-${p.id}`,
            group: 'Plugins',
            label: p.suiteId ? `${p.name} (${p.suiteId})` : p.name,
            subtitle: p.tagline,
            icon: Sparkles,
            run: wrap(() => openPlugin(p.id))
          }))
      : []

    return [...matchedPages, ...matchedPlugins, ...matchedCurriculum, ...matchedChats, ...matchedActions]
  }, [
    query,
    remotePages,
    pages,
    curriculum,
    conversations,
    plugins,
    modules,
    openPlugin,
    theme,
    onClose,
    onNewPage,
    onNewFolder,
    onDailyNote,
    onLibrary,
    onCurriculum,
    onDashboard,
    onChat,
    onOpenConversation,
    onFlashcards,
    onGraph,
    onOcr,
    onTrash,
    onStartPomodoro,
    onPrint,
    onToggleTheme,
    onSettings,
    onOpenAppearance,
    onOpenSync,
    onToggleScratchpad,
    onSyncNow,
    githubSync,
    onToggleAI,
    onToggleFocus,
    onOpenPage,
    onOpenSplit
  ])

  useEffect(() => {
    setIndex(0)
  }, [query])

  useEffect(() => {
    if (!open) return
    const activeEl = listRef.current?.querySelector<HTMLElement>('.command-palette-row.active')
    activeEl?.scrollIntoView({ block: 'nearest' })
  }, [open, index])

  if (!open) return null
  return (
    <Dialog className="command-palette-dialog" labelledBy="cmd-palette-title" onClose={onClose}>
      <h2 id="cmd-palette-title" className="sr-only">
        Paleta de comandos e busca rápida
      </h2>
      <div className="command-palette-search">
        <Search size={18} />
        <input
          ref={inputRef}
          aria-label="Buscar páginas, currículo, conversas ou comandos"
          placeholder="Buscar páginas ou comandos…"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown') {
              e.preventDefault()
              if (entries.length) setIndex((i) => (i + 1) % entries.length)
            } else if (e.key === 'ArrowUp') {
              e.preventDefault()
              if (entries.length) setIndex((i) => (i - 1 + entries.length) % entries.length)
            } else if (e.key === 'Enter') {
              e.preventDefault()
              const entry = entries[index % Math.max(1, entries.length)]
              if (e.altKey && entry?.altRun) entry.altRun()
              else entry?.run()
            }
          }}
        />
        <kbd>ESC</kbd>
      </div>
      <div ref={listRef} className="command-palette-list" role="listbox" aria-label="Resultados">
        {!entries.length && <p className="empty-mini">Nenhum resultado encontrado.</p>}
        {entries.map((entry, i) => {
          const Icon = entry.icon
          const active = i === index % Math.max(1, entries.length)
          return (
            <div
              key={entry.id}
              className={`command-palette-row ${active ? 'active' : ''}`}
              onMouseEnter={() => setIndex(i)}
            >
              <button
                type="button"
                role="option"
                aria-selected={active}
                className={`command-palette-item ${active ? 'active' : ''}`}
                onClick={entry.run}
              >
                <Icon size={16} />
                <span className="command-palette-text">
                  <strong>{entry.label}</strong>
                  {entry.subtitle && <small>{entry.subtitle}</small>}
                </span>
                <span className="command-palette-group">{entry.group}</span>
              </button>
              {entry.altRun && (
                <button
                  type="button"
                  className="icon-btn sm palette-alt-btn"
                  title={entry.altLabel}
                  aria-label={entry.altLabel}
                  onClick={entry.altRun}
                >
                  <Columns2 size={14} />
                </button>
              )}
            </div>
          )
        })}
      </div>
    </Dialog>
  )
}
