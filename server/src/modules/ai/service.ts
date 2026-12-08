import { GeminiAdapter, GEMINI_ENDPOINT, geminiConfigured } from './gemini.js'
import {
  CloudOpenAIAdapter,
  deleteUserCloudKeys,
  findCloudProviderByEndpoint,
  getCloudProvider,
  listCloudProviderStatuses,
  resolveCloudApiKey,
  writeCloudApiKey
} from './cloud-providers.js'
import { AppError } from '../../http/errors.js'
import { retrievalQuery, scanDocument } from './document-retrieval.js'
import * as notebooks from '../notebooks/service.js'
import { finalInstructions, prepareAnalysis } from '../notebooks/analysis.js'
import { verifyCitationMarkers } from '../notebooks/citations.js'
import { stmt as notebookStatement } from '../../persistence/connection.js'
import * as repo from './repository.js'
import {
  approvedEndpoint,
  approvedEndpoints,
  conversationIdInput,
  conversationPatchInput,
  modelProfileInput,
  settingsInput
} from './validation.js'
import { OllamaAdapter } from './ollama.js'
import { OpenAICompatAdapter } from './openai-compat.js'
import { searchWebForAi } from './web-search.js'
import type { WebSearchOptions } from './web-search.js'
import { runDeepResearch } from './deep-research.js'
import { verifyWebResearchLinks } from './research-ranking.js'
import { AIError, MAX_DEEP_RESEARCH_RESPONSE, MAX_RESPONSE } from './types.js'
import { MAX_GENERATION_MS } from './response-limits.js'
import type { AISettings, ChatInput, ChatSource, Model, ProviderAdapter } from './types.js'
import { cancelModels } from './model-manager.js'

const MODELS_CACHE_TTL_MS = 15_000
const modelsCache = new Map<string, { at: number; models: Model[]; adapterId: string }>()
export function invalidateModelsCache(endpoint?: string) {
  if (endpoint) modelsCache.delete(endpoint)
  else modelsCache.clear()
}

export function providerFor(settings: AISettings, uid?: string): ProviderAdapter {
  if (settings.mode === 'GEMINI' && settings.consent) {
    if (settings.endpoint !== GEMINI_ENDPOINT) throw new AppError('Endpoint Gemini inválido.', 400)
    if (!geminiConfigured(uid))
      throw new AppError(
        'Configure a chave da API do Google Gemini em Configurações → IA & Nuvem (ou defina GEMINI_API_KEY).',
        409
      )
    return new GeminiAdapter(uid)
  }
  if (settings.mode === 'CLOUD' && settings.consent) {
    const spec = findCloudProviderByEndpoint(settings.endpoint)
    if (!spec || spec.mode !== 'CLOUD')
      throw new AppError('Provedor de IA em nuvem não aprovado.', 400)
    if (!resolveCloudApiKey(uid, spec.id))
      throw new AppError(
        `Configure a chave de API do ${spec.name} em Configurações → IA & Nuvem.`,
        409
      )
    return new CloudOpenAIAdapter(uid || '')
  }
  if (settings.mode !== 'LOCAL_SERVER' || !settings.consent)
    throw new AppError('IA desligada ou modo indisponível. Nenhum modelo foi chamado.', 409)
  const endpoint = approvedEndpoint(settings.endpoint) // Revalidate if administrator revokes an endpoint.
  const cached = modelsCache.get(endpoint)
  if (cached?.adapterId === 'openai-compat') return new OpenAICompatAdapter()
  return new OllamaAdapter()
}

