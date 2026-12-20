import { fetchWithProfile } from '../../api'
import {
  createContext,
  startTransition,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState
} from 'react'
import type { ReactNode } from 'react'
import { api, download } from '../../api'
import { reportClientError } from '../../diagnostics/clientLogger'
import { AsyncFeature } from '../../components/AsyncFeature'
import { fileToCompressedJpegBase64, loadImageToCanvas, runLocalOcr } from '../ocr/ocrEngine'
import { planContext } from './contextBudget'
import { MAX_GENERATION_MS, MAX_STREAM_FRAME, responseLimit } from '../../../../server/src/modules/ai/response-limits'
import type { ChatMessage as Message } from './contextBudget'

export type Mode = 'OFF' | 'GEMINI' | 'CLOUD' | 'LOCAL_SERVER' | 'BROWSER' | 'EXTERNAL'
export type CloudProviderId = 'gemini' | 'openai' | 'groq' | 'openrouter' | 'deepseek'
export type CloudProviderStatus = {
  id: CloudProviderId
  mode: 'GEMINI' | 'CLOUD'
  name: string
  shortName: string
  description: string
  endpoint: string
  docsUrl: string
  keyPlaceholder: string
  defaultModel: string
  suggestedModels: string[]
  configured: boolean
  localConfigured: boolean
  envConfigured: boolean
  active: boolean
}
export type Settings = {
  mode: Mode
  endpoint: string
  model: string
  consent: boolean
  historyEnabled: boolean
}
export type Info = {
  settings: Settings
  endpoints: string[]
  supportedModes: Mode[]
  provider: string
  geminiConfigured: boolean
  cloudProviders?: CloudProviderStatus[]
}

export function isActiveAIMode(mode?: Mode | string): boolean {
  return mode === 'LOCAL_SERVER' || mode === 'GEMINI' || mode === 'CLOUD'
}

export function describeActiveProvider(info: Info | null): {
  active: boolean
  isCloud: boolean
  label: string
  model: string
} {
  if (!info || !info.settings.consent || !isActiveAIMode(info.settings.mode)) {
    return { active: false, isCloud: false, label: 'Desligada', model: '' }
  }
  if (info.settings.mode === 'GEMINI') {
    return { active: true, isCloud: true, label: 'Google Gemini', model: info.settings.model }
  }
  if (info.settings.mode === 'CLOUD') {
    const match = info.cloudProviders?.find((p) => p.endpoint === info.settings.endpoint)
    return {
      active: true,
      isCloud: true,
      label: match?.name || 'IA em Nuvem',
      model: info.settings.model
    }
  }
  return { active: true, isCloud: false, label: 'Servidor local', model: info.settings.model }
}
export type ChatSource = {
  web?: { readStatus: 'page' | 'snippet'; retrievedAt: string }
  citations?: Array<{ id: string; sourceId: string; url: string; page: number | null; line: number; quote?: string }>
  id: string
  title: string
  snippet?: string
  excerpt?: string
  origin?: 'attached' | 'rag' | 'web'
  url?: string
  pageId?: string
  retrieval?: {
    query: string; searchedCharacters: number; occurrences: number; totalPassages: number
    includedPassages: number; matchedPages: number[]; pageNumbersAvailable: boolean; incomplete: boolean
  }
}
export type DisplayMessage = Message & {
  id?: string
  model?: string
  sources?: ChatSource[]
  attachments?: string[]
  createdAt?: string
}
export type AttachedFile = {
  id: string
  name: string
  content: string
  truncated?: boolean
}
export type AttachedImage = {
  id: string
  name: string
  base64: string
  dataUrl: string
  ocrBusy?: boolean
}
export type ConversationSummary = {
  notebookId?: string | null
  id: string
  title: string
  model: string
  archived?: boolean
  createdAt: string
  updatedAt: string
  messageCount: number
}
export type ArchiveFilter = 'false' | 'true' | 'all'
export type ConnectionState = 'idle' | 'checking' | 'connected' | 'error'
export type PromptMode = 'standard' | 'coding' | 'unrestricted' | 'tutor'
export type KeepAliveOption = '0' | '5m' | '15m' | '30m'
export type AIAdminTab = 'models' | 'behavior' | 'runtime' | 'data'
export type ModelProfile = {
  model: string
  promptMode: PromptMode
  keepAlive: KeepAliveOption
  systemPrompt: string
  temperature: number
  topP: number
  repeatPenalty: number
  numCtx: number
  numPredict: number
  think: boolean
}
export type ActiveNoteRef = {
  id: string
  title: string
} | null
export type AttachedNote = {
  id: string
  title: string
}
export type Action = 'correct' | 'summarize' | 'explain' | 'translate'
export type Selection = { text: string; action: Action; apply: (text: string) => boolean }

