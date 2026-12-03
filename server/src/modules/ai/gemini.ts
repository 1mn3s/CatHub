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

async function readSafeErrorMessage(response: Response): Promise<string> {
  try {
    const raw = (await response.text()).slice(0, 8192)
    const parsed = JSON.parse(raw) as { error?: { message?: unknown; status?: unknown } }
    return typeof parsed?.error?.message === 'string' ? parsed.error.message : ''
  } catch {
    return ''
  }
}

async function checked(response: Response) {
  if (response.ok) return response
  // Parse only known safe patterns from upstream JSON; never echo raw bodies or credentials.
  const upstreamMsg = await readSafeErrorMessage(response)
  if (response.status === 400) {
    if (/api.?key|invalid.*key/i.test(upstreamMsg)) {
      throw new AIError('AUTH', 'Chave da API do Gemini inválida. Confira sua chave do Google AI Studio em Configurações → IA & Nuvem.')
    }
    throw new AIError('AUTH', 'Gemini recusou os parâmetros ou o formato da solicitação para este modelo. Tente outro modelo Gemini.')
  }
  if (response.status === 401 || response.status === 403)
    throw new AIError('AUTH', 'Gemini recusou a autenticação. Confira a chave da API e as permissões no Google AI Studio.')
  if (response.status === 429) {
    if (/limit:\s*0\b|free.?tier/i.test(upstreamMsg)) {
      throw new AIError('QUOTA', 'Este modelo Gemini não possui cota disponível no plano gratuito (limite 0). Selecione outro modelo (ex.: Flash/Flash-Lite) ou habilite faturamento no Google AI Studio.')
    }
    const retryMatch = upstreamMsg.match(/retry in\s+(\d+)/i)
    if (retryMatch) {
      throw new AIError('QUOTA', `Limite de requisições do Gemini atingido. Tente novamente em ~${retryMatch[1]}s ou selecione outro modelo.`)
    }
    throw new AIError('QUOTA', 'Cota ou limite de requisições do Gemini atingido. Confira o Google AI Studio ou selecione outro modelo e tente mais tarde.')
  }
  if (response.status === 404)
    throw new AIError('MODEL', 'Modelo Gemini indisponível ou descontinuado. Clique em "Testar e listar modelos" nas Configurações de IA para atualizar.')
  throw new AIError('UNAVAILABLE', 'Gemini indisponível no momento. Tente novamente.')
}

const NON_CHAT_GEMINI_RE = /(?:^|-)(?:tts|image|imagen|veo|robotics|computer-use|audio|live|aqa|embedding|learnlm)(?:-|$)/i

function geminiModelPriority(name: string): number {
  const lower = name.toLowerCase()
  let score = 0
  if (lower.includes('preview') || lower.includes('exp') || lower.includes('thinking')) score += 20
  if (lower.includes('flash-lite')) score += 2
  else if (lower.includes('flash')) score += 0
  else if (lower.includes('pro')) score += 5
  else score += 10
  return score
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
        if (
          /^gemini-[a-zA-Z0-9._-]{1,150}$/.test(name) &&
          !NON_CHAT_GEMINI_RE.test(name) &&
          entry.supportedGenerationMethods?.includes('generateContent')
        ) {
          models.push({ name, size: 0 })
        }
      }
      pageToken = data.nextPageToken || ''
      if (!pageToken) {
        models.sort((a, b) => geminiModelPriority(a.name) - geminiModelPriority(b.name))
        return models
      }
    }
    throw new AIError('LIMIT', 'Lista de modelos Gemini excessiva.')
  }

  async *generate(settings: AISettings, input: ChatInput, signal: AbortSignal, context?: GenerateContext) {
    if (!/^gemini-[a-zA-Z0-9._-]{1,150}$/.test(settings.model))
      throw new AIError('MODEL', 'Selecione um modelo Gemini válido.')
    const profile = context?.profile || defaultModelProfile()
    const messages = buildProviderMessages(input, context)
    const system = messages.filter(m => m.role === 'system').map(m => m.content.replaceAll('100% local', 'integrado ao CatHub')).join('\n')
    const contents: Array<{
      role: 'user' | 'model'
      parts: Array<{ text: string } | { inlineData: { mimeType: string; data: string } }>
    }> = []
    for (const m of messages) {
      if (m.role === 'system') continue
      const role: 'user' | 'model' = m.role === 'assistant' ? 'model' : 'user'
      const prev = contents.at(-1)
      if (prev && prev.role === role) {
        prev.parts.push({ text: m.content })
      } else {
        contents.push({ role, parts: [{ text: m.content }] })
      }
    }
    const lastUser = [...contents].reverse().find(m => m.role === 'user')
    for (const data of input.images || []) {
      const bytes = Buffer.from(data, 'base64')
      const mimeType = bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
        ? 'image/png' : bytes.subarray(0, 4).toString() === 'RIFF' ? 'image/webp' : 'image/jpeg'
      lastUser?.parts.push({ inlineData: { mimeType, data } })
    }
    // Thinking-capable Gemini models count internal reasoning tokens against maxOutputTokens.
    const maxOutputTokens = Math.max(profile.numPredict, input.deepResearch ? 8192 : 4096)
    const response = await checked(await fetch(`${GEMINI_ENDPOINT}/v1beta/models/${settings.model}:streamGenerateContent?alt=sse`, {
      method: 'POST', headers: headers(this.uid), signal, redirect: 'error',
      body: JSON.stringify({
        contents,
        ...(system ? { systemInstruction: { parts: [{ text: system }] } } : {}),
        generationConfig: { temperature: profile.temperature, topP: profile.topP, maxOutputTokens }
      })
    }))
    if (!response.body) throw new AIError('DISCONNECTED', 'Gemini encerrou a conexão sem resposta.')
    const reader = response.body.getReader()
    const decoder = new TextDecoder()
    let buffer = '', bytes = 0, finished = false, yieldedAny = false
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
          for (const part of candidate?.content?.parts || []) {
            if (typeof part.text === 'string' && !part.thought && part.text) {
              yieldedAny = true
              yield part.text
            }
          }
          if (candidate?.finishReason) {
            if (candidate.finishReason === 'STOP') {
              finished = true
            } else if (candidate.finishReason === 'MAX_TOKENS' && yieldedAny) {
              finished = true
            } else {
              throw new AIError(
                candidate.finishReason === 'MAX_TOKENS' ? 'LIMIT' : 'BLOCKED',
                'Gemini não concluiu a resposta. Ajuste o limite de saída ou reformule a mensagem.'
              )
            }
          }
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
