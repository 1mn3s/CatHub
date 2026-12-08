export type AIMode = 'OFF' | 'GEMINI' | 'CLOUD' | 'BROWSER' | 'LOCAL_SERVER' | 'EXTERNAL'
export type AISettings = {
  mode: AIMode
  endpoint: string
  model: string
  consent: boolean
  historyEnabled: boolean
}
export type Message = { role: 'user' | 'assistant'; content: string }
export type Model = { name: string; size: number }
export type Action = 'chat' | 'correct' | 'summarize' | 'explain' | 'translate'
export type ChatSource = {
  web?: { readStatus: 'page' | 'snippet'; retrievedAt: string }
  citations?: NotebookCitation[]
  id: string
  title: string
  snippet: string
  origin: 'attached' | 'rag' | 'web'
  url?: string
  pageId?: string
  retrieval?: {
    query: string; terms: string[]; searchedCharacters: number; occurrences: number
    totalPassages: number; includedPassages: number; matchedPages: number[]
    pageNumbersAvailable: boolean; incomplete: boolean
    omittedDocuments?: number
    relevance?: number
    locations: Array<{ start: number; end: number; page?: number; line: number; reference?: string }>
  }
}
export type NotebookCitation = {
  id: string; sourceId: string; url: string; start: number; end: number; revision: number
  page: number | null; line: number; quote?: string
}
export type NotebookAnalysisMode = 'question' | 'summary' | 'compare'
export type NotebookMaterial = 'answer' | 'note' | 'table' | 'questions' | 'flashcards'
export type ChatAttachment = {
  name: string
  content: string
}
export type PromptMode = 'standard' | 'coding' | 'unrestricted' | 'tutor'
export type KeepAliveOption = '0' | '5m' | '15m' | '30m'
export type ModelProfile = {
  promptMode: PromptMode
  keepAlive: KeepAliveOption
  temperature: number
  topP: number
  repeatPenalty: number
  numCtx: number
  numPredict: number
  think: boolean
  systemPrompt: string
}
export const defaultModelProfile = (): ModelProfile => ({
  promptMode: 'standard',
  keepAlive: '5m',
  temperature: 0.55,
  topP: 0.9,
  repeatPenalty: 1.15,
  numCtx: 4096,
  numPredict: 2048,
  think: false,
  systemPrompt: ''
})
export type ConversationSummary = {
  notebookId?: string | null
  id: string
  title: string
  model: string
  archived: boolean
  createdAt: string
  updatedAt: string
  messageCount: number
}
export type ConversationMessage = {
  id: string
  role: 'user' | 'assistant'
  content: string
  model: string
  createdAt: string
  sources: ChatSource[]
}
export type ConversationDetail = ConversationSummary & {
  messages: ConversationMessage[]
}
export type ChatInput = {
  notebookId?: string
  /** Internal coverage disclosure; never accepted from the request body. */
  notebookNotice?: string
  notebookAnalysis?: NotebookAnalysisMode
  notebookMaterial?: NotebookMaterial
  notebookBasedOn?: number
  /** Original saved assistant answer, resolved by the server. */
  notebookBaseText?: string
  /** Internal map/reduce instructions; not accepted from HTTP clients. */
  notebookTask?: string
  requestId: string
  messages: Message[]
  action: Action
  selection: string
  language: string
  conversationId?: string
  sourcePageIds?: string[]
  useLibraryRag?: boolean
  useWebSearch?: boolean
  deepResearch?: boolean
  attachments?: ChatAttachment[]
  images?: string[]
  promptModeOverride?: PromptMode
  regenerate?: boolean
}
export type GenerateContext = {
  localResearch?: boolean
  profile: ModelProfile
  sources: ChatSource[]
  onActivity?: () => void
}
export interface ProviderAdapter {
  readonly id: string
  models(endpoint: string, signal: AbortSignal): Promise<Model[]>
  generate(
    settings: AISettings,
    input: ChatInput,
    signal: AbortSignal,
    context?: GenerateContext
  ): AsyncIterable<string>
}
export class AIError extends Error {
  constructor(
    readonly code: string,
    message: string
  ) {
    super(message)
  }
}
export { MAX_RESPONSE, MAX_DEEP_RESEARCH_RESPONSE } from './response-limits.js'
