import { AppError } from '../../http/errors.js'
import * as repo from './repository.js'
import { approvedEndpoint, requestId } from './validation.js'
import { AIError } from './types.js'
import { ndjson, OllamaAdapter } from './ollama.js'
import { invalidateModelsCache } from './service.js'

const operations = new Map<string, { uid: string; id: string; controller: AbortController }>()
function configured(uid: string) {
  const value = repo.readSettings(uid)
  if (value.mode !== 'LOCAL_SERVER' || !value.consent)
    throw new AppError('IA desligada. Ative e autorize o runtime antes de gerenciar modelos.', 409)
  return { ...value, endpoint: approvedEndpoint(value.endpoint) }
}
function timeout() {
  const value = Number(process.env.CATSTUDY_AI_TIMEOUT_MS || 60000)
  return Number.isFinite(value) ? Math.max(50, Math.min(value, 120000)) : 60000
}
async function call(
  endpoint: string,
  path: string,
  signal: AbortSignal,
  method = 'GET',
  body?: unknown
) {
  const response = await fetch(endpoint + path, {
    method,
    signal,
    redirect: 'error',
    credentials: 'omit',
    headers: { 'content-type': 'application/json' },
    ...(body ? { body: JSON.stringify(body) } : {})
  })
  if (!response.ok) {
    await response.body?.cancel()
    throw new AIError(
      'PROVIDER',
      'Ollama recusou a operação. Confira conexão, modelo e espaço no runtime.'
    )
  }
  return response
}
async function json(response: Response) {
  if (!response.body) throw new AIError('PROTOCOL', 'Resposta vazia do runtime.')
  const reader = response.body.getReader()
  const chunks: Uint8Array[] = []
  let bytes = 0
  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      bytes += value.byteLength
      if (bytes > 1000000) throw new AIError('LIMIT', 'Resposta excessiva do runtime.')
      chunks.push(value)
    }
    const data = JSON.parse(Buffer.concat(chunks).toString('utf8'))
    if (!data || typeof data !== 'object' || Array.isArray(data)) throw Error('Invalid JSON')
    return data as Record<string, unknown>
  } finally {
    await reader.cancel().catch(() => {})
    reader.releaseLock()
  }
}
const OLLAMA_PULL_RE = /^[a-z0-9][a-z0-9_-]*(?::[a-zA-Z0-9._-]+)?$/
const HF_PULL_RE = /^hf\.co\/[a-zA-Z0-9][a-zA-Z0-9._-]*\/[a-zA-Z0-9][a-zA-Z0-9._-]*(?::[a-zA-Z0-9._-]+)?$/

