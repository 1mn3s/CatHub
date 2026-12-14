import type {SourcePreview} from './types'
import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react'
import type { ReactNode, Dispatch, SetStateAction } from 'react'
import type { Runtime, RuntimeStatus } from '../ai/InstalledModels'
import type { ModelProfileInfo } from './ChatModelProfile'
import { api, download } from '../../api'
import { AsyncFeature } from '../../components/AsyncFeature'
import { useAI } from '../ai/AIContext'
import { readChatEvents } from './stream'
import type {
  ArchiveFilter,
  ChatMessage,
  ChatSettings,
  ChatSettingsInfo,
  Conversation,
  ConversationPage,
  ConversationStorage,
  MessagePage
} from './types'

type ChatContextValue = {
  lateralOpen: boolean
  expandedOpen: boolean
  openLateral: () => void
  closeLateral: () => void
  toggleLateral: () => void
  openExpanded: () => void
  collapseToLateral: () => void
  exitExpanded: () => void
  openSettings: () => void
  asideView: 'conversations' | 'models' | 'settings'
  setAsideView: (view: 'conversations' | 'models' | 'settings') => void
  preferencesOpen: boolean
  openChatPreferences: () => void
  closeChatPreferences: () => void
  runtimeStatus: RuntimeStatus
  updateRuntimeStatus: Dispatch<SetStateAction<RuntimeStatus>>
  probeRuntime: () => Promise<void>
  profileInfo: ModelProfileInfo | null
  profileRevision: number
  loadModelProfile: (model: string) => Promise<void>
  acceptProfile: (info: ModelProfileInfo) => void
  refreshAfterModelChange: () => Promise<unknown>
  info: ChatSettingsInfo | null
  installedModels: { name: string; size: number }[]
  conversations: Conversation[]
  totalConversations: number
  totalMessages: number
  messageOffset: number
  loadMoreConversations: () => Promise<void>
  loadEarlierMessages: () => Promise<void>
  activeId: string | null
  activeConversation: Conversation | null
  messages: ChatMessage[]
  searchQuery: string
  setSearchQuery: (q: string) => void
  archiveFilter: ArchiveFilter
  setArchiveFilter: (filter: ArchiveFilter) => void
  draft: string
  setDraft: (value: string) => void
  preferredStorage: ConversationStorage
  setPreferredStorage: (storage: ConversationStorage) => void
  busy: boolean
  regenerating: boolean
  streamingText: string
  omittedMessages: number
  loadingList: boolean
  loadingMessages: boolean
  working: boolean
  error: string
  setError: (value: string) => void
  status: string
  setStatus: (value: string) => void
  refreshSettings: () => Promise<ChatSettingsInfo | null>
  saveSettings: (settings: ChatSettings) => Promise<void>
  probeModels: () => Promise<string[]>
  refreshConversations: (q?: string, archived?: ArchiveFilter) => Promise<Conversation[]>
  createConversation: (options?: {
    title?: string
    model?: string
    storage?: ConversationStorage
  }) => Promise<Conversation | null>
  selectConversation: (id: string) => Promise<void>
  renameConversation: (id: string, title: string) => Promise<boolean>
  setConversationModel: (id: string, model: string) => Promise<boolean>
  setConversationArchived: (id: string, archived: boolean) => Promise<boolean>
  deleteConversation: (id: string) => Promise<boolean>
  sourcePreview:SourcePreview|null
  setSourcePreview:(preview:SourcePreview|null)=>void
  sendMessage: (mode?: 'generate' | 'manual') => Promise<boolean>
  retryLastUserMessage: () => Promise<boolean>
  regenerate: () => Promise<boolean>
  cancel: () => void
  exportConversation: (id: string, format: 'json' | 'markdown') => Promise<void>
  exportAllPersistent: () => Promise<void>
  importPersistent: (file: File) => Promise<void>
}

const ChatContext = createContext<ChatContextValue | null>(null)

const loadLateral = () =>
  import('./CatChatLateral').then((m) => ({ default: m.CatChatLateral }))
const loadPreferences = () => import('./ChatAside').then((m) => ({ default: m.CompactChatPreferences }))

export function useCatChat() {
  const ctx = useContext(ChatContext)
  if (!ctx) throw new Error('ChatProvider ausente')
  return ctx
}