type AIActions = {
  open: boolean
  setOpen: (open: boolean) => void
  select: (selection: Selection | null) => void
}
type Context = AIActions & {
  notebookAnalysis: 'question' | 'summary' | 'compare'
  setNotebookAnalysis: (mode: 'question' | 'summary' | 'compare') => void
  notebookMaterial: 'answer' | 'note' | 'table' | 'questions' | 'flashcards'
  setNotebookMaterial: (kind: 'answer' | 'note' | 'table' | 'questions' | 'flashcards') => void
  notebookId: string | null
  setNotebookId: (id: string | null) => void
  info: Info | null
  error: string
  setError: (value: string) => void
  busy: boolean
  complete: boolean
  answer: string
  messages: DisplayMessage[]
  lastSources: ChatSource[]
  conversations: ConversationSummary[]
  activeConversationId: string | null
  activeConversation: ConversationSummary | null
  archiveFilter: ArchiveFilter
  setArchiveFilter: (value: ArchiveFilter) => void
  searchQuery: string
  setSearchQuery: (value: string) => void
  installedModels: string[]
  setInstalledModels: (models: string[]) => void
  connectionState: ConnectionState
  probeModels: () => Promise<string[]>
  profile: ModelProfile | null
  useActiveNote: boolean
  setUseActiveNote: (value: boolean) => void
  useLibraryRag: boolean
  setUseLibraryRag: (value: boolean) => void
  useWebSearch: boolean
  setUseWebSearch: (value: boolean) => void
  useDeepResearch: boolean
  setUseDeepResearch: (value: boolean) => void
  researchDetail: string
  researchQueries: string[]
  attachedPages: AttachedNote[]
  toggleAttachedPage: (note: AttachedNote) => void
  removeAttachedPage: (id: string) => void
  clearAttachedPages: () => void
  attachedFiles: AttachedFile[]
  addAttachedFiles: (files: FileList | File[]) => Promise<void>
  removeAttachedFile: (id: string) => void
  clearAttachedFiles: () => void
  attachedImages: AttachedImage[]
  addAttachedImages: (files: FileList | File[]) => Promise<void>
  removeAttachedImage: (id: string) => void
  clearAttachedImages: () => void
  convertImageToOcrAttachment: (id: string) => Promise<void>
  chatMode: PromptMode
  setChatMode: (mode: PromptMode) => void
  activePage: ActiveNoteRef
  onOpenPage?: (id: string) => void
  onCreateNote?: (title: string, markdown: string) => Promise<void>
  onInsertIntoNote?: (markdown: string) => boolean
  onOpenFullChat?: () => void
  onOpenAIAdmin?: (tab?: AIAdminTab) => void
  selection: Selection | null
  status: string
  save: (settings: Settings) => Promise<void>
  saveCloudKey: (provider: CloudProviderId, apiKey: string) => Promise<Info>
  testCloudProvider: (provider: CloudProviderId) => Promise<{ ok: boolean; provider: string; models: Array<{ name: string; size: number }> }>
  quickConnectLocal: () => Promise<void>
  switchModel: (model: string) => Promise<void>
  saveProfile: (profile: ModelProfile) => Promise<void>
  loadConversations: () => Promise<void>
  newConversation: () => void
  selectConversation: (id: string) => Promise<void>
  renameConversation: (id: string, title: string) => Promise<void>
  archiveConversation: (id: string, archived: boolean) => Promise<void>
  deleteConversation: (id: string) => Promise<void>
  exportConversation: (id: string, format: 'markdown' | 'json') => Promise<void>
  generate: (prompt: string, language: string, basedOn?: number) => Promise<boolean>
  regenerateLast: () => Promise<boolean>
  prompt: string
  setPrompt: (value: string) => void
  contextNotice: string
  cancel: () => void
  erase: () => Promise<void>
  clear: () => void
  applied: () => void
  refresh: (signal?: AbortSignal) => Promise<Info>
}

const AI = createContext<Context | null>(null)
const AIActionsCtx = createContext<AIActions | null>(null)
const loadPanel = () => import('./AIPanel').then((m) => ({ default: m.AIPanel }))

export function useAI() {
  const value = useContext(AI)
  if (!value) throw new Error('AIProvider ausente')
  return value
}
export function useAIActions() {
  const value = useContext(AIActionsCtx)
  if (!value) throw new Error('AIProvider ausente')
  return value
}
export function useOptionalAIActions() {
  return useContext(AIActionsCtx)
}

