import { fetchWithProfile } from './api'
import { registerShutdownFlushHandler } from './diagnostics/clientLogger'
import { useOfflineQueueImport } from './features/capture/useOfflineQueueImport'
import { ContextMenu } from './components/ContextMenu'
import { ResponsiveActions } from './components/ActionMenu'
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  Plus,
  Search,
  Settings2,
  Menu,
  X,
  ChevronRight,
  ChevronsDownUp,
  Pin,
  Trash2,
  AlertCircle,
  Download,
  MoreHorizontal,
  Sun,
  Moon,
  Columns2,
  FolderPlus,
  Bot,
  CalendarDays,
  NotebookPen,
  Presentation,
  ScanText,
  Sparkles,
  Edit3,
  Eye,
  WifiOff,
  CheckSquare,
  Copy,
  FolderInput,
  MessageSquare,
  Star,
  SlidersHorizontal,
  Upload
} from 'lucide-react'
import type { CSSProperties } from 'react'
import { useEditorPreferences } from './features/library/editorPreferences'
import { DocumentTabs } from './features/library/DocumentTabs'
import { useDocumentTabs } from './features/library/useDocumentTabs'
import { acceptsPage, replaceDocument, type OpenPage } from './features/library/pageCache'
import { usePageCache } from './features/library/usePageCache'
import { ENABLE_LEGACY_SYNC_PROVIDERS } from './features/github-sync/flags'
import { GitHubSyncProvider } from './features/github-sync/useGitHubSync'
import { GitHubSyncHeaderButton } from './features/github-sync/GitHubSyncStatus'
import { GitHubConflictsHost } from './features/github-sync/GitHubConflictsDialog'
import './features/github-sync/github-sync.css'
import { ApiError, api, download } from './api'
import { PageConflictDialog, extractDocText } from './features/library/PageConflictDialog'
import type { PageConflictState } from './features/library/PageConflictDialog'
import type { NoteDoc, Page, PageMeta, User } from './api'
import { EditorPane } from './EditorPane'
import type { EditorControls, EditorMetrics } from './EditorPane'
import { AppSidebar, HeaderNav } from './components/AppSidebar'
import { DataStatusBar } from './components/DataStatusBar'
import { GuidedBackupRestoreDialog } from './features/settings/GuidedBackupRestoreDialog'
import { SidebarTools } from './components/SidebarTools'
import { Logo } from './components/Logo'
import { TreeItem } from './features/library/PageTree'
import {
  expandTreeNodes,
  persistExpandedTreeIds,
  pruneExpandedTreeIds,
  readExpandedTreeIds,
  toggleTreeNodeExpanded
} from './features/library/pageTreeState'
import { LearningProvider, LearningIndicator, useLearning } from './features/learning/LearningContext'
import { LibraryHome, libraryIcon } from './features/library/LibraryHome'
import { NoteIconDialog } from './features/library/NoteIconDialog'
import type { LibraryMetadata } from './features/library/LibraryHome'
import type { FolderPasswordMode } from './features/library/FolderPasswordDialog'
import { SaveQueue } from './features/library/saveQueue'
import { createDraftStore, draftMatchesBase, type DraftRevision } from './features/library/draftStore'
import { NOTE_TEMPLATES, todayIsoLocal } from './features/library/templates'
import type { NoteTemplate } from './features/library/templates'
import { changeDocumentView, documentView, DOCUMENT_VIEW_LABELS } from './features/library/documentViews'
import type { DocumentView } from './features/library/documentViews'
import { DocumentViewSelect } from './features/library/DocumentViewSelect'
import { computeDocMetrics, estimateReadingMinutes, formatBytes } from './features/library/docMetrics'
import { NoteDetailsContent } from './features/library/NoteDetailsContent'
import type { BacklinksData } from './features/library/NoteDetailsContent'
import { formatHash, parseHash } from './navigation/router'
import type { AppRoute, PlanView } from './navigation/router'
import {
  canMoveTo,
  countDescendants,
  folderPath,
  hasExternalFiles,
  PAGE_DRAG_TYPE,
  readDraggedPages
} from './features/library/organization'
import type { LibraryBatch } from './features/library/organization'
import {
  collectDroppedTree,
  collectInputTree,
  downloadLibraryItem,
  textToNoteDoc,
  uploadLibraryTree
} from './features/library/fileImport'
import { AsyncFeature } from './components/AsyncFeature'
import { Dialog } from './components/Dialog'
import { LoadingState } from './components/LoadingState'
import { NoteDetailsToggle } from './components/DetailsPanel'
import { NoteDocView } from './components/NoteDocView'
import { UpdateNotificationBanner } from './components/UpdateNotificationBanner'
import { BackgroundChessHost } from './features/chess/BackgroundChessHost'
import { BackgroundAudioHost } from './features/audio/BackgroundAudioHost'
import type { CommandPalette as CommandPaletteComponent } from './components/CommandPalette'
import { AIProvider, useAI, useAIActions } from './features/ai/AIContext'
import type { AIAdminTab } from './features/ai/AIContext'
import { useAppearance } from './features/appearance/AppearanceContext'
import type { SettingsSectionId } from './features/settings/UnifiedSettingsModal'
import { OptionalStudies } from './features/plugins/OptionalStudies'
import { PluginsProvider } from './features/plugins/PluginsContext'
import type { HubSectionId } from './features/plugins/PluginsContext'

const CommandPalette = lazy(() =>
  import('./components/CommandPalette').then((m) => ({ default: m.CommandPalette }))
)
const loadVisualDocument = () => import('./features/library/VisualDocument')
const UnifiedSettingsModal = lazy(() =>
  import('./features/settings/UnifiedSettingsModal').then((m) => ({
    default: m.UnifiedSettingsModal
  }))
)

const TemplatePickerDialog = lazy(() =>
  import('./features/library/TemplatePickerDialog').then((m) => ({ default: m.TemplatePickerDialog }))
)
const TrashDialog = lazy(() =>
  import('./features/library/TrashDialog').then((m) => ({ default: m.TrashDialog }))
)
const RevisionHistoryDialog = lazy(() =>
  import('./features/library/RevisionHistoryDialog').then((m) => ({
    default: m.RevisionHistoryDialog
  }))
)
const QuickFlashcardDialog = lazy(() =>
  import('./features/flashcards/QuickFlashcardDialog').then((m) => ({
    default: m.QuickFlashcardDialog
  }))
)
const OcrStudioDialog = lazy(() =>
  import('./features/ocr/OcrStudioDialog').then((m) => ({ default: m.OcrStudioDialog }))
)
const ScratchpadDrawer = lazy(() =>
  import('./components/ScratchpadDrawer').then((m) => ({ default: m.ScratchpadDrawer }))
)
const FolderPasswordDialog = lazy(() =>
  import('./features/library/FolderPasswordDialog').then((m) => ({
    default: m.FolderPasswordDialog
  }))
)

const loadDashboard = () =>
  import('./features/dashboard/Dashboard').then((module) => ({ default: module.Dashboard }))

const loadCurriculum = () =>
  import('./features/curriculum/CurriculumWorkspace').then((module) => ({
    default: module.CurriculumWorkspace
  }))

const loadChat = () =>
  import('./features/chat/ChatWorkspace').then((module) => ({
    default: module.ChatWorkspace
  }))

const loadAIAdmin = () =>
  import('./features/ai/AIAdminWorkspace').then((module) => ({
    default: module.AIAdminWorkspace
  }))

const loadFlashcards = () =>
  import('./features/flashcards/FlashcardsWorkspace').then((module) => ({
    default: module.FlashcardsWorkspace
  }))

const loadGraph = () =>
  import('./features/graph/KnowledgeGraph').then((module) => ({
    default: module.KnowledgeGraphWorkspace
  }))

const loadPlugins = () =>
  import('./features/plugins/PluginsWorkspace').then((module) => ({
    default: module.PluginsWorkspace
  }))

const loadPluginHost = () =>
  import('./plugins/PluginHostWorkspace').then((module) => ({
    default: module.PluginHostWorkspace
  }))

const loadCalendar = () =>
  import('./features/calendar/CalendarWorkspace').then((module) => ({
    default: module.CalendarWorkspace
  }))

const loadFinance = () =>
  import('./features/finance/FinanceWorkspace').then((module) => ({
    default: module.FinanceWorkspace
  }))

const loadDriveVault = () =>
  import('./features/drive-vault/DriveVaultWorkspace').then((module) => ({
    default: module.DriveVaultWorkspace
  }))

const loadGallery = () => import('./features/gallery/GalleryWorkspace').then(module => ({ default: module.GalleryWorkspace }))
const QuickCaptureModal = lazy(() =>
  import('./features/capture/QuickCaptureModal').then((module) => ({
    default: module.QuickCaptureModal
  }))
)
const PdfExcerptDialog = lazy(() =>
  import('./features/capture/PdfExcerptDialog').then((module) => ({
    default: module.PdfExcerptDialog
  }))
)
const PresentationModal = lazy(() =>
  import('./features/presentation/PresentationModal').then((module) => ({
    default: module.PresentationModal
  }))
)
const loadStudies = () =>
  import('./features/studies/StudiesWorkspace').then((module) => ({
    default: module.StudiesWorkspace
  }))

const loadStudio = () =>
  import('./features/library/studio/StudioWorkspace').then((module) => ({
    default: module.StudioWorkspace
  }))

const loadLogin = () =>
  import('./features/auth/Login').then((module) => ({ default: module.Login }))

const loadLocalAccess = () =>
  import('./features/auth/LocalAccess').then((module) => ({ default: module.LocalAccess }))

type AuthStatus = {
  setupNeeded: boolean
  user: User | null
  mode?: 'PERSONAL_LOCAL' | 'PERSONAL_PASSWORD' | 'AUTHENTICATED'
}
type SaveStatus = 'saved' | 'saving' | 'error'
type OrphanReport = {
  count: number
  totalBytes: number
  imagesCount: number
  imagesBytes: number
  assetsCount: number
  assetsBytes: number
  items: Array<{ id: string; name: string; size: number; createdAt?: string }>
}

function AIHeaderToggle() {
  const { open, setOpen } = useAIActions()
  return (
    <button
      type="button"
      className={`icon-btn header-icon-btn ${open ? 'active-action' : ''}`}
      title="CatHub AI"
      aria-label="CatHub AI"
      aria-pressed={open}
      onClick={() => setOpen(!open)}
    >
      <Bot size={21} />
    </button>
  )
}

function PaletteHost(
  props: Omit<
    Parameters<typeof CommandPaletteComponent>[0],
    'onToggleAI' | 'onStartPomodoro' | 'onOpenConversation'
  >
) {
  const ai = useAI()
  const learning = useLearning()
  if (!props.open) return null
  return (
    <Suspense fallback={null}>
      <CommandPalette
        {...props}
        onOpenConversation={(id) => {
          props.onChat?.()
          void ai.selectConversation(id).catch(() => {})
        }}
        onToggleAI={() => ai.setOpen(!ai.open)}
        onStartPomodoro={() => void learning.startQuickSession({ source: 'pomodoro', minutes: 25 })}
      />
    </Suspense>
  )
}

