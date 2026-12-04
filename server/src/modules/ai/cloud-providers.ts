import { existsSync, readFileSync } from 'node:fs'
import {
  isSealedSecretEnvelope,
  sealSecretPayload,
  unsealSecretPayload,
  writeFileAtomic
} from '../../persistence/secret-store.js'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { AppError } from '../../http/errors.js'
import { AIError, defaultModelProfile } from './types.js'
import type { AISettings, ChatInput, GenerateContext, Model, ProviderAdapter } from './types.js'
import { buildProviderMessages } from './openai-compat.js'

export type CloudProviderId = 'gemini' | 'openai' | 'groq' | 'openrouter' | 'deepseek'

export type CloudProviderSpec = {
  id: CloudProviderId
  mode: 'GEMINI' | 'CLOUD'
  name: string
  shortName: string
  description: string
  endpoint: string
  envVar: string
  docsUrl: string
  keyPlaceholder: string
  defaultModel: string
  suggestedModels: string[]
}

export const CLOUD_PROVIDERS: readonly CloudProviderSpec[] = [
  {
    id: 'gemini',
    mode: 'GEMINI',
    name: 'Google Gemini',
    shortName: 'Gemini',
    description: 'Modelos Gemini 2.5 Flash/Pro direto do Google AI Studio (com suporte a imagens).',
    endpoint: 'https://generativelanguage.googleapis.com',
    envVar: 'GEMINI_API_KEY',
    docsUrl: 'https://aistudio.google.com/apikey',
    keyPlaceholder: 'AIza...',
    defaultModel: 'gemini-2.5-flash',
    suggestedModels: ['gemini-2.5-flash', 'gemini-2.5-flash-lite', 'gemini-2.5-pro', 'gemini-2.0-flash']
  },
  {
    id: 'openai',
    mode: 'CLOUD',
    name: 'OpenAI (ChatGPT)',
    shortName: 'OpenAI',
    description: 'Modelos GPT-4o, GPT-4.1 e série o4 direto da API oficial da OpenAI.',
    endpoint: 'https://api.openai.com/v1',
    envVar: 'OPENAI_API_KEY',
    docsUrl: 'https://platform.openai.com/api-keys',
    keyPlaceholder: 'sk-...',
    defaultModel: 'gpt-4o-mini',
    suggestedModels: ['gpt-4o-mini', 'gpt-4o', 'gpt-4.1-mini', 'gpt-4.1', 'o4-mini']
  },
  {
    id: 'groq',
    mode: 'CLOUD',
    name: 'Groq',
    shortName: 'Groq',
    description: 'Inferência ultrarrápida (Llama 3.3, DeepSeek R1) com cota gratuita generosa.',
    endpoint: 'https://api.groq.com/openai/v1',
    envVar: 'GROQ_API_KEY',
    docsUrl: 'https://console.groq.com/keys',
    keyPlaceholder: 'gsk_...',
    defaultModel: 'llama-3.3-70b-versatile',
    suggestedModels: ['llama-3.3-70b-versatile', 'llama-3.1-8b-instant', 'deepseek-r1-distill-llama-70b']
  },
  {
    id: 'openrouter',
    mode: 'CLOUD',
    name: 'OpenRouter',
    shortName: 'OpenRouter',
    description: 'Uma chave para Claude, Gemini, GPT, DeepSeek e modelos gratuitos.',
    endpoint: 'https://openrouter.ai/api/v1',
    envVar: 'OPENROUTER_API_KEY',
    docsUrl: 'https://openrouter.ai/keys',
    keyPlaceholder: 'sk-or-...',
    defaultModel: 'google/gemini-2.5-flash',
    suggestedModels: [
      'google/gemini-2.5-flash',
      'anthropic/claude-3.7-sonnet',
      'openai/gpt-4o-mini',
      'deepseek/deepseek-chat-v3-0324'
    ]
  },
  {
    id: 'deepseek',
    mode: 'CLOUD',
    name: 'DeepSeek',
    shortName: 'DeepSeek',
    description: 'DeepSeek Chat e DeepSeek Reasoner (R1) com ótimo custo-benefício.',
    endpoint: 'https://api.deepseek.com/v1',
    envVar: 'DEEPSEEK_API_KEY',
    docsUrl: 'https://platform.deepseek.com/api_keys',
    keyPlaceholder: 'sk-...',
    defaultModel: 'deepseek-chat',
    suggestedModels: ['deepseek-chat', 'deepseek-reasoner']
  }
]

