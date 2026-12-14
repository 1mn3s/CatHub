import { sourceContext,SOURCE_GUARD,citations } from '../knowledge-sources/contracts.js'
import type {SourceReference} from '../knowledge-sources/contracts.js'
import { AppError } from '../../http/errors.js'
import { OllamaAdapter } from '../ai/ollama.js'
import { approvedEndpoint, approvedEndpoints } from '../ai/validation.js'
import { AIError, MAX_RESPONSE } from '../ai/types.js'
import type { AISettings, ProviderAdapter } from '../ai/types.js'
import { ChatRepository } from './repository.js'
import { MAX_MESSAGES } from './types.js'
import type { ChatEvent, GenerationInput, PageQuery } from './types.js'
import * as v from './validation.js'
import { createModelManager } from '../runtime/model-manager.js'
import { validateChatBackup } from './backup.js'
import { runtimeCheck, RuntimeConnectionError } from '../runtime/connection.js'
import { conversationContext, validateProfile, profileOptions } from './model-profile.js'

export class ChatService {
  private active = new Map<string, { conversationId: string; requestId: string; controller: AbortController; storage: 'temporary' | 'persistent' }>()
  readonly modelManager
  constructor(private repo: ChatRepository, private adapter: ProviderAdapter = new OllamaAdapter(), private knowledge?:{approved:(uid:string,approval:unknown)=>SourceReference[]}) {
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
    const previous = this.repo.settings(uid)
    const authorizationChanged = previous.mode !== settings.mode || previous.endpoint !== settings.endpoint || previous.consent !== settings.consent
    const active = this.active.get(uid)
    const persistenceRevoked = previous.persistenceEnabled && !settings.persistenceEnabled && active?.storage === 'persistent'
    if (authorizationChanged) this.modelManager.cancelModels(uid)
    if (authorizationChanged || persistenceRevoked)
      active?.controller.abort(new AIError('CANCELLED', 'Autorização/configuração do Chat alterada'))
    this.repo.configure(uid, settings)
    return this.settings(uid)
  }
  private async profileModel(uid: string, input: unknown, signal: AbortSignal) {
    const data = v.object(input, ['model']), model = v.model(data.model)
    if (!model) throw new AppError('Selecione um modelo instalado', 400)
    const settings = this.modelManager.authorize(uid)
    const combined = AbortSignal.any([signal, AbortSignal.timeout(10000)])
    const models = await this.adapter.models(settings.endpoint, combined)
    const installed = models.find((m) => m.name === model)
    if (!installed) throw new AppError('Modelo não instalado neste runtime', 404)
    if (!this.adapter.details) throw new AppError('Provedor não oferece metadados de capacidades', 409)
    const details = await this.adapter.details(settings.endpoint, model, combined)
    if (this.modelManager.authorize(uid).endpoint !== settings.endpoint) throw new AppError('O runtime mudou; consulte novamente', 409)
    return { model, endpoint: settings.endpoint, size: installed.size, details }
  }
  async modelProfile(uid: string, input: unknown, signal: AbortSignal) {
    try {
      const value = await this.profileModel(uid, input, signal)
      const profile = this.repo.modelProfile(uid, value.endpoint, value.model)
      return { ...value, profile }
    } catch (error) {
      if (error instanceof AppError) throw error
      throw new AppError('Não foi possível consultar /api/show. Confira o runtime e tente novamente.', 409)
    }
  }
  async saveProfile(uid: string, input: unknown, signal: AbortSignal) {
    const body = v.object(input, ['model', 'profile'])
    const profile = validateProfile(body.profile)
    const value = await this.modelProfile(uid, { model: body.model }, signal)
    const estimate = profileOptions(profile, value.details, value.size)
    // In-flight generations keep their captured profile. A saved preference
    // applies on the next send; it is not a revocation of runtime consent.
    this.repo.saveModelProfile(uid, value.endpoint, value.model, profile)
    return { ...value, profile, estimate }
  }
  async unloadModel(uid: string, input: unknown, signal: AbortSignal) {
    const body = v.object(input, ['model', 'confirm'])
    if (body.confirm !== true) throw new AppError('Confirme a liberação do modelo compartilhado', 400)
    if (this.active.has(uid)) throw new AppError('Cancele a geração antes de liberar memória', 409)
    const value = await this.modelProfile(uid, { model: body.model }, signal)
    if (this.active.has(uid)) throw new AppError('Cancele a geração antes de liberar memória', 409)
    if (!this.adapter.unload) throw new AppError('Provedor não suporta liberação explícita', 409)
    try { await this.adapter.unload(value.endpoint, value.model, AbortSignal.any([signal, AbortSignal.timeout(10000)])) }
    catch { throw new AppError('O Ollama não confirmou a liberação. Verifique o runtime.', 409) }
    return { ok: true }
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
    if(input.sourceApproval&&!this.knowledge)throw new AppError('Fontes indisponiveis neste servico',409)
    const sources = input.sourceApproval ? this.knowledge!.approved(uid,input.sourceApproval) : []
    const knowledgeContext = sources.length ? sourceContext(sources) : undefined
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
    const profile = this.repo.modelProfile(uid, settings.endpoint, model)
    const context = conversationContext(history, profile, knowledgeContext ? Buffer.byteLength(knowledgeContext+SOURCE_GUARD)+64 : 0)
    const controller = new AbortController()
    this.active.set(uid, { conversationId: id, requestId: input.requestId, controller, storage: thread.conversation.storage })
    const rawTimeout = Number(process.env.CATSTUDY_AI_TIMEOUT_MS || 60000)
    const timeout = Number.isFinite(rawTimeout) ? Math.max(50, Math.min(rawTimeout, 120000)) : 60000
    const timer = setTimeout(() => controller.abort(new AIError('TIMEOUT', 'Generation timed out')), timeout)
    const dispose = () => {
      clearTimeout(timer)
      if (this.active.get(uid)?.controller === controller) this.active.delete(uid)
    }
    const cancel = () => controller.abort(new AIError('CANCELLED', 'Generation cancelled'))
    const adapter = this.adapter, repo = this.repo, knowledge=this.knowledge
    const value: AISettings = { ...settings, model, historyEnabled: false }
    async function* output(): AsyncGenerator<ChatEvent> {
      let response = ''
      try {
        controller.signal.throwIfAborted()
        yield { type: 'start', requestId: input.requestId, conversationId: id, model,
          omittedMessages: history.length - context.length }
        const installed = await adapter.models(settings.endpoint, controller.signal)
        if (!installed.some((m) => m.name === model)) throw new AIError('MODEL', 'Local model is not installed or allowed')
        let options
        if (adapter.details) {
          const details = await adapter.details(settings.endpoint, model, controller.signal)
          try { options = profileOptions(profile, details, installed.find((m) => m.name === model)!.size).options }
          catch (error) { throw new AIError('CONFIGURATION', error instanceof AppError ? error.message : 'Perfil incompatível com o modelo') }
        } else {
          if (profile.thinking !== 'auto' || profile.contextTokens > 4096 || profile.keepAliveSeconds > 0)
            throw new AIError('CONFIGURATION', 'Provedor sem metadados para aplicar este perfil')
          options = { contextTokens: profile.contextTokens, keepAliveSeconds: profile.keepAliveSeconds }
        }
        if(input.sourceApproval)knowledge!.approved(uid,input.sourceApproval)
        for await (const token of adapter.generate(value, { requestId: input.requestId,
          action: 'chat', selection: '', language: 'português',
          purpose: 'general-chat', runtimeOptions: options,
          ...(knowledgeContext?{sourceContext:knowledgeContext,sourceGuard:SOURCE_GUARD}:{}),
          messages: context.map(({ role, content }) => ({ role, content })) }, controller.signal)) {
          controller.signal.throwIfAborted()
          if (response.length + token.length > MAX_RESPONSE) throw new AIError('LIMIT', 'Answer exceeds 16000 characters')
          response += token
          if (token) yield { type: 'token', text: token }
        }
        controller.signal.throwIfAborted()
        if (!response.trim()) throw new AIError('EMPTY', 'Empty answer')
        const message = repo.append(uid, id, 'assistant', response, model, replaceId, sources.length?citations(sources,response):undefined)
        yield { type: 'done', message }
      } catch (error) {
        const cause: unknown = controller.signal.aborted ? controller.signal.reason : error
        const safe = cause instanceof AIError ? cause : cause instanceof AppError
          ? input.sourceApproval ? new AIError('SOURCE',cause.message) : new AIError('STORAGE', 'Unable to save the answer; export or free chat capacity and retry')
          : new AIError('UNAVAILABLE', 'Local provider unavailable')
        yield { type: 'error', code: safe.code, error: safe.message }
      } finally { dispose() }
    }
    return { output: output(), cancel, dispose, signal: controller.signal }
  }
  exportConversation(uid: string, id: string, format: string) {
    const { conversation, messages } = this.repo.get(uid, id)
    if (format === 'json') return { format: 'cat-chat-conversation', version: messages.some(m=>m.sources?.length)?2:1,
      exportedAt: new Date().toISOString(), conversation, messages }
    if (format !== 'markdown') throw new AppError('format must be json or markdown', 400)
    // This is a text artifact; consumers must sanitize Markdown/HTML before rendering.
    return `# ${conversation.title.replace(/[\r\n]/g, ' ')}\n\n` +
      messages.map((m) => `## ${m.role === 'user' ? 'User' : 'Assistant'}${m.model ? ` (${m.model})` : ''}\n\n${m.content}\n` +
        (m.sources?.length ? '\nFontes enviadas; resposta nao verificada:\n' + m.sources.map(s=>`[${s.key}] ${s.title.replace(/[\r\n]/g,' ')} (${s.href})\n> ${s.excerpt.replaceAll('\n','\n> ')}\n`).join('\n') : '')).join('\n')
  }
  exportAll(uid: string) {
    const conversations=this.repo.exportPersistent(uid)
    return { format: 'cat-chat-backup', version: conversations.some(c=>c.messages.some(m=>m.sources?.length))?2:1, exportedAt: new Date().toISOString(), conversations }
  }
  importAll(uid: string, input: unknown) {
    if (!this.repo.settings(uid).persistenceEnabled)
      throw new AppError('Ative explicitamente a persistência do Cat Chat antes de importar', 409)
    if (this.active.has(uid)) throw new AppError('Aguarde ou cancele a geração antes de importar', 409)
    const rows = validateChatBackup(input)
    return this.repo.importPersistent(uid, rows)
  }
}
