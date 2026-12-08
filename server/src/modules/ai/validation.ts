import { GEMINI_ENDPOINT } from './gemini.js'
import { findCloudProviderByEndpoint } from './cloud-providers.js'
import { isIP } from 'node:net'
import { AppError } from '../../http/errors.js'
import { defaultModelProfile } from './types.js'
import type { AISettings, ChatAttachment, ChatInput, Message, Action, ModelProfile } from './types.js'

// No DNS names, URL paths, metadata/link-local/public addresses, credentials or redirects.
// Only an exact administrator-approved origin can be used by any user.
export function localEndpoint(value: string): string {
  let url: URL
  try {
    url = new URL(value)
  } catch {
    throw new AppError('Endpoint local inválido', 400)
  }
  if (url.hostname === 'localhost') url.hostname = '127.0.0.1'
  const host = url.hostname
  const octets = host.split('.').map(Number)
  const privateAddress =
    isIP(host) === 4 &&
    (host === '127.0.0.1' ||
      octets[0] === 10 ||
      (octets[0] === 100 && octets[1] >= 64 && octets[1] <= 127) ||
      (octets[0] === 172 && octets[1] >= 16 && octets[1] <= 31) ||
      (octets[0] === 192 && octets[1] === 168))
  if (
    !privateAddress ||
    !['http:', 'https:'].includes(url.protocol) ||
    url.username ||
    url.password ||
    url.pathname !== '/' ||
    url.search ||
    url.hash ||
    !url.port
  )
    throw new AppError('Use somente uma origem local aprovada, com IP e porta', 400)
  return url.origin
}
let cachedEndpointsRaw = ''
let cachedEndpointsList: string[] = []