const PROVIDER_BY_ID = new Map<CloudProviderId, CloudProviderSpec>(
  CLOUD_PROVIDERS.map((p) => [p.id, p])
)
const PROVIDER_BY_ENDPOINT = new Map<string, CloudProviderSpec>(
  CLOUD_PROVIDERS.map((p) => [p.endpoint, p])
)

export function getCloudProvider(id: string): CloudProviderSpec | null {
  return PROVIDER_BY_ID.get(id as CloudProviderId) || null
}

export function findCloudProviderByEndpoint(endpoint: string): CloudProviderSpec | null {
  return PROVIDER_BY_ENDPOINT.get(endpoint) || null
}

type StoredKeysFile = Record<string, Partial<Record<CloudProviderId, string>>>

const PROJECT_DIR = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..')

function resolveDataDir(dataDir?: string) {
  return dataDir || resolve(PROJECT_DIR, process.env.DATA_DIR || './data')
}

function keysFilePath(dataDir?: string) {
  return join(resolveDataDir(dataDir), 'ai-cloud-keys.json')
}

function readAllStoredKeys(dataDir?: string): StoredKeysFile {
  const targetDir = resolveDataDir(dataDir)
  const path = keysFilePath(targetDir)
  if (!existsSync(path)) return {}
  try {
    const parsed = JSON.parse(readFileSync(path, 'utf8'))
    if (isSealedSecretEnvelope(parsed)) {
      const plain = unsealSecretPayload(parsed, targetDir, 'ai-cloud-keys')
      const inner = JSON.parse(plain)
      if (inner && typeof inner === 'object' && !Array.isArray(inner)) {
        return inner as StoredKeysFile
      }
      return {}
    }
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      const legacy = parsed as StoredKeysFile
      // Best-effort transparent upgrade of legacy plaintext key files to sealed storage
      try {
        writeAllStoredKeys(legacy, targetDir)
      } catch {
        // ignore migration write failure on read-only paths
      }
      return legacy
    }
  } catch {
    // Ignore corrupted or undecryptable key file (e.g. restored on another OS user)
  }
  return {}
}

function writeAllStoredKeys(data: StoredKeysFile, dataDir?: string) {
  const targetDir = resolveDataDir(dataDir)
  const envelope = sealSecretPayload(JSON.stringify(data), targetDir, 'ai-cloud-keys')
  writeFileAtomic(keysFilePath(targetDir), JSON.stringify(envelope, null, 2) + '\n', 0o600)
}

export function readStoredCloudKey(
  uid: string | undefined,
  providerId: CloudProviderId,
  dataDir?: string
): string {
  if (!uid) return ''
  const all = readAllStoredKeys(dataDir)
  const raw = all[uid]?.[providerId]
  return typeof raw === 'string' ? raw.trim() : ''
}

export function resolveCloudApiKey(
  uid: string | undefined,
  providerId: CloudProviderId,
  dataDir?: string
): string {
  const local = readStoredCloudKey(uid, providerId, dataDir)
  if (local) return local
  const spec = PROVIDER_BY_ID.get(providerId)
  if (!spec) return ''
  return String(process.env[spec.envVar] || '').trim()
}

export function writeCloudApiKey(
  uid: string,
  providerId: string,
  rawKey: unknown,
  dataDir?: string
) {
  const spec = getCloudProvider(providerId)
  if (!spec) throw new AppError('Provedor de IA em nuvem inválido.', 400)
  if (typeof rawKey !== 'string') throw new AppError('Informe uma chave de API válida.', 400)
  const clean = rawKey.trim()
  if (clean && (clean.length > 400 || /\s/.test(clean))) {
    throw new AppError('Formato de chave de API inválido.', 400)
  }
  const all = readAllStoredKeys(dataDir)
  const userMap = { ...(all[uid] || {}) }
  if (clean) userMap[spec.id] = clean
  else delete userMap[spec.id]
  if (Object.keys(userMap).length) all[uid] = userMap
  else delete all[uid]
  writeAllStoredKeys(all, dataDir)
}

export function deleteUserCloudKeys(uid: string, dataDir?: string) {
  const all = readAllStoredKeys(dataDir)
  if (!(uid in all)) return
  delete all[uid]
  writeAllStoredKeys(all, dataDir)
}