async function detectModelsWithFallback(
  endpoint: string,
  signal: AbortSignal
): Promise<{ models: Model[]; adapter: ProviderAdapter }> {
  const ollama = new OllamaAdapter()
  try {
    const list = await ollama.models(endpoint, signal)
    modelsCache.set(endpoint, { at: Date.now(), models: list, adapterId: ollama.id })
    return { models: list, adapter: ollama }
  } catch (ollamaError) {
    // Only try OpenAI-compatible fallback on non-default Ollama ports (e.g., LM Studio :1234, llama.cpp :8080)
    // and never swallow redirects/timeouts/aborts.
    const port = new URL(endpoint).port
    if (signal.aborted || port === '11434') throw ollamaError
    if (ollamaError instanceof AIError && ['PROTOCOL', 'LIMIT'].includes(ollamaError.code))
      throw ollamaError
    try {
      const openai = new OpenAICompatAdapter()
      const list = await openai.models(endpoint, signal)
      modelsCache.set(endpoint, { at: Date.now(), models: list, adapterId: openai.id })
      return { models: list, adapter: openai }
    } catch {
      throw ollamaError
    }
  }
}

const active = new Map<string, { id: string; controller: AbortController }>()
export function stop(uid: string, id?: string) {
  const operation = active.get(uid)
  if (id && (!operation || operation.id !== id)) throw new AppError('Operação não encontrada', 404)
  operation?.controller.abort(new AIError('CANCELLED', 'Operação cancelada.'))
}
export function settings(uid: string) {
  const current = repo.readSettings(uid)
  const profile = repo.readModelProfile(uid, current.endpoint, current.model)
  const cloudProvider =
    current.mode === 'CLOUD' ? findCloudProviderByEndpoint(current.endpoint) : null
  return {
    settings: current,
    profile,
    endpoints: approvedEndpoints(),
    supportedModes: ['OFF', 'LOCAL_SERVER', 'GEMINI', 'CLOUD'],
    geminiConfigured: geminiConfigured(uid),
    cloudProviders: listCloudProviderStatuses(uid, current),
    provider:
      current.mode === 'GEMINI'
        ? 'gemini'
        : current.mode === 'CLOUD'
          ? cloudProvider?.id || 'cloud'
          : modelsCache.get(current.endpoint)?.adapterId || 'ollama'
  }
}
export function configure(uid: string, input: unknown) {
  const value = settingsInput(input)
  stop(uid)
  cancelModels(uid)
  invalidateModelsCache()
  repo.writeSettings(uid, value)
  return settings(uid)
}
export function remove(uid: string) {
  stop(uid)
  cancelModels(uid)
  repo.deleteData(uid)
  deleteUserCloudKeys(uid)
}
export function saveCloudKey(uid: string, input: unknown) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new AppError('Entrada de chave de API inválida.', 400)
  }
  const data = input as Record<string, unknown>
  if (typeof data.provider !== 'string') {
    throw new AppError('Informe o provedor de IA em nuvem.', 400)
  }
  writeCloudApiKey(uid, data.provider, data.apiKey)
  return settings(uid)
}
export async function testCloudProvider(uid: string, input: unknown, signal: AbortSignal) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new AppError('Informe o provedor para testar.', 400)
  }
  const providerId = String((input as Record<string, unknown>).provider || '')
  const spec = getCloudProvider(providerId)
  if (!spec) throw new AppError('Provedor de IA em nuvem inválido.', 400)
  if (!resolveCloudApiKey(uid, spec.id)) {
    throw new AppError(`Salve primeiro a chave de API do ${spec.name}.`, 409)
  }
  const adapter: ProviderAdapter =
    spec.mode === 'GEMINI' ? new GeminiAdapter(uid) : new CloudOpenAIAdapter(uid)
  const deadline = AbortSignal.timeout(Math.min(timeoutMs(), 12000))
  const combined = AbortSignal.any([signal, deadline])
  try {
    const list = await adapter.models(spec.endpoint, combined)
    return { ok: true, provider: spec.id, models: list }
  } catch (error) {
    throw new AppError(
      deadline.aborted
        ? `Tempo esgotado ao conectar em ${spec.name}.`
        : aiError(error, signal).message,
      409
    )
  }
}
export function exportData(uid: string) {
  return {
    format: 'catstudy-ai-export',
    version: 1,
    exportedAt: new Date().toISOString(),
    settings: repo.readSettings(uid),
    history: repo.history(uid),
    conversations: repo.listConversations(uid)
  }
}
export function listConversations(
  uid: string,
  options?: { q?: string; archived?: 'false' | 'true' | 'all' }
) {
  return repo.listConversations(uid, options)
}
export function createConversation(uid: string, input: unknown) {
  const current = repo.readSettings(uid)
  const title =
    input &&
    typeof input === 'object' &&
    'title' in input &&
    typeof (input as { title?: unknown }).title === 'string' &&
    (input as { title: string }).title.trim()
      ? (input as { title: string }).title.trim()
      : 'Nova conversa'
  return repo.createConversation(uid, title, current.model)
}
export function getConversation(uid: string, rawId: string) {
  const id = conversationIdInput(rawId)
  const conv = repo.getConversation(uid, id)
  if (!conv) throw new AppError('Conversa não encontrada', 404)
  return conv
}
export function updateConversation(uid: string, rawId: string, input: unknown) {
  const id = conversationIdInput(rawId)
  const patch = conversationPatchInput(input)
  let found = false
  if (patch.title !== undefined) {
    found = repo.renameConversation(uid, id, patch.title) || found
  }
  if (patch.archived !== undefined) {
    found = repo.setConversationArchived(uid, id, patch.archived) || found
  }
  if (!found) throw new AppError('Conversa não encontrada', 404)
  return getConversation(uid, id)
}
export function exportConversation(uid: string, rawId: string, format: 'markdown' | 'json') {
  const conv = getConversation(uid, rawId)
  const slug =
    conv.title
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 60) || 'conversa-ia'
  if (format === 'json') {
    return {
      filename: `${slug}.json`,
      contentType: 'application/json; charset=utf-8',
      body: JSON.stringify(
        {
          format: 'cathub-chat-conversation',
          version: 1,
          exportedAt: new Date().toISOString(),
          conversation: conv
        },
        null,
        2
      )
    }
  }
  const lines: string[] = [
    `# ${conv.title}`,
    '',
    `- Modelo: ${conv.model || 'local'}`,
    `- Atualizada em: ${conv.updatedAt}`,
    ''
  ]
  for (const msg of conv.messages) {
    lines.push(`## ${msg.role === 'user' ? 'Você' : msg.model || 'CatHub AI'}`)
    lines.push('')
    lines.push(msg.content)
    if (msg.sources?.length) {
      lines.push('')
      lines.push(
        `Fontes: ${msg.sources
          .map((s) => (s.origin === 'web' && s.url ? `[${s.title}](${s.url})` : s.title))
          .join(', ')}`
      )
    }
    lines.push('')
  }
  return {
    filename: `${slug}.md`,
    contentType: 'text/markdown; charset=utf-8',
    body: lines.join('\n')
  }
}
export function deleteConversation(uid: string, rawId: string) {
  const id = conversationIdInput(rawId)
  if (!repo.deleteConversation(uid, id)) throw new AppError('Conversa não encontrada', 404)
  return { ok: true }
}
export function getProfile(uid: string, modelParam?: string) {
  const current = repo.readSettings(uid)
  const model = modelParam?.trim() || current.model
  return {
    model,
    endpoint: current.endpoint,
    profile: repo.readModelProfile(uid, current.endpoint, model)
  }
}
export function saveProfile(uid: string, input: unknown) {
  const current = repo.readSettings(uid)
  if (
    !['LOCAL_SERVER', 'GEMINI', 'CLOUD'].includes(current.mode) ||
    !current.consent ||
    !current.endpoint
  )
    throw new AppError('Ative um provedor de IA antes de salvar perfis de modelo.', 409)
  const { model, profile } = modelProfileInput(input, current.mode !== 'LOCAL_SERVER')
  repo.writeModelProfile(uid, current.endpoint, model, profile)
  return { model, endpoint: current.endpoint, profile }
}
export function searchSources(uid: string, input: unknown) {
  const query =
    input && typeof input === 'object' && typeof (input as { query?: unknown }).query === 'string'
      ? (input as { query: string }).query
      : ''
  return { sources: repo.searchNotesForRag(uid, query) }
}
export function sourceOccurrences(uid: string, id: string, query: string) {
  const document = repo.readRetrievalDocument(uid, id)
  if (!document) throw new AppError('Fonte não encontrada ou bloqueada', 404)
  const scan = scanDocument(document.text, query.slice(0, 2000))
  const header = `# ${document.title}\n\nBusca: ${query.slice(0, 2000)}\n\n` +
    `${scan.hits.length} ocorrências textuais; ${scan.passages.length} trechos. ` +
    `Busca em ${document.text.length} caracteres. Variações pesquisadas: ${scan.terms.join(', ')}.\n\n` +
    'Esta lista cobre os termos pesquisados; não garante todas as referências indiretas ao assunto. ' +
    (scan.pageNumbersAvailable ? 'Páginas conforme os marcadores do texto extraído.' : 'O texto não registra páginas; os locais abaixo usam linhas e posições no texto.') + '\n\n'
  return header + scan.passages.map((passage, i) =>
    `## ${i + 1}. ${passage.page ? `Página ${passage.page}, ` : ''}linha ${passage.line}${passage.reference ? ` — ${passage.reference}` : ''}\n\n` +
    `Posições ${passage.start + 1}–${passage.end}.\n\n` +
    document.text.slice(passage.start, passage.end) + '\n'
  ).join('\n')
}
function timeoutMs() {
  const value = Number(process.env.CATSTUDY_AI_TIMEOUT_MS || 120000)
  return Number.isFinite(value) ? Math.max(50, Math.min(value, 300000)) : 120000
}
export function aiError(error: unknown, signal?: AbortSignal) {
  const reason = signal?.aborted ? signal.reason : error
  if (reason instanceof AppError && reason.status < 500) return new AIError('CONTEXT', reason.message)
  return reason instanceof AIError
    ? reason
    : new AIError(
        'UNAVAILABLE',
        'Não foi possível conectar ao provedor de IA. Verifique a conexão e a configuração do provedor.'
      )
}
export async function models(uid: string, signal: AbortSignal) {
  const value = repo.readSettings(uid)
  const adapter = providerFor(value, uid)
  const deadline = AbortSignal.timeout(Math.min(timeoutMs(), 10000))
  const combined = AbortSignal.any([signal, deadline])
  try {
    if (value.mode === 'GEMINI' || value.mode === 'CLOUD')
      return await adapter.models(value.endpoint, combined)
    return (await detectModelsWithFallback(value.endpoint, combined)).models
  } catch (error) {
    throw new AppError(
      deadline.aborted ? 'Tempo esgotado ao consultar os modelos de IA.' : aiError(error, signal).message,
      409
    )
  }
}

