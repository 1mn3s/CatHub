export type AIMode = 'OFF' | 'BROWSER' | 'LOCAL_SERVER' | 'EXTERNAL'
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
export type ChatInput = {
  sourceContext?: string
  sourceGuard?: string
  requestId: string
  messages: Message[]
  action: Action
  selection: string
  language: string
  purpose?: 'general-chat'
  runtimeOptions?: { think?: boolean | string; contextTokens: number; keepAliveSeconds: number }
}
export interface ProviderAdapter {
  readonly id: string
  models(endpoint: string, signal: AbortSignal): Promise<Model[]>
  generate(settings: AISettings, input: ChatInput, signal: AbortSignal): AsyncIterable<string>
  details?(endpoint: string, model: string, signal: AbortSignal): Promise<ModelDetails>
  unload?(endpoint: string, model: string, signal: AbortSignal): Promise<void>
}
export type ModelDetails = { thinkingValues: (boolean | string)[]; thinkingDefault: boolean | string | null
  contextLength: number | null; kvBytesPerToken: number | null }
export class AIError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly httpStatus?: number
  ) {
    super(message)
  }
}
export const MAX_RESPONSE = 16000