export type CloudProviderStatus = {
  id: CloudProviderId
  mode: 'GEMINI' | 'CLOUD'
  name: string
  shortName: string
  description: string
  endpoint: string
  docsUrl: string
  keyPlaceholder: string
  defaultModel: string
  suggestedModels: string[]
  configured: boolean
  localConfigured: boolean
  envConfigured: boolean
  active: boolean
}

export function listCloudProviderStatuses(
  uid: string,
  activeSettings: AISettings,
  dataDir?: string
): CloudProviderStatus[] {
  const all = readAllStoredKeys(dataDir)
  const userKeys = all[uid] || {}
  return CLOUD_PROVIDERS.map((spec) => {
    const localConfigured = Boolean(userKeys[spec.id]?.trim())
    const envConfigured = Boolean(process.env[spec.envVar]?.trim())
    const active =
      activeSettings.consent &&
      activeSettings.mode === spec.mode &&
      activeSettings.endpoint === spec.endpoint
    return {
      id: spec.id,
      mode: spec.mode,
      name: spec.name,
      shortName: spec.shortName,
      description: spec.description,
      endpoint: spec.endpoint,
      docsUrl: spec.docsUrl,
      keyPlaceholder: spec.keyPlaceholder,
      defaultModel: spec.defaultModel,
      suggestedModels: spec.suggestedModels,
      configured: localConfigured || envConfigured,
      localConfigured,
      envConfigured,
      active
    }
  })
}

async function checkedCloud(providerName: string, response: Response) {
  if (response.ok) return response
  await response.body?.cancel()
  if ([401, 403].includes(response.status)) {
    throw new AIError(
      'AUTH',
      `${providerName} recusou a solicitação. Confira sua chave de API, saldo e permissões.`
    )
  }
  if (response.status === 400 || response.status === 422) {
    throw new AIError('CONFIG', `${providerName} recusou o modelo, os parâmetros ou os anexos. Atualize a lista de modelos e confira a compatibilidade do modelo selecionado.`)
  }
  if (response.status === 429) {
    throw new AIError(
      'QUOTA',
      `Limite de requisições ou cota do ${providerName} atingido. Tente novamente em instantes.`
    )
  }
  if (response.status === 404) {
    throw new AIError('MODEL', `Modelo indisponível no ${providerName}. Selecione outro modelo.`)
  }
  throw new AIError('UNAVAILABLE', `${providerName} indisponível no momento. Tente novamente.`)
}

export class CloudOpenAIAdapter implements ProviderAdapter {
  readonly id = 'cloud-openai'

  constructor(private readonly uid: string) {}

  private resolve(endpoint: string) {
    const spec = findCloudProviderByEndpoint(endpoint)
    if (!spec || spec.mode !== 'CLOUD') {
      throw new AIError('CONFIG', 'Provedor de IA em nuvem não aprovado.')
    }
    const apiKey = resolveCloudApiKey(this.uid, spec.id)
    if (!apiKey) {
      throw new AIError('CONFIG', `Configure a chave de API do ${spec.name} nas Configurações de IA.`)
    }
    const headers: Record<string, string> = {
      'content-type': 'application/json',
      authorization: `Bearer ${apiKey}`
    }
    if (spec.id === 'openrouter') {
      headers['HTTP-Referer'] = 'https://cathub-downloads.vercel.app'
      headers['X-Title'] = 'CatHub'
    }
    return { spec, headers }
  }

  async models(endpoint: string, signal: AbortSignal): Promise<Model[]> {
    const { spec, headers } = this.resolve(endpoint)
    const response = await checkedCloud(
      spec.name,
      await fetch(`${spec.endpoint}/models`, {
        headers,
        signal,
        redirect: 'error',
        credentials: 'omit'
      })
    )
    const raw = (await response.json().catch(() => null)) as { data?: unknown } | null
    if (!Array.isArray(raw?.data)) {
      throw new AIError('PROTOCOL', `Lista de modelos do ${spec.name} inválida.`)
    }
    const found: Model[] = []
    for (const entry of raw.data) {
      if (!entry || typeof entry !== 'object') continue
      const id = (entry as Record<string, unknown>).id
      if (typeof id === 'string' && id.length <= 160 && /^[a-zA-Z0-9][a-zA-Z0-9_.:/-]*$/.test(id)) {
        found.push({ name: id, size: 0 })
      }
      if (found.length >= 160) break
    }
    if (!found.length) {
      throw new AIError('MODEL', `Nenhum modelo disponível no ${spec.name} para esta chave de API.`)
    }
    // Put suggested models first so the most useful models are easy to find
    const suggestedSet = new Set(spec.suggestedModels)
    const prioritized = [
      ...spec.suggestedModels
        .filter((name) => found.some((m) => m.name === name))
        .map((name) => ({ name, size: 0 })),
      ...found.filter((m) => !suggestedSet.has(m.name))
    ]
    return prioritized
  }