export type StreamChunk =
  | { type: 'status'; phase: string; detail: string; queries?: string[] }
  | { type: 'sources'; sources: ChatSource[] }
  | { type: 'token'; text: string }

export function start(uid: string, input: ChatInput, researchOptions?: WebSearchOptions) {
  const value = repo.readSettings(uid)
  providerFor(value, uid)
  if (!value.model) throw new AppError('Selecione um modelo instalado e salve a configuração', 400)
  if (input.conversationId && !repo.getConversation(uid, input.conversationId))
    throw new AppError('Conversa não encontrada', 404)
  let baseSources: ChatSource[] | undefined
  if (input.conversationId) {
    const conversation = repo.getConversation(uid, input.conversationId)!
    if (conversation.notebookId && input.notebookId && conversation.notebookId !== input.notebookId)
      throw new AppError('Abra uma nova conversa para trocar de caderno.', 409)
    if (!input.notebookId && conversation.notebookId) input = { ...input, notebookId: conversation.notebookId }
    if (input.notebookId && !conversation.notebookId && conversation.messageCount)
      throw new AppError('Abra uma nova conversa para usar este caderno.', 409)
    if (input.notebookBasedOn !== undefined) {
      const message = conversation.messages[input.notebookBasedOn]
      if (!input.notebookId || message?.role !== 'assistant' || !message.sources.some(source => source.citations?.length))
        throw new AppError('Selecione uma resposta salva deste caderno com referências para gerar materiais.', 400)
      const references = message.sources.flatMap(source => source.citations || [])
      baseSources = notebooks.verifiedSources(uid, input.notebookId, references)
      input = { ...input, notebookBaseText: message.content }
    }
  }
  if (input.notebookId) {
    notebooks.notebook(uid, input.notebookId)
    if (input.selection || input.deepResearch || input.useWebSearch || input.attachments?.length || input.sourcePageIds?.length)
      throw new AppError('Use as fontes do caderno nesta conversa. Abra uma conversa geral para outros anexos ou pesquisa web.', 400)
    if (input.conversationId) notebookStatement('UPDATE chat_conversations SET notebook_id=? WHERE id=? AND user_id=?').run(input.notebookId, input.conversationId, uid)
    if (input.notebookBaseText || input.notebookAnalysis === 'summary' || input.notebookAnalysis === 'compare') {
      // These workflows supply their own complete source context. Old chat turns must
      // not consume the reading budget or override the independently prepared evidence.
      input = { ...input, messages: [input.messages.filter(message => message.role === 'user').at(-1)!] }
    }
  }
  if (active.has(uid))
    throw new AppError('Já existe uma geração ativa. Cancele antes de iniciar outra.', 409)
  const controller = new AbortController()
  active.set(uid, { id: input.requestId, controller })
  const idleLimit = process.env.CATSTUDY_AI_TIMEOUT_MS ? timeoutMs()
    : value.mode === 'LOCAL_SERVER' ? 300_000 : timeoutMs()
  let timer: ReturnType<typeof setTimeout>
  const resetTimer = () => {
    clearTimeout(timer)
    timer = setTimeout(
      () =>
        controller.abort(
          new AIError('TIMEOUT', 'O modelo deixou de enviar dados por tempo demais. A resposta parcial foi preservada na tela.')
        ),
      idleLimit
    )
  }
  const hardLimit = setTimeout(
    () =>
      controller.abort(
        new AIError('TIMEOUT', 'Tempo máximo de geração esgotado. Tente um modelo menor.')
      ),
    idleLimit < 1000 ? idleLimit * 4 : value.mode === 'LOCAL_SERVER'
      ? MAX_GENERATION_MS : Math.max(idleLimit * 4, 300_000)
  )
  resetTimer()
  const dispose = () => {
    clearTimeout(timer)
    clearTimeout(hardLimit)
    if (active.get(uid)?.controller === controller) active.delete(uid)
  }
  const profile = repo.readModelProfile(uid, value.endpoint, value.model)
  const lastUserMessage =
    [...input.messages].reverse().find((m) => m.role === 'user')?.content || ''
  const localQuery = retrievalQuery(input.messages)
  const historyChars = input.messages.reduce((sum, message) => sum + message.content.length, 0)
  const reservedOutputTokens = Math.min(profile.numPredict, Math.floor(profile.numCtx * 0.6))
  const contextBudget = Math.max(600, Math.min(24000,
    (profile.numCtx - reservedOutputTokens) * 3 - 3500 - historyChars - input.selection.length - profile.systemPrompt.length -
    (input.attachments || []).reduce((sum, file) => sum + file.content.length, 0)))
  const attachedSources = input.sourcePageIds?.length
    ? repo.readPagesForContext(uid, input.sourcePageIds, contextBudget, localQuery)
    : []
  const ragSources = input.useLibraryRag
    ? repo.searchNotesForRag(
        uid,
        localQuery,
        new Set([...(input.sourcePageIds || []), ...attachedSources.map((s) => s.id)]),
        4,
        Math.max(0, contextBudget - attachedSources.reduce((sum, source) => sum + source.snippet.length, 0))
      )
    : []
  const localSources = [...attachedSources, ...ragSources]

  async function* output(): AsyncGenerator<StreamChunk> {
    let response = ''
    let researchNotices: string[] = []
    try {
      let notebookSources: ChatSource[] = []
      let notebookAdapter: ProviderAdapter | undefined
      let notebookSnapshot: ReturnType<typeof notebooks.selectedSources> | undefined
      let notebookAppendix = ''
      if (input.notebookId) {
        if (input.notebookBaseText || input.notebookAnalysis === 'summary' || input.notebookAnalysis === 'compare') {
          if (value.mode === 'GEMINI' || value.mode === 'CLOUD') notebookAdapter = providerFor(value, uid)
          else {
            const detected = await detectModelsWithFallback(value.endpoint, controller.signal)
            if (!detected.models.some(model => model.name === value.model)) throw new AIError('MODEL', 'Modelo local não instalado.')
            notebookAdapter = detected.adapter
          }
          for await (const event of prepareAnalysis({ uid, input, settings: value, adapter: notebookAdapter, profile,
            budget: contextBudget, signal: controller.signal, onActivity: resetTimer, baseSources,
            checkConsent: () => {
              const current = repo.readSettings(uid)
              if (!current.consent || current.mode !== value.mode || current.endpoint !== value.endpoint || current.model !== value.model)
                throw new AppError('A conexão de IA mudou durante a análise. Repita com a configuração atual.', 409)
            } })) {
            resetTimer()
            if (event.type === 'prepared') { notebookSources = event.sources; notebookSnapshot = event.snapshot; notebookAppendix = event.appendix || ''; input = { ...input, notebookNotice: event.notice } }
            else yield event
          }
        } else {
          yield { type: 'status', phase: 'retrieving', detail: 'Consultando as fontes selecionadas do caderno…' }
          const found = await notebooks.search(uid, input.notebookId, localQuery, contextBudget, controller.signal)
          if (!found.sources.length) throw new AppError('Nenhum trecho disponível. Selecione fontes e aguarde o processamento do caderno.', 409)
          notebookSources = found.sources
          input = { ...input, notebookNotice: found.warnings.join(' ') }
        }
        if (input.notebookNotice) yield { type: 'status', phase: 'coverage', detail: input.notebookNotice }
        input = { ...input, notebookTask: finalInstructions(input) }
      }
      let sources: ChatSource[]
      let effectiveProfile = profile
      if (input.deepResearch && lastUserMessage.trim()) {
        yield {
          type: 'status',
          phase: 'planning',
          detail: 'Iniciando pesquisa profunda (notas locais + múltiplas buscas na web + leitura de fontes)…'
        }
        const statusQueue: StreamChunk[] = []
        let notifyStatus: (() => void) | null = null
        let researchDone = false
        let researchError: unknown = null
        const isLocal = value.mode === 'LOCAL_SERVER'

        const researchPromise = runDeepResearch({
          uid,
          question: lastUserMessage,
          attachedSources,
          signal: controller.signal,
          localModelBudget: isLocal,
          contextBudget: isLocal ? contextBudget : undefined,
          webOptions: researchOptions,
          onProgress: (p) => {
            if (controller.signal.aborted) return
            resetTimer()
            statusQueue.push({
              type: 'status',
              phase: p.phase,
              detail: p.detail,
              ...(p.queries ? { queries: p.queries } : {})
            })
            notifyStatus?.()
            notifyStatus = null
          }
        })
          .catch((err) => {
            researchError = err
            return null
          })
          .finally(() => {
            researchDone = true
            notifyStatus?.()
            notifyStatus = null
          })

        const wakeOnAbort = () => notifyStatus?.()
        controller.signal.addEventListener('abort', wakeOnAbort, { once: true })
        try {
          while (!researchDone || statusQueue.length > 0) {
            controller.signal.throwIfAborted()
            if (statusQueue.length > 0) {
              yield statusQueue.shift()!
            } else if (!researchDone) {
              await new Promise<void>((resolve) => { notifyStatus = resolve })
            }
          }
        } finally {
          controller.signal.removeEventListener('abort', wakeOnAbort)
        }
        const researchResult = await researchPromise
        if (researchError) throw researchError

        sources = researchResult?.sources || attachedSources
        researchNotices = researchResult?.notices || []
        if (researchNotices.length) yield { type: 'status', phase: 'coverage', detail: researchNotices.join(' ') }
        // Local context size and sampling are hardware/user choices. Forcing a
        // larger context here can exhaust memory precisely when research starts.
        effectiveProfile = profile
      } else {
        if (value.mode === 'LOCAL_SERVER' && input.useWebSearch && lastUserMessage.trim()) {
          yield { type: 'status', phase: 'searching', detail: 'Buscando sites e lendo as páginas mais relevantes para a pergunta…' }
          const research = await runDeepResearch({ uid, question: lastUserMessage, attachedSources: localSources,
            signal: controller.signal, depth: 'quick', localModelBudget: true, contextBudget, useLibrary: false, webOptions: researchOptions })
          resetTimer()
          sources = research.sources
          researchNotices = research.notices
          yield { type: 'status', phase: 'synthesizing', detail: `Preparando evidências de ${research.pagesRead} páginas. ${research.notices.join(' ')}` }
        } else {
          const webSources = input.useWebSearch && lastUserMessage.trim()
            ? await searchWebForAi(lastUserMessage, controller.signal) : []
          sources = input.notebookId ? notebookSources : [...localSources, ...webSources]
        }
      }
      const cached = modelsCache.get(value.endpoint)
      let installed: Model[]
      let adapter: ProviderAdapter
      if (notebookAdapter) {
        adapter = notebookAdapter
        installed = [{ name: value.model, size: 0 }]
      } else if (value.mode === 'GEMINI' || value.mode === 'CLOUD') {
        installed = [{ name: value.model, size: 0 }]
        adapter = providerFor(value, uid)
      } else if (cached && Date.now() - cached.at < MODELS_CACHE_TTL_MS) {
        installed = cached.models
        adapter =
          cached.adapterId === 'openai-compat' ? new OpenAICompatAdapter() : new OllamaAdapter()
      } else {
        const detected = await detectModelsWithFallback(value.endpoint, controller.signal)
        installed = detected.models
        adapter = detected.adapter
      }
      if (!installed.some((model) => model.name === value.model))
        throw new AIError(
          'MODEL',
          'Modelo local não instalado ou não permitido. Atualize a lista de modelos.'
        )
      if (sources.length && !input.notebookId) {
        yield { type: 'sources', sources }
      }
      const responseLimit = input.deepResearch ? MAX_DEEP_RESEARCH_RESPONSE : MAX_RESPONSE
      let generationInput = input
      for (let attempt = 0; ; attempt++) {
        const before = response.length
        try {
          for await (const token of adapter.generate(value, generationInput, controller.signal, {
            profile: effectiveProfile,
            sources,
            localResearch: value.mode === 'LOCAL_SERVER' && Boolean(input.deepResearch || input.useWebSearch),
            onActivity: resetTimer
          })) {
            resetTimer()
            const remaining = responseLimit - response.length
            const text = token.slice(0, remaining)
            response += text
            if (text && !input.notebookId) yield { type: 'token', text }
            if (token.length > remaining)
              throw new AIError('LIMIT', 'Limite de tamanho da resposta atingido. O texto parcial está disponível na tela.')
          }
          break
        } catch (error) {
          if (controller.signal.aborted || value.mode !== 'LOCAL_SERVER' || input.action !== 'chat' ||
              !(error instanceof AIError) || error.code !== 'TRUNCATED' ||
              attempt >= 2 || response.length === before) throw error
          resetTimer()
          yield { type: 'status', phase: 'continuing', detail: 'Continuando a resposta após o limite de tokens desta etapa…' }
          generationInput = { ...input, selection: '',
            messages: [...input.messages.slice(-2), { role: 'assistant', content: response.slice(-8000) },
              { role: 'user', content: 'Continue exatamente de onde a resposta parou, sem repetir o que já foi escrito. Termine a resposta ao pedido original.' }] }
        }
      }
      if (controller.signal.aborted) throw controller.signal.reason
      if (!response.trim()) throw new AIError('EMPTY', 'O modelo não retornou texto.')
      if (!input.notebookId && (input.deepResearch || input.useWebSearch)) {
        const { unverifiedUrls } = verifyWebResearchLinks(response, sources)
        if (unverifiedUrls.length) {
          researchNotices.push(`${unverifiedUrls.length} link(s) citado(s) na resposta não pertencem às fontes consultadas nesta pesquisa; confira antes de abrir.`)
        }
      }
      if (researchNotices.length) {
        const notice = '\n\n---\nCobertura da pesquisa: ' + researchNotices.join(' ')
        if (response.length + notice.length <= responseLimit) { response += notice; yield { type: 'token', text: notice } }
      }
      if (input.notebookId) {
        if (notebookSnapshot) notebooks.assertSnapshot(uid, input.notebookId, notebookSnapshot, true, Boolean(input.notebookBaseText))
        const references = new Map(sources.flatMap(source => source.citations || []).map(ref => [ref.id, ref]))
        const checked = verifyCitationMarkers(response + notebookAppendix, references)
        const evidence = checked.used.length ? checked.used : [...references.values()].slice(0, 8)
        sources = notebooks.verifiedSources(uid, input.notebookId, evidence)
        response = checked.text
        const notices = [input.notebookNotice, ...checked.warnings].filter(Boolean)
        if (notices.length) response += '\n\n---\n' + notices.join('\n\n')
        if (!checked.used.length && sources.length) response += '\n\nTrechos consultados (confira a relação com as afirmações):\n' +
          sources.flatMap(source => source.citations!.map(ref => `- [${source.title.replace(/[\[\]\n]/g, '')} · ${ref.page ? `página ${ref.page}` : `linha ${ref.line}`}](${ref.url})`)).join('\n')
        if (response.length > responseLimit) throw new AIError('LIMIT', 'A análise com suas referências excedeu o limite de resposta. Reduza a seleção de fontes e repita.')
        yield { type: 'sources', sources }
        // Notebook text is released only after its references are checked.
        for (let offset = 0; offset < response.length; offset += 16000) yield { type: 'token', text: response.slice(offset, offset + 16000) }
      }
      const current = repo.readSettings(uid)
      // Never store cancelled/partial answers, or data after consent was revoked.
      if (current.mode === value.mode && current.endpoint === value.endpoint && current.consent) {
        if (input.conversationId) {
          if (input.regenerate) {
            repo.replaceLastAssistantReply(uid, input.conversationId, response, value.model, sources)
          } else {
            repo.appendConversationTurn(
              uid,
              input.conversationId,
              lastUserMessage,
              response,
              value.model,
              sources
            )
          }
        }
        if (value.historyEnabled && current.historyEnabled) {
          repo.saveExchange(
            uid,
            JSON.stringify({
              messages: input.messages,
              selection: input.selection,
              action: input.action
            }),
            response,
            value.model
          )
        }
      }
    } finally {
      dispose()
    }
  }
  return {
    output: output(),
    signal: controller.signal,
    cancel: () => controller.abort(new AIError('CANCELLED', 'Operação cancelada.')),
    dispose
  }
}
