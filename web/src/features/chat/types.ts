export type ChatMode = 'OFF' | 'LOCAL_SERVER'

export type ChatSettings = {
  mode: ChatMode
  endpoint: string
  model: string
  consent: boolean
  persistenceEnabled: boolean
}

export type ChatSettingsInfo = {
  settings: ChatSettings
  endpoints: string[]
  provider: string
  supportedModes: ChatMode[]
}

export type ConversationStorage = 'temporary' | 'persistent'

export type Conversation = {
  id: string
  title: string
  model: string
  archived: boolean
  storage: ConversationStorage
  createdAt: string
  updatedAt: string
}

export type ChatMessage = {
  id: string
  conversationId: string
  position: number
  role: 'user' | 'assistant'
  content: string
  model: string
  createdAt: string
  updatedAt: string
}

export type ArchiveFilter = 'false' | 'true' | 'all'

export type ConversationPage = {
  conversations: Conversation[]
  total: number
  limit: number
  offset: number
}

export type MessagePage = {
  messages: ChatMessage[]
  total: number
  limit: number
  offset: number
}

export type ChatStreamEvent =
  | {
      type: 'start'
      requestId: string
      conversationId: string
      model: string
      omittedMessages: number
    }
  | { type: 'token'; text: string }
  | { type: 'done'; message: ChatMessage }
  | { type: 'error'; code: string; error: string }