  async *generate(
    settings: AISettings,
    input: ChatInput,
    signal: AbortSignal,
    context?: GenerateContext
  ) {
    const { spec, headers } = this.resolve(settings.endpoint)
    if (!settings.model || !/^[a-zA-Z0-9][a-zA-Z0-9_.:/-]{0,159}$/.test(settings.model)) {
      throw new AIError('MODEL', `Selecione um modelo válido para ${spec.name}.`)
    }
    const profile = context?.profile || defaultModelProfile()
    const baseMessages = buildProviderMessages(input, context)
    const providerMessages: Array<Record<string, unknown>> = baseMessages.map((m) => ({
      role: m.role,
      content: m.role === 'system' ? m.content.replaceAll('100% local', 'integrado ao CatHub') : m.content
    }))
    if (input.images?.length) {
      for (let i = providerMessages.length - 1; i >= 0; i--) {
        if (providerMessages[i].role === 'user') {
          providerMessages[i] = {
            role: 'user',
            content: [
              { type: 'text', text: String(providerMessages[i].content || '') },
              ...input.images.map((b64) => ({
                type: 'image_url',
                image_url: { url: `data:image/jpeg;base64,${b64}` }
              }))
            ]
          }
          break
        }
      }
    }

    // Reasoning models reject sampling controls; OpenAI uses a different
    // output-token parameter from the other compatible providers.
    const reasoning = /^(?:o[1-9](?:[.-]|$)|gpt-5(?:[.-]|$))/.test(settings.model)
    const generation = spec.id === 'openai'
      ? { max_completion_tokens: profile.numPredict, ...(!reasoning ? { temperature: profile.temperature, top_p: profile.topP } : {}) }
      : { max_tokens: profile.numPredict, ...(settings.model !== 'deepseek-reasoner' ? { temperature: profile.temperature, top_p: profile.topP } : {}) }
    const response = await checkedCloud(
      spec.name,
      await fetch(`${spec.endpoint}/chat/completions`, {
        method: 'POST',
        headers,
        signal,
        redirect: 'error',
        credentials: 'omit',
        body: JSON.stringify({
          model: settings.model,
          messages: providerMessages,
          stream: true,
          ...generation
        })
      })
    )
    if (!response.body) {
      throw new AIError('DISCONNECTED', `${spec.name} encerrou a conexão sem resposta.`)
    }

    const reader = response.body.getReader()
    const decoder = new TextDecoder()
    let buffer = ''
    let bytes = 0
    let finished = false

    try {
      while (true) {
        const { done, value } = await reader.read()
        if (value) {
          bytes += value.byteLength
          if (bytes > 2_000_000) {
            throw new AIError('LIMIT', `Resposta do ${spec.name} excedeu o limite de transporte.`)
          }
          buffer += decoder.decode(value, { stream: true })
        }
        if (done) buffer += decoder.decode()
        const lines = buffer.split(/\r?\n/)
        buffer = lines.pop() || ''
        if (done && buffer.trim()) lines.push(buffer)

        for (const rawLine of lines) {
          const line = rawLine.trim()
          if (!line || line.startsWith(':')) continue
          if (!line.startsWith('data:')) continue
          const payload = line.slice(5).trim()
          if (!payload) continue
          if (payload === '[DONE]') {
            finished = true
            break
          }
          let data: {
            error?: unknown
            choices?: Array<{ delta?: { content?: unknown }; finish_reason?: string | null }>
          }
          try {
            data = JSON.parse(payload)
          } catch {
            continue
          }
          if (data.error) {
            throw new AIError('UNAVAILABLE', `${spec.name} interrompeu a geração. Tente novamente.`)
          }
          const choice = data.choices?.[0]
          if (typeof choice?.delta?.content === 'string' && choice.delta.content) {
            yield choice.delta.content
          }
          if (choice?.finish_reason) {
            finished = true
          }
        }
        if (finished || done) break
      }
    } finally {
      await reader.cancel().catch(() => {})
      reader.releaseLock()
    }
    if (!finished) {
      throw new AIError('DISCONNECTED', `Conexão com ${spec.name} interrompida antes de concluir.`)
    }
  }
}
