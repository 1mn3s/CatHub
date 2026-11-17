import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { api, download } from '../../api'
import { AsyncFeature } from '../../components/AsyncFeature'
import { useAI } from '../ai/AIContext'
import type {
  ArchiveFilter,
  ChatMessage,
  ChatSettings,
  ChatSettingsInfo,
  ChatStreamEvent,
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
  info: ChatSettingsInfo | null
  installedModels: { name: string; size: number }[]
  conversations: Conversation[]
  totalConversations: number
  activeId: string | null
  activeConversation: Conversation | null
  messages: ChatMessage[]
  searchQuery: string
  setSearchQuery: (q: string) => void
  archiveFilter: ArchiveFilter
  setArchiveFilter: (filter: ArchiveFilter) => void
  draft: string
  setDraft: (value: string) => void
  sendConsent: boolean
  setSendConsent: (value: boolean) => void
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
  sendMessage: (mode?: 'generate' | 'manual') => Promise<boolean>
  retryLastUserMessage: () => Promise<boolean>
  regenerate: () => Promise<boolean>
  cancel: () => void
  exportConversation: (id: string, format: 'json' | 'markdown') => Promise<void>
  exportAllPersistent: () => Promise<void>
}

const ChatContext = createContext<ChatContextValue | null>(null)

