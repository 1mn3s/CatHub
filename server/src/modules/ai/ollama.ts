import { AIError, defaultModelProfile } from './types.js'
import type { AISettings, ChatInput, GenerateContext, Model, ProviderAdapter } from './types.js'
import { buildProviderMessages } from './openai-compat.js'
import { MAX_STREAM_FRAME } from './response-limits.js'

function resolveKeepAlive(profileKeepAlive?: string): string | number {
  const envRaw = process.env.CATSTUDY_AI_KEEP_ALIVE?.trim()
  const raw = envRaw !== undefined && envRaw !== '' ? envRaw : profileKeepAlive
  if (!raw) return '5m'
  if (raw === '0') return 0
  return raw
}

export async function* ndjson(
  response: Response,
  maxBytes = 4_000_000
): AsyncGenerator<Record<string, unknown>> {
  if (!response.body)
    throw new AIError('DISCONNECTED', 'O servidor encerrou a conexão sem resposta.')
  const reader = response.body.getReader(),
    decoder = new TextDecoder()
  let buffer = '',
    bytes = 0
  try {
    while (true) {
      const { done, value } = await reader.read()
      if (value) {
        bytes += value.byteLength
        if (bytes > maxBytes)
          throw new AIError('LIMIT', 'A resposta ultrapassou o limite de transporte.')
        buffer += decoder.decode(value, { stream: true })
      }
      if (done) buffer += decoder.decode()
      const parts = buffer.split('\n')
      buffer = parts.pop() || ''
      if (done && buffer.trim()) {
        parts.push(buffer)
        buffer = ''
      }
      for (const part of parts) {
        if (!part.trim()) continue
        let record: unknown
        try {
          record = JSON.parse(part)
        } catch {
          throw new AIError('PROTOCOL', 'Resposta inválida do Ollama.')
        }
        if (!record || typeof record !== 'object' || Array.isArray(record))
          throw new AIError('PROTOCOL', 'Resposta inválida do Ollama.')
        yield record as Record<string, unknown>
      }
      if (buffer.length > MAX_STREAM_FRAME) throw new AIError('LIMIT', 'Bloco de resposta excessivo.')
      if (done) break
    }
  } finally {
    await reader.cancel().catch(() => {})
    reader.releaseLock()
  }
}

export class OllamaAdapter implements ProviderAdapter {
  readonly id = 'ollama'
  async models(endpoint: string, signal: AbortSignal): Promise<Model[]> {
    const response = await fetch(`${endpoint}/api/tags`, {
      signal,
      redirect: 'error',
      credentials: 'omit'
    })
    if (!response.ok) {
      await response.body?.cancel()
      throw new AIError('UNAVAILABLE', 'Ollama indisponível ao consultar modelos.')
    }
    if (!response.body) throw new AIError('DISCONNECTED', 'Lista de modelos vazia.')
    const reader = response.body.getReader(),
      chunks: Uint8Array[] = []
    let size = 0
    try {
      while (true) {
        const { done, value } = await reader.read()
        if (done) break
        size += value.byteLength
        if (size > 1000000) throw new AIError('LIMIT', 'Lista de modelos excessiva.')
        chunks.push(value)
      }
    } finally {
      await reader.cancel().catch(() => {})
      reader.releaseLock()
    }
    let data: Record<string, unknown>
    try {
      data = JSON.parse(Buffer.concat(chunks).toString('utf8'))
    } catch {
      throw new AIError('PROTOCOL', 'Lista de modelos inválida.')
    }
    if (!Array.isArray(data?.models) || data.models.length > 256)
      throw new AIError('PROTOCOL', 'Lista de modelos inválida.')
    return data.models.flatMap((item: unknown) => {
      if (!item || typeof item !== 'object') return []
      const m = item as Record<string, unknown>
      if (
        typeof m.name !== 'string' ||
        m.name.length > 160 ||
        !/^[a-zA-Z0-9][a-zA-Z0-9_.:/-]*$/.test(m.name) ||
        /cloud/i.test(m.name) ||
        m.remote_host ||
        m.remote_model ||
        typeof m.size !== 'number' ||
        !Number.isSafeInteger(m.size) ||
        m.size <= 0
      )
        return []
      return [{ name: m.name, size: m.size }]
    })
  }
  async *generate(
    settings: AISettings,
    input: ChatInput,
    signal: AbortSignal,
    context?: GenerateContext
  ) {
    const profile = context?.profile || defaultModelProfile()
    const messages: Array<{ role: 'system' | 'user' | 'assistant'; content: string; images?: string[] }> =
      buildProviderMessages(input, context).map((m) => ({ ...m }))
    if (input.images?.length) {
      for (let i = messages.length - 1; i >= 0; i--) {
        if (messages[i].role === 'user') {
          messages[i].images = input.images
          break
        }
      }
    }
    const response = await fetch(`${settings.endpoint}/api/chat`, {
      method: 'POST',
      signal,
      redirect: 'error',
      credentials: 'omit',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        model: settings.model,
        messages,
        stream: true,
        think: profile.think,
        keep_alive: resolveKeepAlive(profile.keepAlive),
        options: {
          temperature: profile.temperature,
          top_p: profile.topP,
          repeat_penalty: profile.repeatPenalty,
          num_predict: profile.numPredict,
          num_ctx: profile.numCtx
        }
      })
    })
    if (!response.ok) {
      await response.body?.cancel()
      throw new AIError(
        'UNAVAILABLE',
        'Ollama recusou a geração. Confira o modelo e o servidor local.'
      )
    }
    let finished = false
    for await (const record of ndjson(response)) {
      context?.onActivity?.()
      if (record.error)
        throw new AIError('PROVIDER', 'O modelo retornou um erro. Confira o Ollama local.')
      const message = record.message as { content?: unknown } | undefined
      if (typeof message?.content === 'string') yield message.content
      if (record.done === true) {
        if (record.done_reason === 'length')
          throw new AIError('TRUNCATED', 'O modelo atingiu o limite de tokens desta etapa.')
        finished = true
        break
      }
    }
    if (!finished)
      throw new AIError('DISCONNECTED', 'Conexão interrompida antes de concluir a resposta.')
  }
}
