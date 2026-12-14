import type {SourceReference} from '../knowledge-sources/contracts.js'
export type ChatSettings = {
  mode: 'OFF' | 'LOCAL_SERVER'
  endpoint: string
  model: string
  consent: boolean
  persistenceEnabled: boolean
}
export type Conversation = {
  id: string
  title: string
  model: string
  archived: boolean
  storage: 'temporary' | 'persistent'
  createdAt: string
  updatedAt: string
}
export type Message = {
  sources?: SourceReference[]
  id: string
  conversationId: string
  position: number
  role: 'user' | 'assistant'
  content: string
  model: string
  createdAt: string
  updatedAt: string
}
export type Thread = { owner: string; conversation: Conversation; messages: Message[] }
export type PageQuery = { limit: number; offset: number; q: string; archived: 'all' | 'true' | 'false' }
export type GenerationInput = { requestId: string; consent: true; content?: string; sourceApproval?:string }
export type ChatEvent =
  | { type: 'start'; requestId: string; conversationId: string; model: string; omittedMessages: number }
  | { type: 'token'; text: string }
  | { type: 'done'; message: Message }
  | { type: 'error'; code: string; error: string }
export const MAX_MESSAGES = 1000
