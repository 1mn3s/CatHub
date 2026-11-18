import { AppError } from '../../http/errors.js'
import { OllamaAdapter } from '../ai/ollama.js'
import { approvedEndpoint, approvedEndpoints } from '../ai/validation.js'
import { AIError, MAX_RESPONSE } from '../ai/types.js'
import type { AISettings, ProviderAdapter } from '../ai/types.js'
import { ChatRepository } from './repository.js'
import { MAX_MESSAGES } from './types.js'
import type { ChatEvent, GenerationInput, Message, PageQuery } from './types.js'
import * as v from './validation.js'
import { createModelManager } from '../runtime/model-manager.js'
import { validateChatBackup } from './backup.js'
import { runtimeCheck, RuntimeConnectionError } from '../runtime/connection.js'

export class ChatService {
  private active = new Map<string, { conversationId: string; requestId: string; controller: AbortController }>()
  readonly modelManager
  constructor(private repo: ChatRepository, private adapter: ProviderAdapter = new OllamaAdapter()) {
    this.modelManager = createModelManager('chat', {
      readSettings: (uid) => ({ ...repo.settings(uid), historyEnabled: false }),
      writeSettings: (uid, value) => repo.configure(uid, { ...repo.settings(uid), model: value.model })
    })
  }
  settings(uid: string) {
    return { settings: this.repo.settings(uid), endpoints: approvedEndpoints(), provider: 'ollama',
      supportedModes: ['OFF', 'LOCAL_SERVER'] }
  }
  async models(uid: string, signal: AbortSignal) {
    const settings = this.repo.settings(uid)
    if (settings.mode !== 'LOCAL_SERVER' || !settings.consent)
      throw new AppError('Chat AI is OFF; no provider contacted', 409)
    approvedEndpoint(settings.endpoint)
    const deadline = AbortSignal.timeout(10000)
    try {
      const combined = AbortSignal.any([signal, deadline])
      return await runtimeCheck('/api/tags', combined, () => this.adapter.models(settings.endpoint, combined))
    } catch (error) {
      throw new AppError(error instanceof RuntimeConnectionError ? error.message : 'Não foi possível listar os modelos do Ollama. Verifique o runtime no gerenciador.', 409)
    }
  }
  configure(uid: string, input: unknown) {
    const settings = v.settings(input)
    this.modelManager.cancelModels(uid)
    this.active.get(uid)?.controller.abort(new AIError('CANCELLED', 'Chat configuration changed'))
    this.repo.configure(uid, settings)
    return this.settings(uid)
  }
  private unlocked(uid: string, id: string) {
    this.repo.get(uid, id)
    if (this.active.get(uid)?.conversationId === id) throw new AppError('Conversation is generating', 409)
  }
  create(uid: string, input: unknown) {
    const data = v.create(input), settings = this.repo.settings(uid)
    if (data.storage === 'persistent' && !settings.persistenceEnabled)
      throw new AppError('Enable chat persistence explicitly first', 409)
    return this.repo.create(uid, data.title, data.model ?? settings.model, data.storage)
  }
  list(uid: string, query: PageQuery) { return this.repo.list(uid, query) }
  get(uid: string, id: string) { return this.repo.get(uid, id).conversation }
  messages(uid: string, id: string, query: PageQuery) {
    const rows = this.repo.get(uid, id).messages
    return { messages: rows.slice(query.offset, query.offset + query.limit), total: rows.length,
      limit: query.limit, offset: query.offset }
  }
  patch(uid: string, id: string, input: unknown) {
    this.unlocked(uid, id)
    return this.repo.update(uid, id, v.patch(input))
  }
  delete(uid: string, id: string) {
    this.repo.get(uid, id)
    this.active.get(uid)?.conversationId === id &&
      this.active.get(uid)!.controller.abort(new AIError('CANCELLED', 'Conversation deleted'))
    this.repo.delete(uid, id)
  }
  private writable(uid: string, id: string) {
    const thread = this.repo.get(uid, id)
    if (thread.conversation.archived) throw new AppError('Conversation is archived', 409)
    if (thread.conversation.storage === 'persistent' && !this.repo.settings(uid).persistenceEnabled)
      throw new AppError('Persistence disabled; use a temporary conversation', 409)
    return thread
  }
  append(uid: string, id: string, input: unknown) {
    this.unlocked(uid, id)
    this.writable(uid, id)
    return this.repo.append(uid, id, 'user', v.message(input))
  }
  cancel(uid: string, id: string, requestId: string) {
    this.repo.get(uid, id)
    const operation = this.active.get(uid)
    if (!operation || operation.conversationId !== id || operation.requestId !== requestId)
      throw new AppError('Generation not found', 404)
    operation.controller.abort(new AIError('CANCELLED', 'Generation cancelled'))
  }
  start(uid: string, id: string, input: GenerationInput, regenerate = false) {
    const thread = this.writable(uid, id), settings = this.repo.settings(uid)
    if (settings.mode !== 'LOCAL_SERVER' || !settings.consent)
      throw new AppError('Chat AI is OFF; no provider contacted', 409)
    approvedEndpoint(settings.endpoint)
    const model = thread.conversation.model
    if (!model) throw new AppError('Select a conversation model', 400)
    if (this.active.has(uid)) throw new AppError('One active chat generation per owner', 409)
    let replaceId: string | undefined
    const history = [...thread.messages]
    if (regenerate) {
      if (history.at(-1)?.role !== 'assistant') throw new AppError('No final assistant answer to regenerate', 409)
      replaceId = history.pop()!.id
    } else if (input.content !== undefined) {
      if (history.length >= MAX_MESSAGES - 1) throw new AppError('No room for an exchange', 409)
      history.push(this.repo.append(uid, id, 'user', input.content))
    }
    if (history.at(-1)?.role !== 'user') throw new AppError('Save a user message first', 409)
    if (history.length >= MAX_MESSAGES) throw new AppError('Message limit (1000)', 409)
    // Preserve the latest user message; include whole previous messages within the transport budget.
    const context: Message[] = []
    let chars = 0
    for (let i = history.length - 1; i >= 0 && context.length < 12; i--) {
      if (chars + history[i].content.length > 12000) break
      context.unshift(history[i]); chars += history[i].content.length
    }
    // Do not send a detached assistant turn if its preceding user was omitted.
    while (context[0]?.role === 'assistant') context.shift()
    const controller = new AbortController()
    this.active.set(uid, { conversationId: id, requestId: input.requestId, controller })
    const rawTimeout = Number(process.env.CATSTUDY_AI_TIMEOUT_MS || 60000)
    const timeout = Number.isFinite(rawTimeout) ? Math.max(50, Math.min(rawTimeout, 120000)) : 60000
    const timer = setTimeout(() => controller.abort(new AIError('TIMEOUT', 'Generation timed out')), timeout)
    const dispose = () => {
      clearTimeout(timer)
      if (this.active.get(uid)?.controller === controller) this.active.delete(uid)
    }
    const cancel = () => controller.abort(new AIError('CANCELLED', 'Generation cancelled'))
    const adapter = this.adapter, repo = this.repo
    const value: AISettings = { ...settings, model, historyEnabled: false }
    async function* output(): AsyncGenerator<ChatEvent> {
      let response = ''
      try {
        controller.signal.throwIfAborted()
        yield { type: 'start', requestId: input.requestId, conversationId: id, model,
          omittedMessages: history.length - context.length }
        const installed = await adapter.models(settings.endpoint, controller.signal)
        if (!installed.some((m) => m.name === model)) throw new AIError('MODEL', 'Local model is not installed or allowed')
        for await (const token of adapter.generate(value, { requestId: input.requestId,
          action: 'chat', selection: '', language: 'português',
          messages: context.map(({ role, content }) => ({ role, content })) }, controller.signal)) {
          controller.signal.throwIfAborted()
          if (response.length + token.length > MAX_RESPONSE) throw new AIError('LIMIT', 'Answer exceeds 16000 characters')
          response += token
          if (token) yield { type: 'token', text: token }
        }
        controller.signal.throwIfAborted()
        if (!response.trim()) throw new AIError('EMPTY', 'Empty answer')
        const message = repo.append(uid, id, 'assistant', response, model, replaceId)
        yield { type: 'done', message }
      } catch (error) {
        const cause: unknown = controller.signal.aborted ? controller.signal.reason : error
        const safe = cause instanceof AIError ? cause : cause instanceof AppError
          ? new AIError('STORAGE', 'Unable to save the answer; export or free chat capacity and retry')
          : new AIError('UNAVAILABLE', 'Local provider unavailable')
        yield { type: 'error', code: safe.code, error: safe.message }
      } finally { dispose() }
    }
    return { output: output(), cancel, dispose, signal: controller.signal }
  }
  exportConversation(uid: string, id: string, format: string) {
    const { conversation, messages } = this.repo.get(uid, id)
    if (format === 'json') return { format: 'cat-chat-conversation', version: 1,
      exportedAt: new Date().toISOString(), conversation, messages }
    if (format !== 'markdown') throw new AppError('format must be json or markdown', 400)
    // This is a text artifact; consumers must sanitize Markdown/HTML before rendering.
    return `# ${conversation.title.replace(/[\r\n]/g, ' ')}\n\n` +
      messages.map((m) => `## ${m.role === 'user' ? 'User' : 'Assistant'}${m.model ? ` (${m.model})` : ''}\n\n${m.content}\n`).join('\n')
  }
  exportAll(uid: string) {
    return { format: 'cat-chat-backup', version: 1, exportedAt: new Date().toISOString(),
      conversations: this.repo.exportPersistent(uid) }
  }
  importAll(uid: string, input: unknown) {
    if (!this.repo.settings(uid).persistenceEnabled)
      throw new AppError('Ative explicitamente a persistência do Cat Chat antes de importar', 409)
    if (this.active.has(uid)) throw new AppError('Aguarde ou cancele a geração antes de importar', 409)
    const rows = validateChatBackup(input)
    return this.repo.importPersistent(uid, rows)
  }
}
