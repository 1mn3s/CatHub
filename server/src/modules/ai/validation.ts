import { isIP } from 'node:net'
import { AppError } from '../../http/errors.js'
import type { AISettings, ChatInput, Message, Action } from './types.js'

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
export function approvedEndpoints() {
  const values = (process.env.CATSTUDY_AI_ENDPOINTS || 'http://127.0.0.1:11434')
    .split(',')
    .map((v) => v.trim())
    .filter(Boolean)
  // Invalid administrator entries fail closed without disclosing environment values.
  return [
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
export function chatInput(input: unknown): ChatInput {
  const data = object(input)
  if (
    Object.keys(data).some(
      (key) => !['requestId', 'messages', 'action', 'selection', 'language'].includes(key)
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
  return {
    requestId: requestId(data.requestId),
    action: action as Action,
    messages,
    selection,
    language
  }
}
