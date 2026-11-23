import { AppError } from '../../http/errors.js'
import type { ModelDetails } from '../ai/types.js'
import type { Message } from './types.js'
import { GENERAL_CHAT_PROMPT } from './prompt.js'
import { object } from './validation.js'

export type ModelProfile = { thinking: 'auto' | 'on' | 'off'; thinkingLevel: string | null
  contextTokens: number; maxMessages: number; maxInputChars: number; keepAliveSeconds: number
  ramGiB: number | null; vramGiB: number | null; resourcesConfirmed: boolean }
export const defaultProfile = (): ModelProfile => ({ thinking: 'auto', thinkingLevel: null,
  contextTokens: 4096, maxMessages: 24, maxInputChars: 24000, keepAliveSeconds: 0,
  ramGiB: null, vramGiB: null, resourcesConfirmed: false })

export function validateProfile(input: unknown): ModelProfile {
  const p = object(input, Object.keys(defaultProfile()))
  if (!['auto', 'on', 'off'].includes(String(p.thinking)) ||
      !(p.thinkingLevel === null || (typeof p.thinkingLevel === 'string' && /^[a-zA-Z0-9_-]{1,32}$/.test(p.thinkingLevel))) ||
      !Number.isInteger(p.contextTokens) || Number(p.contextTokens) < 2048 || Number(p.contextTokens) > 32768 ||
      !Number.isInteger(p.maxMessages) || Number(p.maxMessages) < 2 || Number(p.maxMessages) > 64 ||
      !Number.isInteger(p.maxInputChars) || Number(p.maxInputChars) < 4000 || Number(p.maxInputChars) > 128000 ||
      ![0, 60, 300, 600].includes(Number(p.keepAliveSeconds)) || typeof p.keepAliveSeconds !== 'number' ||
      typeof p.resourcesConfirmed !== 'boolean') throw new AppError('Perfil de geração inválido ou fora dos limites', 400)
  for (const key of ['ramGiB', 'vramGiB'])
    if (p[key] !== null && (typeof p[key] !== 'number' || !Number.isFinite(p[key]) || Number(p[key]) < 0 || Number(p[key]) > 100000))
      throw new AppError('Informe capacidades manuais válidas do dispositivo do Ollama', 400)
  if ((Number(p.contextTokens) > 4096 || Number(p.keepAliveSeconds) > 0) &&
      (!p.resourcesConfirmed || Number(p.ramGiB) + Number(p.vramGiB) <= 0))
    throw new AppError('Contexto ampliado/retenção exige perfil manual e confirmação de recursos do runtime', 400)
  return p as ModelProfile
}

export function profileOptions(profile: ModelProfile, details: ModelDetails, modelBytes: number) {
  const maxContext = Math.min(details.contextLength ?? 4096, 32768)
  if (profile.contextTokens > maxContext) throw new AppError(`Contexto excede o limite conhecido deste modelo (${maxContext})`, 409)
  let think: boolean | string | undefined
  if (profile.thinking === 'off') {
    if (!details.thinkingValues.includes(false)) throw new AppError('Este modelo não declara suporte a desativar thinking', 409)
    think = false
  } else if (profile.thinking === 'on') {
    if (profile.thinkingLevel !== null) {
      if (!details.thinkingValues.includes(profile.thinkingLevel)) throw new AppError('Nível de thinking não suportado pelo modelo', 409)
      think = profile.thinkingLevel
    }
    else if (details.thinkingValues.includes(true)) think = true
    else throw new AppError('Selecione um nível de thinking explicitamente suportado por este modelo', 409)
  }
  const minimumMemoryBytes = Math.ceil(modelBytes * 1.15 + 256 * 1024 ** 2)
  const estimatedMemoryBytes = details.kvBytesPerToken === null ? null
    : Math.ceil(modelBytes * 1.15 + details.kvBytesPerToken * profile.contextTokens + 256 * 1024 ** 2)
  if ((profile.ramGiB !== null || profile.vramGiB !== null) &&
      (estimatedMemoryBytes ?? minimumMemoryBytes) > ((profile.ramGiB ?? 0) + (profile.vramGiB ?? 0)) * 1024 ** 3)
    throw new AppError('Estimativa de pesos/cache excede a RAM+VRAM informada; reduza o contexto', 409)
  return { options: { ...(think === undefined ? {} : { think }), contextTokens: profile.contextTokens,
    keepAliveSeconds: profile.keepAliveSeconds }, estimatedMemoryBytes, maxContext }
}

// UTF-8 bytes provide a conservative proxy for byte-token vocabularies. This is
// not a tokenizer: reserve system/output space and never cut a message or turn.
export function conversationContext(history: Message[], profile: ModelProfile, reservedBytes = 0) {
  const outputTokens = Math.min(1024, Math.floor(profile.contextTokens / 4))
  const budget = profile.contextTokens - outputTokens - Buffer.byteLength(GENERAL_CHAT_PROMPT, 'utf8') - 256 - reservedBytes
  const context: Message[] = []
  let used = 0, chars = 0, end = history.length
  while (end > 0) {
    let start = end - 1
    while (start > 0 && history[start].role !== 'user') start--
    if (history[start].role !== 'user') break
    const turn = history.slice(start, end)
    const cost = turn.reduce((sum, m) => sum + Buffer.byteLength(m.content, 'utf8') + 32, 0)
    const size = turn.reduce((sum, m) => sum + m.content.length, 0)
    if (context.length + turn.length > profile.maxMessages || chars + size > profile.maxInputChars || used + cost > budget) {
      if (!context.length) throw new AppError('O turno atual não cabe no contexto configurado. Aumente o contexto com recursos suficientes ou reduza a mensagem; nenhum texto foi cortado.', 400)
      break
    }
    context.unshift(...turn); used += cost; chars += size; end = start
  }
  if (!context.length) throw new AppError('Nenhum turno completo disponível para enviar', 400)
  return context
}