export function AIProvider({
  children,
  hidePanel = false,
  workspaceActive = false,
  activePage = null,
  onOpenPage,
  onCreateNote,
  onInsertIntoNote,
  onOpenFullChat,
  onOpenAIAdmin
}: {
  children: ReactNode
  hidePanel?: boolean
  workspaceActive?: boolean
  activePage?: ActiveNoteRef
  onOpenPage?: (id: string) => void
  onCreateNote?: (title: string, markdown: string) => Promise<void>
  onInsertIntoNote?: (markdown: string) => boolean
  onOpenFullChat?: () => void
  onOpenAIAdmin?: (tab?: AIAdminTab) => void
}) {
  const [open, setOpenState] = useState(false)
  const [info, setInfo] = useState<Info | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [complete, setComplete] = useState(false)
  const [answer, setAnswer] = useState('')
  const [messages, setMessages] = useState<DisplayMessage[]>([])
  const [lastSources, setLastSources] = useState<ChatSource[]>([])
  const [conversations, setConversations] = useState<ConversationSummary[]>([])
  const [activeConversationId, setActiveConversationId] = useState<string | null>(null)
  const [notebookId, setNotebookIdState] = useState<string | null>(null)
  const [notebookAnalysis, setNotebookAnalysisState] = useState<Context['notebookAnalysis']>('question')
  const [notebookMaterial, setNotebookMaterialState] = useState<Context['notebookMaterial']>('answer')
  const analysisModeRef = useRef(notebookAnalysis)
  const materialRef = useRef(notebookMaterial)
  const setNotebookAnalysis = useCallback((mode: Context['notebookAnalysis']) => { analysisModeRef.current = mode; setNotebookAnalysisState(mode) }, [])
  const setNotebookMaterial = useCallback((kind: Context['notebookMaterial']) => { materialRef.current = kind; setNotebookMaterialState(kind) }, [])
  const notebookRef = useRef<string | null>(null)
  const setNotebookId = useCallback((id: string | null) => {
    notebookRef.current = id
    setNotebookIdState(id)
  }, [])
  const [archiveFilter, setArchiveFilter] = useState<ArchiveFilter>('false')
  const [searchQuery, setSearchQuery] = useState('')
  const [installedModels, setInstalledModels] = useState<string[]>([])
  const [connectionState, setConnectionState] = useState<ConnectionState>('idle')
  const [profile, setProfile] = useState<ModelProfile | null>(null)
  const [useActiveNote, setUseActiveNote] = useState(false)
  const [useLibraryRag, setUseLibraryRag] = useState(false)
  const [useWebSearch, setUseWebSearchState] = useState(false)
  const [useDeepResearch, setUseDeepResearchState] = useState(false)
  const setUseWebSearch = useCallback((value: boolean) => {
    setUseWebSearchState(value)
    if (value) setUseDeepResearchState(false)
  }, [])
  const setUseDeepResearch = useCallback((value: boolean) => {
    setUseDeepResearchState(value)
    if (value) setUseWebSearchState(false)
  }, [])
  const [researchDetail, setResearchDetail] = useState('')
  const [researchQueries, setResearchQueries] = useState<string[]>([])
  const [attachedPages, setAttachedPages] = useState<AttachedNote[]>([])
  const [attachedFiles, setAttachedFiles] = useState<AttachedFile[]>([])
  const [attachedImages, setAttachedImages] = useState<AttachedImage[]>([])
  const [chatMode, setChatModeState] = useState<PromptMode>(() => {
    try {
      const saved = localStorage.getItem('cathub.chat.mode.v1')
      if (saved && ['standard', 'coding', 'unrestricted', 'tutor'].includes(saved)) {
        return saved as PromptMode
      }
    } catch {}
    return 'unrestricted'
  })
  const setChatMode = useCallback((mode: PromptMode) => {
    setChatModeState(mode)
    try {
      localStorage.setItem('cathub.chat.mode.v1', mode)
    } catch {}
  }, [])
  const [selection, setSelection] = useState<Selection | null>(null)
  const [status, setStatus] = useState('')
  const [prompt, setPrompt] = useState('')

  useEffect(() => {
    const onShortcut = (event: KeyboardEvent) => {
      if (
        event.altKey &&
        event.shiftKey &&
        !event.ctrlKey &&
        !event.metaKey &&
        event.code === 'KeyA'
      ) {
        event.preventDefault()
        setOpenState((prev) => !prev)
      }
    }
    window.addEventListener('keydown', onShortcut)
    return () => window.removeEventListener('keydown', onShortcut)
  }, [])

  const aiSurfaceActive = open || workspaceActive
  const settingsRevision = useRef(0)
  const operation = useRef<{ id: string; controller: AbortController } | null>(null)
  const infoRef = useRef(info)
  infoRef.current = info
  const messagesRef = useRef(messages)
  messagesRef.current = messages
  const selectionRef = useRef(selection)
  selectionRef.current = selection
  const activeConversationRef = useRef(activeConversationId)
  activeConversationRef.current = activeConversationId
  const activePageRef = useRef(activePage)
  activePageRef.current = activePage
  const useActiveNoteRef = useRef(useActiveNote)
  useActiveNoteRef.current = useActiveNote
  const useLibraryRagRef = useRef(useLibraryRag)
  useLibraryRagRef.current = useLibraryRag
  const useWebSearchRef = useRef(useWebSearch)
  useWebSearchRef.current = useWebSearch
  const useDeepResearchRef = useRef(useDeepResearch)
  useDeepResearchRef.current = useDeepResearch
  const attachedPagesRef = useRef(attachedPages)
  attachedPagesRef.current = attachedPages
  const attachedFilesRef = useRef(attachedFiles)
  attachedFilesRef.current = attachedFiles
  const attachedImagesRef = useRef(attachedImages)
  attachedImagesRef.current = attachedImages
  const chatModeRef = useRef(chatMode)
  chatModeRef.current = chatMode
  const archiveFilterRef = useRef(archiveFilter)
  archiveFilterRef.current = archiveFilter
  const searchQueryRef = useRef(searchQuery)
  searchQueryRef.current = searchQuery

  const cancel = useCallback(() => {
    const current = operation.current
    if (!current) return
    operation.current = null
    current.controller.abort()
    void api('/ai/cancel', {
      method: 'POST',
      body: JSON.stringify({ requestId: current.id })
    }).catch(() => {})
    setBusy(false)
    setComplete(false)
    setStatus('Cancelado. O texto parcial não pode ser aplicado.')
  }, [])

  useEffect(
    () => () => {
      operation.current?.controller.abort()
    },
    []
  )

  const loadConversations = useCallback(async (signal?: AbortSignal) => {
    try {
      const params = new URLSearchParams()
      params.set('archived', archiveFilterRef.current)
      if (searchQueryRef.current.trim()) params.set('q', searchQueryRef.current.trim())
      const data = await api<{ conversations: ConversationSummary[] }>(
        `/ai/conversations?${params.toString()}`,
        { signal }
      )
      if (!signal?.aborted) setConversations(data.conversations)
    } catch {
      // Conversations are optional metadata; ignore transient load issues.
    }
  }, [])

  useEffect(() => {
    if (!aiSurfaceActive) return
    const controller = new AbortController()
    const revision = settingsRevision.current
    void api<Info>('/ai/settings', { signal: controller.signal })
      .then((data) => {
        if (!controller.signal.aborted && revision === settingsRevision.current) setInfo(data)
      })
      .catch(() => {
        if (!controller.signal.aborted) setError('Não foi possível carregar a configuração de IA.')
      })
    return () => controller.abort()
  }, [aiSurfaceActive])

  useEffect(() => {
    if (!aiSurfaceActive) return
    const controller = new AbortController()
    const timer = window.setTimeout(() => {
      void loadConversations(controller.signal)
    }, searchQuery ? 160 : 0)
    return () => {
      window.clearTimeout(timer)
      controller.abort()
    }
  }, [aiSurfaceActive, archiveFilter, searchQuery, loadConversations])

  const activeModel = info && isActiveAIMode(info.settings.mode) ? info.settings.model : ''

  useEffect(() => {
    if (!aiSurfaceActive || !activeModel) {
      setProfile(null)
      return
    }
    const controller = new AbortController()
    void api<{ model: string; profile: Omit<ModelProfile, 'model'> }>(
      `/ai/profiles?model=${encodeURIComponent(activeModel)}`,
      { signal: controller.signal }
    )
      .then((data) => {
        if (!controller.signal.aborted) setProfile({ model: data.model || activeModel, ...data.profile })
      })
      .catch(() => {
        if (!controller.signal.aborted) setProfile(null)
      })
    return () => controller.abort()
  }, [aiSurfaceActive, activeModel])

  const probeModels = useCallback(async () => {
    setConnectionState('checking')
    try {
      const result = await api<{ models: Array<{ name: string }> }>('/ai/models')
      const names = result.models.map((m) => m.name)
      setInstalledModels(names)
      setConnectionState('connected')
      if (!names.length) {
        setError(
          'Conectado, mas nenhum modelo compatível está disponível neste provedor.'
        )
      }
      return names
    } catch (err) {
      setConnectionState('error')
      throw err
    }
  }, [])

  const toggleAttachedPage = useCallback((note: AttachedNote) => {
    setAttachedPages((prev) => {
      if (prev.some((item) => item.id === note.id)) {
        return prev.filter((item) => item.id !== note.id)
      }
      if (prev.length >= 5) return prev
      return [...prev, note]
    })
  }, [])

  const removeAttachedPage = useCallback((id: string) => {
    setAttachedPages((prev) => prev.filter((item) => item.id !== id))
  }, [])

  const clearAttachedPages = useCallback(() => {
    setAttachedPages([])
  }, [])

  useEffect(() => {
    const onAttach = (event: Event) => {
      const notes = (event as CustomEvent<AttachedNote[]>).detail
      if (!Array.isArray(notes) || !notes.length) return
      setAttachedPages((prev) => {
        const merged = [...prev]
        for (const note of notes) {
          if (merged.length >= 5) break
          if (!merged.some((item) => item.id === note.id)) merged.push(note)
        }
        return merged
      })
    }
    window.addEventListener('cathub:attach-chat-notes', onAttach)
    return () => window.removeEventListener('cathub:attach-chat-notes', onAttach)
  }, [])

  const addAttachedFiles = useCallback(async (fileList: FileList | File[]) => {
    const incoming = Array.from(fileList)
    if (!incoming.length) return
    const next: AttachedFile[] = [...attachedFilesRef.current]
    const errors: string[] = []
    let totalChars = next.reduce((sum, f) => sum + f.content.length, 0)

    for (const file of incoming) {
      if (next.length >= 4) {
        errors.push('Limite de 4 arquivos por mensagem atingido.')
        break
      }
      if (file.size > 1_500_000) {
        errors.push(`${file.name}: arquivo maior que 1,5 MB.`)
        continue
      }
      try {
        const raw = await file.text()
        if (raw.includes('\u0000')) {
          errors.push(`${file.name}: formato binário não suportado (envie texto ou código).`)
          continue
        }
        const trimmed = raw.trim()
        if (!trimmed) {
          errors.push(`${file.name}: arquivo vazio.`)
          continue
        }
        const remaining = Math.max(0, 24000 - totalChars)
        if (remaining < 100) {
          errors.push(`${file.name}: limite total de 24 mil caracteres de anexos atingido.`)
          break
        }
        const limit = Math.min(12000, remaining)
        const truncated = trimmed.length > limit
        const content = trimmed.slice(0, limit)
        totalChars += content.length
        next.push({
          id: crypto.randomUUID(),
          name: file.name.slice(0, 160),
          content,
          truncated
        })
      } catch {
        errors.push(`${file.name}: não foi possível ler o arquivo.`)
      }
    }
    setAttachedFiles(next)
    if (errors.length) setError(errors.join(' '))
    else setError('')
  }, [])

  const removeAttachedFile = useCallback((id: string) => {
    setAttachedFiles((prev) => prev.filter((item) => item.id !== id))
  }, [])

  const clearAttachedFiles = useCallback(() => {
    setAttachedFiles([])
  }, [])

  const clear = useCallback(() => {
    cancel()
    setAnswer('')
    setPrompt('')
    setMessages([])
    setLastSources([])
    setActiveConversationId(null)
    setSelection(null)
    setError('')
    setComplete(false)
    setStatus('Conversa limpa desta tela. Use Excluir dados de IA para apagar o histórico salvo.')
  }, [cancel])

  const newConversation = useCallback(() => {
    cancel()
    setActiveConversationId(null)
    setMessages([])
    setAnswer('')
    setLastSources([])
    setSelection(null)
    setComplete(false)
    setError('')
    setStatus('Nova conversa iniciada.')
  }, [cancel])

  const selectConversation = useCallback(
    async (id: string) => {
      cancel()
      setError('')
      setComplete(false)
      setAnswer('')
      setLastSources([])
      setSelection(null)
      if (!id) {
        setActiveConversationId(null)
        setNotebookId(null)
        setMessages([])
        return
      }
      const data = await api<{
        conversation: ConversationSummary & {
          messages: Array<{
            id: string
            role: 'user' | 'assistant'
            content: string
            model: string
            createdAt: string
            sources?: ChatSource[]
          }>
        }
      }>(`/ai/conversations/${encodeURIComponent(id)}`)
      setActiveConversationId(data.conversation.id)
      setNotebookId(data.conversation.notebookId || null)
      setMessages(
        (data.conversation.messages || []).map((m) => ({
          id: m.id,
          role: m.role,
          content: m.content,
          model: m.model,
          sources: m.sources,
          createdAt: m.createdAt
        }))
      )
      setStatus(`Conversa "${data.conversation.title}" carregada.`)
    },
    [cancel]
  )

  const renameConversation = useCallback(
    async (id: string, title: string) => {
      const trimmed = title.trim()
      if (!trimmed) return
      await api(`/ai/conversations/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        body: JSON.stringify({ title: trimmed })
      })
      await loadConversations()
      setStatus('Conversa renomeada.')
    },
    [loadConversations]
  )

  const archiveConversation = useCallback(
    async (id: string, archived: boolean) => {
      await api(`/ai/conversations/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        body: JSON.stringify({ archived })
      })
      if (archived && archiveFilterRef.current === 'false' && activeConversationRef.current === id) {
        setActiveConversationId(null)
        setMessages([])
        setAnswer('')
        setLastSources([])
      }
      await loadConversations()
      setStatus(archived ? 'Conversa arquivada.' : 'Conversa restaurada.')
    },
    [loadConversations]
  )

  const deleteConversation = useCallback(
    async (id: string) => {
      cancel()
      await api(`/ai/conversations/${encodeURIComponent(id)}`, { method: 'DELETE' })
      if (activeConversationRef.current === id) {
        setActiveConversationId(null)
        setMessages([])
        setAnswer('')
        setLastSources([])
      }
      await loadConversations()
      setStatus('Conversa excluída.')
    },
    [cancel, loadConversations]
  )

  const exportConversation = useCallback(async (id: string, format: 'markdown' | 'json') => {
    const ext = format === 'json' ? 'json' : 'md'
    await download(`/ai/conversations/${encodeURIComponent(id)}/export?format=${format}`, `conversa-ia.${ext}`)
    setStatus(`Conversa exportada em ${ext.toUpperCase()}.`)
  }, [])

  const save = useCallback(
    async (settings: Settings) => {
      const revision = ++settingsRevision.current
      cancel()
      const data = await api<Info>('/ai/settings', {
        method: 'PUT',
        body: JSON.stringify(settings)
      })
      if (revision !== settingsRevision.current) return
      settingsRevision.current++
      setInfo(data)
      setError('')
      setComplete(false)
      if (data.settings.mode === 'OFF') {
        setMessages([])
        setLastSources([])
        setActiveConversationId(null)
        setPrompt('')
        setAnswer('')
        setSelection(null)
        setProfile(null)
        setConnectionState('idle')
      }
      setStatus(
        data.settings.mode === 'OFF'
          ? 'IA desligada. Nenhum modelo será chamado.'
          : 'Configuração salva. Nenhum modelo foi carregado.'
      )
    },
    [cancel]
  )

  const saveCloudKey = useCallback(async (provider: CloudProviderId, apiKey: string) => {
    const data = await api<Info>('/ai/cloud/key', {
      method: 'PUT',
      body: JSON.stringify({ provider, apiKey })
    })
    settingsRevision.current++
    setInfo(data)
    setError('')
    return data
  }, [])

  const testCloudProvider = useCallback(async (provider: CloudProviderId) => {
    const res = await api<{ ok: boolean; provider: string; models: Array<{ name: string; size: number }> }>(
      '/ai/cloud/test',
      {
        method: 'POST',
        body: JSON.stringify({ provider })
      }
    )
    if (res.models?.length) {
      setInstalledModels(res.models.map((m) => m.name))
    }
    return res
  }, [])

  const quickConnectLocal = useCallback(async () => {
    const current = infoRef.current
    const endpoint = (current?.settings.mode === 'LOCAL_SERVER' ? current.settings.endpoint : '') || current?.endpoints[0] || ''
    if (!endpoint) {
      setError('Nenhum endpoint local aprovado configurado.')
      return
    }
    setError('')
    setStatus('Conectando ao Ollama local…')
    const baseSettings: Settings = {
      mode: 'LOCAL_SERVER',
      endpoint,
      model: current?.settings.mode === 'LOCAL_SERVER' ? current.settings.model : '',
      consent: true,
      historyEnabled: current?.settings.historyEnabled ?? false
    }
    await save(baseSettings)
    try {
      const names = await probeModels()
      if (!names.length) return
      // Prefer a stronger model (e.g. 8b/7b/4b) over tiny <1.5b smoke-test models when available
      const preferred =
        names.find((n) => !/(^|[:_-])(0\.\d+|1(\.0)?)b\b/i.test(n)) || names[0]
      const chosen = names.includes(baseSettings.model) ? baseSettings.model : preferred
      await save({ ...baseSettings, model: chosen })
      setConnectionState('connected')
      setStatus(`Conectado ao Ollama local com ${chosen}.`)
    } catch (err) {
      setError(
        err instanceof Error
          ? `${err.message} Verifique se o Ollama está em execução na máquina local.`
          : 'Não foi possível conectar ao Ollama local. Verifique se ele está em execução.'
      )
    }
  }, [save, probeModels])

  const switchModel = useCallback(
    async (model: string) => {
      const current = infoRef.current
      if (!current || !isActiveAIMode(current.settings.mode) || !model) return
      await save({ ...current.settings, model })
      setStatus(`Modelo ativo alterado para ${model}.`)
    },
    [save]
  )

  const saveProfile = useCallback(async (nextProfile: ModelProfile) => {
    const data = await api<{ model: string; profile: Omit<ModelProfile, 'model'> }>('/ai/profiles', {
      method: 'PUT',
      body: JSON.stringify(nextProfile)
    })
    setProfile({ model: data.model || nextProfile.model, ...data.profile })
    setStatus(`Parâmetros salvos para ${data.model || nextProfile.model}.`)
  }, [])

  const erase = useCallback(async () => {
    settingsRevision.current++
    cancel()
    await api('/ai/data', { method: 'DELETE' })
    setInfo(await api<Info>('/ai/settings'))
    setConversations([])
    setActiveConversationId(null)
    setProfile(null)
    setInstalledModels([])
    setAttachedPages([])
    setAttachedFiles([])
    setAttachedImages([])
    setConnectionState('idle')
    clear()
    setStatus('Preferências e histórico de IA excluídos. IA desligada.')
  }, [cancel, clear])

  const clearAttachedImages = useCallback(() => setAttachedImages([]), [])
  const removeAttachedImage = useCallback((id: string) => {
    setAttachedImages((prev) => prev.filter((img) => img.id !== id))
  }, [])
  const addAttachedImages = useCallback(async (files: FileList | File[]) => {
    const list = Array.from(files).filter((f) => f.type.startsWith('image/'))
    if (!list.length) return
    const next: AttachedImage[] = []
    for (const file of list) {
      if (attachedImagesRef.current.length + next.length >= 3) {
        setError('Máximo de 3 imagens por mensagem.')
        break
      }
      try {
        const compressed = await fileToCompressedJpegBase64(file)
        next.push({
          id: crypto.randomUUID(),
          name: file.name || 'imagem.jpg',
          base64: compressed.base64,
          dataUrl: compressed.dataUrl
        })
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Falha ao processar imagem.')
      }
    }
    if (next.length) setAttachedImages((prev) => [...prev, ...next].slice(0, 3))
  }, [])
  const convertImageToOcrAttachment = useCallback(async (id: string) => {
    const target = attachedImagesRef.current.find((img) => img.id === id)
    if (!target || target.ocrBusy) return
    setAttachedImages((prev) => prev.map((img) => (img.id === id ? { ...img, ocrBusy: true } : img)))
    setStatus(`Executando OCR offline em ${target.name}…`)
    try {
      const canvas = await loadImageToCanvas(target.dataUrl)
      const text = await runLocalOcr(canvas, 'por', (_pct, label) => setStatus(label))
      if (!text.trim()) {
        setError('Nenhum texto reconhecido na imagem pelo OCR offline.')
        setAttachedImages((prev) =>
          prev.map((img) => (img.id === id ? { ...img, ocrBusy: false } : img))
        )
        return
      }
      setAttachedFiles((prev) => [
        ...prev.slice(0, 3),
        {
          id: crypto.randomUUID(),
          name: `${target.name} (OCR).txt`,
          content: text.slice(0, 12000),
          truncated: text.length > 12000
        }
      ])
      setAttachedImages((prev) => prev.filter((img) => img.id !== id))
      setStatus('Texto extraído via OCR offline e anexado à mensagem (funciona com qualquer modelo).')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Falha no OCR offline.')
      setAttachedImages((prev) =>
        prev.map((img) => (img.id === id ? { ...img, ocrBusy: false } : img))
      )
    }
  }, [])

  const streamChat = useCallback(
    async ({
      baseMessages,
      nextDisplay,
      requestMessages,
      convId,
      selectionText,
      action,
      language,
      regenerate,
      basedOn,
      requestOperation
    }: {
      baseMessages: DisplayMessage[]
      nextDisplay: DisplayMessage[]
      requestMessages: Message[]
      convId: string | null
      selectionText: string
      action: Action | 'chat'
      language: string
      regenerate?: boolean
      basedOn?: number
      requestOperation?: { id: string; controller: AbortController }
    }) => {
      const currentInfo = infoRef.current!
      if (requestOperation && operation.current?.id !== requestOperation.id) return false
      const { id, controller } = requestOperation ?? {
        id: crypto.randomUUID(), controller: new AbortController()
      }
      operation.current = { id, controller }
      let idleTimeout = 0
      const resetIdleTimeout = () => {
        window.clearTimeout(idleTimeout)
        idleTimeout = window.setTimeout(() => controller.abort('timeout'), 315000)
      }
      const hardTimeout = window.setTimeout(() => controller.abort('timeout'), MAX_GENERATION_MS + 15000)
      resetIdleTimeout()

      setMessages(nextDisplay)
      setAnswer('')
      setLastSources([])
      setError('')
      setBusy(true)
      setComplete(false)
      setStatus('Aguardando o modelo de IA…')

      const explicitSourceIds = new Set<string>()
      if (!selectionText) {
        if (useActiveNoteRef.current && activePageRef.current) {
          explicitSourceIds.add(activePageRef.current.id)
        }
        for (const page of attachedPagesRef.current) explicitSourceIds.add(page.id)
      }
      const activeNotebook = !selectionText ? notebookRef.current : null
      const sourcePageIds = activeNotebook ? [] : [...explicitSourceIds].slice(0, 6)
      const ragEnabled = !activeNotebook && !selectionText && useLibraryRagRef.current
      const webSearchEnabled = !activeNotebook && !selectionText && useWebSearchRef.current
      const deepResearchEnabled = !activeNotebook && !selectionText && useDeepResearchRef.current
      setResearchDetail(
        deepResearchEnabled
          ? 'Planejando sub-consultas e coletando múltiplas fontes…'
          : ''
      )
      setResearchQueries([])
      if (deepResearchEnabled) {
        setStatus('Executando pesquisa profunda (notas + web + leitura de páginas)…')
      } else if (webSearchEnabled) {
        setStatus('Pesquisando na internet e aguardando o modelo de IA…')
      }
      const pendingFiles = !activeNotebook && !selectionText ? attachedFilesRef.current : []
      const pendingImages = !activeNotebook && !selectionText ? attachedImagesRef.current : []
      const attachments = pendingFiles.map((f) => ({ name: f.name, content: f.content }))
      const images = pendingImages.map((img) => img.base64)

      let result = ''
      let done = false
      let responseSources: ChatSource[] = []
      let previewTimer: ReturnType<typeof setTimeout> | undefined
      let receiving = false
      const publishPreview = () => {
        previewTimer = undefined
        if (operation.current?.id !== id) return
        const preview = result
        startTransition(() => setAnswer(preview))
      }

      try {
        const response = await fetchWithProfile('/api/ai/chat', {
          method: 'POST',
          credentials: 'same-origin',
          signal: controller.signal,
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            requestId: id,
            messages: requestMessages,
            action,
            selection: selectionText,
            language,
            ...(!selectionText ? { promptModeOverride: chatModeRef.current } : {}),
            ...(convId ? { conversationId: convId } : {}),
            ...(activeNotebook ? { notebookId: activeNotebook } : {}),
            ...(activeNotebook ? { notebookAnalysis: analysisModeRef.current, notebookMaterial: materialRef.current } : {}),
            ...(activeNotebook && basedOn !== undefined ? { notebookBasedOn: basedOn } : {}),
            ...(sourcePageIds.length ? { sourcePageIds } : {}),
            ...(ragEnabled ? { useLibraryRag: true } : {}),
            ...(webSearchEnabled ? { useWebSearch: true } : {}),
            ...(deepResearchEnabled ? { deepResearch: true } : {}),
            ...(attachments.length ? { attachments } : {}),
            ...(images.length ? { images } : {}),
            ...(regenerate ? { regenerate: true } : {})
          })
        })
        if (!response.ok) {
          const data = await response.json().catch(() => ({}))
          throw new Error(data.error || 'Não foi possível iniciar a geração.')
        }
        if (!response.body) throw new Error('Servidor sem suporte a streaming.')
        const reader = response.body.getReader()
        const decoder = new TextDecoder()
        let buffer = ''
        let lastYield = performance.now()
        try {
          while (true) {
            const chunk = await reader.read()
            buffer += chunk.done
              ? decoder.decode()
              : decoder.decode(chunk.value, { stream: true })
            const lines = buffer.split('\n')
            buffer = lines.pop() || ''
            if (chunk.done && buffer.trim()) {
              lines.push(buffer)
              buffer = ''
            }
            for (const line of lines) {
              if (!line.trim()) continue
              const event = JSON.parse(line)
              if (operation.current?.id !== id) return false
              resetIdleTimeout()
              if (event.type === 'error') throw new Error(event.error || 'Geração interrompida.')
              if (event.type === 'status') {
                if (typeof event.detail === 'string') {
                  setResearchDetail(event.detail)
                  setStatus(event.detail)
                }
                if (Array.isArray(event.queries)) {
                  setResearchQueries(event.queries.map(String))
                }
              }
              if (event.type === 'sources' && Array.isArray(event.sources)) {
                responseSources = event.sources
                setLastSources(event.sources)
              }
              if (event.type === 'token' && typeof event.text === 'string') {
                result += event.text
                if (result.length > responseLimit(deepResearchEnabled)) throw new Error('A resposta atingiu o limite de tamanho desta conversa.')
                // Tokens can arrive much faster than the browser can paint.
                if (previewTimer === undefined) previewTimer = setTimeout(publishPreview, 80)
                if (!receiving) setStatus(
                  deepResearchEnabled
                    ? 'Sintetizando relatório de pesquisa profunda…'
                    : 'Recebendo resposta do modelo de IA…'
                )
                receiving = true
              }
              if (event.type === 'done') done = true
            }
            if (buffer.length > MAX_STREAM_FRAME) throw new Error('Bloco de resposta excessivo.')
            if (chunk.done) break
            if (performance.now() - lastYield >= 8) {
              // Buffered network chunks may resolve in a continuous microtask loop.
              // Give typing, navigation and cancellation a turn before reading more.
              await new Promise((resolve) => setTimeout(resolve, 0))
              lastYield = performance.now()
            }
          }
        } finally {
          await reader.cancel().catch(() => {})
          reader.releaseLock()
        }
        if (!done) throw new Error('Conexão interrompida antes de concluir a resposta.')
        if (operation.current?.id !== id) return false
        clearTimeout(previewTimer)
        setAnswer(result)
        setConnectionState('connected')
        setMessages([
          ...nextDisplay,
          {
            role: 'assistant',
            content: result,
            model: currentInfo.settings.model,
            sources: responseSources.length ? responseSources : undefined,
            createdAt: new Date().toISOString()
          }
        ])
        setComplete(true)
        if (pendingFiles.length) setAttachedFiles([])
        if (pendingImages.length) setAttachedImages([])
        setStatus('Resposta gerada. Confira o conteúdo antes de usar.')
        if (convId) void loadConversations()
        return true
      } catch (err) {
        if (operation.current?.id !== id) return false
        reportClientError('ai.stream', err, {
          action,
          model: currentInfo?.settings.model || '',
          aborted: controller.signal.aborted,
          partialLength: result.length,
          convId
        })
        setError(
          controller.signal.aborted
            ? 'Conexão cancelada ou tempo esgotado.'
            : err instanceof Error
              ? err.message
              : 'Falha de conexão com a IA.'
        )
        setStatus('Resposta incompleta. Não pode ser aplicada.')
        setAnswer(result)
        setMessages(baseMessages)
        return false
      } finally {
        window.clearTimeout(idleTimeout)
        window.clearTimeout(hardTimeout)
        clearTimeout(previewTimer)
        if (operation.current?.id === id) {
          operation.current = null
          setBusy(false)
        }
      }
    },
    [loadConversations]
  )

  const generate = useCallback(
    async (promptText: string, language: string, basedOn?: number) => {
      if (operation.current) return false
      const currentInfo = infoRef.current
      const currentSelection = selectionRef.current
      const currentMessages = messagesRef.current
      if (
        !currentInfo || !isActiveAIMode(currentInfo.settings.mode) ||
        !currentInfo.settings.consent ||
        !currentInfo.settings.model
      ) {
        setError('Ative um provedor de IA, autorize o envio e selecione um modelo.')
        return false
      }
      const pendingFileNames = !currentSelection && !notebookRef.current
        ? [
            ...attachedFilesRef.current.map((f) => f.name),
            ...attachedImagesRef.current.map((i) => `🖼 ${i.name}`)
          ]
        : []
      const text =
        promptText.trim() ||
        (currentSelection
          ? 'Execute a ação solicitada no texto selecionado.'
          : attachedImagesRef.current.length
            ? 'Analise esta imagem e descreva ou extraia o conteúdo principal.'
            : pendingFileNames.length
              ? 'Analise o conteúdo dos arquivos anexados e destaque os pontos principais.'
              : '')
      if (!text) {
        setError('Escreva uma mensagem.')
        return false
      }
      const plainHistory: Message[] = currentMessages.map((m) => ({
        role: m.role,
        content: m.content
      }))
      let next: Message[]
      try {
        next = planContext(plainHistory, text, currentSelection?.text).messages
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Contexto inválido')
        return false
      }

      // Reserve the request before creating its conversation, so a second click
      // cannot start another generation while that API call is still pending.
      const requestOperation = { id: crypto.randomUUID(), controller: new AbortController() }
      operation.current = requestOperation
      setBusy(true)
      let convId = activeConversationRef.current
      if (!convId && !currentSelection) {
        try {
          const created = await api<{ conversation: ConversationSummary }>('/ai/conversations', {
            method: 'POST',
            signal: requestOperation.controller.signal,
            body: JSON.stringify({ title: text.slice(0, 60) })
          })
          if (operation.current?.id !== requestOperation.id) return false
          convId = created.conversation.id
          setActiveConversationId(convId)
        } catch {
          // Proceed ephemerally if creation fails.
        }
      }
      if (operation.current?.id !== requestOperation.id) return false

      const nextDisplay: DisplayMessage[] = [
        ...currentMessages,
        {
          role: 'user',
          content: text,
          attachments: pendingFileNames.length ? pendingFileNames : undefined,
          createdAt: new Date().toISOString()
        }
      ]

      // Clear only the submitted draft; a draft typed while streaming belongs
      // to the next question and must survive completion, errors and cancellation.
      setPrompt((draft) => draft === promptText ? '' : draft)
      const succeeded = await streamChat({
        baseMessages: currentMessages,
        nextDisplay,
        requestMessages: next,
        convId,
        selectionText: currentSelection?.text || '',
        action: currentSelection?.action || 'chat',
        language,
        basedOn,
        requestOperation
      })
      const explicitlyCancelled = requestOperation.controller.signal.aborted
        && requestOperation.controller.signal.reason !== 'timeout'
      if (!succeeded && !explicitlyCancelled && activeConversationRef.current === convId) {
        setPrompt((draft) => draft || promptText)
      }
      return succeeded
    },
    [streamChat]
  )

  const regenerateLast = useCallback(async () => {
    if (operation.current) return false
    const currentInfo = infoRef.current
    const currentMessages = messagesRef.current
    if (
      !currentInfo || !isActiveAIMode(currentInfo.settings.mode) ||
      !currentInfo.settings.consent ||
      !currentInfo.settings.model
    ) {
      setError('Ative um provedor de IA e selecione um modelo.')
      return false
    }
    if (!currentMessages.length) return false
    const trimmed =
      currentMessages[currentMessages.length - 1]?.role === 'assistant'
        ? currentMessages.slice(0, -1)
        : currentMessages
    const lastUser = [...trimmed].reverse().find((m) => m.role === 'user')
    if (!lastUser) return false
    const historyBefore = trimmed.slice(0, -1).map((m) => ({ role: m.role, content: m.content }))
    let requestMessages: Message[]
    try {
      requestMessages = planContext(historyBefore, lastUser.content, '').messages
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Contexto inválido')
      return false
    }
    return streamChat({
      baseMessages: currentMessages,
      nextDisplay: trimmed,
      requestMessages,
      convId: activeConversationRef.current,
      selectionText: '',
      action: 'chat',
      language: 'português',
      regenerate: true
    })
  }, [streamChat])

  const setOpen = useCallback(
    (next: boolean) => {
      if (!next) {
        cancel()
        setSelection(null)
      }
      setOpenState(next)
    },
    [cancel]
  )
  const select = useCallback(
    (next: Selection | null) => {
      cancel()
      setSelection(next)
      setComplete(false)
      setAnswer('')
      setLastSources([])
      setError('')
      setStatus(
        next
          ? 'Seleção pronta. Revise o envio antes de gerar.'
          : 'Seleção descartada; o documento não foi alterado.'
      )
      setOpenState(true)
    },
    [cancel]
  )
  const applied = useCallback(() => {
    setSelection(null)
    setAnswer('')
    setComplete(false)
    setError('')
    setStatus('Texto aplicado à seleção. A gravação segue o comportamento normal do editor.')
  }, [])
  const refresh = useCallback(async (signal?: AbortSignal) => {
    const revision = ++settingsRevision.current
    const data = await api<Info>('/ai/settings', { signal })
    if (revision === settingsRevision.current && !signal?.aborted) setInfo(data)
    return data
  }, [])

  const activeConversation = useMemo(
    () => conversations.find((c) => c.id === activeConversationId) || null,
    [conversations, activeConversationId]
  )

  const contextNotice = useMemo(() => {
    if (!aiSurfaceActive) return ''
    try {
      return planContext(
        messages.map((m) => ({ role: m.role, content: m.content })),
        prompt || (selection ? 'Execute a ação solicitada no texto selecionado.' : ''),
        selection?.text
      ).notice
    } catch (err) {
      return err instanceof Error ? err.message : 'Revise o tamanho do contexto.'
    }
  }, [aiSurfaceActive, messages, prompt, selection])

  const actionsValue = useMemo(() => ({ open, setOpen, select }), [open, setOpen, select])
  const value = useMemo<Context>(
    () => ({
      open,
      prompt,
      setPrompt,
      contextNotice,
      setOpen,
      info,
      error,
      setError,
      busy,
      complete,
      answer,
      messages,
      lastSources,
      conversations,
      activeConversationId,
      notebookId,
      notebookAnalysis, setNotebookAnalysis, notebookMaterial, setNotebookMaterial,
      setNotebookId,
      activeConversation,
      archiveFilter,
      setArchiveFilter,
      searchQuery,
      setSearchQuery,
      installedModels,
      setInstalledModels,
      connectionState,
      probeModels,
      profile,
      useActiveNote,
      setUseActiveNote,
      useLibraryRag,
      setUseLibraryRag,
      useWebSearch,
      setUseWebSearch,
      useDeepResearch,
      setUseDeepResearch,
      researchDetail,
      researchQueries,
      attachedPages,
      toggleAttachedPage,
      removeAttachedPage,
      clearAttachedPages,
      attachedFiles,
      addAttachedFiles,
      removeAttachedFile,
      clearAttachedFiles,
      attachedImages,
      addAttachedImages,
      removeAttachedImage,
      clearAttachedImages,
      convertImageToOcrAttachment,
      chatMode,
      setChatMode,
      activePage,
      onOpenPage,
      onCreateNote,
      onInsertIntoNote,
      onOpenFullChat,
      onOpenAIAdmin,
      selection,
      status,
      select,
      applied,
      save,
      saveCloudKey,
      testCloudProvider,
      quickConnectLocal,
      switchModel,
      saveProfile,
      loadConversations,
      newConversation,
      selectConversation,
      renameConversation,
      archiveConversation,
      deleteConversation,
      exportConversation,
      generate,
      regenerateLast,
      cancel,
      erase,
      clear,
      refresh
    }),
    [
      open,
      prompt,
      contextNotice,
      setOpen,
      info,
      error,
      busy,
      complete,
      answer,
      messages,
      lastSources,
      conversations,
      activeConversationId,
      notebookId,
      notebookAnalysis, setNotebookAnalysis, notebookMaterial, setNotebookMaterial,
      setNotebookId,
      activeConversation,
      archiveFilter,
      searchQuery,
      installedModels,
      connectionState,
      probeModels,
      profile,
      useActiveNote,
      useLibraryRag,
      useWebSearch,
      useDeepResearch,
      researchDetail,
      researchQueries,
      attachedPages,
      toggleAttachedPage,
      removeAttachedPage,
      clearAttachedPages,
      attachedFiles,
      addAttachedFiles,
      removeAttachedFile,
      clearAttachedFiles,
      attachedImages,
      addAttachedImages,
      removeAttachedImage,
      clearAttachedImages,
      convertImageToOcrAttachment,
      chatMode,
      setChatMode,
      activePage,
      onOpenPage,
      onCreateNote,
      onInsertIntoNote,
      onOpenFullChat,
      onOpenAIAdmin,
      selection,
      status,
      select,
      applied,
      save,
      saveCloudKey,
      testCloudProvider,
      quickConnectLocal,
      switchModel,
      saveProfile,
      loadConversations,
      newConversation,
      selectConversation,
      renameConversation,
      archiveConversation,
      deleteConversation,
      exportConversation,
      generate,
      regenerateLast,
      cancel,
      erase,
      clear,
      refresh
    ]
  )
  return (
    <AIActionsCtx.Provider value={actionsValue}>
      <AI.Provider value={value}>
        <div className={`ai-layout ${open && !hidePanel && !workspaceActive ? 'ai-is-open' : ''}`}>
          {children}
          {open && !hidePanel && !workspaceActive && (
            <AsyncFeature loader={loadPanel} label="CatHub AI">
              {(Panel) => <Panel />}
            </AsyncFeature>
          )}
        </div>
      </AI.Provider>
    </AIActionsCtx.Provider>
  )
}