const loadLateral = () =>
  import('./CatChatLateral').then((m) => ({ default: m.CatChatLateral }))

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
  const [installedModels, setInstalledModels] = useState<{ name: string; size: number }[]>([])
  const [conversations, setConversations] = useState<Conversation[]>([])
  const [totalConversations, setTotalConversations] = useState(0)
  const [activeId, setActiveId] = useState<string | null>(null)
  const [messages, setMessages] = useState<ChatMessage[]>([])
  const [searchQuery, setSearchQuery] = useState('')
  const [archiveFilter, setArchiveFilter] = useState<ArchiveFilter>('false')
  const [draft, setDraft] = useState('')
  const [sendConsent, setSendConsent] = useState(false)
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

  const activeOperation = useRef<{
    requestId: string
    conversationId: string
    controller: AbortController
  } | null>(null)
  const initialized = useRef(false)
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
    },
    []
  )

  const refreshSettings = useCallback(async () => {
    try {
      const data = await api<ChatSettingsInfo>('/chat/settings')
      setInfo(data)
      setPreferredStorage(data.settings.persistenceEnabled ? 'persistent' : 'temporary')
      return data
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Não foi possível carregar a configuração do Cat Chat.')
      return null
    }
  }, [])

  const loadMessages = useCallback(async (conversationId: string) => {
    setLoadingMessages(true)
    try {
      const page = await api<MessagePage>(
        `/chat/conversations/${conversationId}/messages?limit=100&offset=0`
      )
      if (activeIdRef.current === conversationId) {
        setMessages(page.messages)
      }
      return page.messages
    } catch (e) {
      if (activeIdRef.current === conversationId) {
        setError(e instanceof Error ? e.message : 'Falha ao carregar mensagens.')
      }
      return []
    } finally {
      if (activeIdRef.current === conversationId) {
        setLoadingMessages(false)
      }
    }
  }, [])

  const refreshConversations = useCallback(
    async (q = searchQuery, archived = archiveFilter) => {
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
        setConversations(data.conversations)
        setTotalConversations(data.total)
        return data.conversations
      } catch (e) {
        setError(e instanceof Error ? e.message : 'Falha ao listar conversas.')
        return []
      } finally {
        setLoadingList(false)
      }
    },
    [searchQuery, archiveFilter]
  )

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
          await loadMessages(list[0].id)
        }
      })()
    }
  }, [isVisible, refreshSettings, refreshConversations, loadMessages])

  useEffect(() => {
    if (!initialized.current || !isVisible) return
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
      setWorking(true)
      setError('')
      try {
        if (activeOperation.current) cancel()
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
        setInfo(updated)
        setPreferredStorage(updated.settings.persistenceEnabled ? 'persistent' : 'temporary')
        if (updated.settings.mode === 'OFF') {
          setInstalledModels([])
          setSendConsent(false)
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
    [cancel]
  )

  const probeModels = useCallback(async () => {
    setWorking(true)
    setError('')
    try {
      const res = await api<{ models: { name: string; size: number }[] }>('/chat/models')
      setInstalledModels(res.models)
      if (!res.models.length) {
        setError('Nenhum modelo local encontrado no runtime. Use IA · Modelos para baixar um modelo.')
      } else {
        setStatus(`${res.models.length} modelo(s) disponível(is) no runtime local.`)
      }
      return res.models.map((m) => m.name)
    } catch (e) {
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
      activeIdRef.current = id
      setActiveId(id)
      setError('')
      setStatus('')
      await loadMessages(id)
    },
    [cancel, loadMessages]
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
        setConversations((prev) => [created, ...prev.filter((c) => c.id !== created.id)])
        setTotalConversations((prev) => prev + 1)
        activeIdRef.current = created.id
        setActiveId(created.id)
        setMessages([])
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
          if (next) {
            await loadMessages(next)
          } else {
            setMessages([])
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

        const reader = response.body.getReader()
        const decoder = new TextDecoder()
        let buffer = ''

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
              const event = JSON.parse(line) as ChatStreamEvent
              if (activeOperation.current?.requestId !== requestId) return false
              if (event.type === 'start') {
                setOmittedMessages(event.omittedMessages)
                setStatus(`Gerando com ${event.model}…`)
              } else if (event.type === 'token') {
                accumulated += event.text
                setStreamingText(accumulated)
                setStatus('Recebendo resposta em streaming…')
              } else if (event.type === 'done') {
                completedMessage = event.message
              } else if (event.type === 'error') {
                streamError = event.error || 'Geração interrompida.'
              }
            }
            if (chunk.done) break
          }
        } finally {
          await reader.cancel().catch(() => {})
          reader.releaseLock()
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

      let targetConversation =
        conversations.find((c) => c.id === activeIdRef.current) ?? null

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
          setDraft('')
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
      if (!sendConsent) {
        setError('Marque a autorização de envio para gerar a resposta.')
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
      setDraft('')

      return consumeStream(
        targetConversation.id,
        `/chat/conversations/${targetConversation.id}/generate`,
        { requestId, consent: true, content },
        false
      )
    },
    [
      archiveFilter,
      busy,
      consumeStream,
      conversations,
      createConversation,
      draft,
      info?.settings,
      messages.length,
      refreshConversations,
      renameConversation,
      searchQuery,
      sendConsent,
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
    if (!sendConsent) {
      setError('Marque a autorização de envio para gerar a resposta.')
      return false
    }
    const requestId = crypto.randomUUID()
    return consumeStream(
      activeIdRef.current,
      `/chat/conversations/${activeIdRef.current}/generate`,
      { requestId, consent: true },
      false
    )
  }, [busy, consumeStream, info?.settings, sendConsent, working])

  const regenerate = useCallback(async () => {
    if (busy || working || !activeIdRef.current) return false
    if (info?.settings.mode !== 'LOCAL_SERVER' || !info.settings.consent) {
      setError('Ative o modo LOCAL_SERVER nas configurações do Cat Chat antes de regenerar.')
      return false
    }
    if (!sendConsent) {
      setError('Marque a autorização de envio na caixa de mensagem para regenerar.')
      return false
    }
    if (messages.at(-1)?.role !== 'assistant') {
      setError('Apenas a última resposta do assistente pode ser regenerada.')
      return false
    }
    const requestId = crypto.randomUUID()
    return consumeStream(
      activeIdRef.current,
      `/chat/conversations/${activeIdRef.current}/regenerate`,
      { requestId, consent: true },
      true
    )
  }, [busy, consumeStream, info?.settings, messages, sendConsent, working])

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

  const activeConversation = conversations.find((c) => c.id === activeId) ?? null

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
    info,
    installedModels,
    conversations,
    totalConversations,
    activeId,
    activeConversation,
    messages,
    searchQuery,
    setSearchQuery,
    archiveFilter,
    setArchiveFilter,
    draft,
    setDraft,
    sendConsent,
    setSendConsent,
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
    sendMessage,
    retryLastUserMessage,
    regenerate,
    cancel,
    exportConversation,
    exportAllPersistent
  }

  return (
    <ChatContext.Provider value={value}>
      {children}
      {lateralOpen && !expandedOpen && (
        <AsyncFeature loader={loadLateral} label="Cat Chat">
          {(Lateral) => <Lateral />}
        </AsyncFeature>
      )}
    </ChatContext.Provider>
  )
}
