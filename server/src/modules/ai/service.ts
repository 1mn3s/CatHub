import { AppError } from '../../http/errors.js'
import * as repo from './repository.js'
import { approvedEndpoint, approvedEndpoints, settingsInput } from './validation.js'
import { OllamaAdapter } from './ollama.js'
import { AIError, MAX_RESPONSE } from './types.js'
import type { AISettings, ChatInput, ProviderAdapter } from './types.js'
import { cancelModels } from './model-manager.js'

export function providerFor(settings: AISettings): ProviderAdapter {
  if (settings.mode !== 'LOCAL_SERVER' || !settings.consent)
    throw new AppError('IA desligada ou modo indisponível. Nenhum modelo foi chamado.', 409)
  approvedEndpoint(settings.endpoint) // Revalidate if administrator revokes an endpoint.
  return new OllamaAdapter()
}
const active = new Map<string, { id: string; controller: AbortController }>()
export function stop(uid: string, id?: string) {
  const operation = active.get(uid)
  if (id && (!operation || operation.id !== id)) throw new AppError('Operação não encontrada', 404)
  operation?.controller.abort(new AIError('CANCELLED', 'Operação cancelada.'))
}
export function settings(uid: string) {
  return {
    settings: repo.readSettings(uid),
    endpoints: approvedEndpoints(),
    supportedModes: ['OFF', 'LOCAL_SERVER'],
    provider: 'ollama'
  }
}
export function configure(uid: string, input: unknown) {
  const value = settingsInput(input)
  stop(uid)
  cancelModels(uid)
  repo.writeSettings(uid, value)
  return settings(uid)
}
export function remove(uid: string) {
  stop(uid)
  cancelModels(uid)
  repo.deleteData(uid)
}
export function exportData(uid: string) {
  return {
    format: 'catstudy-ai-export',
    version: 1,
    exportedAt: new Date().toISOString(),
    settings: repo.readSettings(uid),
    history: repo.history(uid)
  }
}
function timeoutMs() {
  const value = Number(process.env.CATSTUDY_AI_TIMEOUT_MS || 60000)
  return Number.isFinite(value) ? Math.max(50, Math.min(value, 120000)) : 60000
}
export function aiError(error: unknown, signal?: AbortSignal) {
  const reason = signal?.aborted ? signal.reason : error
  return reason instanceof AIError
    ? reason
    : new AIError(
        'UNAVAILABLE',
        'Não foi possível conectar ao Ollama local. Verifique se está em execução.'
      )
}
export async function models(uid: string, signal: AbortSignal) {
  const value = repo.readSettings(uid),
    adapter = providerFor(value)
  const deadline = AbortSignal.timeout(Math.min(timeoutMs(), 10000))
  const combined = AbortSignal.any([signal, deadline])
  try {
    return await adapter.models(value.endpoint, combined)
  } catch (error) {
    throw new AppError(
      deadline.aborted ? 'Tempo esgotado ao consultar Ollama.' : aiError(error, signal).message,
      409
    )
  }
}
export function start(uid: string, input: ChatInput) {
  const value = repo.readSettings(uid),
    adapter = providerFor(value)
  if (!value.model) throw new AppError('Selecione um modelo instalado e salve a configuração', 400)
  if (active.has(uid))
    throw new AppError('Já existe uma geração ativa. Cancele antes de iniciar outra.', 409)
  const controller = new AbortController()
  active.set(uid, { id: input.requestId, controller })
  const timer = setTimeout(
    () =>
      controller.abort(new AIError('TIMEOUT', 'Tempo de geração esgotado. Tente um modelo menor.')),
    timeoutMs()
  )
  const dispose = () => {
    clearTimeout(timer)
    if (active.get(uid)?.controller === controller) active.delete(uid)
  }
  async function* output() {
    let response = ''
    try {
      const installed = await adapter.models(value.endpoint, controller.signal)
      if (!installed.some((model) => model.name === value.model))
        throw new AIError(
          'MODEL',
          'Modelo local não instalado ou não permitido. Atualize a lista de modelos.'
        )
      for await (const token of adapter.generate(value, input, controller.signal)) {
        const text = token.slice(0, MAX_RESPONSE - response.length)
        response += text
        if (text) yield text
        if (response.length >= MAX_RESPONSE)
          throw new AIError(
            'LIMIT',
            'Limite de resposta atingido. O texto parcial não pode ser aplicado.'
          )
      }
      if (controller.signal.aborted) throw controller.signal.reason
      if (!response.trim()) throw new AIError('EMPTY', 'O modelo não retornou texto.')
      const current = repo.readSettings(uid)
      // Never store cancelled/partial answers, or data after consent was revoked.
      if (
        value.historyEnabled &&
        current.mode === 'LOCAL_SERVER' &&
        current.consent &&
        current.historyEnabled
      )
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