export function modelName(value: unknown, pull = false) {
  if (
    typeof value !== 'string' ||
    value.length > 160 ||
    value.includes('..') ||
    /cloud/i.test(value) ||
    !(pull
      ? OLLAMA_PULL_RE.test(value) || HF_PULL_RE.test(value)
      : /^[a-zA-Z0-9][a-zA-Z0-9_.:/-]*$/.test(value))
  )
    throw new AppError(
      'Identificador inválido. Downloads aceitam nome:tag da biblioteca Ollama ou hf.co/autor/repositorio:quantizacao.',
      400
    )
  return pull && !value.includes(':') && !HF_PULL_RE.test(value) ? `${value}:latest` : value
}
function input(data: unknown) {
  if (!data || typeof data !== 'object' || Array.isArray(data))
    throw new AppError('Operação inválida', 400)
  return data as Record<string, unknown>
}
export async function runtime(uid: string, signal: AbortSignal) {
  const value = configured(uid)
  const combined = AbortSignal.any([signal, AbortSignal.timeout(Math.min(timeout(), 10000))])
  const [version, models, running] = await Promise.all([
    call(value.endpoint, '/api/version', combined).then(json),
    new OllamaAdapter().models(value.endpoint, combined),
    call(value.endpoint, '/api/ps', combined).then(json)
  ])
  if (
    typeof version.version !== 'string' ||
    version.version.length > 80 ||
    !Array.isArray(running.models) ||
    running.models.length > 256
  )
    throw new AIError('PROTOCOL', 'Metadados inválidos do runtime.')
  return {
    endpoint: value.endpoint,
    version: version.version,
    models,
    running: running.models.flatMap((item: Record<string, unknown> | null) => {
      if (
        !item ||
        typeof item.name !== 'string' ||
        !models.some((model) => model.name === item.name)
      )
        return []
      return [
        {
          name: item.name,
          size:
            typeof item.size === 'number' && Number.isSafeInteger(item.size) && item.size >= 0
              ? item.size
              : 0
        }
      ]
    })
  }
}
export function cancelModels(uid: string, id?: string) {
  for (const operation of operations.values())
    if (operation.uid === uid && (!id || id === operation.id))
      operation.controller.abort(
        new AIError(
          'CANCELLED',
          'Download cancelado. O runtime pode manter camadas parciais para retomada.'
        )
      )
}
export function pull(uid: string, data: unknown) {
  const value = configured(uid),
    body = input(data)
  const model = modelName(body.model, true),
    id = requestId(body.requestId)
  if (body.confirm !== true || body.spaceConfirmed !== true)
    throw new AppError(
      'Confirme origem e espaço livre no dispositivo do runtime antes do download.',
      400
    )
  if (operations.has(value.endpoint))
    throw new AppError('Já existe uma operação de modelos neste runtime.', 409)
  const controller = new AbortController()
  const entry = { uid, id, controller }
  operations.set(value.endpoint, entry)
  let timer: ReturnType<typeof setTimeout>
  const reset = () => {
    clearTimeout(timer)
    timer = setTimeout(
      () =>
        controller.abort(
          new AIError('TIMEOUT', 'Download sem progresso. Verifique o runtime e tente retomar.')
        ),
      timeout()
    )
  }
  const maximum = setTimeout(
    () =>
      controller.abort(
        new AIError('TIMEOUT', 'Limite de duas horas atingido. Tente retomar o download.')
      ),
    7200000
  )
  reset()
  const dispose = () => {
    clearTimeout(timer)
    clearTimeout(maximum)
    if (operations.get(value.endpoint) === entry) operations.delete(value.endpoint)
  }
  async function* output() {
    const layers = new Map<string, { total: number; completed: number }>()
    let aggTotal = 0
    let aggCompleted = 0
    let lastEmitAt = 0
    let lastStatus = ''
    let lastPercent: number | null = null
    try {
      const response = await call(value.endpoint, '/api/pull', controller.signal, 'POST', {
        model,
        stream: true
      })
      let success = false
      for await (const record of ndjson(response, 8000000)) {
        reset()
        if (record.error)
          throw new AIError(
            'PROVIDER',
            'Falha no download. Confira identificador, conexão e espaço no runtime; você pode tentar retomar.'
          )
        if (typeof record.status !== 'string' || record.status.length > 500)
          throw new AIError('PROTOCOL', 'Progresso inválido do runtime.')
        if (typeof record.digest === 'string' && /^sha256:[a-f0-9]{64}$/.test(record.digest)) {
          if (!layers.has(record.digest) && layers.size >= 256)
            throw new AIError('LIMIT', 'Camadas excessivas.')
          const previous = layers.get(record.digest)
          const total = record.total === undefined ? previous?.total || 0 : record.total
          const completed =
            record.completed === undefined ? previous?.completed || 0 : record.completed
          if (
            typeof total !== 'number' ||
            typeof completed !== 'number' ||
            !Number.isSafeInteger(total) ||
            !Number.isSafeInteger(completed) ||
            total < 0 ||
            completed < 0 ||
            completed > total
          )
            throw new AIError('PROTOCOL', 'Contagem de bytes inválida.')
          aggTotal += total - (previous?.total || 0)
          aggCompleted += completed - (previous?.completed || 0)
          layers.set(record.digest, { total, completed })
        }
        if (!Number.isSafeInteger(aggTotal) || !Number.isSafeInteger(aggCompleted))
          throw new AIError('LIMIT', 'Contagem agregada de bytes excessiva.')
        const status = record.status.slice(0, 200)
        const percent = aggTotal ? Math.min(100, Math.floor((aggCompleted / aggTotal) * 100)) : null
        const nowMs = Date.now()
        const isTerminal = record.status === 'success' || (aggTotal > 0 && aggCompleted === aggTotal)
        const shouldEmit =
          isTerminal ||
          lastEmitAt === 0 ||
          status !== lastStatus ||
          percent !== lastPercent ||
          nowMs - lastEmitAt >= 150
        if (shouldEmit) {
          lastEmitAt = nowMs
          lastStatus = status
          lastPercent = percent
          yield {
            type: 'progress',
            status,
            total: aggTotal,
            completed: aggCompleted,
            percent
          }
        }
        if (record.status === 'success') {
          success = true
          invalidateModelsCache(value.endpoint)
          break
        }
      }
      if (controller.signal.aborted) throw controller.signal.reason
      if (!success)
        throw new AIError(
          'DISCONNECTED',
          'Download interrompido antes da confirmação do runtime. Tente retomar.'
        )
    } finally {
      dispose()
    }
  }
  return {
    output: output(),
    signal: controller.signal,
    dispose,
    cancel: () =>
      controller.abort(
        new AIError('CANCELLED', 'Download cancelado. A interrupção efetiva depende do runtime.')
      )
  }
}
export async function removeModel(uid: string, data: unknown, signal: AbortSignal) {
  const value = configured(uid),
    body = input(data),
    model = modelName(body.model)
  if (body.confirm !== true) throw new AppError('Confirme a exclusão do modelo no runtime.', 400)
  if (operations.has(value.endpoint))
    throw new AppError('Aguarde ou cancele a operação do runtime.', 409)
  const controller = new AbortController()
  const entry = { uid, id: '', controller }
  operations.set(value.endpoint, entry)
  try {
    const combined = AbortSignal.any([
      signal,
      controller.signal,
      AbortSignal.timeout(Math.min(timeout(), 10000))
    ])
    const installed = await new OllamaAdapter().models(value.endpoint, combined)
    if (!installed.some((item) => item.name === model))
      throw new AppError('Modelo não instalado', 404)
    const running = await json(await call(value.endpoint, '/api/ps', combined))
    if (!Array.isArray(running.models)) throw new AIError('PROTOCOL', 'Lista de execução inválida.')
    if (running.models.some((item) => item?.name === model))
      throw new AppError('Modelo em execução. Aguarde sua liberação antes de excluir.', 409)
    const response = await call(value.endpoint, '/api/delete', combined, 'DELETE', { model })
    await response.body?.cancel()
    invalidateModelsCache(value.endpoint)
    const current = repo.readSettings(uid)
    if (current.endpoint === value.endpoint && current.model === model)
      repo.writeSettings(uid, { ...current, model: '' })
    return { ok: true }
  } finally {
    if (operations.get(value.endpoint) === entry) operations.delete(value.endpoint)
  }
}
export async function unloadModel(uid: string, data: unknown, signal: AbortSignal) {
  const value = configured(uid),
    body = input(data),
    model = modelName(body.model)
  const combined = AbortSignal.any([signal, AbortSignal.timeout(Math.min(timeout(), 10000))])
  const response = await call(value.endpoint, '/api/generate', combined, 'POST', {
    model,
    keep_alive: 0,
    prompt: ''
  })
  await response.body?.cancel()
  return { ok: true, model }
}
export async function chooseModel(uid: string, data: unknown, signal: AbortSignal) {
  const value = configured(uid),
    body = input(data),
    model = modelName(body.model)
  const models = await new OllamaAdapter().models(
    value.endpoint,
    AbortSignal.any([signal, AbortSignal.timeout(Math.min(timeout(), 10000))])
  )
  if (!models.some((item) => item.name === model))
    throw new AppError('Escolha um modelo local instalado', 400)
  const current = configured(uid)
  if (current.endpoint !== value.endpoint)
    throw new AppError('O runtime mudou. Atualize a configuração.', 409)
  return { ...current, model }
}