export function ChatProvider({
  children,
  onEnterExpanded,
  onOpenSettings
}: {
  children: ReactNode
  onEnterExpanded?: () => void
  onOpenSettings?: () => void
}) {
  const ai = useAI()
  const [lateralOpen, setLateralOpen] = useState(false)
  const [expandedOpen, setExpandedOpen] = useState(false)
  const [info, setInfo] = useState<ChatSettingsInfo | null>(null)
  const infoRef = useRef<ChatSettingsInfo | null>(null)
  const [asideView, setAsideView] = useState<'conversations' | 'models' | 'settings'>('conversations')
  const [preferencesOpen, setPreferencesOpen] = useState(false)
  const [runtimeStatus, setRuntimeStatus] = useState<RuntimeStatus>({ runtime: null, connection: 'unverified' })
  const [profileInfo, setProfileInfo] = useState<ModelProfileInfo | null>(null)
  const [profileRevision, setProfileRevision] = useState(0)
  const profileRequest = useRef(0), settingsRequest = useRef(0)
  const runtimeRequest = useRef<AbortController | null>(null)
  const [installedModels, setInstalledModels] = useState<{ name: string; size: number }[]>([])
  const [conversations, setConversations] = useState<Conversation[]>([])
  const [totalConversations, setTotalConversations] = useState(0)
  const [activeId, setActiveId] = useState<string | null>(null)
  const [selectedConversation, setSelectedConversation] = useState<Conversation | null>(null)
  const [totalMessages, setTotalMessages] = useState(0)
  const [messageOffset, setMessageOffset] = useState(0)
  const listRevision = useRef(0)
  const listedFilters = useRef('')
  const messageRevision = useRef(0)
  const [messages, setMessages] = useState<ChatMessage[]>([])
  const [searchQuery, setSearchQuery] = useState('')
  const [archiveFilter, setArchiveFilter] = useState<ArchiveFilter>('false')
  const [draft, setDraft] = useState('')
  const [preferredStorage, setPreferredStorage] = useState<ConversationStorage>('temporary')
  const [busy, setBusy] = useState(false)
  const [regenerating, setRegenerating] = useState(false)
  const [streamingText, setStreamingText] = useState('')
  const [omittedMessages, setOmittedMessages] = useState(0)
  const [loadingList, setLoadingList] = useState(false)
  const [loadingMessages, setLoadingMessages] = useState(false)
  const [working, setWorking] = useState(false)
  const [error, setError] = useState('')
  const [status, setStatus] = useState('')

  const [sourcePreviews,setSourcePreviews]=useState<Record<string,SourcePreview>>({})
  const sourcePreview=activeId?sourcePreviews[activeId]??null:null
  const sourcePreviewRef=useRef(sourcePreview)
  sourcePreviewRef.current=sourcePreview
  const setSourcePreview=(preview:SourcePreview|null)=>{const id=activeIdRef.current;if(id)setSourcePreviews(v=>{const next={...v};if(preview)next[id]=preview;else delete next[id];return next})}

  const activeOperation = useRef<{
    requestId: string
    conversationId: string
    controller: AbortController
  } | null>(null)
  const initialized = useRef(false)
  const settingsRevision = useRef(0)
  const settingsEndpoint = useRef('')
  const activeIdRef = useRef<string | null>(null)
  activeIdRef.current = activeId

  // When CatStudy AI panel opens (e.g. from editor selection), close lateral chat to avoid dual right panels
  useEffect(() => {
    if (ai.open && lateralOpen) {
      setLateralOpen(false)
    }
  }, [ai.open, lateralOpen])

  useEffect(
    () => () => {
      activeOperation.current?.controller.abort()
      runtimeRequest.current?.abort()
    },
    []
  )

  const applyConfiguration = useCallback((data: ChatSettingsInfo) => {
    const previous = infoRef.current
    const changed = previous?.settings.endpoint !== data.settings.endpoint || previous?.settings.mode !== data.settings.mode ||
      previous?.settings.consent !== data.settings.consent
    if (changed) {
      runtimeRequest.current?.abort()
      setInstalledModels([]); setRuntimeStatus({ runtime: null, connection: 'unverified' })
      profileRequest.current++; setProfileInfo(null)
    }
    infoRef.current = data
    setInfo((current) => JSON.stringify(current) === JSON.stringify(data) ? current : data)
    if (previous?.settings.persistenceEnabled !== data.settings.persistenceEnabled)
      setPreferredStorage(data.settings.persistenceEnabled ? 'persistent' : 'temporary')
  }, [])
  const updateRuntimeStatus = useCallback<Dispatch<SetStateAction<RuntimeStatus>>>((next) => {
    setRuntimeStatus((current) => {
      const value = typeof next === 'function' ? next(current) : next, cfg = infoRef.current?.settings
      if (cfg?.mode !== 'LOCAL_SERVER' || !cfg.consent || (value.runtime && cfg.endpoint !== value.runtime.endpoint))
        return { runtime: null, connection: 'unverified' }
      return value
    })
  }, [])
  useEffect(() => {
    if (runtimeStatus.connection === 'connected' && runtimeStatus.runtime) setInstalledModels(runtimeStatus.runtime.models)
    else if (runtimeStatus.connection === 'unavailable') setInstalledModels([])
  }, [runtimeStatus])
  const probeRuntime = useCallback(async () => {
    const controller = new AbortController()
    runtimeRequest.current?.abort(); runtimeRequest.current = controller
    updateRuntimeStatus({ runtime: null, connection: 'checking' })
    try {
      const data = await api<Runtime>('/chat/models/runtime', { signal: controller.signal })
      if (!controller.signal.aborted) updateRuntimeStatus({ runtime: data, connection: 'connected' })
    } catch (error) {
      if (!controller.signal.aborted) updateRuntimeStatus({ runtime: null, connection: 'unavailable', error: error instanceof Error ? error.message : 'Falha ao verificar conexão.' })
    } finally { if (runtimeRequest.current === controller) runtimeRequest.current = null }
  }, [updateRuntimeStatus])
  const loadModelProfile = useCallback(async (model: string) => {
    const revision = ++profileRequest.current, endpoint = infoRef.current?.settings.endpoint
    try {
      const value = await api<ModelProfileInfo>('/chat/models/profile', { method: 'POST', body: JSON.stringify({ model }) })
      if (revision === profileRequest.current && endpoint === infoRef.current?.settings.endpoint) setProfileInfo(value)
    } catch (error) {
      if (revision === profileRequest.current) { setProfileInfo(null); setError(error instanceof Error ? error.message : 'Falha ao validar perfil do modelo.') }
    }
  }, [])
  const acceptProfile = useCallback((value: ModelProfileInfo) => {
    profileRequest.current++
    if (value.endpoint === infoRef.current?.settings.endpoint) setProfileInfo(value)
    setProfileRevision((v) => v + 1)
  }, [])
  const refreshSettings = useCallback(async () => {
    const revision = settingsRevision.current
    const request = ++settingsRequest.current
    try {
      const data = await api<ChatSettingsInfo>('/chat/settings')
      if (revision !== settingsRevision.current || request !== settingsRequest.current) return null
      settingsEndpoint.current = data.settings.endpoint
      applyConfiguration(data)
      return data
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Não foi possível carregar a configuração do Cat Chat.')
      return null
    }
  }, [applyConfiguration])
  const refreshAfterModelChange = useCallback(async () => {
    setProfileInfo(null); setProfileRevision((v) => v + 1)
    return refreshSettings()
  }, [refreshSettings])

  const loadMessages = useCallback(async (conversationId: string) => {
    const revision = ++messageRevision.current
    setLoadingMessages(true)
    try {
      let page = await api<MessagePage>(`/chat/conversations/${conversationId}/messages?limit=100&offset=0`)
      if (page.total > 100) page = await api<MessagePage>(
        `/chat/conversations/${conversationId}/messages?limit=100&offset=${Math.max(0, page.total - 100)}`)
      if (activeIdRef.current === conversationId && revision === messageRevision.current) {
        setMessages(page.messages)
        setTotalMessages(page.total)
        setMessageOffset(page.offset)
      }
      return page.messages
    } catch (e) {
      if (activeIdRef.current === conversationId && revision === messageRevision.current) {
        setError(e instanceof Error ? e.message : 'Falha ao carregar mensagens.')
      }
      return []
    } finally {
      if (activeIdRef.current === conversationId && revision === messageRevision.current) {
        setLoadingMessages(false)
      }
    }
  }, [])

  const refreshConversations = useCallback(
    async (q = searchQuery, archived = archiveFilter) => {
      const revision = ++listRevision.current
      listedFilters.current = JSON.stringify([q.trim().slice(0, 200), archived])
      setLoadingList(true)
      try {
        const params = new URLSearchParams({
          limit: '50',
          offset: '0',
          archived
        })
        const trimmed = q.trim().slice(0, 200)
        if (trimmed) params.set('q', trimmed)
        const data = await api<ConversationPage>(`/chat/conversations?${params.toString()}`)
        if (revision !== listRevision.current) return []
        setConversations(data.conversations)
        setTotalConversations(data.total)
        return data.conversations
      } catch (e) {
        if (revision === listRevision.current) setError(e instanceof Error ? e.message : 'Falha ao listar conversas.')
        return []
      } finally {
        if (revision === listRevision.current) setLoadingList(false)
      }
    },
    [searchQuery, archiveFilter]
  )

  const loadMoreConversations = useCallback(async () => {
    if (loadingList || conversations.length >= totalConversations) return
    const revision = listRevision.current
    setLoadingList(true)
    try {
      const params = new URLSearchParams({ limit: '50', offset: String(conversations.length),
        archived: archiveFilter, q: searchQuery.trim().slice(0, 200) })
      const page = await api<ConversationPage>(`/chat/conversations?${params}`)
      if (revision !== listRevision.current) return
      setConversations((current) => [...current, ...page.conversations.filter((c) => !current.some((item) => item.id === c.id))])
      setTotalConversations(page.total)
    } catch (error) { if (revision === listRevision.current) setError(error instanceof Error ? error.message : 'Falha na paginação.') }
    finally { if (revision === listRevision.current) setLoadingList(false) }
  }, [archiveFilter, conversations, loadingList, searchQuery, totalConversations])

  const loadEarlierMessages = useCallback(async () => {
    const id = activeIdRef.current
    if (!id || loadingMessages || messageOffset === 0) return
    const revision = messageRevision.current
    setLoadingMessages(true)
    try {
      const offset = Math.max(0, messageOffset - 100)
      const page = await api<MessagePage>(`/chat/conversations/${id}/messages?limit=${messageOffset - offset}&offset=${offset}`)
      if (activeIdRef.current !== id || revision !== messageRevision.current) return
      setMessages((current) => [...page.messages, ...current.filter((m) => !page.messages.some((old) => old.id === m.id))])
      setMessageOffset(page.offset)
      setTotalMessages(page.total)
    } catch (error) { if (activeIdRef.current === id) setError(error instanceof Error ? error.message : 'Falha na paginação.') }
    finally { if (activeIdRef.current === id && revision === messageRevision.current) setLoadingMessages(false) }
  }, [loadingMessages, messageOffset])

  const isVisible = lateralOpen || expandedOpen

  useEffect(() => {
    if (!isVisible) return
    if (!initialized.current) {
      initialized.current = true
      void (async () => {
        const [, list] = await Promise.all([refreshSettings(), refreshConversations('', 'false')])
        if (list.length > 0 && !activeIdRef.current) {
          activeIdRef.current = list[0].id
          setActiveId(list[0].id)
          setSelectedConversation(list[0])
          await loadMessages(list[0].id)
        }
      })()
    }
  }, [isVisible, refreshSettings, refreshConversations, loadMessages])

  useEffect(() => {
    if (!isVisible) { listedFilters.current = ''; return }
    if (!initialized.current) return
    // Initialization already requested these filters. A second delayed first-page
    // reload could otherwise discard a page the user has just loaded.
    if (listedFilters.current === JSON.stringify([searchQuery.trim().slice(0, 200), archiveFilter])) return
    const timer = window.setTimeout(() => {
      void refreshConversations(searchQuery, archiveFilter)
    }, 180)
    return () => window.clearTimeout(timer)
  }, [searchQuery, archiveFilter, isVisible, refreshConversations])

  const cancel = useCallback(() => {
    const current = activeOperation.current
    if (!current) return
    activeOperation.current = null
    current.controller.abort()
    void api(`/chat/conversations/${current.conversationId}/cancel`, {
      method: 'POST',
      body: JSON.stringify({ requestId: current.requestId })
    }).catch(() => {})
    setBusy(false)
    setRegenerating(false)
    setStreamingText('')
    setStatus('Geração cancelada. Nenhuma resposta parcial foi salva.')
    if (activeIdRef.current === current.conversationId) {
      void loadMessages(current.conversationId)
    }
  }, [loadMessages])

  const saveSettings = useCallback(
    async (next: ChatSettings) => {
      const revision = ++settingsRevision.current
      settingsRequest.current++
      setWorking(true)
      setError('')
      try {
        const previous = infoRef.current?.settings
        const running = activeOperation.current
        const thread = conversations.find((c) => c.id === running?.conversationId) ?? selectedConversation
        const authorizationChanged = previous?.mode !== next.mode || previous?.endpoint !== next.endpoint || previous?.consent !== next.consent
        if (running && (authorizationChanged || (previous?.persistenceEnabled && !next.persistenceEnabled && thread?.storage === 'persistent'))) cancel()
        const payload: ChatSettings = {
          mode: next.mode,
          endpoint: next.mode === 'OFF' ? '' : next.endpoint,
          model: next.mode === 'OFF' ? '' : next.model,
          consent: next.mode === 'OFF' ? false : next.consent,
          persistenceEnabled: next.persistenceEnabled
        }
        const updated = await api<ChatSettingsInfo>('/chat/settings', {
          method: 'PUT',
          body: JSON.stringify(payload)
        })
        if (revision !== settingsRevision.current) return
        settingsEndpoint.current = updated.settings.endpoint
        applyConfiguration(updated)
        if (updated.settings.mode === 'OFF') {
          setInstalledModels([])
          setStatus('Cat Chat em modo OFF. Nenhum provedor será contactado.')
        } else {
          setStatus('Configuração do Cat Chat salva.')
        }
      } catch (e) {
        setError(e instanceof Error ? e.message : 'Falha ao salvar configuração.')
        throw e
      } finally {
        setWorking(false)
      }
    },
    [cancel, applyConfiguration, conversations, selectedConversation]
  )

  const probeModels = useCallback(async () => {
    const revision = settingsRevision.current
    const endpoint = settingsEndpoint.current
    setWorking(true)
    setError('')
    setStatus('')
    try {
      const res = await api<{ models: { name: string; size: number }[] }>('/chat/models')
      if (revision !== settingsRevision.current || endpoint !== settingsEndpoint.current) return []
      setInstalledModels(res.models)
      if (!res.models.length) {
        setError('Nenhum modelo local encontrado no runtime. Use IA · Modelos para baixar um modelo.')
      } else {
        setStatus(`${res.models.length} modelo(s) disponível(is) no runtime local.`)
      }
      return res.models.map((m) => m.name)
    } catch (e) {
      if (revision !== settingsRevision.current || endpoint !== settingsEndpoint.current) return []
      setInstalledModels([])
      const msg = e instanceof Error ? e.message : 'Não foi possível listar modelos locais.'
      setError(msg)
      return []
    } finally {
      setWorking(false)
    }
  }, [])

  const selectConversation = useCallback(
    async (id: string) => {
      if (activeOperation.current && activeOperation.current.conversationId !== id) {
        cancel()
      }
      if (activeIdRef.current !== id) { setMessages([]); setMessageOffset(0); setTotalMessages(0) }
      activeIdRef.current = id
      setActiveId(id)
      setSelectedConversation(conversations.find((c) => c.id === id) ?? null)
      setError('')
      setStatus('')
      await loadMessages(id)
    },
    [cancel, loadMessages, conversations]
  )

  const createConversation = useCallback(
    async (options?: { title?: string; model?: string; storage?: ConversationStorage }) => {
      setWorking(true)
      setError('')
      try {
        const currentSettings = info?.settings ?? (await refreshSettings())?.settings
        const canPersist = Boolean(currentSettings?.persistenceEnabled)
        const requestedStorage = options?.storage ?? preferredStorage
        const storage: ConversationStorage =
          requestedStorage === 'persistent' && canPersist ? 'persistent' : 'temporary'
        const title = options?.title?.trim() ? options.title.trim().slice(0, 160) : 'Nova conversa'
        const model =
          options?.model !== undefined ? options.model : (currentSettings?.model ?? '')

        const body: Record<string, string> = { title, storage }
        if (model) body.model = model

        const res = await api<{ conversation: Conversation }>('/chat/conversations', {
          method: 'POST',
          body: JSON.stringify(body)
        })
        const created = res.conversation
        setSearchQuery('')
        setArchiveFilter('false')
        setConversations((prev) => [created, ...prev.filter((c) => c.id !== created.id)])
        setTotalConversations((prev) => prev + 1)
        activeIdRef.current = created.id
        setActiveId(created.id)
        setSelectedConversation(created)
        setMessages([])
        setTotalMessages(0)
        setMessageOffset(0)
        setStatus(
          created.storage === 'persistent'
            ? 'Nova conversa persistente criada.'
            : 'Nova conversa temporária criada (apenas em memória).'
        )
        return created
      } catch (e) {
        setError(e instanceof Error ? e.message : 'Não foi possível criar a conversa.')
        return null
      } finally {
        setWorking(false)
      }
    },
    [info?.settings, preferredStorage, refreshSettings]
  )

  const renameConversation = useCallback(async (id: string, title: string) => {
    const clean = title.trim().slice(0, 160)
    if (!clean) {
      setError('Informe um título de 1 a 160 caracteres.')
      return false
    }
    setWorking(true)
    setError('')
    try {
      const res = await api<{ conversation: Conversation }>(`/chat/conversations/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ title: clean })
      })
      setConversations((prev) => prev.map((c) => (c.id === id ? res.conversation : c)))
      setSelectedConversation((current) => current?.id === id ? res.conversation : current)
      setStatus('Conversa renomeada.')
      return true
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Não foi possível renomear a conversa.')
      return false
    } finally {
      setWorking(false)
    }
  }, [])

  const setConversationModel = useCallback(async (id: string, model: string) => {
    setWorking(true)
    setError('')
    try {
      const res = await api<{ conversation: Conversation }>(`/chat/conversations/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ model })
      })
      setConversations((prev) => prev.map((c) => (c.id === id ? res.conversation : c)))
      setSelectedConversation((current) => current?.id === id ? res.conversation : current)
      setStatus(model ? `Modelo da conversa alterado para ${model}.` : 'Modelo removido da conversa.')
      return true
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Não foi possível alterar o modelo.')
      return false
    } finally {
      setWorking(false)
    }
  }, [])

  const setConversationArchived = useCallback(
    async (id: string, archived: boolean) => {
      setWorking(true)
      setError('')
      try {
        const res = await api<{ conversation: Conversation }>(`/chat/conversations/${id}`, {
          method: 'PATCH',
          body: JSON.stringify({ archived })
        })
        setConversations((prev) => prev.map((c) => (c.id === id ? res.conversation : c)))
        setSelectedConversation((current) => current?.id === id ? res.conversation : current)
        await refreshConversations(searchQuery, archiveFilter)
        setStatus(archived ? 'Conversa arquivada.' : 'Conversa reativada.')
        return true
      } catch (e) {
        setError(e instanceof Error ? e.message : 'Não foi possível atualizar o arquivamento.')
        return false
      } finally {
        setWorking(false)
      }
    },
    [archiveFilter, refreshConversations, searchQuery]
  )

  const deleteConversation = useCallback(
    async (id: string) => {
      setWorking(true)
      setError('')
      try {
        if (activeOperation.current?.conversationId === id) {
          activeOperation.current.controller.abort()
          activeOperation.current = null
          setBusy(false)
          setRegenerating(false)
          setStreamingText('')
        }
        await api(`/chat/conversations/${id}`, { method: 'DELETE' })
        const remaining = conversations.filter((c) => c.id !== id)
        setConversations(remaining)
        setTotalConversations((prev) => Math.max(0, prev - 1))
        if (activeIdRef.current === id) {
          const next = remaining[0]?.id ?? null
          activeIdRef.current = next
          setActiveId(next)
          setSelectedConversation(remaining[0] ?? null)
          if (next) {
            await loadMessages(next)
          } else {
            setMessages([])
            setMessageOffset(0)
            setTotalMessages(0)
          }
        }
        setStatus('Conversa excluída definitivamente.')
        return true
      } catch (e) {
        setError(e instanceof Error ? e.message : 'Não foi possível excluir a conversa.')
        return false
      } finally {
        setWorking(false)
      }
    },
    [conversations, loadMessages]
  )

  const consumeStream = useCallback(
    async (
      conversationId: string,
      endpointPath: string,
      payload: Record<string, unknown>,
      isRegenerate: boolean
    ): Promise<boolean> => {
      if(sourcePreviewRef.current && activeIdRef.current===conversationId)payload={...payload,sourceApproval:sourcePreviewRef.current.approval}
      const requestId = String(payload.requestId)
      const controller = new AbortController()
      activeOperation.current = { requestId, conversationId, controller }
      setBusy(true)
      setRegenerating(isRegenerate)
      setStreamingText('')
      setOmittedMessages(0)
      setError('')
      setStatus('Aguardando o modelo local…')

      let accumulated = ''
      let completedMessage: ChatMessage | null = null
      let streamError = ''

      try {
        const response = await fetch(`/api${endpointPath}`, {
          method: 'POST',
          credentials: 'same-origin',
          signal: controller.signal,
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(payload)
        })

        if (!response.ok) {
          const errData = await response.json().catch(() => ({}))
          throw new Error(
            typeof errData.error === 'string'
              ? errData.error
              : `Não foi possível iniciar a geração (${response.status}).`
          )
        }
        if (!response.body) {
          throw new Error('Servidor sem suporte a streaming.')
        }

        for await (const event of readChatEvents(response)) {
          if (activeOperation.current?.requestId !== requestId) return false
          if (event.type === 'start') {
            setOmittedMessages(event.omittedMessages)
            setStatus(`Gerando com ${event.model}...`)
          } else if (event.type === 'token') {
            accumulated += event.text
            setStreamingText(accumulated)
          } else if (event.type === 'done') completedMessage = event.message
          else if (event.type === 'error') streamError = event.error || 'Geração interrompida.'
        }

        if (activeOperation.current?.requestId !== requestId) return false

        if (streamError) {
          setError(streamError)
          setStatus('Geração não concluída. Nenhuma resposta parcial foi gravada.')
          await loadMessages(conversationId)
          await refreshConversations(searchQuery, archiveFilter)
          return false
        }

        if (!completedMessage) {
          setError('Conexão encerrada antes da confirmação final. Sincronizando mensagens…')
          await loadMessages(conversationId)
          await refreshConversations(searchQuery, archiveFilter)
          return false
        }

        setStreamingText('')
        setBusy(false)
        setRegenerating(false)
        await loadMessages(conversationId)
        await refreshConversations(searchQuery, archiveFilter)
        setStatus('Resposta concluída e registrada.')
        return true
      } catch (e) {
        if (activeOperation.current?.requestId !== requestId) return false
        if (controller.signal.aborted) {
          setStatus('Geração cancelada.')
        } else {
          setError(e instanceof Error ? e.message : 'Falha durante a geração.')
          setStatus('Falha na geração.')
        }
        await loadMessages(conversationId)
        return false
      } finally {
        if (activeOperation.current?.requestId === requestId) {
          activeOperation.current = null
          setBusy(false)
          setRegenerating(false)
          setStreamingText('')
        }
      }
    },
    [archiveFilter, loadMessages, refreshConversations, searchQuery]
  )

  const sendMessage = useCallback(
    async (mode?: 'generate' | 'manual') => {
      if (busy || working) return false
      const content = draft.trim()
      if (!content) {
        setError('Escreva uma mensagem antes de enviar.')
        return false
      }
      if (content.length > 4000) {
        setError('A mensagem deve ter até 4000 caracteres.')
        return false
      }

      const effectiveMode =
        mode ?? (info?.settings.mode === 'LOCAL_SERVER' ? 'generate' : 'manual')

      let targetConversation = conversations.find((c) => c.id === activeIdRef.current)
        ?? (selectedConversation?.id === activeIdRef.current ? selectedConversation : null)

      if (!targetConversation) {
        const autoTitle = content.replace(/\s+/g, ' ').slice(0, 48)
        targetConversation = await createConversation({ title: autoTitle })
        if (!targetConversation) return false
      }

      if (effectiveMode === 'manual') {
        setWorking(true)
        setError('')
        try {
          const res = await api<{ message: ChatMessage }>(
            `/chat/conversations/${targetConversation.id}/messages`,
            {
              method: 'POST',
              body: JSON.stringify({ content })
            }
          )
          setMessages((prev) => [...prev, res.message])
          setTotalMessages((current) => current + 1)
          setDraft((current) => current.trim() === content ? '' : current)
          await refreshConversations(searchQuery, archiveFilter)
          setStatus('Mensagem registrada na conversa (sem chamada de IA).')
          return true
        } catch (e) {
          setError(e instanceof Error ? e.message : 'Não foi possível salvar a mensagem.')
          return false
        } finally {
          setWorking(false)
        }
      }

      if (info?.settings.mode !== 'LOCAL_SERVER' || !info.settings.consent) {
        setError('Ative o modo LOCAL_SERVER nas configurações do Cat Chat antes de gerar.')
        return false
      }

      let modelToUse = targetConversation.model
      if (!modelToUse && info.settings.model) {
        const patched = await setConversationModel(targetConversation.id, info.settings.model)
        if (patched) modelToUse = info.settings.model
      }
      if (!modelToUse) {
        setError('Selecione um modelo para esta conversa antes de gerar.')
        return false
      }

      // If conversation still has default title and no messages yet, give it a meaningful title before generating
      if (
        messages.length === 0 &&
        (targetConversation.title === 'Nova conversa' ||
          targetConversation.title === 'New conversation')
      ) {
        const autoTitle = content.replace(/\s+/g, ' ').slice(0, 48)
        if (autoTitle) {
          await renameConversation(targetConversation.id, autoTitle)
        }
      }

      const requestId = crypto.randomUUID()
      const optimisticUser: ChatMessage = {
        id: `temp-${requestId}`,
        conversationId: targetConversation.id,
        position: messages.length + 1,
        role: 'user',
        content,
        model: '',
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString()
      }
      setMessages((prev) => [...prev, optimisticUser])
      const success = await consumeStream(
        targetConversation.id,
        `/chat/conversations/${targetConversation.id}/generate`,
        { requestId, consent: true, content },
        false
      )
      if (success) setDraft((current) => current.trim() === content ? '' : current)
      return success
    },
    [
      archiveFilter,
      busy,
      consumeStream,
      conversations,
      selectedConversation,
      createConversation,
      draft,
      info?.settings,
      messages.length,
      refreshConversations,
      renameConversation,
      searchQuery,
      setConversationModel,
      working
    ]
  )

  const retryLastUserMessage = useCallback(async () => {
    if (busy || working || !activeIdRef.current) return false
    if (info?.settings.mode !== 'LOCAL_SERVER' || !info.settings.consent) {
      setError('Ative o modo LOCAL_SERVER nas configurações do Cat Chat antes de gerar.')
      return false
    }
    const active = conversations.find((conversation) => conversation.id === activeIdRef.current)
      ?? (selectedConversation?.id === activeIdRef.current ? selectedConversation : null)
    if (!active?.model) {
      setError('Selecione um modelo para esta conversa antes de gerar.')
      return false
    }
    const requestId = crypto.randomUUID()
    return consumeStream(
      activeIdRef.current,
      `/chat/conversations/${activeIdRef.current}/generate`,
      { requestId, consent: true },
      false
    )
  }, [busy, consumeStream, conversations, selectedConversation, info?.settings, working])

  const regenerate = useCallback(async () => {
    if (busy || working || !activeIdRef.current) return false
    if (info?.settings.mode !== 'LOCAL_SERVER' || !info.settings.consent) {
      setError('Ative o modo LOCAL_SERVER nas configurações do Cat Chat antes de regenerar.')
      return false
    }
    if (messages.at(-1)?.role !== 'assistant') {
      setError('Apenas a última resposta do assistente pode ser regenerada.')
      return false
    }
    const active = conversations.find((conversation) => conversation.id === activeIdRef.current)
      ?? (selectedConversation?.id === activeIdRef.current ? selectedConversation : null)
    if (!active?.model) {
      setError('Selecione um modelo para esta conversa antes de gerar.')
      return false
    }
    const requestId = crypto.randomUUID()
    return consumeStream(
      activeIdRef.current,
      `/chat/conversations/${activeIdRef.current}/regenerate`,
      { requestId, consent: true },
      true
    )
  }, [busy, consumeStream, conversations, selectedConversation, info?.settings, messages, working])

  const exportConversation = useCallback(async (id: string, format: 'json' | 'markdown') => {
    setError('')
    try {
      const ext = format === 'markdown' ? 'md' : 'json'
      await download(`/chat/conversations/${id}/export?format=${format}`, `cat-chat-${id}.${ext}`)
      setStatus(`Conversa exportada em ${format === 'markdown' ? 'Markdown' : 'JSON'}.`)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Falha ao exportar conversa.')
    }
  }, [])

  const exportAllPersistent = useCallback(async () => {
    setError('')
    try {
      await download('/chat/export', 'cat-chat-backup.json')
      setStatus('Backup das conversas persistentes exportado.')
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Falha ao exportar backup do chat.')
    }
  }, [])

  const importPersistent = useCallback(async (file: File) => {
    if (busy || working) return
    setWorking(true)
    setError('')
    try {
      if (file.size > 64 * 1024 * 1024) throw new Error('Backup do Cat Chat excede 64 MiB.')
      const text = await file.text()
      JSON.parse(text) // Fail before submitting invalid JSON; server validates every field.
      const result = await api<{ importedConversations: number; importedMessages: number }>('/chat/import', {
        method: 'POST', body: text })
      await refreshConversations(searchQuery, archiveFilter)
      setStatus(`Importação concluída: ${result.importedConversations} conversa(s), ${result.importedMessages} mensagem(ns). Dados anteriores preservados.`)
    } catch (error) { setError(error instanceof Error ? error.message : 'Falha ao importar backup do Cat Chat.') }
    finally { setWorking(false) }
  }, [archiveFilter, busy, refreshConversations, searchQuery, working])

  const openLateral = useCallback(() => {
    ai.setOpen(false)
    setExpandedOpen(false)
    setLateralOpen(true)
  }, [ai])

  const closeLateral = useCallback(() => {
    if (activeOperation.current && !expandedOpen) {
      cancel()
    }
    setLateralOpen(false)
  }, [cancel, expandedOpen])

  const toggleLateral = useCallback(() => {
    if (expandedOpen) {
      setExpandedOpen(false)
      setLateralOpen(true)
      return
    }
    if (lateralOpen) {
      closeLateral()
    } else {
      ai.setOpen(false)
      setLateralOpen(true)
    }
  }, [ai, closeLateral, expandedOpen, lateralOpen])

  const openExpanded = useCallback(() => {
    ai.setOpen(false)
    setLateralOpen(false)
    setExpandedOpen(true)
    onEnterExpanded?.()
  }, [ai, onEnterExpanded])

  const collapseToLateral = useCallback(() => {
    setExpandedOpen(false)
    ai.setOpen(false)
    setLateralOpen(true)
  }, [ai])

  const exitExpanded = useCallback(() => {
    setExpandedOpen(false)
  }, [])

  const openSettings = useCallback(() => {
    void refreshSettings()
    onOpenSettings?.()
  }, [onOpenSettings, refreshSettings])
  const openChatPreferences = useCallback(() => {
    setAsideView('settings'); setPreferencesOpen(true); void refreshSettings()
  }, [refreshSettings])
  const closeChatPreferences = useCallback(() => setPreferencesOpen(false), [])

  const activeConversation = conversations.find((c) => c.id === activeId)
    ?? (selectedConversation?.id === activeId ? selectedConversation : null)

  const value: ChatContextValue = {
    lateralOpen,
    expandedOpen,
    openLateral,
    closeLateral,
    toggleLateral,
    openExpanded,
    collapseToLateral,
    exitExpanded,
    openSettings,
    asideView,
    setAsideView,
    preferencesOpen,
    openChatPreferences,
    closeChatPreferences,
    runtimeStatus,
    updateRuntimeStatus,
    probeRuntime,
    profileInfo,
    profileRevision,
    loadModelProfile,
    acceptProfile,
    refreshAfterModelChange,
    info,
    installedModels,
    conversations,
    totalConversations,
    totalMessages,
    messageOffset,
    loadMoreConversations,
    loadEarlierMessages,
    activeId,
    activeConversation,
    messages,
    searchQuery,
    setSearchQuery,
    archiveFilter,
    setArchiveFilter,
    draft,
    setDraft,
    preferredStorage,
    setPreferredStorage,
    busy,
    regenerating,
    streamingText,
    omittedMessages,
    loadingList,
    loadingMessages,
    working,
    error,
    setError,
    status,
    setStatus,
    refreshSettings,
    saveSettings,
    probeModels,
    refreshConversations,
    createConversation,
    selectConversation,
    renameConversation,
    setConversationModel,
    setConversationArchived,
    deleteConversation,
    sourcePreview,
    setSourcePreview,
    sendMessage,
    retryLastUserMessage,
    regenerate,
    cancel,
    exportConversation,
    exportAllPersistent,
    importPersistent
  }

  return (
    <ChatContext.Provider value={value}>
      {children}
      {preferencesOpen && <AsyncFeature loader={loadPreferences} label="Opções do Cat Chat">
        {(Preferences) => <Preferences />}
      </AsyncFeature>}
      {lateralOpen && !expandedOpen && (
        <AsyncFeature loader={loadLateral} label="Cat Chat">
          {(Lateral) => <Lateral />}
        </AsyncFeature>
      )}
    </ChatContext.Provider>
  )
}
