import { AIError, defaultModelProfile } from './types.js'
import type { AISettings, ChatInput, GenerateContext, Model, ProviderAdapter } from './types.js'
import { buildProviderMessages } from './openai-compat.js'
import { resolveCloudApiKey } from './cloud-providers.js'

// Fixed origin: user-supplied endpoints must never receive the server's API key.
export const GEMINI_ENDPOINT = 'https://generativelanguage.googleapis.com'
export const geminiConfigured = (uid?: string) => Boolean(resolveCloudApiKey(uid, 'gemini'))

function headers(uid?: string) {
  const key = resolveCloudApiKey(uid, 'gemini')
  if (!key) throw new AIError('CONFIG', 'Configure a chave da API do Google Gemini em Configurações → IA & Nuvem (ou defina GEMINI_API_KEY).')
  return { 'content-type': 'application/json', 'x-goog-api-key': key }
}

async function checked(response: Response) {
  if (response.ok) return response
  await response.body?.cancel()
  // Do not expose upstream bodies, request headers or credentials.
  if ([400, 401, 403].includes(response.status))
    throw new AIError('AUTH', 'Gemini recusou a solicitação. Confira a chave, as permissões e os parâmetros do modelo.')
  if (response.status === 429)
    throw new AIError('QUOTA', 'Cota ou limite de requisições do Gemini atingido. Confira o Google AI Studio e tente mais tarde.')
  if (response.status === 404)
    throw new AIError('MODEL', 'Modelo Gemini indisponível. Atualize a lista de modelos.')
  throw new AIError('UNAVAILABLE', 'Gemini indisponível no momento. Tente novamente.')
}

export class GeminiAdapter implements ProviderAdapter {
  readonly id = 'gemini'

  constructor(private readonly uid?: string) {}

  async models(_endpoint: string, signal: AbortSignal): Promise<Model[]> {
    const models: Model[] = []
    let pageToken = ''
    for (let page = 0; page < 10; page++) {
      const url = new URL(`${GEMINI_ENDPOINT}/v1beta/models`)
      url.searchParams.set('pageSize', '100')
      if (pageToken) url.searchParams.set('pageToken', pageToken)
      const response = await checked(await fetch(url, { headers: headers(this.uid), signal, redirect: 'error' }))
      const data = await response.json() as {
        models?: { name?: string; supportedGenerationMethods?: string[] }[]
        nextPageToken?: string
      }
      if (!Array.isArray(data.models)) throw new AIError('PROTOCOL', 'Lista de modelos Gemini inválida.')
      for (const entry of data.models) {
        const name = entry.name?.replace(/^models\//, '') || ''
        if (/^gemini-[a-zA-Z0-9._-]{1,150}$/.test(name) && entry.supportedGenerationMethods?.includes('generateContent'))
          models.push({ name, size: 0 })
      }
      pageToken = data.nextPageToken || ''
      if (!pageToken) return models
    }
    throw new AIError('LIMIT', 'Lista de modelos Gemini excessiva.')
  }

  async *generate(settings: AISettings, input: ChatInput, signal: AbortSignal, context?: GenerateContext) {
    if (!/^gemini-[a-zA-Z0-9._-]{1,150}$/.test(settings.model))
      throw new AIError('MODEL', 'Selecione um modelo Gemini válido.')
    const profile = context?.profile || defaultModelProfile()
    const messages = buildProviderMessages(input, context)
    const system = messages.filter(m => m.role === 'system').map(m => m.content.replaceAll('100% local', 'integrado ao CatHub')).join('\n')
    const contents = messages.filter(m => m.role !== 'system').map(m => ({
      role: m.role === 'assistant' ? 'model' : 'user',
      parts: [{ text: m.content }] as Array<{ text: string } | { inlineData: { mimeType: string; data: string } }>
    }))
    const lastUser = [...contents].reverse().find(m => m.role === 'user')
    for (const data of input.images || []) {
      const bytes = Buffer.from(data, 'base64')
      const mimeType = bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
        ? 'image/png' : bytes.subarray(0, 4).toString() === 'RIFF' ? 'image/webp' : 'image/jpeg'
      lastUser?.parts.push({ inlineData: { mimeType, data } })
    }
    const response = await checked(await fetch(`${GEMINI_ENDPOINT}/v1beta/models/${settings.model}:streamGenerateContent?alt=sse`, {
      method: 'POST', headers: headers(this.uid), signal, redirect: 'error',
      body: JSON.stringify({
        contents,
        ...(system ? { systemInstruction: { parts: [{ text: system }] } } : {}),
        generationConfig: { temperature: profile.temperature, topP: profile.topP, maxOutputTokens: profile.numPredict }
      })
    }))
    if (!response.body) throw new AIError('DISCONNECTED', 'Gemini encerrou a conexão sem resposta.')
    const reader = response.body.getReader()
    const decoder = new TextDecoder()
    let buffer = '', bytes = 0, finished = false
    try {
      while (true) {
        const { done, value } = await reader.read()
        if (value) {
          bytes += value.byteLength
          if (bytes > 2_000_000) throw new AIError('LIMIT', 'Resposta Gemini excedeu o limite de transporte.')
          buffer += decoder.decode(value, { stream: true })
        }
        if (done) buffer += decoder.decode()
        const events = buffer.split(/\r?\n\r?\n/)
        buffer = events.pop() || ''
        if (done && buffer.trim()) events.push(buffer)
        for (const event of events) {
          const payload = event.split(/\r?\n/).filter(line => line.startsWith('data:')).map(line => line.slice(5).trimStart()).join('\n')
          if (!payload) continue
          let data
          try { data = JSON.parse(payload) } catch { throw new AIError('PROTOCOL', 'Resposta Gemini inválida.') }
          if (data.error) throw new AIError('UNAVAILABLE', 'Gemini interrompeu a geração. Tente novamente.')
          if (data.promptFeedback?.blockReason) throw new AIError('BLOCKED', 'Gemini bloqueou esta solicitação. Reformule a mensagem.')
          const candidate = data.candidates?.[0]
          if (candidate?.finishReason && candidate.finishReason !== 'STOP')
            throw new AIError(candidate.finishReason === 'MAX_TOKENS' ? 'LIMIT' : 'BLOCKED', 'Gemini não concluiu a resposta. Ajuste o limite de saída ou reformule a mensagem.')
          for (const part of candidate?.content?.parts || [])
            if (typeof part.text === 'string' && !part.thought) yield part.text
          if (candidate?.finishReason === 'STOP') finished = true
        }
        if (done) break
      }
    } finally {
      await reader.cancel().catch(() => {})
      reader.releaseLock()
    }
    if (!finished) throw new AIError('DISCONNECTED', 'Conexão Gemini interrompida antes de concluir a resposta.')
  }
}