export default function App() {
  const [editorPreferences, setEditorPreferences] = useEditorPreferences()
  const [showFullDashboard, setShowFullDashboard] = useState(false)
  const [curriculumInitialId, setCurriculumInitialId] = useState<string | undefined>()
  const [curriculumView, setCurriculumView] = useState<PlanView>('overview')
  const [showCurriculum, setShowCurriculum] = useState(false)
  const [showChat, setShowChat] = useState(false)
  const [showFlashcards, setShowFlashcards] = useState(false)
  const [showGraph, setShowGraph] = useState(false)
  const [hubSection, setHubSection] = useState<HubSectionId | null>(null)
  const [activePluginRoute, setActivePluginRoute] = useState<{ id: string; tab?: string; query?: string } | null>(null)
  const [studiesTab, setStudiesTab] = useState<'dashboard' | 'plan' | 'flashcards'>('dashboard')
  const [aiAdminTab, setAiAdminTab] = useState<AIAdminTab | null>(null)
  const [splitEditMode, setSplitEditMode] = useState(true)
  const [splitAsset, setSplitAsset] = useState<{ href: string; name: string } | null>(null)
  const [pdfExcerptOpen, setPdfExcerptOpen] = useState(false)
  const [presentationOpen, setPresentationOpen] = useState(false)
  const [quickCapture, setQuickCapture] = useState<{
    open: boolean
    initial?: { mode?: 'inbox' | 'clip'; url?: string; title?: string; excerpt?: string }
  }>({ open: false })
  const [splitSaveState, setSplitSaveState] = useState<SaveStatus>('saved')
  const [splitRatio, setSplitRatio] = useState<number>(() => {
    try {
      const saved = Number(localStorage.getItem('cathub.splitRatio.v1'))
      return Number.isFinite(saved) && saved >= 25 && saved <= 75 ? saved : 50
    } catch {
      return 50
    }
  })
  const [splitDragging, setSplitDragging] = useState(false)
  const [splitDropActive, setSplitDropActive] = useState(false)
  const [tabMenu, setTabMenu] = useState<{ id: string; x: number; y: number } | null>(null)
  const splitRequest = useRef(0)
  const splitIdRef = useRef<string | null>(null)
  const editorLayoutRef = useRef<HTMLDivElement | null>(null)
  const splitTitleRef = useRef<HTMLTextAreaElement | null>(null)
  const splitEditorControlsRef = useRef<EditorControls | null>(null)
  const [templateOpen, setTemplateOpen] = useState(false)
  const [changingDocumentView, setChangingDocumentView] = useState(false)
  const [trashOpen, setTrashOpen] = useState(false)
  const [revisionsOpen, setRevisionsOpen] = useState(false)
  const [quickFlashcardText, setQuickFlashcardText] = useState<string | null>(null)
  const [ocrStudio, setOcrStudio] = useState<{
    open: boolean
    asset?: { href: string; name: string } | null
  }>({ open: false, asset: null })
  const [autoPreviewBlocks, setAutoPreviewBlocks] = useState(() => {
    try {
      return localStorage.getItem('cathub.editor.autopreview.v1') === 'true'
    } catch {
      return false
    }
  })
  const initialHashApplied = useRef(false)
  const historyTimer = useRef<number | undefined>(undefined)
  const suppressTimer = useRef<number | undefined>(undefined)
  const suppressHashChange = useRef(false)
  const fromBrowserHistory = useRef(false)
  const dailyNoteBusy = useRef(false)
  const [auth, setAuth] = useState<AuthStatus | null>(null),
    [authLoading, setAuthLoading] = useState(true),
    [authError, setAuthError] = useState<string | null>(null),
    [authAttempt, setAuthAttempt] = useState(0)
  const [pages, setPages] = useState<PageMeta[]>([]),
    [current, setCurrent] = useState<OpenPage | null>(null),
    [selected, setSelected] = useState<string | null>(null)
  const [docMetrics, setDocMetrics] = useState<EditorMetrics>({
    chars: 0,
    words: 0,
    headings: []
  })
  const [backlinks, setBacklinks] = useState<BacklinksData | null>(null)
  const [splitId, setSplitIdState] = useState<string | null>(null)
  const setSplitId = useCallback((id: string | null) => {
    splitRequest.current++
    splitIdRef.current = id
    setSplitIdState(id)
  }, [])
  const [splitPage, setSplitPage] = useState<OpenPage | null>(null)
  const [paletteOpen, setPaletteOpen] = useState(false)
  const [orphanReport, setOrphanReport] = useState<OrphanReport | null>(null)
  const [orphanBusy, setOrphanBusy] = useState(false)
  const [query, setQuery] = useState(''),
    [searchResults, setSearchResults] = useState<PageMeta[]>([])
  const [favoritesOnly, setFavoritesOnly] = useState(false)
  const focused = !!selected && editorPreferences.mode === 'focus'
  const [searchBusy, setSearchBusy] = useState(false)
  const [expanded, setExpanded] = useState<Set<string>>(() => readExpandedTreeIds()),
    [saveState, setSaveState] = useState<SaveStatus>('saved')
  const [alert, setAlert] = useState(''),
    [toastAction, setToastAction] = useState<{ label: string; run: () => void } | null>(null),
    [scratchpadOpen, setScratchpadOpen] = useState(false),
    [loadingPage, setLoadingPage] = useState(false)
  const [libraryMetadata, setLibraryMetadata] = useState<LibraryMetadata>({})
  const [iconPage, setIconPage] = useState<Pick<PageMeta, 'id' | 'title'> | null>(null)
  const recoverLockedSave = useRef<(id: string, error: ApiError) => boolean>(() => false)
  const [libraryLoading, setLibraryLoading] = useState(true)
  const [libraryFolder, setLibraryFolder] = useState<string | null>(null)
  const [folderPwdDialog, setFolderPwdDialog] = useState<{
    folder: PageMeta
    mode: FolderPasswordMode
    afterUnlock?: () => void
  } | null>(null)
  const [settings, setSettings] = useState(false),
    [settingsSection, setSettingsSection] = useState<SettingsSectionId>('general'),
    [autoCheckUpdates, setAutoCheckUpdates] = useState(false),
    [showRight, setShowRight] = useState(false),
    [mobileSidebar, setMobileSidebar] = useState(false),
    [mobileDetails, setMobileDetails] = useState(false)
  const {
    theme,
    toggleLightDark,
    settings: appearanceSettings,
    syncFromServer: syncAppearanceFromServer
  } = useAppearance()
  const [offline, setOffline] = useState(
    () => typeof navigator !== 'undefined' && navigator.onLine === false
  )
  useEffect(() => {
    const onOnline = () => setOffline(false)
    const onOffline = () => setOffline(true)
    window.addEventListener('online', onOnline)
    window.addEventListener('offline', onOffline)
    return () => {
      window.removeEventListener('online', onOnline)
      window.removeEventListener('offline', onOffline)
    }
  }, [])
  const openSettings = useCallback((section: SettingsSectionId = 'general', autoCheck = false) => {
    setSettingsSection(section)
    setAutoCheckUpdates(autoCheck)
    setSettings(true)
  }, [])
  const [restoreBusy, setRestoreBusy] = useState(false)
  const [pendingRestoreFile, setPendingRestoreFile] = useState<File | null>(null)
  const [dataStatusTick, setDataStatusTick] = useState(0)
  const [noteReadOnly, setNoteReadOnly] = useState(false)
  const editorViewMenuRef = useRef<HTMLDetailsElement>(null)
  useEffect(() => {
    const closeOnOutsideClick = (event: PointerEvent) => {
      const menu = editorViewMenuRef.current
      if (!menu?.open) return
      if (!menu.contains(event.target as Node)) menu.open = false
    }
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      const menu = editorViewMenuRef.current
      if (!menu?.open) return
      if (event.target instanceof Element && event.target.closest('dialog[open]')) return
      const hadFocus = menu.contains(document.activeElement)
      menu.open = false
      event.stopPropagation()
      if (hadFocus) menu.querySelector('summary')?.focus()
    }
    document.addEventListener('pointerdown', closeOnOutsideClick)
    document.addEventListener('keydown', closeOnEscape, true)
    return () => {
      document.removeEventListener('pointerdown', closeOnOutsideClick)
      document.removeEventListener('keydown', closeOnEscape, true)
    }
  }, [])
  const [backupBusy, setBackupBusy] = useState(false)
  const [treeMenu, setTreeMenu] = useState<{ page: PageMeta; x: number; y: number } | null>(null)
  useEffect(() => {
    if (!treeMenu) return
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setTreeMenu(null)
    }
    window.addEventListener('keydown', closeOnEscape)
    return () => window.removeEventListener('keydown', closeOnEscape)
  }, [treeMenu])
  const [treeRootDrop, setTreeRootDrop] = useState(false)
  useEffect(() => {
    if (!treeRootDrop) return
    const reset = () => setTreeRootDrop(false)
    window.addEventListener('dragend', reset, true)
    window.addEventListener('drop', reset, true)
    window.addEventListener('blur', reset)
    return () => {
      window.removeEventListener('dragend', reset, true)
      window.removeEventListener('drop', reset, true)
      window.removeEventListener('blur', reset)
    }
  }, [treeRootDrop])
  const [treeSelected, setTreeSelected] = useState<Set<string>>(new Set())
  const [treeSelectMode, setTreeSelectMode] = useState(false)
  const [treeMoveDialog, setTreeMoveDialog] = useState<{
    ids: string[]
    destination: string
    busy: boolean
  } | null>(null)
  const treeAnchor = useRef<string | null>(null)
  const sidebarMdInputRef = useRef<HTMLInputElement>(null)
  const sidebarMdParentRef = useRef<string | null>(null)
  const [treeDialog, setTreeDialog] = useState<{
    mode: 'folder' | 'rename'
    parentId: string | null
    page?: PageMeta
  } | null>(null)
  const [treeDialogName, setTreeDialogName] = useState('')
  const [treeDialogBusy, setTreeDialogBusy] = useState(false)
  const [deleteDialog, setDeleteDialog] = useState<{
    ids: string[]
    title: string
    recursive: boolean
    busy: boolean
  } | null>(null)
  const activeId = useRef<string | null>(null)
  const pageRequest = useRef(0)
  const pageRead = useRef<AbortController | null>(null)
  const syncRead = useRef<AbortController | null>(null)
  const listRequest = useRef(0)
  const alertTimer = useRef<number | undefined>(undefined)
  const [draftStoreInstance] = useState(() => createDraftStore<Page>())
  const draftStoreRef = useRef(draftStoreInstance)
  const [pageConflict, setPageConflict] = useState<(PageConflictState & { recovery?: DraftRevision }) | null>(null)
  const [conflictBusy, setConflictBusy] = useState(false)
  const saves = useRef<SaveQueue<Page, Page> | null>(null)
  const isOpenOrPending = useCallback((id: string) =>
    activeId.current === id || splitIdRef.current === id || !!saves.current?.hasUnsaved(id), [])
  const { openTabs, setOpenTabs, ensureTab, pruneTabs } = useDocumentTabs(auth?.user?.id)
  const {
    pageCache,
    pageVersionsRef,
    setCachedPage,
    pruneCache,
    invalidateCache,
    syncListVersions,
    prefetchPage: prefetchPageFromCache
  } = usePageCache(isOpenOrPending)
  const readProgressBarRef = useRef<HTMLDivElement>(null)
  const readProgressRaf = useRef<number | null>(null)
  const noteTitleRef = useRef<HTMLTextAreaElement>(null)
  const editorControlsRef = useRef<EditorControls | null>(null)

  useEffect(() => {
    const el = noteTitleRef.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = `${el.scrollHeight}px`
  }, [current?.id, current?.title])

  const focusNoteTitle = useCallback(() => {
    const el = noteTitleRef.current
    if (!el) return
    el.focus()
    const len = el.value.length
    el.setSelectionRange(len, len)
  }, [])

  useEffect(() => {
    if (readProgressRaf.current !== null) {
      cancelAnimationFrame(readProgressRaf.current)
      readProgressRaf.current = null
    }
    const bar = readProgressBarRef.current
    if (bar) {
      bar.style.transform = 'scaleX(0)'
      bar.style.opacity = '0'
    }
    return () => {
      if (readProgressRaf.current !== null) {
        cancelAnimationFrame(readProgressRaf.current)
        readProgressRaf.current = null
      }
    }
  }, [selected])

  useEffect(() => {
    const onOpenPalette = () => setPaletteOpen(true)
    const onShortcut = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey && event.key === ',') {
        event.preventDefault()
        openSettings('general')
        return
      }
      if (event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey && event.key.toLowerCase() === 'n') {
        event.preventDefault()
        setScratchpadOpen((v) => !v)
        return
      }
      if (event.altKey && event.shiftKey && !event.ctrlKey && !event.metaKey && event.key.toLowerCase() === 'n') {
        event.preventDefault()
        setQuickCapture({ open: true, initial: { mode: 'inbox' } })
      }
    }
    window.addEventListener('cathub:open-palette', onOpenPalette)
    window.addEventListener('keydown', onShortcut)
    const checkCaptureHash = () => {
      const hash = window.location.hash || ''
      if (!hash.startsWith('#/capture')) return
      const qIdx = hash.indexOf('?')
      const params = new URLSearchParams(qIdx >= 0 ? hash.slice(qIdx + 1) : '')
      setQuickCapture({
        open: true,
        initial: {
          mode: params.get('mode') === 'clip' ? 'clip' : 'inbox',
          url: params.get('url') || undefined,
          title: params.get('title') || undefined,
          excerpt: params.get('excerpt') || undefined
        }
      })
      window.location.hash = '#/library'
    }
    checkCaptureHash()
    window.addEventListener('hashchange', checkCaptureHash)
    return () => {
      window.removeEventListener('cathub:open-palette', onOpenPalette)
      window.removeEventListener('keydown', onShortcut)
      window.removeEventListener('hashchange', checkCaptureHash)
    }
  }, [openSettings])

  useEffect(() => {
    return () => {
      window.clearTimeout(alertTimer.current)
    }
  }, [])

  const message = useCallback((str: string, action?: { label: string; run: () => void }) => {
    window.clearTimeout(alertTimer.current)
    setAlert(str)
    setToastAction(action || null)
    alertTimer.current = window.setTimeout(
      () => {
        setAlert('')
        setToastAction(null)
      },
      action ? 7500 : 6500
    )
  }, [])

  const refreshList = useCallback(async () => {
    const request = ++listRequest.current
    setLibraryLoading(true)
    try {
      const [list, metadata] = await Promise.all([
        api<{ pages: PageMeta[] }>('/pages'),
        api<LibraryMetadata>('/workspace/library')
      ])
      if (request !== listRequest.current) return
      setPages(previous => {
        const byId = new Map(previous.map(item => [item.id, item]))
        return list.pages.map(page => {
          const known = pageVersionsRef.current.get(page.id)
          if (!saves.current?.hasUnsaved(page.id) && (page.version ?? 0) >= (known ?? 0)) return page
          return byId.get(page.id) ?? page
        })
      })
      syncListVersions(list.pages, isOpenOrPending)
      setLibraryMetadata(metadata)
      const existingIds = new Set(list.pages.map((p) => p.id))
      pruneCache(existingIds)
      pruneTabs(existingIds)
    } finally {
      if (request === listRequest.current) setLibraryLoading(false)
    }
  }, [syncListVersions, pruneCache, pruneTabs, isOpenOrPending])
  useOfflineQueueImport(auth?.user?.id, refreshList, setAlert)


  const flushAllForSync = useCallback(async () => {
    if (!saves.current) return true
    return saves.current.flushAll()
  }, [])
  const hasUnsavedForSync = useCallback((id?: string) => {
    return Boolean(saves.current?.hasUnsaved(id))
  }, [])
  const syncFolders = useMemo(
    () =>
      pages
        .filter((p) => libraryMetadata[p.id]?.kind === 'folder')
        .map((p) => ({ id: p.id, title: p.title || 'Pasta sem título' })),
    [pages, libraryMetadata]
  )
  const applyExternal = useCallback((page: Page) => {
    const id = page.id
    if (id !== activeId.current && id !== splitIdRef.current) return false
    if (!acceptsPage(page, pageVersionsRef.current.get(id), !!saves.current?.hasUnsaved(id))) return false
    setCachedPage(page)
    if (activeId.current === id) {
      setCurrent(previous => replaceDocument(previous, page))
      setDocMetrics(computeDocMetrics(page.content))
    }
    if (splitIdRef.current === id) setSplitPage(previous => replaceDocument(previous, page))
    return true
  }, [setCachedPage])

  const handleSyncedTick = useCallback((alreadyRefreshedId?: string | null) => {
    setDataStatusTick(n => n + 1)
    syncRead.current?.abort()
    const controller = new AbortController()
    syncRead.current = controller
    // Skip the primary pane when the sync provider already refreshed it (including large notes excluded from PageCache).
    for (const id of [activeId.current, splitIdRef.current]) {
      if (!id || id === alreadyRefreshedId || saves.current?.hasUnsaved(id)) continue
      if (id === activeId.current && pageCache.current.has(id)) continue
      void api<{ page: Page }>(`/pages/${id}`, { signal: controller.signal })
        .then(({ page }) => {
          if (!controller.signal.aborted && page.id === id) applyExternal(page)
        })
        .catch(error => {
          if (controller.signal.aborted) return
          if (error instanceof ApiError && error.status === 404) return
          message(String(error))
        })
    }
  }, [applyExternal, message, pageCache])

  const clearCacheForSync = invalidateCache
  const handleRefreshedActivePage = applyExternal

  useEffect(() => {
    let cancelled = false
    setAuthLoading(true)
    setAuthError(null)
    const loadStatus = async () => {
      let lastError: unknown = null
      for (let attempt = 0; attempt < 4; attempt++) {
        try {
          const status = await api<AuthStatus>('/auth/status')
          if (!cancelled) {
            setAuth(status)
            setAuthError(null)
            setAuthLoading(false)
          }
          return
        } catch (e) {
          lastError = e
          if (attempt < 3) {
            await new Promise((resolve) => window.setTimeout(resolve, 600))
          }
        }
      }
      if (!cancelled) {
        const msg =
          lastError instanceof Error && lastError.message
            ? lastError.message
            : 'Não foi possível conectar ao servidor local.'
        setAuthError(msg)
        message(msg)
        setAuthLoading(false)
      }
    }
    void loadStatus()
    return () => {
      cancelled = true
    }
  }, [message, authAttempt])

  useEffect(() => {
    void syncAppearanceFromServer(auth?.user?.id ?? null)
  }, [auth?.user?.id, syncAppearanceFromServer])

  useEffect(() => {
    const uid = auth?.user?.id
    if (!uid) return
    void refreshList().catch((e) => message(e.message))
  }, [auth?.user?.id, refreshList, message])

  useEffect(() => {
    if (!auth?.user || !query.trim()) {
      setSearchResults([])
      setSearchBusy(false)
      return
    }
    const controller = new AbortController()
    setSearchBusy(true)
    const timer = window.setTimeout(() => {
      void api<{ pages: PageMeta[] }>(`/pages?search=${encodeURIComponent(query)}`, {
        signal: controller.signal
      })
        .then((r) => {
          if (!controller.signal.aborted) setSearchResults(r.pages)
        })
        .catch((e) => {
          if (!controller.signal.aborted) message(e.message)
        })
        .finally(() => {
          if (!controller.signal.aborted) setSearchBusy(false)
        })
    }, 240)
    return () => {
      window.clearTimeout(timer)
      controller.abort()
    }
  }, [query, auth?.user?.id, message])

  // Load backlinks only when DetailsPanel is open on a page.
  useEffect(() => {
    if (!current?.id || !showRight || focused) {
      setBacklinks(null)
      return
    }
    const controller = new AbortController()
    void api<BacklinksData>(`/pages/${current.id}/backlinks`, { signal: controller.signal })
      .then((res) => {
        if (!controller.signal.aborted) setBacklinks(res)
      })
      .catch(() => {
        if (!controller.signal.aborted) setBacklinks(null)
      })
    return () => controller.abort()
  }, [current?.id, showRight, focused])

  // The rich editor consumes initial content only on mount. Reset just the restored pane.
  const showRestoredPage = useCallback((page: Page) => {
    if (activeId.current === page.id) {
      setCurrent(previous => replaceDocument(previous, page))
      setDocMetrics(computeDocMetrics(page.content))
    }
    if (splitIdRef.current === page.id) setSplitPage(previous => replaceDocument(previous, page))
  }, [])

  const offerDraft = useCallback((page: Page, stillOpen: () => boolean) => {
    const id = page.id
    const unchanged = () => stillOpen() && !saves.current?.hasUnsaved(id) &&
      (pageVersionsRef.current.get(id) ?? page.version) === page.version
    void draftStoreRef.current.loadDraft(id).then(draft => {
      if (!draft || !unchanged()) return
      const recovery = { writer: draft.writer ?? '', revision: draft.revision ?? draft.savedAt }
      const matches = draftMatchesBase(draft, page.version)
      message(matches ? 'Há um rascunho não salvo desta nota.' :
        'A versão da nota mudou ou a base do rascunho é desconhecida.', {
        label: matches ? 'Restaurar rascunho' : 'Comparar versões',
        run: () => {
          if (!unchanged()) return message('Reabra a nota para revisar o rascunho.')
          const merged = { ...page, ...draft.patch }
          if (!matches) {
            setPageConflict({ pageId: id, expectedVersion: draft.baseVersion ?? null,
              currentVersion: page.version ?? null, localTitle: merged.title,
              localText: extractDocText(merged.content), localPatch: draft.patch, serverPage: page, recovery })
            return
          }
          showRestoredPage(merged)
          saves.current?.enqueue(id, draft.patch, recovery)
          void saves.current?.flush(id)
        }
      })
    }).catch(error => {
      if (stillOpen()) message('Falha ao ler rascunhos. ' + String(error))
    })
  }, [message, showRestoredPage])

  const discardRecovery = (id: string, revision?: DraftRevision) => {
    if (revision) void Promise.resolve(draftStoreRef.current.deleteDraft(id, revision))
      .catch(error => message('Falha ao excluir rascunho. ' + String(error)))
  }

  // Load split reference page when splitId changes.
  useEffect(() => {
    setSplitSaveState('saved')
    if (!splitId) {
      setSplitPage(null)
      return
    }
    const cached = pageCache.current.get(splitId)
    setSplitPage(previous => cached ? replaceDocument(previous, cached) : null)
    const controller = new AbortController()
    void api<{ page: Page }>(`/pages/${splitId}`, { signal: controller.signal })
      .then((res) => {
        if (!controller.signal.aborted && splitIdRef.current === splitId && res.page.id === splitId && applyExternal(res.page))
          offerDraft(res.page, () => !controller.signal.aborted && splitIdRef.current === splitId)
      })
      .catch(() => {
        if (!controller.signal.aborted && splitIdRef.current === splitId && !cached && !saves.current?.hasUnsaved(splitId))
          setSplitId(null)
      })
    return () => controller.abort()
  }, [splitId, applyExternal, offerDraft, setSplitId])

  useEffect(() => {
    if (!splitDragging) return
    const onMove = (event: PointerEvent) => {
      const box = editorLayoutRef.current?.getBoundingClientRect()
      if (!box || box.width <= 0) return
      const pct = Math.max(25, Math.min(75, Math.round(((event.clientX - box.left) / box.width) * 100)))
      setSplitRatio(pct)
      try {
        localStorage.setItem('cathub.splitRatio.v1', String(pct))
      } catch {}
    }
    const onUp = () => setSplitDragging(false)
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
    return () => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
    }
  }, [splitDragging])

  if (!saves.current)
    saves.current = new SaveQueue<Page, Page>({
      persist: async (id, partial) => {
        const expectedVersion = pageVersionsRef.current.get(id) ?? pageCache.current.get(id)?.version
        const payload = expectedVersion !== undefined ? { ...partial, expectedVersion } : partial
        const headers: Record<string, string> = {}
        if (expectedVersion !== undefined) headers['If-Match'] = `"v${expectedVersion}"`
        const res = await api<{ page: Page }>(`/pages/${id}`, {
          method: 'PATCH',
          headers,
          body: JSON.stringify(payload)
        })
        if (typeof res.page.version === 'number') {
          pageVersionsRef.current.set(id, res.page.version)
        }
        return res.page
      },
      saved: (id, result, newer) => {
        const merged: Page = {
          ...result,
          ...(newer || {})
        }
        pageCache.current.set(id, merged)
        // Keep the next mount and read-only preview current without resetting undo.
        const update = (prev: OpenPage | null) => prev?.id === id
          ? { ...merged, editorEpoch: prev.editorEpoch } : prev
        if (activeId.current === id) setCurrent(update)
        if (splitIdRef.current === id) setSplitPage(update)
        setPages((previous) =>
          previous.map((page) =>
            page.id === id
              ? {
                  ...page,
                  title: newer?.title ?? result.title,
                  parentId: newer?.parentId !== undefined ? newer.parentId : result.parentId,
                  pinned: newer?.pinned ?? result.pinned,
                  tags: newer?.tags ?? result.tags,
                  updatedAt: result.updatedAt,
                  version: result.version,
                  preview: result.plainText.slice(0, 180),
                  documentView: documentView(newer?.content ?? result.content)
                }
              : page
          )
        )
      },
      state: (id, state) => {
        if (activeId.current === id) setSaveState(state)
        if (splitIdRef.current === id) setSplitSaveState(state)
      },
      error: (id, error) => {
        if (error instanceof ApiError && error.status === 423 && recoverLockedSave.current(id, error)) return
        if (
          error instanceof ApiError &&
          error.status === 409 &&
          error.data?.code === 'PAGE_CONFLICT' &&
          error.data.serverPage &&
          typeof error.data.serverPage === 'object'
        ) {
          const serverPage = error.data.serverPage as Page
          const pending = saves.current?.getPending(id) || {}
          const cached = pageCache.current.get(id)
          const localTitle =
            typeof pending.title === 'string'
              ? pending.title
              : cached?.title ?? serverPage.title
          const localText = pending.content
            ? extractDocText(pending.content)
            : cached?.plainText ?? ''
          setPageConflict({
            pageId: id,
            expectedVersion:
              typeof error.data.expectedVersion === 'number' ? error.data.expectedVersion : null,
            currentVersion:
              typeof error.data.currentVersion === 'number'
                ? error.data.currentVersion
                : serverPage.version ?? null,
            localTitle,
            localText,
            localPatch: pending,
            serverPage
          })
          message('Conflito de edição detectado: compare as versões antes de salvar.')
          return
        }
        message(error instanceof Error ? error.message : 'Falha ao salvar')
      },
      baseVersion: id => pageVersionsRef.current.get(id) ?? pageCache.current.get(id)?.version,
      draftStore: draftStoreRef.current
    })
  const flush = useCallback((id: string) => saves.current!.flush(id), [])
  const queueSave = useCallback(
    (id: string, partial: Partial<Page>) => saves.current!.enqueue(id, partial),
    []
  )
  const queueSaveLazy = useCallback(
    (id: string, getPatch: () => Partial<Page>) => saves.current!.enqueueLazy(id, getPatch),
    []
  )
  const detachEditor = useCallback((id: string) => {
    if (saves.current?.hasUnsaved(id)) void saves.current.flush(id)
  }, [])
  useEffect(() => () => {
    pageRequest.current++
    splitRequest.current++
    listRequest.current++
    pageRead.current?.abort()
    syncRead.current?.abort()
    window.clearTimeout(historyTimer.current)
    window.clearTimeout(suppressTimer.current)
    saves.current?.dispose()
  }, [])
  useEffect(() => {
    const handle = (e: BeforeUnloadEvent) => {
      if (saves.current?.hasUnsaved()) {
        saves.current.persistDraftsNow()
        e.preventDefault()
        e.returnValue = ''
      }
    }
    const persistOnHide = () => {
      if (saves.current?.hasUnsaved()) saves.current.persistDraftsNow()
    }
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') persistOnHide()
    }
    const keyboard = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault()
        if (activeId.current) void flush(activeId.current)
        if (splitIdRef.current) void flush(splitIdRef.current)
      }
    }
    window.addEventListener('beforeunload', handle)
    window.addEventListener('pagehide', persistOnHide)
    document.addEventListener('visibilitychange', onVisibility)
    window.addEventListener('keydown', keyboard)
    const unregisterShutdown = registerShutdownFlushHandler(async () => {
      const queue = saves.current
      if (!queue || !queue.hasUnsaved()) {
        return { ok: true, unsavedCount: 0, draftsPersisted: true, reason: 'clean' }
      }
      const flushed = await queue.flushAll()
      if (flushed) {
        return { ok: true, unsavedCount: 0, draftsPersisted: true, reason: 'flushed' }
      }
      await queue.persistDraftsNow().catch(() => {})
      return {
        ok: false,
        unsavedCount: queue.hasUnsaved() ? 1 : 0,
        draftsPersisted: true,
        reason: 'flush-failed-draft-persisted'
      }
    })
    return () => {
      unregisterShutdown()
      window.removeEventListener('beforeunload', handle)
      window.removeEventListener('pagehide', persistOnHide)
      document.removeEventListener('visibilitychange', onVisibility)
      window.removeEventListener('keydown', keyboard)
    }
  }, [flush])

  const pageById = useMemo(() => new Map(pages.map((p) => [p.id, p])), [pages])

  recoverLockedSave.current = (_id, error) => {
    const folderId = error.data?.lockedFolderId
    if (typeof folderId !== 'string') return false
    const folder = pageById.get(folderId)
    if (!folder) return false
    setFolderPwdDialog((prev) => {
      if (prev && prev.mode === 'unlock' && prev.folder.id === folder.id) return prev
      return {
        folder,
        mode: 'unlock',
        afterUnlock: () => {
          void saves.current?.flushAll().then((ok) => {
            if (ok) setAlert('')
          })
        }
      }
    })
    message('A pasta foi bloqueada. Desbloqueie para salvar; suas alterações continuam nesta aba.')
    return true
  }

  const findBlockingLockedFolder = useCallback(
    (id: string | null): PageMeta | null => {
      let cursor = id
      const seen = new Set<string>()
      while (cursor && !seen.has(cursor)) {
        seen.add(cursor)
        const node = pageById.get(cursor)
        if (!node) break
        if (node.locked && !node.unlocked) return node
        cursor = node.parentId
      }
      return null
    },
    [pageById]
  )

  const openFolderSafe = useCallback(
    (id: string | null) => {
      if (!id) {
        setLibraryFolder(null)
        return
      }
      const blocking = findBlockingLockedFolder(id)
      if (blocking) {
        setFolderPwdDialog({
          folder: blocking,
          mode: 'unlock',
          afterUnlock: () => setLibraryFolder(id)
        })
        return
      }
      setLibraryFolder(id)
    },
    [findBlockingLockedFolder]
  )

  const handleManageFolderLock = useCallback(
    (page: PageMeta, mode: 'set' | 'change' | 'remove' | 'relock') => {
      if (mode === 'relock') {
        void saves.current!.flushAll().then(async ok => {
          if (!ok) throw new Error('Salve as alterações pendentes antes de trancar a pasta.')
          return api(`/pages/${encodeURIComponent(page.id)}/lock-session`, { method: 'POST' })
        })
          .then(async () => {
            invalidateCache()
            setLibraryFolder((curr) => {
              if (!curr) return null
              let cursor: string | null = curr
              const seen = new Set<string>()
              while (cursor && !seen.has(cursor)) {
                if (cursor === page.id) return null
                seen.add(cursor)
                cursor = pageById.get(cursor)?.parentId ?? null
              }
              return curr
            })
            if (activeId.current) {
              let cursor: string | null = activeId.current
              const seen = new Set<string>()
              while (cursor && !seen.has(cursor)) {
                if (cursor === page.id) {
                  activeId.current = null
                  setSelected(null)
                  setCurrent(null)
                  break
                }
                seen.add(cursor)
                cursor = pageById.get(cursor)?.parentId ?? null
              }
            }
            await refreshList()
            message(`Pasta "${page.title}" trancada novamente.`)
          })
          .catch((err) => message(err instanceof Error ? err.message : 'Falha ao trancar pasta.'))
        return
      }
      setFolderPwdDialog({ folder: page, mode })
    },
    [pageById, refreshList, message]
  )

  const prefetchPage = useCallback(
    (id: string) => prefetchPageFromCache(id, libraryMetadata[id]?.kind === 'folder'),
    [libraryMetadata, prefetchPageFromCache]
  )

  const showLibrary = useCallback(() => {
    setHubSection(null)
    setAiAdminTab(null)
    setShowCurriculum(false)
    setShowFullDashboard(false)
    setShowChat(false)
    setShowFlashcards(false)
    setShowGraph(false)
  }, [])

  const openPage = useCallback(
    async (id: string, bypassLockCheck = false) => {
      if (!bypassLockCheck) {
        const blocking = findBlockingLockedFolder(id)
        if (blocking) {
          setFolderPwdDialog({
            folder: blocking,
            mode: 'unlock',
            afterUnlock: () => void openPage(id, true)
          })
          return
        }
      }
      const request = ++pageRequest.current
      if (activeId.current && !(await flush(activeId.current))) return
      if (request !== pageRequest.current) return
      if (saves.current?.hasUnsaved(id) && !(await flush(id))) return
      if (request !== pageRequest.current) return
      if (splitIdRef.current === id) setSplitId(null)
      pageRead.current?.abort()
      const controller = new AbortController()
      pageRead.current = controller
      const stillOpen = () => request === pageRequest.current && activeId.current === id && !controller.signal.aborted
      showLibrary()
      activeId.current = id
      setSelected(id)
      setMobileSidebar(false)
      setMobileDetails(false)
      setSaveState('saved')
      ensureTab(id)
      const cached = pageCache.current.get(id)
      setCurrent(previous => cached ? replaceDocument(previous, cached) : null)
      if (cached) setDocMetrics(computeDocMetrics(cached.content))
      setLoadingPage(!cached)
      try {
        const read = async () => {
          const { page } = await api<{ page: Page }>(`/pages/${id}`, { signal: controller.signal })
          if (stillOpen() && page.id === id && applyExternal(page)) offerDraft(page, stillOpen)
        }
        if (cached) {
          void read().catch(error => { if (stillOpen()) message(String(error)) })
          return
        }
        await read()
      } catch (e) {
        if (!stillOpen()) return
        message(e instanceof Error ? e.message : 'Página não carregada')
        setSelected(null)
        activeId.current = null
      } finally {
        if (request === pageRequest.current) setLoadingPage(false)
      }
    },
    [flush, message, showLibrary, applyExternal, offerDraft, findBlockingLockedFolder, ensureTab]
  )

  const closeSplit = useCallback(async () => {
    const request = ++splitRequest.current
    if (splitIdRef.current && !(await flush(splitIdRef.current))) return false
    if (request !== splitRequest.current) return false
    setSplitId(null)
    setSplitAsset(null)
    return true
  }, [flush])

  const openInSplit = useCallback(
    async (id: string, bypassLockCheck = false) => {
      if (libraryMetadata[id]?.kind === 'folder') {
        message('Selecione uma nota para abrir lado a lado.')
        return
      }
      if (!bypassLockCheck) {
        const blocked = findBlockingLockedFolder(id)
        if (blocked) {
          setFolderPwdDialog({
            folder: blocked,
            mode: 'unlock',
            afterUnlock: () => void openInSplit(id, true)
          })
          return
        }
      }
      if (!selected || selected === id) {
        await openPage(id)
        return
      }
      const request = ++splitRequest.current
      if (splitIdRef.current && splitIdRef.current !== id && !(await flush(splitIdRef.current))) return
      if (saves.current?.hasUnsaved(id) && !(await flush(id))) return
      if (request !== splitRequest.current || !activeId.current || activeId.current === id) return
      showLibrary()
      setSplitAsset(null)
      setSplitEditMode(true)
      setSplitId(id)
      ensureTab(id)
    },
    [libraryMetadata, findBlockingLockedFolder, selected, openPage, flush, showLibrary, ensureTab, message]
  )

  const updateSplitPage = useCallback(
    (targetId: string, partial: Partial<Page>) => {
      setSplitPage((prev) => (prev && prev.id === targetId ? { ...prev, ...partial } : prev))
      const cached = pageCache.current.get(targetId)
      if (cached) pageCache.current.set(targetId, { ...cached, ...partial })
      if ('title' in partial || 'pinned' in partial || 'tags' in partial) {
        setPages((prev) =>
          prev.map((p) =>
            p.id === targetId
              ? {
                  ...p,
                  ...(partial.title !== undefined ? { title: partial.title } : {}),
                  ...(partial.pinned !== undefined ? { pinned: partial.pinned } : {}),
                  ...(partial.tags !== undefined ? { tags: partial.tags } : {})
                }
              : p
          )
        )
      }
      queueSave(targetId, partial)
    },
    [pageCache, queueSave]
  )

  const goHome = useCallback(async () => {
    const request = ++pageRequest.current
    if (!(await saves.current!.flushAll()) || request !== pageRequest.current) return
    pageRead.current?.abort()
    showLibrary()
    activeId.current = null
    setSelected(null)
    setCurrent(null)
    setSplitId(null)
    setSplitAsset(null)
    setSplitEditMode(false)
    setMobileSidebar(false)
    setMobileDetails(false)
  }, [showLibrary])

  const closeTab = useCallback(
    async (id: string) => {
      if (!(await flush(id))) return
      const remaining = openTabs.filter((tab) => tab !== id)
      if (splitIdRef.current === id) setSplitId(null)
      if (activeId.current === id) {
        const next = remaining[Math.min(openTabs.indexOf(id), remaining.length - 1)]
        if (next) await openPage(next)
        else await goHome()
        if (activeId.current === id) return
      }
      setOpenTabs((tabs) => tabs.filter((tab) => tab !== id))
    },
    [flush, openTabs, setSplitId, openPage, goHome]
  )

  const addPage = useCallback(
    async (parentId: string | null = null) => {
      const request = pageRequest.current
      if (activeId.current && !(await flush(activeId.current))) return
      try {
        const r = await api<{ page: Page }>('/pages', {
          method: 'POST',
          body: JSON.stringify({ title: 'Nova página', parentId })
        })
        setCachedPage(r.page)
        await refreshList()
        if (request !== pageRequest.current) return
        await openPage(r.page.id)
        if (parentId) {
          setExpanded((prev) => expandTreeNodes(prev, [parentId]))
        }
      } catch (e) {
        message(e instanceof Error ? e.message : 'Não foi possível criar a página')
      }
    },
    [flush, refreshList, message, openPage, setCachedPage]
  )

  // Metadata edits (title, parentId, pinned, tags) update React state immediately.
  const updatePage = useCallback(
    (id: string, partial: Partial<Page>) => {
      const cached = pageCache.current.get(id)
      if (cached) pageCache.current.set(id, { ...cached, ...partial })
      setCurrent(p => p?.id === id ? { ...p, ...partial } : p)
      if (partial.title !== undefined || partial.pinned !== undefined || partial.parentId !== undefined)
        setPages((p) =>
          p.map((x) =>
            x.id === id
              ? {
                  ...x,
                  ...(partial.title !== undefined ? { title: partial.title } : {}),
                  ...(partial.pinned !== undefined ? { pinned: partial.pinned } : {}),
                  ...(partial.parentId !== undefined ? { parentId: partial.parentId } : {})
                }
              : x
          )
        )
      queueSave(id, partial)
    },
    [queueSave]
  )

  // Content keystrokes bypass root React state completely -> zero sidebar/tabs/app re-renders!
  const handleContentChange = useCallback(
    (id: string, doc: NoteDoc) => {
      const cached = pageCache.current.get(id)
      if (cached) pageCache.current.set(id, { ...cached, content: doc })
      queueSave(id, { content: doc })
    },
    [queueSave]
  )

  const handleContentChangeLazy = useCallback(
    (id: string, getDoc: () => NoteDoc) => {
      queueSaveLazy(id, () => {
        const doc = getDoc()
        const cached = pageCache.current.get(id)
        if (cached) pageCache.current.set(id, { ...cached, content: doc })
        return { content: doc }
      })
    },
    [queueSaveLazy]
  )

  const handleEditorReady = useCallback((controls: EditorControls | null) => {
    editorControlsRef.current = controls
  }, [])

  const togglePageFolderKind = useCallback(
    async (page: PageMeta) => {
      const currentlyFolder = libraryMetadata[page.id]?.kind === 'folder'
      const nextKind = currentlyFolder ? 'document' : 'folder'
      const nextIcon = nextKind === 'folder' ? 'folder' : 'file'
      try {
        if (!currentlyFolder) {
          if (!(await flush(page.id))) return
        }
        await api('/workspace/library', {
          method: 'PATCH',
          body: JSON.stringify({ id: page.id, kind: nextKind, icon: nextIcon })
        })
        if (nextKind === 'folder') {
          setOpenTabs((tabs) => tabs.filter((tabId) => tabId !== page.id))
          if (splitId === page.id) setSplitId(null)
          if (selected === page.id) {
            setLibraryFolder(page.id)
            showLibrary()
          }
        }
        await refreshList()
        message(
          nextKind === 'folder'
            ? `"${page.title}" agora é uma pasta. Suas subnotas foram preservadas.`
            : `"${page.title}" agora é uma nota.`
        )
      } catch (error) {
        message(error instanceof Error ? error.message : 'Não foi possível alterar o tipo do item.')
      }
    },
    [libraryMetadata, flush, setOpenTabs, splitId, selected, showLibrary, refreshList, message]
  )

  const setDocumentView = useCallback(async (id: string, view: DocumentView) => {
    if (changingDocumentView) return
    setChangingDocumentView(true)
    try {
      if (!(await flush(id))) return
      const page = pageCache.current.get(id) ?? (await api<{ page: Page }>(`/pages/${id}`)).page
      const content = changeDocumentView(page.content, view, page.title)
      const expectedVersion = pageVersionsRef.current.get(id) ?? page.version
      const result = await api<{ page: Page }>(`/pages/${id}`, {
        method: 'PATCH',
        headers: expectedVersion === undefined ? {} : { 'If-Match': `"v${expectedVersion}"` },
        body: JSON.stringify({ content, expectedVersion })
      })
      if (!applyExternal(result.page)) return
      setPages(previous => previous.map(item => item.id === id ? { ...item, documentView: view,
        version: result.page.version, updatedAt: result.page.updatedAt, preview: result.page.plainText.slice(0, 180) } : item))
    } catch (error) {
      message(error instanceof Error ? error.message : 'Não foi possível mudar o tipo do documento.')
    } finally {
      setChangingDocumentView(false)
    }
  }, [changingDocumentView, flush, message, applyExternal])

  const requestDeletePages = useCallback((ids: string[], title: string) => {
    setTreeMenu(null)
    setDeleteDialog({ ids, title, recursive: false, busy: false })
  }, [])

  const removePage = () => {
    if (!current) return
    requestDeletePages([current.id], current.title)
  }

  const organizePages = useCallback(
    async (batch: LibraryBatch) => {
      if (!(await saves.current!.flushAll()))
        throw new Error('Salve as alterações pendentes antes de organizar a biblioteca.')
      const result = await api<{ ok: boolean; ids?: string[] }>('/pages/batch', {
        method: 'POST',
        body: JSON.stringify(batch)
      })
      if (batch.action !== 'delete') {
        for (const id of batch.ids) {
          if (!isOpenOrPending(id)) {
            pageCache.current.delete(id)
            pageVersionsRef.current.delete(id)
          }
        }
      }
      if (batch.action === 'delete') {
        const deletedList = Array.isArray(result.ids) && result.ids.length ? result.ids : batch.ids
        const deleted = new Set(deletedList)
        deletedList.forEach((id) => {
          saves.current!.forget(id)
          pageCache.current.delete(id)
        })
        if (splitId && deleted.has(splitId)) setSplitId(null)
        setOpenTabs((tabs) => tabs.filter((id) => !deleted.has(id)))
        if (activeId.current && deleted.has(activeId.current)) {
          pageRequest.current++
          activeId.current = null
          setSelected(null)
          setCurrent(null)
        }
        setSearchResults((results) => results.filter((page) => !deleted.has(page.id)))
        if (libraryFolder && deleted.has(libraryFolder)) setLibraryFolder(null)
      } else if (['move', 'pin', 'unpin'].includes(batch.action)) {
        for (const id of [activeId.current, splitIdRef.current]) {
          if (id && batch.ids.includes(id)) {
            const refreshed = await api<{ page: Page }>(`/pages/${id}`)
            applyExternal(refreshed.page)
          }
        }
      }
    },
    [libraryFolder, splitId, applyExternal, isOpenOrPending]
  )

  const confirmDeleteDialog = async () => {
    if (!deleteDialog || deleteDialog.busy) return
    setDeleteDialog((prev) => (prev ? { ...prev, busy: true } : null))
    try {
      await organizePages({
        action: 'delete',
        ids: deleteDialog.ids,
        recursive: deleteDialog.recursive
      })
      await refreshList()
      const hadRecursive = deleteDialog.recursive
      const singleDeletedId = !hadRecursive && deleteDialog.ids.length === 1 ? deleteDialog.ids[0] : null
      setDeleteDialog(null)
      if (singleDeletedId) {
        message('Página movida para a Lixeira.', {
          label: 'Desfazer',
          run: () => {
            void (async () => {
              try {
                await api(`/trash/${singleDeletedId}/restore`, { method: 'POST' })
                await refreshList()
                await openPage(singleDeletedId)
                message('Página restaurada da Lixeira.')
              } catch (err) {
                message(err instanceof Error ? err.message : 'Falha ao desfazer exclusão')
              }
            })()
          }
        })
      } else {
        message(hadRecursive ? 'Itens excluídos.' : 'Página excluída.')
      }
    } catch (e) {
      setDeleteDialog((prev) => (prev ? { ...prev, busy: false } : null))
      message(e instanceof Error ? e.message : 'Falha ao excluir')
    }
  }

  const logout = async () => {
    if (!(await saves.current!.flushAll())) return
    pageRequest.current++
    try {
      await api('/auth/logout', { method: 'POST' })
      const vaultStatus = await fetchWithProfile('/api/local-vault/status').then(r => r.json())
      if (vaultStatus.locked) { localStorage.setItem('cathub.vault.lock.signal', String(Date.now())); window.dispatchEvent(new Event('cathub:vault-locked')); return }
      invalidateCache()
      pageVersionsRef.current.clear()
      activeId.current = null
      setAuth((previous) => ({ ...previous, setupNeeded: false, user: null }))
      setPages([])
      setOpenTabs([])
      setCurrent(null)
      setSelected(null)
      setSplitId(null)
      setSettings(false)
    } catch (e) {
      message(e instanceof Error ? e.message : 'Erro')
    }
  }

  const backup = async () => {
    if (backupBusy) return
    setBackupBusy(true)
    try {
      if (!(await saves.current!.flushAll())) return
      await download('/backup', `lm-study-hub-backup-${new Date().toISOString().slice(0, 10)}.json`)
    } catch (e) {
      message(e instanceof Error ? e.message : 'Falha ao exportar')
    } finally {
      setBackupBusy(false)
    }
  }

  const importBackup = (file: File) => {
    setPendingRestoreFile(file)
  }

  const confirmImportBackup = async (payload: {
    rawText: string
    kind: 'notes-json' | 'encrypted-vault'
    secret?: string
  }) => {
    if (!(await saves.current!.flushAll())) return
    setRestoreBusy(true)
    try {
      let body = payload.rawText
      if (payload.kind === 'encrypted-vault' && payload.secret) {
        const parsedBackup = JSON.parse(payload.rawText)
        body = JSON.stringify({ encryptedBackup: parsedBackup, password: payload.secret })
      }
      const data = await api<{
        importedPages: number
        importedImages: number
        importedCurriculum?: number
        importedFlashcards?: number
      }>('/backup/import', {
        method: 'POST',
        body,
        headers: { 'content-type': 'application/json' }
      })
      await refreshList()
      setPendingRestoreFile(null)
      setDataStatusTick((n) => n + 1)
      message(
        `Importação concluída: ${data.importedPages} páginas, ${data.importedImages} imagens, ${data.importedCurriculum || 0} itens de currículo${data.importedFlashcards ? ` e ${data.importedFlashcards} flashcards` : ''}.`
      )
      setSettings(false)
    } catch (e) {
      message(e instanceof Error ? e.message : 'Importação falhou')
    } finally {
      setRestoreBusy(false)
    }
  }

  const checkOrphans = async () => {
    setOrphanBusy(true)
    try {
      const [uploads, assets] = await Promise.all([
        api<{ count: number; totalBytes: number; items: Array<{ id: string; name: string; size: number; createdAt: string }> }>('/uploads/orphans'),
        api<{ count: number; totalBytes: number; items: Array<{ id: string; name: string; size: number }> }>('/workspace/assets/orphans')
      ])
      setOrphanReport({
        count: uploads.count + assets.count,
        totalBytes: uploads.totalBytes + assets.totalBytes,
        imagesCount: uploads.count,
        imagesBytes: uploads.totalBytes,
        assetsCount: assets.count,
        assetsBytes: assets.totalBytes,
        items: [...uploads.items, ...assets.items]
      })
    } catch (e) {
      message(e instanceof Error ? e.message : 'Falha ao verificar anexos')
    } finally {
      setOrphanBusy(false)
    }
  }

  const cleanOrphans = async () => {
    if (
      !orphanReport?.count ||
      !confirm(
        `Remover ${orphanReport.count} arquivo(s) não referenciado(s) (${formatBytes(orphanReport.totalBytes)}) do armazenamento local?`
      )
    )
      return
    setOrphanBusy(true)
    try {
      const [uploadsRes, assetsRes] = await Promise.all([
        api<{ deleted: number; freedBytes: number }>('/uploads/orphans', { method: 'DELETE' }),
        api<{ deleted: number; freedBytes: number }>('/workspace/assets/orphans', {
          method: 'DELETE'
        })
      ])
      const totalDeleted = uploadsRes.deleted + assetsRes.deleted
      const totalFreed = uploadsRes.freedBytes + assetsRes.freedBytes
      setOrphanReport({
        count: 0,
        totalBytes: 0,
        imagesCount: 0,
        imagesBytes: 0,
        assetsCount: 0,
        assetsBytes: 0,
        items: []
      })
      message(
        `Limpeza concluída: ${totalDeleted} arquivo(s) removido(s) (${formatBytes(totalFreed)}).`
      )
    } catch (e) {
      message(e instanceof Error ? e.message : 'Falha ao limpar anexos')
    } finally {
      setOrphanBusy(false)
    }
  }

  const filtered = useMemo(() => {
    const src = query.trim() ? searchResults : pages
    return favoritesOnly ? src.filter((p) => p.pinned) : src
  }, [query, searchResults, pages, favoritesOnly])

  const childrenMap = useMemo(() => {
    const map = new Map<string | null, PageMeta[]>()
    for (const p of pages) {
      let list = map.get(p.parentId)
      if (!list) {
        list = []
        map.set(p.parentId, list)
      }
      list.push(p)
    }
    for (const list of map.values())
      list.sort((a, b) => Number(b.pinned) - Number(a.pinned) || a.title.localeCompare(b.title))
    return map
  }, [pages])

  const roots = useMemo(() => {
    if (!query.trim() && !favoritesOnly) return childrenMap.get(null) || []
    const ids = new Set(filtered.map((p) => p.id))
    return filtered
      .filter((p) => query.trim() || favoritesOnly || !p.parentId || !ids.has(p.parentId))
      .sort((a, b) => Number(b.pinned) - Number(a.pinned) || a.title.localeCompare(b.title))
  }, [query, favoritesOnly, childrenMap, filtered])

  const noteAncestors = useMemo(() => {
    if (!current) return [] as PageMeta[]
    const trail: PageMeta[] = []
    let cursor = current.parentId ? pageById.get(current.parentId) : undefined
    const seen = new Set<string>([current.id])
    while (cursor && !seen.has(cursor.id)) {
      seen.add(cursor.id)
      trail.unshift(cursor)
      cursor = cursor.parentId ? pageById.get(cursor.parentId) : undefined
    }
    return trail
  }, [current?.id, current?.parentId, pageById])

  const visibleTreeIds = useMemo(() => {
    if (query.trim() || favoritesOnly) return roots.map((p) => p.id)
    const ids: string[] = []
    const walk = (list: PageMeta[]) => {
      for (const item of list) {
        ids.push(item.id)
        if (expanded.has(item.id)) {
          const kids = childrenMap.get(item.id)
          if (kids?.length) walk(kids)
        }
      }
    }
    walk(roots)
    return ids
  }, [query, favoritesOnly, roots, expanded, childrenMap])

  const lastRevealedPageRef = useRef<string | null>(null)
  useEffect(() => {
    persistExpandedTreeIds(expanded)
  }, [expanded])

  useEffect(() => {
    if (libraryLoading) return
    const existing = new Set(pages.map((p) => p.id))
    setExpanded((prev) => pruneExpandedTreeIds(prev, existing))
  }, [libraryLoading, pages])

  useEffect(() => {
    if (!current?.id) {
      lastRevealedPageRef.current = null
      return
    }
    if (current.parentId && !pageById.has(current.parentId)) return
    const revealKey = `${current.id}:${current.parentId ?? ''}`
    if (lastRevealedPageRef.current === revealKey) return
    lastRevealedPageRef.current = revealKey
    if (!noteAncestors.length) return
    setExpanded((prev) => expandTreeNodes(prev, noteAncestors.map((item) => item.id)))
  }, [current?.id, current?.parentId, noteAncestors, pageById])

  const handleToggleTreeExpand = useCallback(
    (id: string) => {
      setExpanded((prev) => toggleTreeNodeExpanded(prev, id, childrenMap))
    },
    [childrenMap]
  )

  const handleExpandTreeNode = useCallback((id: string) => {
    setExpanded((prev) => expandTreeNodes(prev, [id]))
  }, [])

  useEffect(() => {
    const existing = new Set(pages.map((p) => p.id))
    setTreeSelected((prev) => {
      if (!prev.size) return prev
      const next = new Set([...prev].filter((id) => existing.has(id)))
      return next.size === prev.size ? prev : next
    })
  }, [pages])

  const treeSelectedIds = useMemo(() => [...treeSelected], [treeSelected])
  const allTreeSelectedPinned = useMemo(
    () => treeSelectedIds.length > 0 && treeSelectedIds.every((id) => pageById.get(id)?.pinned),
    [treeSelectedIds, pageById]
  )
  const treeSelectedNotes = useMemo(
    () =>
      treeSelectedIds
        .map((id) => pageById.get(id))
        .filter((p): p is PageMeta => !!p && libraryMetadata[p.id]?.kind !== 'folder'),
    [treeSelectedIds, pageById, libraryMetadata]
  )

  const toggleTreeSelection = useCallback(
    (id: string, range = false) => {
      setTreeSelected((prev) => {
        const next = new Set(prev)
        const start = visibleTreeIds.indexOf(treeAnchor.current || '')
        const end = visibleTreeIds.indexOf(id)
        if (range && start >= 0 && end >= 0) {
          visibleTreeIds
            .slice(Math.min(start, end), Math.max(start, end) + 1)
            .forEach((itemId) => next.add(itemId))
        } else if (next.has(id)) {
          next.delete(id)
        } else {
          next.add(id)
        }
        return next
      })
      treeAnchor.current = id
    },
    [visibleTreeIds]
  )

  const clearTreeSelection = useCallback(() => {
    setTreeSelected(new Set())
    setTreeSelectMode(false)
  }, [])

  const handleTreeSelect = useCallback(
    (id: string, event?: React.MouseEvent) => {
      if (event && (event.ctrlKey || event.metaKey || event.shiftKey)) {
        event.preventDefault()
        toggleTreeSelection(id, event.shiftKey)
        return
      }
      if (treeSelectMode) {
        toggleTreeSelection(id, Boolean(event?.shiftKey))
        return
      }
      if (treeSelected.size > 0) setTreeSelected(new Set())
      treeAnchor.current = id
      if (libraryMetadata[id]?.kind !== 'folder') {
        void openPage(id)
        return
      }
      void (async () => {
        await goHome()
        openFolderSafe(id)
      })()
    },
    [toggleTreeSelection, treeSelectMode, treeSelected.size, libraryMetadata, openPage, goHome]
  )

  const triggerSidebarMdImport = useCallback((parentId: string | null) => {
    sidebarMdParentRef.current = parentId
    sidebarMdInputRef.current?.click()
  }, [])

  const handleSidebarMdFiles = useCallback(
    (files: FileList) => {
      const parentId = sidebarMdParentRef.current
      const nodes = collectInputTree(files)
      if (!nodes.length) return
      void uploadLibraryTree(nodes, parentId)
        .then(async (summary) => {
          await refreshList()
          if (summary.errors.length) {
            message(summary.errors[0])
            return
          }
          if (summary.createdPageIds.length === 1 && !summary.createdFolders) {
            setShowChat(false)
            setShowCurriculum(false)
            setShowFullDashboard(false)
            setShowFlashcards(false)
            setShowGraph(false)
            await openPage(summary.createdPageIds[0])
            message('Nota Markdown importada.')
          } else if (summary.importedFiles || summary.createdFolders) {
            message(
              `${summary.importedFiles} ${summary.importedFiles === 1 ? 'nota importada' : 'notas importadas'}.`
            )
          }
        })
        .catch((err) =>
          message(err instanceof Error ? err.message : 'Falha ao importar Markdown')
        )
    },
    [refreshList, openPage, message]
  )

  const handleTreeAdd = useCallback((id: string) => void addPage(id), [addPage])
  const handleTreeMove = useCallback(
    (ids: string[], parentId: string | null) => {
      const needsMove = ids.some((id) => (pageById.get(id)?.parentId ?? null) !== parentId)
      if (!needsMove) return
      void organizePages({ action: 'move', ids, parentId })
        .then(async () => {
          clearTreeSelection()
          await refreshList()
        })
        .then(() =>
          message(
            parentId === null
              ? 'Movido para a raiz.'
              : `${ids.length} ${ids.length === 1 ? 'item movido' : 'itens movidos'}.`
          )
        )
        .catch((error) => message(error.message))
    },
    [organizePages, clearTreeSelection, refreshList, message, pageById]
  )

  const handleTreeDropFiles = useCallback(
    (transfer: DataTransfer, parentId: string | null) => {
      void collectDroppedTree(transfer)
        .then((nodes) => uploadLibraryTree(nodes, parentId))
        .then(async (summary) => {
          await refreshList()
          if (summary.errors.length) message(summary.errors[0])
          else if (summary.importedFiles || summary.createdFolders) {
            const dest = parentId ? pageById.get(parentId)?.title || 'pasta' : 'Biblioteca'
            message(`Importação concluída em ${dest}.`)
          }
        })
        .catch((error) =>
          message(error instanceof Error ? error.message : 'Falha ao importar arquivos')
        )
    },
    [refreshList, message, pageById]
  )

  const handleTreeContextMenu = useCallback((page: PageMeta, x: number, y: number) => {
    setTreeMenu({ page, x, y })
  }, [])

  const submitTreeDialog = async () => {
    if (!treeDialog || treeDialogBusy) return
    const trimmed = treeDialogName.trim()
    if (!trimmed) return
    setTreeDialogBusy(true)
    try {
      if (treeDialog.mode === 'folder') {
        const created = await api<{ page: Page }>('/pages', {
          method: 'POST',
          body: JSON.stringify({ title: trimmed, parentId: treeDialog.parentId })
        })
        await api('/workspace/library', {
          method: 'PATCH',
          body: JSON.stringify({ id: created.page.id, kind: 'folder', icon: 'folder' })
        })
        if (treeDialog.parentId) {
          setExpanded((prev) => expandTreeNodes(prev, [treeDialog.parentId!]))
        }
        await refreshList()
        message(`Pasta "${trimmed}" criada.`)
      } else if (treeDialog.page) {
        queueSave(treeDialog.page.id, { title: trimmed })
        if (!(await flush(treeDialog.page.id))) return
        await refreshList()
        message('Nome atualizado.')
      }
      setTreeDialog(null)
    } catch (e) {
      message(e instanceof Error ? e.message : 'Não foi possível salvar')
    } finally {
      setTreeDialogBusy(false)
    }
  }

  const nonFolderPages = useMemo(
    () => pages.filter((page) => libraryMetadata[page.id]?.kind !== 'folder'),
    [pages, libraryMetadata]
  )

  // Hash routing: apply route on initial load (after auth + list) and browser Back/Forward
  const applyRoute = useCallback(
    async (route: AppRoute) => {
      const request = ++pageRequest.current
      if (!(await saves.current!.flushAll()) || request !== pageRequest.current) return
      setAiAdminTab(null)
      if (route.section === 'studies') {
        setCurriculumInitialId(route.itemId)
        setCurriculumView(route.view ?? 'overview')
        setStudiesTab(route.itemId ? 'plan' : route.tab)
        setShowCurriculum(false)
        setShowFullDashboard(false)
        setShowChat(false)
        setShowFlashcards(false)
        setShowGraph(false)
        setAiAdminTab(null)
        setHubSection('studies')
      } else if (route.section === 'plan') {
        setCurriculumInitialId(route.itemId)
        setCurriculumView(route.view)
        setStudiesTab('plan')
        setShowCurriculum(false)
        setShowFullDashboard(false)
        setShowChat(false)
        setShowFlashcards(false)
        setShowGraph(false)
        setHubSection('studies')
      } else if (route.section === 'dashboard') {
        activeId.current = null
        setSelected(null)
        setCurrent(null)
        setStudiesTab('dashboard')
        setShowCurriculum(false)
        setShowFullDashboard(false)
        setShowChat(false)
        setShowFlashcards(false)
        setShowGraph(false)
        setHubSection('studies')
      } else if (route.section === 'chat') {
        setShowCurriculum(false)
        setShowFullDashboard(false)
        setShowFlashcards(false)
        setShowGraph(false)
        setHubSection(null)
        setShowChat(true)
      } else if (route.section === 'flashcards') {
        setStudiesTab('flashcards')
        setShowCurriculum(false)
        setShowFullDashboard(false)
        setShowChat(false)
        setShowGraph(false)
        setShowFlashcards(false)
        setAiAdminTab(null)
        setHubSection('studies')
      } else if (route.section === 'graph') {
        setShowCurriculum(false)
        setShowFullDashboard(false)
        setShowChat(false)
        setShowFlashcards(false)
        setHubSection(null)
        setShowGraph(true)
      } else if (route.section === 'plugin') {
        setShowCurriculum(false)
        setShowFullDashboard(false)
        setShowChat(false)
        setShowFlashcards(false)
        setShowGraph(false)
        setAiAdminTab(null)
        setHubSection(null)
        setActivePluginRoute({ id: route.pluginId, tab: route.tab, query: route.query })
      } else if (
        route.section === 'plugins' ||
        route.section === 'calendar' ||
        route.section === 'finance' ||
        (ENABLE_LEGACY_SYNC_PROVIDERS && route.section === 'drive-vault') ||
        route.section === 'studio' || route.section === 'gallery'
      ) {
        setShowCurriculum(false)
        setShowFullDashboard(false)
        setShowChat(false)
        setShowFlashcards(false)
        setShowGraph(false)
        setAiAdminTab(null)
        setActivePluginRoute(null)
        setHubSection(route.section)
      } else if (route.section === 'drive-vault') {
        setShowCurriculum(false)
        setShowFullDashboard(false)
        setShowChat(false)
        setShowFlashcards(false)
        setShowGraph(false)
        setAiAdminTab(null)
        setActivePluginRoute(null)
        if (ENABLE_LEGACY_SYNC_PROVIDERS) {
          setHubSection('drive-vault')
        } else {
          setHubSection(null)
          await goHome()
        }
      } else {
        setShowCurriculum(false)
        setShowFullDashboard(false)
        setShowChat(false)
        setShowFlashcards(false)
        setShowGraph(false)
        setHubSection(null)
        setActivePluginRoute(null)
        if (route.pageId) {
          await openPage(route.pageId)
        } else {
          await goHome()
        }
      }
    },
    [openPage, goHome]
  )

  useEffect(() => {
    if (!auth?.user || libraryLoading || initialHashApplied.current) return
    initialHashApplied.current = true
    if (window.location.hash && window.location.hash !== '#/' && window.location.hash !== '#/library') {
      void applyRoute(parseHash(window.location.hash))
    }
  }, [auth?.user, libraryLoading, applyRoute])

  useEffect(() => {
    const onNav = () => {
      if (suppressHashChange.current || !auth?.user) return
      fromBrowserHistory.current = true
      void applyRoute(parseHash(window.location.hash)).finally(() => {
        window.clearTimeout(historyTimer.current)
        historyTimer.current = window.setTimeout(() => {
          fromBrowserHistory.current = false
        }, 0)
      })
    }
    window.addEventListener('hashchange', onNav)
    window.addEventListener('popstate', onNav)
    return () => {
      window.removeEventListener('hashchange', onNav)
      window.removeEventListener('popstate', onNav)
    }
  }, [auth?.user, applyRoute])

  useEffect(() => {
    if (!auth?.user || !initialHashApplied.current) return
    const nextRoute: AppRoute =
      activePluginRoute
        ? { section: 'plugin', pluginId: activePluginRoute.id, tab: activePluginRoute.tab, query: activePluginRoute.query }
        : hubSection === 'studies'
        ? {
            section: 'studies',
            tab: studiesTab,
            itemId: studiesTab === 'plan' ? curriculumInitialId : undefined,
            ...(studiesTab === 'plan' && curriculumView !== 'overview' ? { view: curriculumView } : {})
          }
        : hubSection
          ? { section: hubSection }
          : showFlashcards
            ? { section: 'flashcards' }
            : showGraph
              ? { section: 'graph' }
              : showChat
                ? { section: 'chat' }
                : showCurriculum
                  ? { section: 'plan', view: curriculumView, itemId: curriculumInitialId }
                  : showFullDashboard && !selected
                    ? { section: 'dashboard' }
                    : { section: 'library', pageId: selected }
    const targetHash = formatHash(nextRoute)
    if (window.location.hash !== targetHash && (window.location.hash || targetHash !== '#/library')) {
      suppressHashChange.current = true
      if (fromBrowserHistory.current) {
        window.history.replaceState(null, '', targetHash)
      } else {
        window.history.pushState(null, '', targetHash)
      }
      window.clearTimeout(suppressTimer.current)
      suppressTimer.current = window.setTimeout(() => {
        suppressHashChange.current = false
      }, 0)
    }
    const brand = appearanceSettings.brandName.trim() || 'CatHub'
    document.title =
      activePluginRoute
        ? `${activePluginRoute.id} · ${brand}`
        : hubSection === 'gallery'
        ? `Galeria \u00b7 ${brand}`
        : hubSection === 'studies'
        ? `Estudos · ${brand}`
        : hubSection === 'plugins'
          ? `Central de Plugins · ${brand}`
        : hubSection === 'calendar'
          ? `Agenda · ${brand}`
          : hubSection === 'finance'
          ? `Gestão Financeira · ${brand}`
          : hubSection === 'drive-vault'
            ? `Cofre Google Drive · ${brand}`
            : hubSection === 'studio'
              ? `Estúdio Visual · ${brand}`
            : showFlashcards
              ? `Flashcards · ${brand}`
              : showGraph
                ? `Grafo de Conhecimento · ${brand}`
                : showChat
                  ? `Chat de IA · ${brand}`
                  : showCurriculum
                    ? `Planejamento de estudos · ${brand}`
                    : showFullDashboard
                      ? `Painel · ${brand}`
              : current?.title
                ? `${current.title} · ${brand}`
                : brand
  }, [
    auth?.user,
    appearanceSettings.brandName,
    activePluginRoute,
    hubSection,
    studiesTab,
    showFlashcards,
    showGraph,
    showChat,
    showCurriculum,
    curriculumInitialId,
    curriculumView,
    showFullDashboard,
    selected,
    current?.title
  ])

  const scrollToHeading = useCallback((headingIndex: number) => {
    const headings = document.querySelectorAll('.tiptap-body h1, .tiptap-body h2, .tiptap-body h3')
    const target = headings[headingIndex]
    if (target instanceof HTMLElement) target.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }, [])

  const addPageFromTemplate = useCallback(
    async (template: NoteTemplate, parentId: string | null = libraryFolder) => {
      if (activeId.current && !(await flush(activeId.current))) return
      try {
        const res = await api<{ page: Page }>('/pages', {
          method: 'POST',
          body: JSON.stringify({
            title: template.defaultTitle,
            parentId,
            content: template.buildDoc()
          })
        })
        pageCache.current.set(res.page.id, res.page)
        await refreshList()
        setTemplateOpen(false)
        setShowCurriculum(false)
        setShowFullDashboard(false)
        setShowChat(false)
        setShowFlashcards(false)
        setShowGraph(false)
        await openPage(res.page.id)
        message(`Página criada com template "${template.name}".`)
      } catch (e) {
        message(e instanceof Error ? e.message : 'Falha ao criar página com template')
      }
    },
    [flush, libraryFolder, refreshList, openPage, message]
  )

  const openDailyNote = useCallback(async () => {
    if (dailyNoteBusy.current) return
    dailyNoteBusy.current = true
    try {
      if (activeId.current && !(await flush(activeId.current))) return
      const today = todayIsoLocal()
      const existing = pages.find((p) => p.title === today && libraryMetadata[p.id]?.kind !== 'folder')
      if (existing) {
        setShowCurriculum(false)
        setShowFullDashboard(false)
        setShowChat(false)
        setShowFlashcards(false)
        setShowGraph(false)
        await openPage(existing.id)
        return
      }
      let diaryFolder = pages.find(
        (p) => p.title === 'Diário de Estudos' && libraryMetadata[p.id]?.kind === 'folder'
      )?.id
      if (!diaryFolder) {
        const createdFolder = await api<{ page: Page }>('/pages', {
          method: 'POST',
          body: JSON.stringify({ title: 'Diário de Estudos', parentId: null })
        })
        await api('/workspace/library', {
          method: 'PATCH',
          body: JSON.stringify({ id: createdFolder.page.id, kind: 'folder', icon: 'book' })
        })
        diaryFolder = createdFolder.page.id
      }
      const dailyTpl = NOTE_TEMPLATES.find((t) => t.id === 'daily-log')!
      const res = await api<{ page: Page }>('/pages', {
        method: 'POST',
        body: JSON.stringify({
          title: today,
          parentId: diaryFolder,
          content: dailyTpl.buildDoc(today)
        })
      })
      pageCache.current.set(res.page.id, res.page)
      await refreshList()
      setShowCurriculum(false)
      setShowFullDashboard(false)
      setShowChat(false)
      setShowFlashcards(false)
      setShowGraph(false)
      await openPage(res.page.id)
      message(`Nota diária ${today} pronta.`)
    } catch (e) {
      message(e instanceof Error ? e.message : 'Falha ao abrir nota de hoje')
    } finally {
      dailyNoteBusy.current = false
    }
  }, [flush, pages, libraryMetadata, refreshList, openPage, message])

  const openHubSection = useCallback(
    (section: HubSectionId) => {
      void (async () => {
        if (!(await saves.current!.flushAll())) return
        pageRequest.current++
        setShowCurriculum(false)
        setShowFullDashboard(false)
        setShowChat(false)
        setShowFlashcards(false)
        setShowGraph(false)
        setAiAdminTab(null)
        setActivePluginRoute(null)
        setHubSection(section)
        setMobileSidebar(false)
      })()
    },
    [flush]
  )

  const openEcosystemPlugin = useCallback(
    (pluginId: string, query?: string, tab?: string) => {
      void (async () => {
        if (!(await saves.current!.flushAll())) return
        pageRequest.current++
        setShowCurriculum(false)
        setShowFullDashboard(false)
        setShowChat(false)
        setShowFlashcards(false)
        setShowGraph(false)
        setAiAdminTab(null)
        setHubSection(null)
        setActivePluginRoute({ id: pluginId, tab, query })
        setMobileSidebar(false)
      })()
    },
    [flush]
  )

  if (authLoading)
    return (
      <div className="full-loading">
        <Logo />
        <div className="pulse-circle" />
        Carregando sua biblioteca…
      </div>
    )
  if (!auth && authError)
    return (
      <div className="full-loading" role="alert" style={{ gap: 12, textAlign: 'center', padding: 24 }}>
        <Logo />
        <strong>Servidor local indisponível</strong>
        <p style={{ maxWidth: 420, margin: 0, opacity: 0.8 }}>{authError}</p>
        <p style={{ maxWidth: 420, margin: 0, fontSize: '0.85rem', opacity: 0.7 }}>
          Verifique se a API está rodando (<code>npm run dev</code> ou <code>npm run start:local</code>).
        </p>
        <button
          type="button"
          className="btn primary"
          onClick={() => setAuthAttempt((n) => n + 1)}
        >
          Tentar novamente
        </button>
      </div>
    )
  if (!auth?.user && auth?.mode === 'PERSONAL_PASSWORD')
    return (
      <AsyncFeature loader={loadLocalAccess} label="acesso local">
        {(LocalAccess) => (
          <LocalAccess onUnlock={(user) => setAuth({ ...auth, setupNeeded: false, user })} />
        )}
      </AsyncFeature>
    )
  if (!auth?.user)
    return (
      <AsyncFeature loader={loadLogin} label="autenticação">
        {(Login) => (
          <Login
            setupNeeded={auth?.setupNeeded ?? false}
            onAuth={(user) => setAuth({ ...auth, setupNeeded: false, user })}
          />
        )}
      </AsyncFeature>
    )
  const user = auth.user

  const openCurriculumView = (id?: string) =>
    void (async () => {
      if (!(await saves.current!.flushAll())) return
      pageRequest.current++
      setCurriculumInitialId(id)
      setCurriculumView('overview')
      setStudiesTab('plan')
      setShowCurriculum(false)
      setShowFullDashboard(false)
      setShowChat(false)
      setShowFlashcards(false)
      setShowGraph(false)
      setAiAdminTab(null)
      setHubSection('studies')
      setMobileSidebar(false)
    })()

  const openDashboardView = () =>
    void (async () => {
      if (!(await saves.current!.flushAll())) return
      pageRequest.current++
      activeId.current = null
      setSelected(null)
      setCurrent(null)
      setSplitId(null)
      setSplitAsset(null)
      setStudiesTab('dashboard')
      setShowCurriculum(false)
      setShowFullDashboard(false)
      setShowChat(false)
      setShowFlashcards(false)
      setShowGraph(false)
      setAiAdminTab(null)
      setHubSection('studies')
      setMobileSidebar(false)
    })()

  const openChatView = () =>
    void (async () => {
      if (!(await saves.current!.flushAll())) return
      pageRequest.current++
      setShowCurriculum(false)
      setShowFullDashboard(false)
      setShowFlashcards(false)
      setShowGraph(false)
      setHubSection(null)
      setAiAdminTab(null)
      setShowChat(true)
      setMobileSidebar(false)
    })()

  const openFlashcardsView = () =>
    void (async () => {
      if (!(await saves.current!.flushAll())) return
      pageRequest.current++
      setStudiesTab('flashcards')
      setShowCurriculum(false)
      setShowFullDashboard(false)
      setShowChat(false)
      setShowGraph(false)
      setShowFlashcards(false)
      setAiAdminTab(null)
      setHubSection('studies')
      setMobileSidebar(false)
    })()

  const openGraphView = () =>
    void (async () => {
      if (!(await saves.current!.flushAll())) return
      pageRequest.current++
      setShowCurriculum(false)
      setShowFullDashboard(false)
      setShowChat(false)
      setShowFlashcards(false)
      setHubSection(null)
      setAiAdminTab(null)
      setShowGraph(true)
      setMobileSidebar(false)
    })()

  const openAIAdminView = (tab: AIAdminTab = 'models') =>
    void (async () => {
      if (activeId.current && !(await flush(activeId.current))) return
      setAiAdminTab(tab)
      setMobileSidebar(false)
    })()

  const workspace = () => {
    if (aiAdminTab)
      return (
        <AsyncFeature
          loader={loadAIAdmin}
          label="Central de IA Local"
          onExit={() => setAiAdminTab(null)}
        >
          {(AIAdminWorkspace) => (
            <AIAdminWorkspace
              initialTab={aiAdminTab}
              theme={theme}
              onTheme={toggleLightDark}
              onBack={() => setAiAdminTab(null)}
            />
          )}
        </AsyncFeature>
      )
    if (hubSection === 'gallery')
      return <AsyncFeature loader={loadGallery} label="Galeria" onExit={() => { setHubSection(null); void goHome() }}>
        {(GalleryWorkspace) => <GalleryWorkspace onChat={openChatView} onGraph={openGraphView} onLibrary={() => { setHubSection(null); void goHome() }} onOpenNote={(id) => { setHubSection(null); void openPage(id) }} />}
      </AsyncFeature>
    if (hubSection === 'studies')
      return (
        <OptionalStudies><AsyncFeature
          loader={loadStudies}
          label="Estudos"
          onExit={() => {
            setHubSection(null)
            void goHome()
          }}
        >
          {(StudiesWorkspace) => (
            <StudiesWorkspace
              initialTab={studiesTab}
              initialItemId={curriculumInitialId}
              initialView={curriculumView}
              onViewChange={setCurriculumView}
              username={user.username}
              theme={theme}
              pages={nonFolderPages}
              onTheme={toggleLightDark}
              onSettings={() => openSettings('general')}
              onLibrary={() => void goHome()}
              onChat={openChatView}
              onGraph={openGraphView}
              onTabChange={(nextTab) => {
                setStudiesTab(nextTab)
                if (nextTab !== 'plan') setCurriculumInitialId(undefined)
              }}
              onOpenNote={(id) => {
                setHubSection(null)
                void openPage(id)
              }}
            />
          )}
        </AsyncFeature></OptionalStudies>
      )
    if (activePluginRoute)
      return (
        <AsyncFeature
          loader={loadPluginHost}
          label={activePluginRoute.id}
          onExit={() => {
            setActivePluginRoute(null)
            openHubSection('plugins')
          }}
        >
          {(PluginHostWorkspace) => (
            <PluginHostWorkspace
              pluginId={activePluginRoute.id}
              initialTab={activePluginRoute.tab}
              initialQuery={activePluginRoute.query}
              onTabChange={(nextTab) =>
                setActivePluginRoute((curr) => (curr ? { ...curr, tab: nextTab } : curr))
              }
              theme={theme}
              onTheme={toggleLightDark}
              onSettings={() => openSettings('general')}
              onBackToHub={() => openSettings('plugins')}
              onOpenPlugin={openEcosystemPlugin}
              onOpenNote={(id) => {
                setActivePluginRoute(null)
                setHubSection(null)
                void openPage(id)
              }}
              onNoteCreated={() => {
                void refreshList()
              }}
              onLibrary={() => {
                setActivePluginRoute(null)
                void goHome()
              }}
              onCurriculum={() => {
                setActivePluginRoute(null)
                openCurriculumView()
              }}
              onDashboard={() => {
                setActivePluginRoute(null)
                openDashboardView()
              }}
              onChat={() => {
                setActivePluginRoute(null)
                openChatView()
              }}
              onFlashcards={() => {
                setActivePluginRoute(null)
                openFlashcardsView()
              }}
              onGraph={() => {
                setActivePluginRoute(null)
                openGraphView()
              }}
              onCalendar={() => openHubSection('calendar')}
              onFinance={() => openHubSection('finance')}
            />
          )}
        </AsyncFeature>
      )
    if (hubSection === 'plugins')
      return (
        <AsyncFeature
          loader={loadPlugins}
          label="Central de Plugins"
          onExit={() => {
            setHubSection(null)
            void goHome()
          }}
        >
          {(PluginsWorkspace) => (
            <PluginsWorkspace
              theme={theme}
              onTheme={toggleLightDark}
              onSettings={() => openSettings('general')}
              onLibrary={() => void goHome()}
              onCurriculum={() => openCurriculumView()}
              onDashboard={openDashboardView}
              onChat={openChatView}
              onFlashcards={openFlashcardsView}
              onGraph={openGraphView}
              onCalendar={() => openHubSection('calendar')}
              onFinance={() => openHubSection('finance')}
              onDriveVault={() =>
                ENABLE_LEGACY_SYNC_PROVIDERS ? openHubSection('drive-vault') : openSettings('sync')
              }
              onStudies={() => openHubSection('studies')}
              onOpenPlugin={openEcosystemPlugin}
            />
          )}
        </AsyncFeature>
      )
    if (ENABLE_LEGACY_SYNC_PROVIDERS && hubSection === 'drive-vault')
      return (
        <AsyncFeature
          loader={loadDriveVault}
          label="Cofre Google Drive"
          onExit={() => {
            setHubSection(null)
            void goHome()
          }}
        >
          {(DriveVaultWorkspace) => (
            <DriveVaultWorkspace
              theme={theme}
              onTheme={toggleLightDark}
              onSettings={() => openSettings('general')}
              onLibrary={() => void goHome()}
              onCurriculum={() => openCurriculumView()}
              onDashboard={openDashboardView}
              onChat={openChatView}
              onFlashcards={openFlashcardsView}
              onGraph={openGraphView}
              onPlugins={() => openHubSection('plugins')}
              onCalendar={() => openHubSection('calendar')}
              onFinance={() => openHubSection('finance')}
              onRestored={() => {
                invalidateCache()
                void refreshList()
              }}
            />
          )}
        </AsyncFeature>
      )
    if (hubSection === 'calendar')
      return (
        <AsyncFeature
          loader={loadCalendar}
          label="Agenda Conectada"
          onExit={() => {
            setHubSection(null)
            void goHome()
          }}
        >
          {(CalendarWorkspace) => (
            <CalendarWorkspace
              theme={theme}
              onTheme={toggleLightDark}
              onSettings={() => openSettings('general')}
              onLibrary={() => void goHome()}
              onCurriculum={() => openCurriculumView()}
              onDashboard={openDashboardView}
              onChat={openChatView}
              onFlashcards={openFlashcardsView}
              onGraph={openGraphView}
              onPlugins={() => openHubSection('plugins')}
              onFinance={() => openHubSection('finance')}
            />
          )}
        </AsyncFeature>
      )
    if (hubSection === 'finance')
      return (
        <AsyncFeature
          loader={loadFinance}
          label="Gestão Financeira"
          onExit={() => {
            setHubSection(null)
            void goHome()
          }}
        >
          {(FinanceWorkspace) => (
            <FinanceWorkspace
              theme={theme}
              onTheme={toggleLightDark}
              onSettings={() => openSettings('general')}
              onLibrary={() => void goHome()}
              onCurriculum={() => openCurriculumView()}
              onDashboard={openDashboardView}
              onChat={openChatView}
              onFlashcards={openFlashcardsView}
              onGraph={openGraphView}
              onPlugins={() => openHubSection('plugins')}
              onCalendar={() => openHubSection('calendar')}
            />
          )}
        </AsyncFeature>
      )
    if (hubSection === 'studio')
      return (
        <AsyncFeature
          loader={loadStudio}
          label="Estúdio Visual"
          onExit={() => {
            setHubSection(null)
            void goHome()
          }}
        >
          {(StudioWorkspace) => (
            <StudioWorkspace
              onLibrary={() => void goHome()}
              onCurriculum={() => openCurriculumView()}
              onDashboard={openDashboardView}
              onChat={openChatView}
              onFlashcards={openFlashcardsView}
              onGraph={openGraphView}
              onSaveAsNote={async (title, doc) => {
                const res = await api<{ page: Page }>('/pages', {
                  method: 'POST',
                  body: JSON.stringify({ title, parentId: libraryFolder, content: doc })
                })
                pageCache.current.set(res.page.id, res.page)
                await refreshList()
                setHubSection(null)
                await openPage(res.page.id)
                message(`"${title}" salvo na Biblioteca!`)
              }}
            />
          )}
        </AsyncFeature>
      )
    if (showFlashcards)
      return (
        <AsyncFeature
          loader={loadFlashcards}
          label="Flashcards"
          onExit={() => {
            setShowFlashcards(false)
            void goHome()
          }}
        >
          {(FlashcardsWorkspace) => (
            <FlashcardsWorkspace
              theme={theme}
              pages={nonFolderPages}
              onTheme={toggleLightDark}
              onSettings={() => openSettings('general')}
              onLibrary={() => void goHome()}
              onCurriculum={() => openCurriculumView()}
              onDashboard={openDashboardView}
              onChat={openChatView}
              onGraph={openGraphView}
              onOpenNote={(id) => {
                setShowFlashcards(false)
                void openPage(id)
              }}
            />
          )}
        </AsyncFeature>
      )
    if (showGraph)
      return (
        <AsyncFeature
          loader={loadGraph}
          label="Grafo de Conhecimento"
          onExit={() => {
            setShowGraph(false)
            void goHome()
          }}
        >
          {(KnowledgeGraphWorkspace) => (
            <KnowledgeGraphWorkspace
              theme={theme}
              onTheme={toggleLightDark}
              onSettings={() => openSettings('general')}
              onLibrary={() => void goHome()}
              onCurriculum={() => openCurriculumView()}
              onDashboard={openDashboardView}
              onChat={openChatView}
              onFlashcards={openFlashcardsView}
              onOpenNote={(id) => {
                setShowGraph(false)
                void openPage(id)
              }}
              onOpenFolder={(id) => {
                setShowGraph(false)
                void goHome().then(() => setLibraryFolder(id))
              }}
              onOpenLesson={(id) => openCurriculumView(id)}
            />
          )}
        </AsyncFeature>
      )
    if (showChat)
      return (
        <AsyncFeature
          loader={loadChat}
          label="Chat de IA"
          onExit={() => {
            setShowChat(false)
            void goHome()
          }}
        >
          {(ChatWorkspace) => (
            <ChatWorkspace
              theme={theme}
              pages={nonFolderPages}
              onTheme={toggleLightDark}
              onSettings={() => openSettings('general')}
              onLibrary={() => {
                setShowChat(false)
                void goHome()
              }}
              onCurriculum={() => openCurriculumView()}
              onDashboard={openDashboardView}
              onFlashcards={openFlashcardsView}
              onGraph={openGraphView}
              onOpenNote={(id) => {
                setShowChat(false)
                setShowFullDashboard(false)
                setShowCurriculum(false)
                void openPage(id)
              }}
            />
          )}
        </AsyncFeature>
      )
    if (showCurriculum)
      return (
        <AsyncFeature
          loader={loadCurriculum}
          label="Planejamento de estudos"
          onExit={() => {
            setShowCurriculum(false)
            void goHome()
          }}
        >
          {(CurriculumWorkspace) => (
            <CurriculumWorkspace
              initialItemId={curriculumInitialId}
              initialView={curriculumView}
              onViewChange={setCurriculumView}
              username={user.username}
              theme={theme}
              onTheme={toggleLightDark}
              onSettings={() => openSettings('general')}
              onExit={() => {
                setShowFullDashboard(false)
                setCurriculumInitialId(undefined)
                setShowCurriculum(false)
                setShowChat(false)
                void goHome()
                void refreshList().catch((e) => message(e.message))
              }}
              onDashboard={() => {
                setShowCurriculum(false)
                setCurriculumInitialId(undefined)
                setShowChat(false)
                pageRequest.current++
                activeId.current = null
                setSelected(null)
                setCurrent(null)
                setShowFullDashboard(true)
              }}
              onChat={openChatView}
              onFlashcards={openFlashcardsView}
              onGraph={openGraphView}
              onOpenNote={(id) => {
                setShowFullDashboard(false)
                setCurriculumInitialId(undefined)
                setShowCurriculum(false)
                setShowChat(false)
                void openPage(id)
              }}
            />
          )}
        </AsyncFeature>
      )
    if (showFullDashboard && !selected)
      return (
        <AsyncFeature loader={loadDashboard} label="Painel" onExit={() => void goHome()}>
          {(Dashboard) => (
            <Dashboard
              username={user.username}
              theme={theme}
              onTheme={toggleLightDark}
              onSettings={() => openSettings('general')}
              onLegacy={() => void goHome()}
              pages={nonFolderPages}
              onOpenPage={(id) => {
                setShowFullDashboard(false)
                setShowChat(false)
                void openPage(id)
              }}
              onCurriculum={(id) => {
                setCurriculumInitialId(id)
                setCurriculumView('overview')
                setShowCurriculum(true)
                setShowChat(false)
              }}
              onChat={openChatView}
              onFlashcards={openFlashcardsView}
              onGraph={openGraphView}
            />
          )}
        </AsyncFeature>
      )
    return (
      <div
        className={`app-shell ${selected ? 'note-workspace' : ''} ${focused ? 'workspace-focus' : ''}`}
        data-document-mode={editorPreferences.mode}
        style={{ '--editor-font-size': `${editorPreferences.fontSize}px` } as CSSProperties}
        onClick={() => {
          if (treeMenu) setTreeMenu(null)
        }}
      >
        <AppSidebar
          onOpen={() => setMobileSidebar(true)}
          active="library"
          open={mobileSidebar}
          onClose={() => setMobileSidebar(false)}
          onLibrary={() => void goHome()}
          onCurriculum={() => openCurriculumView()}
          onDashboard={openDashboardView}
          onChat={openChatView}
          onFlashcards={openFlashcardsView}
          onGraph={openGraphView}
          footer={
            <div className="sidebar-quick-links" aria-label="Atalhos da biblioteca">
              <button
                type="button"
                className="sidebar-quick-btn"
                title="Abrir ou criar nota de hoje"
                aria-label="Nota de hoje"
                onClick={() => void openDailyNote()}
              >
                <CalendarDays size={14} /> <span>Hoje</span>
              </button>
              <button
                type="button"
                className="sidebar-quick-btn"
                title="Criar página com template"
                aria-label="Templates"
                onClick={() => setTemplateOpen(true)}
              >
                <Sparkles size={14} /> <span>Templates</span>
              </button>
              <button
                type="button"
                className="sidebar-quick-btn"
                title="OCR e PDFs"
                aria-label="OCR e PDFs"
                onClick={() => setOcrStudio({ open: true, asset: null })}
              >
                <ScanText size={14} /> <span>OCR / PDF</span>
              </button>
              <button
                type="button"
                className="sidebar-quick-btn"
                title="Rascunho rápido (Alt+N)"
                aria-label="Rascunho rápido"
                onClick={() => setScratchpadOpen((v) => !v)}
              >
                <NotebookPen size={14} /> <span>Rascunho</span>
              </button>
              <button
                type="button"
                className="sidebar-quick-btn"
                title="Captura rápida e Capturador Web (Alt+Shift+N)"
                aria-label="Captura rápida e Web"
                onClick={() => setQuickCapture({ open: true, initial: { mode: 'inbox' } })}
              >
                <Download size={14} /> <span>Capturar / Web</span>
              </button>
              <button
                type="button"
                className="sidebar-quick-btn sidebar-quick-trash"
                title="Abrir Lixeira"
                aria-label="Lixeira"
                onClick={() => setTrashOpen(true)}
              >
                <Trash2 size={14} /> <span>Lixeira</span>
              </button>
            </div>
          }
        >
          <div className="sidebar-search-row">
            {selected ? <div className="sidebar-search">
              <Search size={18} />
              <input
                data-global-search
                aria-label="Buscar títulos e textos nas notas"
                placeholder="Buscar nas notas (todas as pastas)…"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
              {query && (
                <button type="button" title="Limpar busca" aria-label="Limpar busca" onClick={() => setQuery('')}>
                  <X size={15} />
                </button>
              )}
            </div> : <button type="button" className="sidebar-search sidebar-search-shortcut" aria-label="Buscar nas notas da biblioteca"
              onClick={() => {
                setMobileSidebar(false)
                requestAnimationFrame(() => document.querySelector<HTMLInputElement>('.library-search input')?.focus())
              }}>
              <Search size={18} /><span>Buscar nas notas</span><kbd>Ctrl K</kbd>
            </button>}
            <button
              type="button"
              className={`icon-btn sidebar-fav-btn ${favoritesOnly ? 'active-action' : ''}`}
              title={favoritesOnly ? 'Mostrar todas as notas' : 'Filtrar somente notas favoritadas'}
              aria-label={favoritesOnly ? 'Mostrar todas as notas' : 'Filtrar somente notas favoritadas'}
              aria-pressed={favoritesOnly}
              onClick={() => setFavoritesOnly((value) => !value)}
            >
              <Pin size={19} />
            </button>
          </div>
          <div
            className={`sidebar-section-title ${treeRootDrop ? 'is-drop-target' : ''}`}
            onDragOver={(event) => {
              if (
                event.dataTransfer.types.includes('application/x-cathub-pages') ||
                hasExternalFiles(event.dataTransfer)
              ) {
                event.preventDefault()
                event.dataTransfer.dropEffect = hasExternalFiles(event.dataTransfer)
                  ? 'copy'
                  : 'move'
                setTreeRootDrop(true)
              }
            }}
            onDragLeave={(event) => {
              if (!event.currentTarget.contains(event.relatedTarget as Node | null))
                setTreeRootDrop(false)
            }}
            onDrop={(event) => {
              event.preventDefault()
              event.stopPropagation()
              setTreeRootDrop(false)
              const ids = readDraggedPages(event.dataTransfer)
              if (ids.length) handleTreeMove(ids, null)
              else if (event.dataTransfer.items?.length || event.dataTransfer.files?.length)
                handleTreeDropFiles(event.dataTransfer, null)
            }}
          >
            <span>{favoritesOnly ? 'Favoritos' : 'Arquivos'}</span>
            <div className="sidebar-section-actions">
              {expanded.size > 0 && (
                <button
                  type="button"
                  className="icon-btn sm"
                  title="Recolher todas as pastas e subnotas"
                  aria-label="Recolher todas as pastas e subnotas"
                  onClick={() => setExpanded(new Set())}
                >
                  <ChevronsDownUp size={16} />
                </button>
              )}
              <button
                type="button"
                className={`icon-btn sm ${treeSelectMode || treeSelected.size > 0 ? 'active-action' : ''}`}
                title="Selecionar notas"
                aria-label="Selecionar múltiplas notas"
                aria-pressed={treeSelectMode || treeSelected.size > 0}
                onClick={() => {
                  if (treeSelectMode || treeSelected.size > 0) clearTreeSelection()
                  else setTreeSelectMode(true)
                }}
              >
                <CheckSquare size={16} />
              </button>
              <button
                type="button"
                className="icon-btn sm"
                title="Importar notas .md"
                aria-label="Importar notas .md"
                onClick={() => triggerSidebarMdImport(libraryFolder)}
              >
                <Upload size={16} />
              </button>
              <button
                className="icon-btn sm"
                title="Nova pasta na raiz"
                aria-label="Nova pasta na raiz"
                onClick={() => {
                  setTreeDialogName('')
                  setTreeDialog({ mode: 'folder', parentId: null })
                }}
              >
                <FolderPlus size={18} />
              </button>
              <button
                type="button"
                className="icon-btn sm"
                title="Nova página"
                aria-label="Nova página"
                onClick={() => void addPage()}
              >
                <Plus size={19} />
              </button>
            </div>
            <input
              ref={sidebarMdInputRef}
              type="file"
              multiple
              hidden
              accept=".md,.markdown,.txt"
              aria-label="Importar arquivos Markdown"
              onChange={(event) => {
                if (event.target.files?.length) handleSidebarMdFiles(event.target.files)
                event.target.value = ''
              }}
            />
          </div>
          {treeSelectedIds.length > 0 && (
            <div className="sidebar-selection-bar" role="region" aria-label="Ações de notas selecionadas">
              <span className="sidebar-selection-count">
                {treeSelectedIds.length} {treeSelectedIds.length === 1 ? 'item' : 'itens'}
              </span>
              <div className="sidebar-selection-actions">
                <button
                  type="button"
                  className="icon-btn sm"
                  title="Mover selecionados"
                  aria-label="Mover selecionados"
                  onClick={() =>
                    setTreeMoveDialog({ ids: treeSelectedIds, destination: '', busy: false })
                  }
                >
                  <FolderInput size={15} />
                </button>
                <button
                  type="button"
                  className="icon-btn sm"
                  title={allTreeSelectedPinned ? 'Desfavoritar selecionados' : 'Favoritar selecionados'}
                  aria-label={allTreeSelectedPinned ? 'Desfavoritar selecionados' : 'Favoritar selecionados'}
                  onClick={() =>
                    void organizePages({
                      action: allTreeSelectedPinned ? 'unpin' : 'pin',
                      ids: treeSelectedIds
                    })
                      .then(refreshList)
                      .catch((error) => message(error.message))
                  }
                >
                  <Star size={15} fill={allTreeSelectedPinned ? 'currentColor' : 'none'} />
                </button>
                <button
                  type="button"
                  className="icon-btn sm"
                  title="Duplicar selecionados"
                  aria-label="Duplicar selecionados"
                  onClick={() =>
                    void organizePages({
                      action: 'duplicate',
                      ids: treeSelectedIds,
                      recursive: true
                    })
                      .then(async () => {
                        clearTreeSelection()
                        await refreshList()
                        message('Itens duplicados.')
                      })
                      .catch((error) => message(error.message))
                  }
                >
                  <Copy size={15} />
                </button>
                {treeSelectedNotes.length > 0 && (
                  <>
                    <button
                      type="button"
                      className="icon-btn sm"
                      title="Baixar selecionados (.md)"
                      aria-label="Baixar selecionados"
                      onClick={() =>
                        void (async () => {
                          for (const note of treeSelectedNotes.slice(0, 20)) {
                            await downloadLibraryItem(note.id, note.title)
                          }
                        })().catch((err) =>
                          message(err instanceof Error ? err.message : 'Falha ao baixar')
                        )
                      }
                    >
                      <Download size={15} />
                    </button>
                    <button
                      type="button"
                      className="icon-btn sm"
                      title="Usar selecionados no Chat"
                      aria-label="Usar selecionados no Chat"
                      onClick={() => {
                        const payload = treeSelectedNotes
                          .slice(0, 5)
                          .map((n) => ({ id: n.id, title: n.title }))
                        window.dispatchEvent(
                          new CustomEvent('cathub:attach-chat-notes', { detail: payload })
                        )
                        clearTreeSelection()
                        openChatView()
                      }}
                    >
                      <MessageSquare size={15} />
                    </button>
                  </>
                )}
                <button
                  type="button"
                  className="icon-btn sm danger-text"
                  title="Excluir selecionados"
                  aria-label="Excluir selecionados"
                  onClick={() =>
                    requestDeletePages(
                      treeSelectedIds,
                      treeSelectedIds.length === 1
                        ? pageById.get(treeSelectedIds[0])?.title || 'item'
                        : `${treeSelectedIds.length} itens`
                    )
                  }
                >
                  <Trash2 size={15} />
                </button>
                <button
                  type="button"
                  className="icon-btn sm"
                  title="Limpar seleção"
                  aria-label="Limpar seleção da árvore"
                  onClick={clearTreeSelection}
                >
                  <X size={15} />
                </button>
              </div>
            </div>
          )}
          <div
            className={`tree-list ${treeRootDrop ? 'is-drop-target' : ''}`}
            aria-busy={searchBusy}
            onKeyDown={(event) => {
              if ((event.target as HTMLElement).closest('input:not([type="checkbox"])')) return
              if (event.key === 'Escape' && (treeSelected.size > 0 || treeSelectMode)) {
                event.preventDefault()
                clearTreeSelection()
              } else if (
                (event.ctrlKey || event.metaKey) &&
                event.key.toLowerCase() === 'a' &&
                (treeSelected.size > 0 || treeSelectMode)
              ) {
                event.preventDefault()
                setTreeSelected(new Set(visibleTreeIds))
              } else if (event.key === 'Delete' && treeSelectedIds.length > 0) {
                event.preventDefault()
                requestDeletePages(
                  treeSelectedIds,
                  treeSelectedIds.length === 1
                    ? pageById.get(treeSelectedIds[0])?.title || 'item'
                    : `${treeSelectedIds.length} itens`
                )
              }
            }}
            onDragOverCapture={(event) => {
              if (event.target !== event.currentTarget) setTreeRootDrop(false)
            }}
            onDragOver={(event) => {
              if (event.target !== event.currentTarget) return
              if (
                event.dataTransfer.types.includes('application/x-cathub-pages') ||
                hasExternalFiles(event.dataTransfer)
              ) {
                event.preventDefault()
                event.dataTransfer.dropEffect = hasExternalFiles(event.dataTransfer)
                  ? 'copy'
                  : 'move'
                setTreeRootDrop(true)
              }
            }}
            onDragLeave={(event) => {
              if (
                event.target === event.currentTarget ||
                !event.currentTarget.contains(event.relatedTarget as Node | null)
              )
                setTreeRootDrop(false)
            }}
            onDropCapture={() => setTreeRootDrop(false)}
            onDrop={(event) => {
              if (event.target !== event.currentTarget) return
              event.preventDefault()
              setTreeRootDrop(false)
              const ids = readDraggedPages(event.dataTransfer)
              if (ids.length) handleTreeMove(ids, null)
              else if (event.dataTransfer.items?.length || event.dataTransfer.files?.length)
                handleTreeDropFiles(event.dataTransfer, null)
            }}
          >
            {searchBusy ? (
              <p className="empty-mini" role="status">
                Buscando…
              </p>
            ) : roots.length ? (
              roots.map((p) => {
                if (query || favoritesOnly) {
                  const SearchIcon = libraryIcon(p, libraryMetadata)
                  const isMulti = treeSelected.has(p.id)
                  return (
                    <div
                      key={p.id}
                      className={`tree-item search-tree-item ${selected === p.id ? 'selected' : ''} ${isMulti ? 'is-multi-selected' : ''}`}
                      onContextMenu={(event) => {
                        event.preventDefault()
                        handleTreeContextMenu(p, event.clientX, event.clientY)
                      }}
                    >
                      {(treeSelectMode || treeSelected.size > 0) && (
                        <input
                          type="checkbox"
                          className="tree-check"
                          aria-label={`Selecionar ${p.title} no menu`}
                          checked={isMulti}
                          onClick={(event) => event.stopPropagation()}
                          onChange={(event) =>
                            toggleTreeSelection(p.id, (event.nativeEvent as MouseEvent).shiftKey)
                          }
                        />
                      )}
                      <button
                        className="tree-select"
                        onClick={(event) => handleTreeSelect(p.id, event)}
                        onMouseEnter={() => prefetchPage(p.id)}
                      >
                        <SearchIcon size={16} />
                        <span>{p.title}</span>
                      </button>
                    </div>
                  )
                }
                return (
                  <TreeItem
                    key={p.id}
                    page={p}
                    pages={pages}
                    childrenMap={childrenMap}
                    metadata={libraryMetadata}
                    depth={0}
                    selected={selected}
                    multiSelected={treeSelected}
                    selectionMode={treeSelectMode}
                    onSelect={handleTreeSelect}
                    onToggleCheck={toggleTreeSelection}
                    onPrefetch={prefetchPage}
                    onAdd={handleTreeAdd}
                    onMove={handleTreeMove}
                    onDropFiles={handleTreeDropFiles}
                    onContextMenu={handleTreeContextMenu}
                    expanded={expanded}
                    onToggleExpand={handleToggleTreeExpand}
                    onExpand={handleExpandTreeNode}
                  />
                )
              })
            ) : (
              <div className="empty-mini" role="status">
                {query || favoritesOnly ? 'Nenhum resultado.' : 'Biblioteca vazia.'}
              </div>
            )}
          </div>
        </AppSidebar>
        {mobileDetails && (
          <div className="mobile-shade details-shade" onClick={() => setMobileDetails(false)} />
        )}
        <div className="workspace">
          <header className="topbar">
            <div className="topbar-left">
              <button
                className="icon-btn mobile-only"
                aria-label="Abrir menu"
                aria-controls="app-sidebar"
                aria-expanded={mobileSidebar}
                onClick={() => setMobileSidebar(true)}
              >
                <Menu size={22} />
              </button>
              <HeaderNav
                active="library"
                onLibrary={() => void goHome()}
                onCurriculum={() => openCurriculumView()}
                onDashboard={openDashboardView}
                onChat={openChatView}
                onFlashcards={openFlashcardsView}
                onGraph={openGraphView}
              />
              {current && (
                <span className="breadcrumb">
                  <button
                    type="button"
                    className="breadcrumb-link"
                    onClick={() => {
                      void goHome()
                      setLibraryFolder(null)
                    }}
                  >
                    Início
                  </button>
                  {noteAncestors.map((ancestor) => (
                    <span key={ancestor.id} className="breadcrumb-segment">
                      <ChevronRight size={14} />
                      <button
                        type="button"
                        className="breadcrumb-link"
                        onClick={() => {
                          if (libraryMetadata[ancestor.id]?.kind === 'folder') {
                            void (async () => {
                              await goHome()
                              setLibraryFolder(ancestor.id)
                            })()
                          } else {
                            void openPage(ancestor.id)
                          }
                        }}
                      >
                        {ancestor.title}
                      </button>
                    </span>
                  ))}
                  <ChevronRight size={14} />
                  <strong>{current.title}</strong>
                </span>
              )}
            </div>
            <ResponsiveActions>
              <LearningIndicator
                allowQuickStart
                documentId={selected}
                documentTitle={current?.title || ''}
              />
              {selected && (
                <div className="document-view-controls">
                  <div className="mode-toggle-group" role="group" aria-label="Alternar entre edição e leitura">
                    <button
                      type="button"
                      className={`btn sm ${!noteReadOnly ? 'primary' : 'quiet'}`}
                      aria-pressed={!noteReadOnly}
                      onClick={() => setNoteReadOnly(false)}
                    >
                      Editar
                    </button>
                    <button
                      type="button"
                      className={`btn sm ${noteReadOnly ? 'primary' : 'quiet'}`}
                      aria-pressed={noteReadOnly}
                      onClick={() => setNoteReadOnly(true)}
                    >
                      Ler
                    </button>
                  </div>
                  <details ref={editorViewMenuRef} className="editor-view-menu">
                    <summary
                      className="btn secondary sm editor-view-menu-trigger"
                      aria-label="Opções de exibição do editor"
                    >
                      <SlidersHorizontal size={14} aria-hidden="true" />
                      <span>Exibição</span>
                      <span className="editor-view-menu-meta">
                        {editorPreferences.fontSize} px
                      </span>
                    </summary>
                    <div className="editor-view-menu-popover" role="group" aria-label="Controles de exibição">
                      <label className="editor-view-menu-field">
                        <span>Modo de visualização</span>
                        <select
                          aria-label="Modo de visualização"
                          value={editorPreferences.mode}
                          onChange={(event) =>
                            setEditorPreferences((previous) => ({
                              ...previous,
                              mode: event.target.value as typeof previous.mode
                            }))
                          }
                        >
                          <option value="full">Largura total</option>
                          <option value="reading">Leitura</option>
                          <option value="focus">Foco</option>
                        </select>
                      </label>
                      <div className="editor-view-menu-field">
                        <span>Tamanho da fonte</span>
                        <div className="editor-view-font-row">
                          <button
                            type="button"
                            className="icon-btn"
                            aria-label="Diminuir fonte"
                            disabled={editorPreferences.fontSize <= 14}
                            onClick={() =>
                              setEditorPreferences((previous) => ({
                                ...previous,
                                fontSize: previous.fontSize - 1
                              }))
                            }
                          >
                            A−
                          </button>
                          <select
                            aria-label="Tamanho da fonte"
                            value={editorPreferences.fontSize}
                            onChange={(event) =>
                              setEditorPreferences((previous) => ({
                                ...previous,
                                fontSize: Number(event.target.value)
                              }))
                            }
                          >
                            {Array.from({ length: 15 }, (_, i) => i + 14).map((size) => (
                              <option key={size} value={size}>
                                {size} px
                              </option>
                            ))}
                          </select>
                          <button
                            type="button"
                            className="icon-btn"
                            aria-label="Aumentar fonte"
                            disabled={editorPreferences.fontSize >= 28}
                            onClick={() =>
                              setEditorPreferences((previous) => ({
                                ...previous,
                                fontSize: previous.fontSize + 1
                              }))
                            }
                          >
                            A+
                          </button>
                          <button
                            type="button"
                            className="zoom-reset"
                            title="Restaurar fonte de 18px"
                            onClick={() =>
                              setEditorPreferences((previous) => ({ ...previous, fontSize: 18 }))
                            }
                          >
                            {Math.round((editorPreferences.fontSize / 18) * 100)}%
                          </button>
                        </div>
                      </div>
                      {nonFolderPages.length > 1 && (
                        <button
                          type="button"
                          className={`btn sm ${splitId || splitAsset ? 'primary' : 'secondary'} editor-view-split-btn`}
                          title={
                            splitId || splitAsset
                              ? 'Fechar visualização dividida'
                              : 'Dividir tela com outra nota'
                          }
                          aria-label="Dividir tela"
                          aria-pressed={!!(splitId || splitAsset)}
                          onClick={() => {
                            if (splitAsset) {
                              setSplitAsset(null)
                              return
                            }
                            if (splitId) {
                              void closeSplit()
                              return
                            }
                            const candidate =
                              openTabs.find((id) => id !== selected) ||
                              nonFolderPages.find((p) => p.id !== selected)?.id ||
                              null
                            if (candidate) void openInSplit(candidate)
                          }}
                        >
                          <Columns2 size={15} aria-hidden="true" />
                          <span>{splitId || splitAsset ? 'Fechar tela dividida' : 'Dividir tela'}</span>
                        </button>
                      )}
                      <button
                        type="button"
                        className="btn sm secondary editor-view-split-btn"
                        title="Apresentar esta nota como slides (Reveal.js)"
                        onClick={() => {
                          if (editorViewMenuRef.current) editorViewMenuRef.current.open = false
                          setPresentationOpen(true)
                        }}
                      >
                        <Presentation size={15} aria-hidden="true" />
                        <span>Apresentar slides</span>
                      </button>
                    </div>
                  </details>
                </div>
              )}
              <AIHeaderToggle />
              <GitHubSyncHeaderButton />
              <SidebarTools showRightAside={false} />
              <button
                className="icon-btn header-icon-btn"
                title="Trocar tema"
                aria-label="Trocar tema"
                onClick={toggleLightDark}
              >
                {theme === 'dark' ? <Sun size={21} /> : <Moon size={21} />}
              </button>
              {current && (
                <NoteDetailsToggle
                  active={showRight}
                  mobileOpen={mobileDetails}
                  onOpen={() => setShowRight(true)}
                  onToggle={() => {
                    if (window.matchMedia('(max-width: 840px)').matches) {
                      setMobileDetails((v) => !v)
                      setShowRight(true)
                    } else setShowRight((v) => !v)
                  }}
                >
                  <MoreHorizontal size={22} />
                </NoteDetailsToggle>
              )}
              <button
                className="icon-btn header-icon-btn"
                title="Configurações"
                aria-label="Configurações"
                onClick={() => openSettings('general')}
              >
                <Settings2 size={21} />
              </button>
            </ResponsiveActions>
          </header>
          {selected && (
            <DocumentTabs
              ids={openTabs}
              pages={pages}
              selected={selected}
              splitId={splitId}
              dirtyId={saveState === 'saving' ? selected : splitSaveState === 'saving' ? splitId : null}
              onSelect={(id) => void openPage(id)}
              onPrefetch={prefetchPage}
              onClose={(id) => void closeTab(id)}
              onContextMenu={(id, x, y) => setTabMenu({ id, x, y })}
            />
          )}
          {!selected ? (
            <LibraryHome
              pages={pages}
              metadata={libraryMetadata}
              folder={libraryFolder}
              loading={libraryLoading}
              onFolder={openFolderSafe}
              query={query}
              onQuery={setQuery}
              searchResults={searchResults}
              favoritesOnly={favoritesOnly}
              onOpen={(id) => void openPage(id)}
              onAdd={(parent) => void addPage(parent)}
              onRefresh={refreshList}
              onError={message}
              onBatch={organizePages}
              onChangeView={(id, view) => void setDocumentView(id, view)}
              onToggleFolderKind={(page) => void togglePageFolderKind(page)}
              onManageFolderLock={handleManageFolderLock}
            />
          ) : (
            <div
              ref={editorLayoutRef}
              className={`editor-layout ${splitId || splitAsset ? 'has-split-pane' : ''}`}
              style={
                splitId || splitAsset
                  ? ({ '--split-left-pct': `${splitRatio}%` } as CSSProperties)
                  : undefined
              }
              onDragOver={(event) => {
                if (!event.dataTransfer.types.includes(PAGE_DRAG_TYPE)) return
                event.preventDefault()
                event.dataTransfer.dropEffect = 'move'
                if (!splitDropActive) setSplitDropActive(true)
              }}
              onDragLeave={(event) => {
                if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
                  setSplitDropActive(false)
                }
              }}
              onDrop={(event) => {
                if (!event.dataTransfer.types.includes(PAGE_DRAG_TYPE)) return
                setSplitDropActive(false)
                const ids = readDraggedPages(event.dataTransfer)
                const targetId = ids.find((id) => libraryMetadata[id]?.kind !== 'folder')
                if (!targetId) return
                event.preventDefault()
                event.stopPropagation()
                void openInSplit(targetId)
              }}
            >
              {splitDropActive && (
                <div className="split-drop-overlay" aria-hidden="true">
                  <Columns2 size={28} />
                  <div>Solte aqui para abrir ao lado</div>
                  <span>Ambas as notas ficam abertas com edição completa</span>
                </div>
              )}
              <main
                id="main-content"
                tabIndex={-1}
                className="note-main"
                aria-busy={loadingPage}
                onScroll={(e) => {
                  const el = e.currentTarget
                  if (readProgressRaf.current !== null) return
                  readProgressRaf.current = requestAnimationFrame(() => {
                    readProgressRaf.current = null
                    const bar = readProgressBarRef.current
                    if (!bar) return
                    const max = el.scrollHeight - el.clientHeight
                    const ratio = max > 40 ? Math.min(1, Math.max(0, el.scrollTop / max)) : 0
                    bar.style.transform = `scaleX(${ratio})`
                    bar.style.opacity = ratio > 0.005 ? '1' : '0'
                  })
                }}
              >
                <div className="reading-progress-track" aria-hidden="true">
                  <div ref={readProgressBarRef} className="reading-progress-bar" />
                </div>
                {loadingPage || !current ? (
                  <LoadingState label="Abrindo nota…" />
                ) : (
                  <div className="note-inner" inert={changingDocumentView}>
                    <div className="document-heading-toolbar">
                      <DocumentViewSelect value={documentView(current.content)} disabled={changingDocumentView}
                        onChange={view => void setDocumentView(current.id, view)} />
                      <button type="button" className="btn secondary" onClick={() => setIconPage(current)}>
                        Alterar ícone
                      </button>
                      <button type="button" className="btn secondary" onClick={() => void addPage(current.id)}>
                        <Plus size={16} /> Nova subnota
                      </button>
                    </div>
                    <textarea
                      ref={noteTitleRef}
                      rows={1}
                      className="note-title"
                      aria-label="Título da página"
                      value={current.title}
                      maxLength={160}
                      readOnly={noteReadOnly}
                      onChange={(e) => {
                        if (noteReadOnly) return
                        const clean = e.target.value.replace(/[\r\n]+/g, ' ')
                        e.currentTarget.style.height = 'auto'
                        e.currentTarget.style.height = `${e.currentTarget.scrollHeight}px`
                        updatePage(current.id, { title: clean })
                      }}
                      onKeyDown={(e) => {
                        const jumpToBody = () => {
                          if (editorControlsRef.current) {
                            editorControlsRef.current.focusStart()
                          } else {
                            ;(document.querySelector('.tiptap-body') as HTMLElement | null)?.focus()
                          }
                        }
                        if (e.key === 'Enter') {
                          e.preventDefault()
                          jumpToBody()
                        } else if (e.key === 'Tab' && !e.shiftKey) {
                          e.preventDefault()
                          jumpToBody()
                        } else if (
                          e.key === 'ArrowDown' &&
                          e.currentTarget.selectionStart === e.currentTarget.selectionEnd &&
                          e.currentTarget.selectionEnd === e.currentTarget.value.length
                        ) {
                          e.preventDefault()
                          jumpToBody()
                        }
                      }}
                      placeholder="Título da página"
                    />
                    {pages.some(page => page.parentId === current.id) && <nav className="document-children" aria-label="Documentos filhos">
                      {pages.filter(page => page.parentId === current.id).map(page => {
                        const Icon = libraryIcon(page, libraryMetadata)
                        return <button key={page.id} type="button" onClick={() => void openPage(page.id)}
                          aria-label={page.title}>
                          <Icon size={16} aria-hidden="true" />
                          <span>{page.title}<small>{DOCUMENT_VIEW_LABELS[page.documentView || 'note']}</small></span>
                        </button>
                      })}
                    </nav>}
                    {documentView(current.content) === 'note' ? <EditorPane
                      key={`${current.id}:note:${current.editorEpoch ?? 0}`}
                      content={current.content}
                      readOnly={noteReadOnly}
                      onError={message}
                      documents={pages}
                      onOpenDocument={(id) => void openPage(id)}
                      documentId={current.id}
                      primary
                      onDetach={detachEditor}
                      onChange={doc => handleContentChange(current.id, doc)}
                      onChangeLazy={getDoc => handleContentChangeLazy(current.id, getDoc)}
                      onMetrics={setDocMetrics}
                      onFocusTitle={focusNoteTitle}
                      onReady={handleEditorReady}
                      onCreateFlashcard={(text) => setQuickFlashcardText(text)}
                      onOpenAssetPreview={async (asset) => {
                        if (await closeSplit()) setSplitAsset(asset)
                      }}
                    /> : <AsyncFeature key={`${current.id}:${documentView(current.content)}:${current.editorEpoch ?? 0}`}
                      loader={loadVisualDocument} label="documento visual" exitLabel="Abrir como nota"
                      onExit={() => void setDocumentView(current.id, 'note')}>
                      {VisualDocument => <VisualDocument content={current.content}
                        view={documentView(current.content)} onChange={doc => {
                          handleContentChange(current.id, doc)
                          setDocMetrics(computeDocMetrics(doc))
                        }} />}
                    </AsyncFeature>}
                  </div>
                )}
              </main>
              {splitAsset && !focused && (
                <aside className="split-reference-pane" aria-label="Visualizador de anexo lado a lado">
                  <div className="split-pane-header">
                    <strong style={{ flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {splitAsset.name}
                    </strong>
                    <button
                      type="button"
                      className="btn secondary sm"
                      title="Extrair texto (OCR / PDF) ou analisar com Visão IA"
                      onClick={() => setOcrStudio({ open: true, asset: splitAsset })}
                    >
                      <ScanText size={14} /> OCR / Extrair
                    </button>
                    {splitAsset.name.toLowerCase().endsWith('.pdf') && (
                      <button
                        type="button"
                        className="btn secondary sm"
                        title="Salvar trecho do PDF como nota ou flashcard com referência de página"
                        onClick={() => setPdfExcerptOpen(true)}
                      >
                        <NotebookPen size={14} /> Trecho → Nota/Card
                      </button>
                    )}
                    <button
                      type="button"
                      className="btn quiet sm"
                      onClick={() =>
                        void download(splitAsset.href.slice(4), splitAsset.name).catch((e) =>
                          message(e.message)
                        )
                      }
                    >
                      <Download size={14} /> Baixar
                    </button>
                    <button
                      type="button"
                      className="icon-btn"
                      aria-label="Fechar visualizador"
                      onClick={() => setSplitAsset(null)}
                    >
                      <X size={16} />
                    </button>
                  </div>
                  <div className="split-pane-body">
                    {splitAsset.name.toLowerCase().endsWith('.pdf') ? (
                      <iframe
                        className="split-pdf-frame"
                        title={splitAsset.name}
                        src={`${splitAsset.href}?inline=1`}
                      />
                    ) : (
                      <img
                        className="split-image-preview"
                        alt={splitAsset.name}
                        src={`${splitAsset.href}?inline=1`}
                      />
                    )}
                  </div>
                </aside>
              )}
              {splitId && !splitAsset && !focused && (
                <>
                  <div
                    className={`split-resizer ${splitDragging ? 'is-dragging' : ''}`}
                    role="separator"
                    aria-orientation="vertical"
                    aria-label="Redimensionar divisão entre notas"
                    title="Arraste para redimensionar (duplo clique restaura 50/50)"
                    onPointerDown={(event) => {
                      event.preventDefault()
                      setSplitDragging(true)
                    }}
                    onDoubleClick={() => {
                      setSplitRatio(50)
                      try {
                        localStorage.setItem('cathub.splitRatio.v1', '50')
                      } catch {}
                    }}
                  />
                  <aside className="split-reference-pane" aria-label="Nota lado a lado">
                    <div className="split-pane-header">
                      <select
                        aria-label="Escolher nota ao lado"
                        value={splitId}
                        onChange={(e) => void openInSplit(e.target.value)}
                      >
                        {nonFolderPages
                          .filter((p) => p.id !== selected)
                          .map((p) => (
                            <option key={p.id} value={p.id}>
                              {p.title}
                            </option>
                          ))}
                      </select>
                      <span
                        className={`split-save-pill ${splitSaveState === 'error' ? 'is-error' : ''}`}
                        role="status"
                      >
                        {splitSaveState === 'saving'
                          ? 'Salvando…'
                          : splitSaveState === 'error'
                            ? 'Erro ao salvar'
                            : 'Salvo'}
                      </span>
                      <button
                        type="button"
                        className={`btn sm ${splitEditMode ? 'quiet' : 'primary'}`}
                        title={splitEditMode ? 'Alternar para somente leitura' : 'Ativar edição completa'}
                        onClick={async () => {
                          if (splitEditMode && !(await flush(splitId))) return
                          if (splitIdRef.current === splitId) setSplitEditMode(!splitEditMode)
                        }}
                      >
                        {splitEditMode ? <Eye size={14} /> : <Edit3 size={14} />}{' '}
                        {splitEditMode ? 'Leitura' : 'Editar'}
                      </button>
                      <button
                        type="button"
                        className="btn quiet sm"
                        title="Trocar notas de lado (esquerda ↔ direita)"
                        onClick={() => {
                          const rightId = splitId
                          const leftId = selected
                          void (async () => {
                            if (!(await saves.current!.flushAll())) return
                            if (splitIdRef.current !== rightId || activeId.current !== leftId) return
                            await openPage(rightId)
                            if (activeId.current === rightId && !splitIdRef.current) setSplitId(leftId)
                          })()
                        }}
                      >
                        Trocar lados
                      </button>
                      <button
                        type="button"
                        className="icon-btn"
                        aria-label="Fechar visualização dividida"
                        onClick={() => void closeSplit()}
                      >
                        <X size={16} />
                      </button>
                    </div>
                    <div className="split-pane-body">
                      {splitPage && splitPage.id === splitId ? (
                        splitEditMode ? (
                          <div className="note-inner" inert={changingDocumentView}>
                            <div className="document-heading-toolbar">
                              <DocumentViewSelect
                                value={documentView(splitPage.content)}
                                disabled={changingDocumentView}
                                onChange={(view) => void setDocumentView(splitPage.id, view)}
                              />
                              <button
                                type="button"
                                className="btn secondary"
                                onClick={() => void addPage(splitPage.id)}
                              >
                                <Plus size={16} /> Nova subnota
                              </button>
                            </div>
                            <textarea
                              ref={splitTitleRef}
                              rows={1}
                              className="note-title"
                              aria-label="Título da nota ao lado"
                              value={splitPage.title}
                              maxLength={160}
                              onChange={(e) => {
                                const clean = e.target.value.replace(/[\r\n]+/g, ' ')
                                e.currentTarget.style.height = 'auto'
                                e.currentTarget.style.height = `${e.currentTarget.scrollHeight}px`
                                updateSplitPage(splitPage.id, { title: clean })
                              }}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter' || (e.key === 'Tab' && !e.shiftKey)) {
                                  e.preventDefault()
                                  splitEditorControlsRef.current?.focusStart()
                                }
                              }}
                              placeholder="Título da página"
                            />
                            {pages.some((page) => page.parentId === splitPage.id) && (
                              <nav className="document-children" aria-label="Documentos filhos da nota ao lado">
                                {pages
                                  .filter((page) => page.parentId === splitPage.id)
                                  .map((page) => {
                                    const Icon = libraryIcon(page, libraryMetadata)
                                    return (
                                      <button
                                        key={page.id}
                                        type="button"
                                        onClick={() => void openInSplit(page.id)}
                                        aria-label={page.title}
                                      >
                                        <Icon size={16} aria-hidden="true" />
                                        <span>
                                          {page.title}
                                          <small>{DOCUMENT_VIEW_LABELS[page.documentView || 'note']}</small>
                                        </span>
                                      </button>
                                    )
                                  })}
                              </nav>
                            )}
                            {documentView(splitPage.content) === 'note' ? (
                              <EditorPane
                                key={`split-edit-${splitPage.id}:note:${splitPage.editorEpoch ?? 0}`}
                                content={splitPage.content}
                                documents={pages}
                                onOpenDocument={(id) => void openInSplit(id)}
                                onError={message}
                                onFocusTitle={() => splitTitleRef.current?.focus()}
                                onReady={(controls) => {
                                  splitEditorControlsRef.current = controls
                                }}
                                onCreateFlashcard={(text) => setQuickFlashcardText(text)}
                                onOpenAssetPreview={async (asset) => {
                                  if (await closeSplit()) setSplitAsset(asset)
                                }}
                                documentId={splitPage.id}
                                onDetach={detachEditor}
                                onChange={doc => handleContentChange(splitPage.id, doc)}
                                onChangeLazy={getDoc => handleContentChangeLazy(splitPage.id, getDoc)}
                              />
                            ) : (
                              <AsyncFeature
                                key={`split-edit-${splitPage.id}:${documentView(splitPage.content)}:${splitPage.editorEpoch ?? 0}`}
                                loader={loadVisualDocument}
                                label="documento visual"
                                exitLabel="Abrir como nota"
                                onExit={() => void setDocumentView(splitPage.id, 'note')}
                              >
                                {(VisualDocument) => (
                                  <VisualDocument
                                    content={splitPage.content}
                                    view={documentView(splitPage.content)}
                                    onChange={(doc) => {
                                      const cached = pageCache.current.get(splitPage.id)
                                      if (cached) pageCache.current.set(splitPage.id, { ...cached, content: doc })
                                      queueSave(splitPage.id, { content: doc })
                                    }}
                                  />
                                )}
                              </AsyncFeature>
                            )}
                          </div>
                        ) : (
                          <>
                            <h2 className="split-pane-title">{splitPage.title}</h2>
                            <NoteDocView doc={splitPage.content} />
                          </>
                        )
                      ) : (
                        <LoadingState label="Carregando nota…" />
                      )}
                    </div>
                  </aside>
                </>
              )}
              {current && showRight && !focused && (
                <NoteDetailsContent
                  open={mobileDetails}
                  current={current}
                  pages={pages}
                  docMetrics={docMetrics}
                  backlinks={backlinks}
                  onClose={() => {
                    setShowRight(false)
                    setMobileDetails(false)
                  }}
                  onCloseMobile={() => setMobileDetails(false)}
                  onScrollToHeading={scrollToHeading}
                  onOpenPage={(id) => void openPage(id)}
                  onOpenFolder={(id) => void goHome().then(() => setLibraryFolder(id))}
                  onOpenCurriculum={(id) => openCurriculumView(id)}
                  onUpdatePage={(patch) => updatePage(current.id, patch)}
                  onAddSubpage={(parentId) => void addPage(parentId)}
                  onOpenRevisions={() => setRevisionsOpen(true)}
                  onFlush={flush}
                  onRemovePage={() => void removePage()}
                  onMessage={message}
                />
              )}
            </div>
          )}
          <footer className="workspace-status" aria-label="Status dos dados e do documento">
            <DataStatusBar
              saveState={saveState}
              refreshTrigger={`${saveState}:${pages.length}:${dataStatusTick}`}
              onOpenSync={() => openSettings('sync', true)}
              onOpenBackup={() => openSettings('data', true)}
            />
            {selected && (
              <>
                <LearningIndicator />
                {current && saveState === 'error' && (
                  <button
                    type="button"
                    className="save-retry"
                    onClick={() =>
                      void (async () => {
                        if (activeId.current && (await flush(activeId.current))) setAlert('')
                      })()
                    }
                  >
                    Tentar salvar novamente
                  </button>
                )}
                <span className="status-document">
                  {current
                    ? `${docMetrics.words} palavras · ${docMetrics.chars} caracteres · ~${estimateReadingMinutes(docMetrics.words)} min`
                    : 'Carregando…'}
                </span>
                <span>{editorPreferences.fontSize} px</span>
                {focused && (
                  <button
                    type="button"
                    onClick={() =>
                      setEditorPreferences((previous) => ({ ...previous, mode: 'full' }))
                    }
                  >
                    Sair do foco
                  </button>
                )}
              </>
            )}
          </footer>
        </div>
        {treeMenu && (
          <ContextMenu x={treeMenu.x} y={treeMenu.y} onClose={() => setTreeMenu(null)} label={treeSelectedIds.length > 1 && treeSelected.has(treeMenu.page.id) ? `Ações para ${treeSelectedIds.length} itens selecionados` : `Ações na árvore para ${treeMenu.page.title}`}>
            {treeSelectedIds.length > 1 && treeSelected.has(treeMenu.page.id) ? (
              <>
                <div className="library-context-header">
                  {treeSelectedIds.length} itens selecionados
                </div>
                <button
                  role="menuitem"
                  onClick={() => {
                    setTreeMenu(null)
                    setTreeMoveDialog({ ids: treeSelectedIds, destination: '', busy: false })
                  }}
                >
                  Mover {treeSelectedIds.length} itens…
                </button>
                <button
                  role="menuitem"
                  onClick={() => {
                    setTreeMenu(null)
                    void organizePages({
                      action: allTreeSelectedPinned ? 'unpin' : 'pin',
                      ids: treeSelectedIds
                    })
                      .then(refreshList)
                      .catch((error) => message(error.message))
                  }}
                >
                  {allTreeSelectedPinned ? 'Desfavoritar selecionados' : 'Favoritar selecionados'}
                </button>
                <button
                  role="menuitem"
                  onClick={() => {
                    setTreeMenu(null)
                    void organizePages({
                      action: 'duplicate',
                      ids: treeSelectedIds,
                      recursive: true
                    })
                      .then(async () => {
                        clearTreeSelection()
                        await refreshList()
                        message('Itens duplicados.')
                      })
                      .catch((error) => message(error.message))
                  }}
                >
                  Duplicar {treeSelectedIds.length} itens
                </button>
                {treeSelectedNotes.length > 0 && (
                  <>
                    <button
                      role="menuitem"
                      onClick={() => {
                        setTreeMenu(null)
                        void (async () => {
                          for (const note of treeSelectedNotes.slice(0, 20)) {
                            await downloadLibraryItem(note.id, note.title)
                          }
                        })().catch((err) =>
                          message(err instanceof Error ? err.message : 'Falha ao baixar')
                        )
                      }}
                    >
                      Baixar selecionados (.md)
                    </button>
                    <button
                      role="menuitem"
                      onClick={() => {
                        const payload = treeSelectedNotes
                          .slice(0, 5)
                          .map((n) => ({ id: n.id, title: n.title }))
                        setTreeMenu(null)
                        window.dispatchEvent(
                          new CustomEvent('cathub:attach-chat-notes', { detail: payload })
                        )
                        clearTreeSelection()
                        openChatView()
                      }}
                    >
                      Usar no Chat de IA
                    </button>
                  </>
                )}
                <button
                  role="menuitem"
                  className="danger-text"
                  onClick={() =>
                    requestDeletePages(treeSelectedIds, `${treeSelectedIds.length} itens`)
                  }
                >
                  Excluir {treeSelectedIds.length} itens
                </button>
              </>
            ) : (
              <>
                <button
                  role="menuitem"
                  onClick={() => {
                    handleTreeSelect(treeMenu.page.id)
                    setTreeMenu(null)
                  }}
                >
                  Abrir
                </button>
                {libraryMetadata[treeMenu.page.id]?.kind !== 'folder' && (
                  <button
                    role="menuitem"
                    onClick={() => {
                      const id = treeMenu.page.id
                      setTreeMenu(null)
                      void openInSplit(id)
                    }}
                  >
                    <Columns2 size={14} aria-hidden="true" /> Abrir ao lado
                  </button>
                )}
                <button
                  role="menuitem"
                  onClick={() => {
                    const parentId = treeMenu.page.id
                    setTreeMenu(null)
                    void addPage(parentId)
                  }}
                >
                  Nova subpágina
                </button>
                {libraryMetadata[treeMenu.page.id]?.kind !== 'folder' && <DocumentViewSelect
                  value={treeMenu.page.documentView || 'note'} disabled={changingDocumentView}
                  onChange={view => {
                    void setDocumentView(treeMenu.page.id, view)
                    setTreeMenu(null)
                  }} />}
                <button
                  role="menuitem"
                  onClick={() => {
                    const parentId = treeMenu.page.id
                    setTreeMenu(null)
                    setTreeDialogName('')
                    setTreeDialog({ mode: 'folder', parentId })
                  }}
                >
                  Nova subpasta
                </button>
                {libraryMetadata[treeMenu.page.id]?.kind === 'folder' && (
                  <button
                    role="menuitem"
                    onClick={() => {
                      const folderId = treeMenu.page.id
                      setTreeMenu(null)
                      triggerSidebarMdImport(folderId)
                    }}
                  >
                    Importar .md aqui
                  </button>
                )}
                <button
                  role="menuitem"
                  onClick={() => {
                    const page = treeMenu.page
                    setTreeMenu(null)
                    void togglePageFolderKind(page)
                  }}
                >
                  {libraryMetadata[treeMenu.page.id]?.kind === 'folder'
                    ? 'Transformar em nota'
                    : 'Transformar em pasta'}
                </button>
                <button
                  role="menuitem"
                  onClick={() => {
                    const page = treeMenu.page
                    setTreeMenu(null)
                    setTreeDialogName(page.title)
                    setTreeDialog({ mode: 'rename', parentId: page.parentId, page })
                  }}
                >
                  Renomear
                </button>
                <button role="menuitem" onClick={() => {
                  setIconPage(treeMenu.page)
                  setTreeMenu(null)
                }}>Alterar ícone</button>
                <button
                  role="menuitem"
                  onClick={() => {
                    const id = treeMenu.page.id
                    setTreeMenu(null)
                    void organizePages({ action: 'duplicate', ids: [id], recursive: true })
                      .then(refreshList)
                      .then(() => message('Item duplicado.'))
                      .catch((error) => message(error.message))
                  }}
                >
                  Duplicar
                </button>
                <button
                  role="menuitem"
                  onClick={() => {
                    const page = treeMenu.page
                    setTreeMenu(null)
                    void organizePages({
                      action: page.pinned ? 'unpin' : 'pin',
                      ids: [page.id]
                    })
                      .then(refreshList)
                      .catch((error) => message(error.message))
                  }}
                >
                  {treeMenu.page.pinned ? 'Desfavoritar' : 'Favoritar'}
                </button>
                {treeMenu.page.locked ? (
                  <>
                    {treeMenu.page.unlocked && (
                      <button
                        role="menuitem"
                        onClick={() => {
                          const page = treeMenu.page
                          setTreeMenu(null)
                          handleManageFolderLock(page, 'relock')
                        }}
                      >
                        Trancar pasta agora
                      </button>
                    )}
                    <button
                      role="menuitem"
                      onClick={() => {
                        const page = treeMenu.page
                        setTreeMenu(null)
                        handleManageFolderLock(page, 'change')
                      }}
                    >
                      Alterar senha
                    </button>
                    <button
                      role="menuitem"
                      onClick={() => {
                        const page = treeMenu.page
                        setTreeMenu(null)
                        handleManageFolderLock(page, 'remove')
                      }}
                    >
                      Remover senha
                    </button>
                  </>
                ) : (
                  <button
                    role="menuitem"
                    onClick={() => {
                      const page = treeMenu.page
                      setTreeMenu(null)
                      handleManageFolderLock(page, 'set')
                    }}
                  >
                    Proteger com senha
                  </button>
                )}
                {libraryMetadata[treeMenu.page.id]?.kind !== 'folder' && (
                  <button
                    role="menuitem"
                    onClick={() => {
                      const page = treeMenu.page
                      setTreeMenu(null)
                      void downloadLibraryItem(page.id, page.title).catch((error) =>
                        message(error instanceof Error ? error.message : 'Falha ao baixar')
                      )
                    }}
                  >
                    Baixar Markdown
                  </button>
                )}
                {treeMenu.page.parentId && (
                  <button
                    role="menuitem"
                    onClick={() => {
                      const id = treeMenu.page.id
                      setTreeMenu(null)
                      handleTreeMove([id], null)
                    }}
                  >
                    Mover para a raiz
                  </button>
                )}
                <button
                  role="menuitem"
                  className="danger-text"
                  onClick={() => requestDeletePages([treeMenu.page.id], treeMenu.page.title)}
                >
                  Excluir
                </button>
              </>
            )}
          </ContextMenu>
        )}
        {tabMenu && (
          <ContextMenu
            x={tabMenu.x}
            y={tabMenu.y}
            label="Ações da aba"
            onClose={() => setTabMenu(null)}
          >
            {tabMenu.id !== selected && (
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  const id = tabMenu.id
                  setTabMenu(null)
                  void openInSplit(id)
                }}
              >
                <Columns2 size={14} aria-hidden="true" /> Abrir ao lado
              </button>
            )}
            {splitId === tabMenu.id && (
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setTabMenu(null)
                  void closeSplit()
                }}
              >
                <X size={14} aria-hidden="true" /> Fechar divisão
              </button>
            )}
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                const id = tabMenu.id
                setTabMenu(null)
                void closeTab(id)
              }}
            >
              Fechar aba
            </button>
          </ContextMenu>
        )}
        {treeMoveDialog && (
          <Dialog
            labelledBy="tree-move-title"
            className="settings-modal library-batch-dialog"
            busy={treeMoveDialog.busy}
            onClose={() => setTreeMoveDialog(null)}
          >
            <div className="modal-heading">
              <h2 id="tree-move-title">
                Mover {treeMoveDialog.ids.length}{' '}
                {treeMoveDialog.ids.length === 1 ? 'item' : 'itens'}
              </h2>
              <button
                className="icon-btn"
                aria-label="Fechar"
                disabled={treeMoveDialog.busy}
                onClick={() => setTreeMoveDialog(null)}
              >
                <X size={18} />
              </button>
            </div>
            <form
              className="library-edit-form"
              onSubmit={(event) => {
                event.preventDefault()
                const { ids, destination } = treeMoveDialog
                const parentId = destination || null
                if (!canMoveTo(ids, parentId, pageById)) {
                  message('Destino inválido para uma das pastas selecionadas.')
                  return
                }
                setTreeMoveDialog((prev) => (prev ? { ...prev, busy: true } : null))
                void organizePages({ action: 'move', ids, parentId })
                  .then(async () => {
                    clearTreeSelection()
                    setTreeMoveDialog(null)
                    await refreshList()
                    message(
                      `${ids.length} ${ids.length === 1 ? 'item movido' : 'itens movidos'}.`
                    )
                  })
                  .catch((err) => {
                    setTreeMoveDialog((prev) => (prev ? { ...prev, busy: false } : null))
                    message(err instanceof Error ? err.message : 'Falha ao mover')
                  })
              }}
            >
              <label>
                Pasta de destino
                <select
                  value={treeMoveDialog.destination}
                  disabled={treeMoveDialog.busy}
                  onChange={(event) =>
                    setTreeMoveDialog((prev) =>
                      prev ? { ...prev, destination: event.target.value } : null
                    )
                  }
                >
                  <option value="">Biblioteca (raiz)</option>
                  {pages
                    .filter(
                      (page) =>
                        canMoveTo(treeMoveDialog.ids, page.id, pageById)
                    )
                    .sort((a, b) =>
                      folderPath(a.id, pageById).localeCompare(folderPath(b.id, pageById), 'pt-BR')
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
                  disabled={treeMoveDialog.busy}
                  onClick={() => setTreeMoveDialog(null)}
                >
                  Cancelar
                </button>
                <button className="btn primary" disabled={treeMoveDialog.busy}>
                  <FolderInput size={16} /> Mover
                </button>
              </div>
            </form>
          </Dialog>
        )}
        {treeDialog && (
          <Dialog
            labelledBy="tree-dialog-title"
            className="settings-modal"
            busy={treeDialogBusy}
            onClose={() => setTreeDialog(null)}
          >
            <div className="modal-heading">
              <h2 id="tree-dialog-title">
                {treeDialog.mode === 'folder' ? 'Criar nova pasta' : 'Renomear item'}
              </h2>
              <button
                className="icon-btn"
                aria-label="Fechar janela"
                disabled={treeDialogBusy}
                onClick={() => setTreeDialog(null)}
              >
                <X size={18} />
              </button>
            </div>
            <form
              className="library-edit-form"
              onSubmit={(event) => {
                event.preventDefault()
                void submitTreeDialog()
              }}
            >
              <label>
                Nome
                <input
                  autoFocus
                  value={treeDialogName}
                  required
                  maxLength={160}
                  onChange={(event) => setTreeDialogName(event.target.value)}
                />
              </label>
              <div className="library-dialog-actions">
                <button
                  type="button"
                  className="btn secondary"
                  disabled={treeDialogBusy}
                  onClick={() => setTreeDialog(null)}
                >
                  Cancelar
                </button>
                <button className="btn primary" disabled={treeDialogBusy}>
                  Salvar
                </button>
              </div>
            </form>
          </Dialog>
        )}
        {deleteDialog && (
          <Dialog
            labelledBy="confirm-delete-title"
            className="settings-modal library-batch-dialog"
            busy={deleteDialog.busy}
            onClose={() => setDeleteDialog(null)}
          >
            <div className="modal-heading">
              <h2 id="confirm-delete-title">Excluir “{deleteDialog.title}”</h2>
              <button
                className="icon-btn"
                aria-label="Fechar confirmação"
                disabled={deleteDialog.busy}
                onClick={() => setDeleteDialog(null)}
              >
                <X size={18} />
              </button>
            </div>
            {(() => {
              const nestedCount = countDescendants(deleteDialog.ids, pages)
              return (
                <>
                  <p>
                    {nestedCount > 0 && deleteDialog.recursive
                      ? `Excluir "${deleteDialog.title}" e ${nestedCount} subitem(ns)?`
                      : `Excluir "${deleteDialog.title}"? Subpáginas serão mantidas na raiz.`}
                  </p>
                  {nestedCount > 0 && (
                    <label className="library-recursive-option">
                      <input
                        type="checkbox"
                        checked={deleteDialog.recursive}
                        disabled={deleteDialog.busy}
                        onChange={(event) =>
                          setDeleteDialog((prev) =>
                            prev ? { ...prev, recursive: event.target.checked } : null
                          )
                        }
                      />
                      <span>
                        Excluir também os <strong>{nestedCount}</strong>{' '}
                        {nestedCount === 1 ? 'subitem interno' : 'subitens internos'}
                      </span>
                    </label>
                  )}
                </>
              )
            })()}
            <div className="library-dialog-actions">
              <button
                type="button"
                className="btn secondary"
                disabled={deleteDialog.busy}
                onClick={() => setDeleteDialog(null)}
              >
                Cancelar
              </button>
              <button
                type="button"
                className="btn danger"
                disabled={deleteDialog.busy}
                onClick={() => void confirmDeleteDialog()}
              >
                <Trash2 size={16} /> Excluir permanentemente
              </button>
            </div>
          </Dialog>
        )}
      </div>
    )
  }
  return (
    <LearningProvider
      key={user.id}
      userId={user.id}
      documentId={selected}
      documentTitle={current?.title || ''}
    >
      <PluginsProvider
        enabled={Boolean(user)}
        activePluginId={activePluginRoute?.id ?? null}
        onOpenSection={openHubSection}
        onOpenPlugin={openEcosystemPlugin}
        onOpenPluginsSettings={() => openSettings('plugins')}
      >
        <GitHubSyncProvider
          userId={user.id}
          saveState={saveState}
          flushAll={flushAllForSync}
          hasUnsaved={hasUnsavedForSync}
          clearCache={clearCacheForSync}
          refreshList={refreshList}
          activeIdRef={activeId}
          onRefreshedActivePage={handleRefreshedActivePage}
          message={message}
          onSyncedTick={handleSyncedTick}
        >
        <AIProvider
          key={user.id}
          hidePanel={focused}
          workspaceActive={showChat || !!aiAdminTab}
          activePage={current ? { id: current.id, title: current.title } : null}
          onOpenFullChat={openChatView}
          onOpenAIAdmin={openAIAdminView}
          onOpenPage={(id) => {
            setShowChat(false)
            setShowCurriculum(false)
            setShowFullDashboard(false)
            setHubSection(null)
            void openPage(id)
          }}
        onCreateNote={async (title, markdown) => {
          const content = textToNoteDoc(markdown, true)
          const res = await api<{ page: Page }>('/pages', {
            method: 'POST',
            body: JSON.stringify({
              title: title.trim() || 'Nota da CatHub AI',
              parentId: libraryFolder,
              content
            })
          })
          pageCache.current.set(res.page.id, res.page)
          await refreshList()
          setShowChat(false)
          setShowCurriculum(false)
          setShowFullDashboard(false)
          await openPage(res.page.id)
          message(`Nota "${res.page.title}" criada a partir da IA`)
        }}
        onInsertIntoNote={(markdown) => {
          if (!current) return false
          const doc = textToNoteDoc(markdown, true)
          const nodes = Array.isArray(doc.content) ? doc.content : []
          if (!nodes.length) return false
          window.dispatchEvent(new CustomEvent('cathub:editor-insert', { detail: { nodes, documentId: current.id } }))
          message('Resposta inserida na nota atual')
          return true
        }}
      >
        {workspace()}
        {offline && (
          <div role="status" className="offline-pill-banner">
            <WifiOff size={15} aria-hidden="true" />
            <span>Sem conexão com a rede.</span>
          </div>
        )}
        {alert && !settings && (
          <div role="status" className="toast">
            <AlertCircle size={19} />
            <span>{alert}</span>
            {toastAction && (
              <button
                type="button"
                className="toast-action-btn"
                onClick={() => {
                  const fn = toastAction.run
                  setToastAction(null)
                  setAlert('')
                  fn()
                }}
              >
                {toastAction.label}
              </button>
            )}
            <button
              type="button"
              aria-label="Fechar aviso"
              onClick={() => {
                setAlert('')
                setToastAction(null)
              }}
            >
              <X size={15} />
            </button>
          </div>
        )}
        <PaletteHost
          open={paletteOpen}
          onClose={() => setPaletteOpen(false)}
          pages={pages}
          theme={theme}
          onOpenPage={(id) => {
            setShowCurriculum(false)
            setShowFullDashboard(false)
            setShowChat(false)
            setShowFlashcards(false)
            setShowGraph(false)
            handleTreeSelect(id)
          }}
          onOpenSplit={(id) => {
            showLibrary()
            setShowCurriculum(false)
            setShowFullDashboard(false)
            setShowChat(false)
            setShowFlashcards(false)
            setShowGraph(false)
            void openInSplit(id)
          }}
          onNewPage={() => {
            setShowCurriculum(false)
            setShowFullDashboard(false)
            setShowChat(false)
            setShowFlashcards(false)
            setShowGraph(false)
            void addPage(libraryFolder)
          }}
          onNewFolder={() => {
            setTreeDialogName('')
            setTreeDialog({ mode: 'folder', parentId: libraryFolder })
          }}
          onDailyNote={() => void openDailyNote()}
          onLibrary={() => void goHome()}
          onCurriculum={(id) => openCurriculumView(id)}
          onDashboard={openDashboardView}
          onChat={openChatView}
          onFlashcards={openFlashcardsView}
          onGraph={openGraphView}
          onOcr={() => setOcrStudio({ open: true, asset: null })}
          onTrash={() => setTrashOpen(true)}
          onPrint={selected ? () => window.print() : undefined}
          onToggleTheme={toggleLightDark}
          onSettings={() => openSettings('general')}
          onOpenAppearance={() => openSettings('appearance')}
          onOpenSync={() => openSettings('sync')}
          onToggleScratchpad={() => setScratchpadOpen((v) => !v)}
          onToggleFocus={
            selected
              ? () =>
                  setEditorPreferences((prev) => ({
                    ...prev,
                    mode: prev.mode === 'focus' ? 'full' : 'focus'
                  }))
              : undefined
          }
        />
        {templateOpen && (
          <Suspense fallback={null}>
            <TemplatePickerDialog
              open={templateOpen}
              onClose={() => setTemplateOpen(false)}
              onPick={(tpl) => void addPageFromTemplate(tpl)}
            />
          </Suspense>
        )}
        {trashOpen && (
          <Suspense fallback={null}>
            <TrashDialog
              open={trashOpen}
              onClose={() => setTrashOpen(false)}
              onRestored={refreshList}
              onMessage={message}
            />
          </Suspense>
        )}
        {revisionsOpen && (
          <Suspense fallback={null}>
            <RevisionHistoryDialog
              open={revisionsOpen}
              pageId={current?.id || null}
              pageTitle={current?.title || ''}
              currentPlainText={current?.plainText || ''}
              onClose={() => setRevisionsOpen(false)}
              onRestored={(restoredPage) => {
                applyExternal(restoredPage)
                void refreshList()
              }}
              onMessage={message}
            />
          </Suspense>
        )}
        {quickFlashcardText !== null && (
          <Suspense fallback={null}>
            <QuickFlashcardDialog
              open={quickFlashcardText !== null}
              initialText={quickFlashcardText || ''}
              pageId={current?.id || null}
              pageTitle={current?.title || ''}
              onClose={() => setQuickFlashcardText(null)}
              onCreated={message}
            />
          </Suspense>
        )}
        {ocrStudio.open && (
          <Suspense fallback={null}>
            <OcrStudioDialog
              open={ocrStudio.open}
              initialAsset={ocrStudio.asset}
              activePageId={current?.id || null}
              onClose={() => setOcrStudio({ open: false, asset: null })}
              onInsertIntoNote={
                current
                  ? (rawText) => {
                      const doc = textToNoteDoc(rawText, true)
                      const nodes = Array.isArray(doc.content) ? doc.content : []
                      if (nodes.length) {
                        window.dispatchEvent(
                          new CustomEvent('cathub:editor-insert', { detail: { nodes, documentId: current.id } })
                        )
                      }
                    }
                  : undefined
              }
              onCreateNote={async (title, rawText) => {
                const content = textToNoteDoc(rawText, true)
                const res = await api<{ page: Page }>('/pages', {
                  method: 'POST',
                  body: JSON.stringify({
                    title: title.trim() || 'Texto OCR',
                    parentId: libraryFolder,
                    content
                  })
                })
                pageCache.current.set(res.page.id, res.page)
                await refreshList()
                setShowChat(false)
                setShowCurriculum(false)
                setShowFullDashboard(false)
                setShowFlashcards(false)
                setShowGraph(false)
                await openPage(res.page.id)
                message(`Página "${res.page.title}" criada a partir do texto extraído.`)
              }}
              onCreateFlashcard={(text) => setQuickFlashcardText(text)}
              onMessage={message}
            />
          </Suspense>
        )}
        {scratchpadOpen && (
          <Suspense fallback={null}>
            <ScratchpadDrawer
              open={scratchpadOpen}
              onClose={() => setScratchpadOpen(false)}
              onCreateNote={async (title, rawText) => {
                const content = textToNoteDoc(rawText, true)
                const res = await api<{ page: Page }>('/pages', {
                  method: 'POST',
                  body: JSON.stringify({
                    title: title.trim() || 'Rascunho rápido',
                    parentId: libraryFolder,
                    content
                  })
                })
                pageCache.current.set(res.page.id, res.page)
                await refreshList()
                setShowChat(false)
                setShowCurriculum(false)
                setShowFullDashboard(false)
                setShowFlashcards(false)
                setShowGraph(false)
                await openPage(res.page.id)
                message(`Rascunho salvo como nota "${res.page.title}".`)
              }}
            />
          </Suspense>
        )}
        {quickCapture.open && (
          <Suspense fallback={null}>
            <QuickCaptureModal
              initial={quickCapture.initial}
              onSaved={(pageId, label) => {
                void refreshList()
                void openPage(pageId)
                message(label)
              }}
              onClose={() => setQuickCapture({ open: false })}
            />
          </Suspense>
        )}
        {pdfExcerptOpen && splitAsset && (
          <Suspense fallback={null}>
            <PdfExcerptDialog
              fileName={splitAsset.name}
              href={splitAsset.href}
              currentPageId={selected}
              onCreatedNote={(pageId) => {
                void refreshList()
                void openPage(pageId)
              }}
              onFeedback={(msg) => message(msg)}
              onClose={() => setPdfExcerptOpen(false)}
            />
          </Suspense>
        )}
        {presentationOpen && current && (
          <Suspense fallback={null}>
            <PresentationModal
              rootNote={{
                id: current.id,
                title: current.title,
                tags: current.tags,
                content: current.content
              }}
              childIds={pages
                .filter((p) => p.parentId === current.id && libraryMetadata[p.id]?.kind !== 'folder')
                .map((p) => p.id)}
              onClose={() => setPresentationOpen(false)}
            />
          </Suspense>
        )}
        {pageConflict && (
          <PageConflictDialog
            conflict={pageConflict}
            busy={conflictBusy}
            onClose={() => {
              if (!conflictBusy) setPageConflict(null)
            }}
            onKeepServer={() => {
              const { pageId, serverPage } = pageConflict
              if (pageConflict.recovery) discardRecovery(pageId, pageConflict.recovery)
              else saves.current?.forget(pageId)
              pageCache.current.set(pageId, serverPage)
              if (typeof serverPage.version === 'number') {
                pageVersionsRef.current.set(pageId, serverPage.version)
              }
              setPages((prev) =>
                prev.map((p) =>
                  p.id === pageId
                    ? {
                        ...p,
                        title: serverPage.title,
                        parentId: serverPage.parentId,
                        pinned: serverPage.pinned,
                        tags: serverPage.tags,
                        updatedAt: serverPage.updatedAt,
                        version: serverPage.version,
                        preview: serverPage.plainText.slice(0, 180)
                      }
                    : p
                )
              )
              if (activeId.current === pageId || splitIdRef.current === pageId) {
                showRestoredPage(serverPage)
                if (activeId.current === pageId) setSaveState('saved')
                if (splitIdRef.current === pageId) setSplitSaveState('saved')
              }
              setPageConflict(null)
              message('Versão do servidor carregada.')
            }}
            onOverwriteServer={async () => {
              const { pageId, serverPage } = pageConflict
              setConflictBusy(true)
              try {
                if (typeof serverPage.version === 'number') {
                  pageVersionsRef.current.set(pageId, serverPage.version)
                }
                if (pageConflict.recovery) {
                  const merged = { ...serverPage, ...pageConflict.localPatch }
                  showRestoredPage(merged)
                  saves.current?.enqueue(pageId, pageConflict.localPatch, pageConflict.recovery)
                }
                const ok = await saves.current?.flush(pageId)
                if (ok) {
                  setPageConflict(null)
                  message('Sua versão foi salva (a versão anterior foi preservada no histórico).')
                }
              } finally {
                setConflictBusy(false)
              }
            }}
            onSaveAsCopy={async () => {
              const { pageId, localTitle, localPatch, serverPage } = pageConflict
              setConflictBusy(true)
              try {
                const copyTitle = `${(localTitle || serverPage.title).trim()} (conflito)`
                const copyContent =
                  localPatch.content ?? pageCache.current.get(pageId)?.content ?? serverPage.content
                const created = await api<{ page: Page }>('/pages', {
                  method: 'POST',
                  body: JSON.stringify({
                    title: copyTitle,
                    parentId: serverPage.parentId,
                    content: copyContent
                  })
                })
                pageCache.current.set(created.page.id, created.page)
                if (typeof created.page.version === 'number') {
                  pageVersionsRef.current.set(created.page.id, created.page.version)
                }
                if (pageConflict.recovery) discardRecovery(pageId, pageConflict.recovery)
                else saves.current?.forget(pageId)
                pageCache.current.set(pageId, serverPage)
                if (typeof serverPage.version === 'number') {
                  pageVersionsRef.current.set(pageId, serverPage.version)
                }
                if (activeId.current === pageId || splitIdRef.current === pageId) {
                  showRestoredPage(serverPage)
                  if (activeId.current === pageId) setSaveState('saved')
                  if (splitIdRef.current === pageId) setSplitSaveState('saved')
                }
                await refreshList()
                setPageConflict(null)
                message(`Cópia salva como "${created.page.title}" e página original atualizada.`)
              } catch (err) {
                message(err instanceof Error ? err.message : 'Falha ao salvar cópia.')
              } finally {
                setConflictBusy(false)
              }
            }}
          />
        )}
        {iconPage && <NoteIconDialog page={iconPage} metadata={libraryMetadata}
          onClose={() => setIconPage(null)} onSaved={refreshList} />}
        {folderPwdDialog && (
          <Suspense fallback={null}>
            <FolderPasswordDialog
              folder={folderPwdDialog.folder}
              mode={folderPwdDialog.mode}
              onClose={() => setFolderPwdDialog(null)}
              onSuccess={async () => {
                const { mode, folder, afterUnlock } = folderPwdDialog
                setFolderPwdDialog(null)
                invalidateCache()
                await refreshList()
                if (mode === 'unlock') {
                  message(`Pasta "${folder.title}" desbloqueada.`)
                  afterUnlock?.()
                } else if (mode === 'set') {
                  message(`Senha definida em "${folder.title}". A proteção será sincronizada com outros dispositivos.`)
                } else if (mode === 'change') {
                  message(`Senha de "${folder.title}" atualizada.`)
                } else {
                  message(`Senha removida de "${folder.title}".`)
                }
              }}
            />
          </Suspense>
        )}
        {settings && (
          <Suspense fallback={null}>
            <UnifiedSettingsModal
              initialSection={settingsSection}
              autoCheckUpdates={autoCheckUpdates}
              username={user.username}
              authMode={auth.mode}
              alert={alert}
              backupBusy={backupBusy}
              restoreBusy={restoreBusy}
              orphanBusy={orphanBusy}
              orphanReport={orphanReport}
              autoPreviewBlocks={autoPreviewBlocks}
              onToggleAutoPreview={(next) => {
                setAutoPreviewBlocks(next)
                try {
                  localStorage.setItem('cathub.editor.autopreview.v1', String(next))
                } catch {
                  /* ignore */
                }
              }}
              onPrepareVault={() => saves.current!.flushAll()}
              onBackup={() => void backup()}
              onImportBackup={(file) => void importBackup(file)}
              onCheckOrphans={() => void checkOrphans()}
              onCleanOrphans={() => void cleanOrphans()}
              onOpenTrash={() => setTrashOpen(true)}
              onOpenTemplates={() => setTemplateOpen(true)}
              onOpenAIAdmin={() => openAIAdminView()}
              syncFolders={syncFolders}
              onSynced={(summary) => {
                invalidateCache()
                void refreshList()
                handleSyncedTick()
                message(`Sincronizado: ${summary}`)
              }}
              onLogout={() => void logout()}
              onClose={() => setSettings(false)}
            />
          </Suspense>
        )}
        <GitHubConflictsHost />
        <GuidedBackupRestoreDialog
          file={pendingRestoreFile}
          busy={restoreBusy}
          onCancel={() => setPendingRestoreFile(null)}
          onConfirm={confirmImportBackup}
        />
        <UpdateNotificationBanner
          userId={auth?.user?.id}
          onOpenDetails={() => openSettings('updates', true)}
        />
        <BackgroundChessHost />
        <BackgroundAudioHost />
        </AIProvider>
        </GitHubSyncProvider>
      </PluginsProvider>
    </LearningProvider>
  )
}