export function approvedEndpoints() {
  const raw = process.env.CATSTUDY_AI_ENDPOINTS || 'http://127.0.0.1:11434'
  if (raw === cachedEndpointsRaw && cachedEndpointsList.length) return cachedEndpointsList
  const values = raw
    .split(',')
    .map((v) => v.trim())
    .filter(Boolean)
  // Invalid administrator entries fail closed without disclosing environment values.
  cachedEndpointsRaw = raw
  cachedEndpointsList = [
    ...new Set(
      values.flatMap((value) => {
        try {
          return [localEndpoint(value)]
        } catch {
          return []
        }
      })
    )
  ]
  return cachedEndpointsList
}
export function approvedEndpoint(value: string) {
  const endpoint = localEndpoint(value)
  if (!approvedEndpoints().includes(endpoint))
    throw new AppError('Endpoint não aprovado pelo administrador', 400)
  return endpoint
}
function object(input: unknown): Record<string, unknown> {
  if (!input || typeof input !== 'object' || Array.isArray(input))
    throw new AppError('Entrada de IA inválida', 400)
  return input as Record<string, unknown>
}
export function settingsInput(input: unknown): AISettings {
  const data = object(input)
  if (
    Object.keys(data).some(
      (key) => !['mode', 'endpoint', 'model', 'consent', 'historyEnabled'].includes(key)
    )
  )
    throw new AppError('Campo de configuração desconhecido', 400)
  if (data.mode === 'OFF')
    return { mode: 'OFF', endpoint: '', model: '', consent: false, historyEnabled: false }
  if (data.mode === 'GEMINI') {
    if (data.consent !== true)
      throw new AppError('Autorize o envio de mensagens e anexos ao Google Gemini.', 400)
    if (typeof data.model !== 'string' || (data.model !== '' && !/^gemini-[a-zA-Z0-9._-]{1,150}$/.test(data.model)) || typeof data.historyEnabled !== 'boolean')
      throw new AppError('Configuração Gemini inválida.', 400)
    if (data.endpoint !== '' && data.endpoint !== GEMINI_ENDPOINT)
      throw new AppError('Endpoint Gemini inválido.', 400)
    return { mode: 'GEMINI', endpoint: GEMINI_ENDPOINT, model: data.model, consent: true, historyEnabled: data.historyEnabled }
  }
  if (data.mode === 'CLOUD') {
    if (data.consent !== true)
      throw new AppError('Autorize o envio de mensagens e anexos ao provedor de IA em nuvem.', 400)
    if (typeof data.endpoint !== 'string')
      throw new AppError('Endpoint de IA em nuvem inválido.', 400)
    const spec = findCloudProviderByEndpoint(data.endpoint)
    if (!spec || spec.mode !== 'CLOUD')
      throw new AppError('Provedor de IA em nuvem não aprovado.', 400)
    if (
      typeof data.model !== 'string' ||
      (data.model !== '' && !/^[a-zA-Z0-9][a-zA-Z0-9_.:/-]{0,159}$/.test(data.model)) ||
      typeof data.historyEnabled !== 'boolean'
    )
      throw new AppError(`Configuração inválida para ${spec.name}.`, 400)
    return {
      mode: 'CLOUD',
      endpoint: spec.endpoint,
      model: data.model,
      consent: true,
      historyEnabled: data.historyEnabled
    }
  }
  if (data.mode !== 'LOCAL_SERVER')
    throw new AppError('Esse modo ainda não está disponível. Não há fallback externo.', 400)
  if (data.consent !== true)
    throw new AppError('Autorize explicitamente o envio ao servidor local escolhido', 400)
  if (
    typeof data.endpoint !== 'string' ||
    typeof data.model !== 'string' ||
    data.model.length > 160 ||
    typeof data.historyEnabled !== 'boolean'
  )
    throw new AppError('Configuração de IA inválida', 400)
  if (data.model && !/^[a-zA-Z0-9][a-zA-Z0-9_.:/-]*$/.test(data.model))
    throw new AppError('Modelo inválido', 400)
  if (/cloud/i.test(data.model))
    throw new AppError('Modelos cloud não são permitidos no modo local', 400)
  return {
    mode: 'LOCAL_SERVER',
    endpoint: approvedEndpoint(data.endpoint),
    model: data.model,
    consent: true,
    historyEnabled: data.historyEnabled
  }
}
export function requestId(input: unknown): string {
  if (typeof input !== 'string' || !/^[a-f0-9-]{36}$/i.test(input))
    throw new AppError('Identificador de operação inválido', 400)
  return input
}
export function conversationIdInput(input: unknown): string {
  if (typeof input !== 'string' || !/^[a-f0-9-]{36}$/i.test(input))
    throw new AppError('Identificador de conversa inválido', 400)
  return input
}
export function conversationPatchInput(input: unknown): { title?: string; archived?: boolean } {
  const data = object(input)
  if (Object.keys(data).some((key) => !['title', 'archived'].includes(key)))
    throw new AppError('Campo de conversa desconhecido', 400)
  const result: { title?: string; archived?: boolean } = {}
  if (data.title !== undefined) {
    if (typeof data.title !== 'string' || !data.title.trim() || data.title.trim().length > 120)
      throw new AppError('Informe um título válido (até 120 caracteres)', 400)
    result.title = data.title.trim()
  }
  if (data.archived !== undefined) {
    if (typeof data.archived !== 'boolean')
      throw new AppError('Estado de arquivamento inválido', 400)
    result.archived = data.archived
  }
  if (result.title === undefined && result.archived === undefined)
    throw new AppError('Informe título ou arquivamento', 400)
  return result
}
export function modelProfileInput(
  input: unknown,
  allowCloud = false
): { model: string; profile: ModelProfile } {
  const data = object(input)
  if (
    typeof data.model !== 'string' ||
    !data.model.trim() ||
    data.model.length > 160 ||
    !/^[a-zA-Z0-9][a-zA-Z0-9_.:/-]*$/.test(data.model) ||
    (!allowCloud && /cloud/i.test(data.model))
  )
    throw new AppError('Modelo inválido para perfil', 400)
  const base = defaultModelProfile()
  const promptMode = data.promptMode === undefined ? base.promptMode : String(data.promptMode)
  const keepAlive = data.keepAlive === undefined ? base.keepAlive : String(data.keepAlive)
  const temperature =
    data.temperature === undefined ? base.temperature : Number(data.temperature)
  const topP = data.topP === undefined ? base.topP : Number(data.topP)
  const repeatPenalty =
    data.repeatPenalty === undefined ? base.repeatPenalty : Number(data.repeatPenalty)
  const numCtx = data.numCtx === undefined ? base.numCtx : Number(data.numCtx)
  const numPredict = data.numPredict === undefined ? base.numPredict : Number(data.numPredict)
  const think = data.think === undefined ? base.think : data.think
  const systemPrompt =
    data.systemPrompt === undefined ? base.systemPrompt : data.systemPrompt
  if (
    !['standard', 'coding', 'unrestricted', 'tutor'].includes(promptMode) ||
    !['0', '5m', '15m', '30m'].includes(keepAlive) ||
    !Number.isFinite(temperature) ||
    temperature < 0 ||
    temperature > 2 ||
    !Number.isFinite(topP) ||
    topP < 0.1 ||
    topP > 1 ||
    !Number.isFinite(repeatPenalty) ||
    repeatPenalty < 1 ||
    repeatPenalty > 1.5 ||
    !Number.isInteger(numCtx) ||
    numCtx < 1024 ||
    numCtx > 32768 ||
    !Number.isInteger(numPredict) ||
    numPredict < 128 ||
    numPredict > 8192 ||
    typeof think !== 'boolean' ||
    typeof systemPrompt !== 'string' ||
    systemPrompt.length > 2000
  )
    throw new AppError('Parâmetros do perfil do modelo inválidos', 400)
  return {
    model: data.model,
    profile: {
      promptMode: promptMode as ModelProfile['promptMode'],
      keepAlive: keepAlive as ModelProfile['keepAlive'],
      temperature: Math.round(temperature * 100) / 100,
      topP: Math.round(topP * 100) / 100,
      repeatPenalty: Math.round(repeatPenalty * 100) / 100,
      numCtx,
      numPredict,
      think,
      systemPrompt: systemPrompt.trim()
    }
  }
}
export function chatInput(input: unknown): ChatInput {
  const data = object(input)
  if (
    Object.keys(data).some(
      (key) =>
        ![
          'requestId',
          'messages',
          'action',
          'selection',
          'language',
          'conversationId',
          'notebookId',
          'notebookAnalysis',
          'notebookMaterial',
          'notebookBasedOn',
          'sourcePageIds',
          'useLibraryRag',
          'useWebSearch',
          'deepResearch',
          'attachments',
          'images',
          'promptModeOverride',
          'regenerate'
        ].includes(key)
    )
  )
    throw new AppError('Campo de geração desconhecido', 400)
  const action = data.action || 'chat'
  if (!['chat', 'correct', 'summarize', 'explain', 'translate'].includes(String(action)))
    throw new AppError('Ação de IA inválida', 400)
  if (!Array.isArray(data.messages) || !data.messages.length || data.messages.length > 12)
    throw new AppError('Envie de 1 a 12 mensagens', 400)
  let size = 0
  const messages: Message[] = data.messages.map((item: unknown) => {
    const message = object(item)
    if (
      !['user', 'assistant'].includes(String(message.role)) ||
      typeof message.content !== 'string' ||
      !message.content.trim() ||
      message.content.length > 4000
    )
      throw new AppError('Mensagem inválida ou maior que 4 mil caracteres', 400)
    size += message.content.length
    return { role: message.role as Message['role'], content: message.content }
  })
  const selection = data.selection === undefined ? '' : data.selection
  const language = data.language === undefined ? 'português' : data.language
  if (
    typeof selection !== 'string' ||
    selection.length > 6000 ||
    typeof language !== 'string' ||
    language.length > 60 ||
    !language.trim()
  )
    throw new AppError('Seleção ou idioma inválido', 400)
  if (size + selection.length > 12000 || (action !== 'chat' && !selection.trim()))
    throw new AppError('Contexto excede 12 mil caracteres ou seleção está vazia', 400)
  const conversationId =
    data.conversationId === undefined || data.conversationId === null || data.conversationId === ''
      ? undefined
      : conversationIdInput(data.conversationId)
  let sourcePageIds: string[] | undefined
  if (data.sourcePageIds !== undefined) {
    if (
      !Array.isArray(data.sourcePageIds) ||
      data.sourcePageIds.length > 6 ||
      data.sourcePageIds.some((id) => typeof id !== 'string' || !/^[a-zA-Z0-9_-]{1,100}$/.test(id))
    )
      throw new AppError('Lista de notas de contexto inválida', 400)
    sourcePageIds = data.sourcePageIds as string[]
  }
  let attachments: ChatAttachment[] | undefined
  if (data.attachments !== undefined) {
    if (!Array.isArray(data.attachments) || data.attachments.length > 4)
      throw new AppError('Envie até 4 arquivos anexados por mensagem', 400)
    let totalAttachChars = 0
    attachments = data.attachments.map((item: unknown) => {
      const file = object(item)
      if (
        typeof file.name !== 'string' ||
        !file.name.trim() ||
        file.name.length > 160 ||
        typeof file.content !== 'string' ||
        !file.content.trim() ||
        file.content.length > 12000
      )
        throw new AppError('Arquivo anexado inválido ou maior que 12 mil caracteres', 400)
      totalAttachChars += file.content.length
      return { name: file.name.trim(), content: file.content }
    })
    if (totalAttachChars > 24000)
      throw new AppError('Total de texto nos arquivos anexados excede 24 mil caracteres', 400)
  }
  let images: string[] | undefined
  if (data.images !== undefined) {
    if (!Array.isArray(data.images) || data.images.length > 3)
      throw new AppError('Envie até 3 imagens por mensagem', 400)
    let totalImageChars = 0
    images = data.images.map((item: unknown) => {
      if (typeof item !== 'string') throw new AppError('Imagem inválida', 400)
      const stripped = item.replace(/^data:image\/(png|jpeg|jpg|webp);base64,/i, '').trim()
      if (
        !stripped ||
        stripped.length > 2_000_000 ||
        !/^[A-Za-z0-9+/=]+$/.test(stripped)
      )
        throw new AppError('Imagem base64 inválida ou acima de 1,5 MB', 400)
      totalImageChars += stripped.length
      return stripped
    })
    if (totalImageChars > 4_500_000)
      throw new AppError('Total de imagens excede o limite permitido por mensagem', 400)
  }
  let promptModeOverride: ChatInput['promptModeOverride']
  if (data.promptModeOverride !== undefined && data.promptModeOverride !== null && data.promptModeOverride !== '') {
    const m = String(data.promptModeOverride)
    if (!['standard', 'coding', 'unrestricted', 'tutor'].includes(m))
      throw new AppError('Modo de conversa inválido', 400)
    promptModeOverride = m as ChatInput['promptModeOverride']
  }
  const useLibraryRag = data.useLibraryRag === true
  const notebookId = data.notebookId === undefined ? undefined : conversationIdInput(data.notebookId)
  if (data.notebookAnalysis !== undefined && (!notebookId || !['question', 'summary', 'compare'].includes(String(data.notebookAnalysis))))
    throw new AppError('Modo de análise do caderno inválido', 400)
  if (data.notebookMaterial !== undefined && (!notebookId || !['answer', 'note', 'table', 'questions', 'flashcards'].includes(String(data.notebookMaterial))))
    throw new AppError('Material de estudo inválido', 400)
  if (data.notebookBasedOn !== undefined && (!notebookId || !conversationId || !Number.isSafeInteger(data.notebookBasedOn) || Number(data.notebookBasedOn) < 0 || Number(data.notebookBasedOn) > 10000))
    throw new AppError('Resposta de origem inválida', 400)
  const useWebSearch = data.useWebSearch === true
  const deepResearch = data.deepResearch === true
  const regenerate = data.regenerate === true
  return {
    requestId: requestId(data.requestId),
    action: action as Action,
    messages,
    selection,
    language,
    conversationId,
    notebookId,
    notebookAnalysis: data.notebookAnalysis as ChatInput['notebookAnalysis'],
    notebookMaterial: data.notebookMaterial as ChatInput['notebookMaterial'],
    notebookBasedOn: data.notebookBasedOn as number | undefined,
    sourcePageIds,
    useLibraryRag,
    useWebSearch,
    deepResearch,
    attachments,
    images,
    promptModeOverride,
    regenerate
  }
}
