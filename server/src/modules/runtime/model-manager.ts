import { AppError } from '../../http/errors.js'
import type { AISettings } from '../ai/types.js'
import { approvedEndpoint, requestId } from '../ai/validation.js'
import { AIError } from '../ai/types.js'
import { ndjson, OllamaAdapter } from '../ai/ollama.js'
import { huggingFace, hfReference, selectionInput } from './hugging-face.js'
import { estimateHardware, hardwareProfile } from './hardware.js'
import { RuntimeConnectionError, runtimeCheck } from './connection.js'

export function supportsHuggingFace(version: string) {
  const match = version.match(/^(\d+)\.(\d+)\.(\d+)$/)
  return !!match && (Number(match[1]) > 0 || Number(match[2]) >= 30)
}

const operations = new Map<string, { uid: string; scope: string; id: string; controller: AbortController }>()
export function createModelManager(scope: string, permissions: {
  readSettings: (uid: string) => AISettings
  writeSettings: (uid: string, settings: AISettings) => void
}) {
  function configured(uid: string) {
    const value = permissions.readSettings(uid)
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
        'Ollama recusou a operação. Confira conexão, modelo e espaço no runtime.',
        response.status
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
      if (!data || typeof data !== 'object' || Array.isArray(data)) throw new AIError('PROTOCOL', 'Metadados inválidos.')
      return data as Record<string, unknown>
    } finally {
      await reader.cancel().catch(() => {})
      reader.releaseLock()
    }
  }
  function modelName(value: unknown, pull = false) {
    if (
      typeof value !== 'string' ||
      value.length > 160 ||
      /cloud/i.test(value) ||
      !(pull ? /^[a-z0-9][a-z0-9_-]*(?::[a-zA-Z0-9._-]+)?$/ : /^[a-zA-Z0-9][a-zA-Z0-9_.:/-]*$/).test(
        value
      )
    )
      throw new AppError(
        'Identificador inválido. Downloads aceitam somente nome:tag da biblioteca oficial Ollama, sem URL ou registro alternativo.',
        400
      )
    return pull && !value.includes(':') ? `${value}:latest` : value
  }
  function input(data: unknown) {
    if (!data || typeof data !== 'object' || Array.isArray(data))
      throw new AppError('Operação inválida', 400)
    return data as Record<string, unknown>
  }
  async function runtime(uid: string, signal: AbortSignal) {
    const settings = permissions.readSettings(uid)
    if (settings.mode !== 'LOCAL_SERVER' || !settings.consent) throw new RuntimeConnectionError('AI_OFF')
    let endpoint: string
    try { endpoint = approvedEndpoint(settings.endpoint) } catch { throw new RuntimeConnectionError('ENDPOINT_UNAUTHORIZED') }
    const value = { ...settings, endpoint }
    const controller = new AbortController()
    const combined = AbortSignal.any([signal, controller.signal, AbortSignal.timeout(Math.min(timeout(), 10000))])
    let version: Record<string, unknown>, models, running: Record<string, unknown>
    try {
      version = await runtimeCheck('/api/version', combined, async () => {
        const data = await json(await call(endpoint, '/api/version', combined))
        if (typeof data.version !== 'string' || data.version.length > 80 ||
            !/^\d+\.\d+\.\d+(?:-[a-zA-Z0-9.-]+)?$/.test(data.version))
          throw new AIError('PROTOCOL', 'Invalid version')
        if (data.version.includes('-')) throw new RuntimeConnectionError('VERSION_INCOMPATIBLE', '/api/version')
        return data
      })
      ;[models, running] = await Promise.all([
        runtimeCheck('/api/tags', combined, () => new OllamaAdapter().models(endpoint, combined, true)),
        runtimeCheck('/api/ps', combined, async () => {
          const data = await json(await call(endpoint, '/api/ps', combined))
          if (!Array.isArray(data.models) || data.models.length > 256 || data.models.some((item) =>
            !item || typeof item !== 'object' || typeof item.name !== 'string' || item.name.length > 160 ||
            !/^[a-zA-Z0-9][a-zA-Z0-9_.:/-]*$/.test(item.name) ||
            typeof item.size !== 'number' || !Number.isSafeInteger(item.size) || item.size < 0))
            throw new AIError('PROTOCOL', 'Invalid running models')
          return data
        })
      ])
      const current = configured(uid)
      if (current.endpoint !== endpoint) throw new RuntimeConnectionError('ENDPOINT_UNAUTHORIZED')
    } finally { controller.abort() }
    return {
      endpoint: value.endpoint,
      version: version.version,
      connection: 'connected',
      compatibility: supportsHuggingFace(version.version as string) ? null
        : { code: 'VERSION_INCOMPATIBLE', path: '/api/version', message: '/api/version: esta versão não atende à baseline 0.30.0+ para instalar modelos HF; Library permanece disponível.' },
      huggingFaceSupported: supportsHuggingFace(version.version as string),
      huggingFaceBaseline: '0.30.0',
      models: models.map((model) => ({ ...model, runtime: 'ollama', identifier: model.name,
        origin: model.name.startsWith('hf.co/') ? 'hugging-face' : 'unknown',
        quantization: model.name.match(/((?:I?Q)\d[A-Z0-9_]*|BF16|F16|F32)(?:\.gguf)?$/i)?.[1] ?? null,
        executionEndpoint: value.endpoint })),
      running: (running.models as Record<string, unknown>[]).flatMap((item: Record<string, unknown> | null) => {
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
  function cancelModels(uid: string, id?: string) {
    for (const operation of operations.values())
      if (operation.scope === scope && operation.uid === uid && (!id || id === operation.id))
        operation.controller.abort(
          new AIError(
            'CANCELLED',
            'Download cancelado. O runtime pode manter camadas parciais para retomada.'
          )
        )
  }
  function pull(uid: string, data: unknown) {
    const value = configured(uid),
      body = input(data)
    if (body.source !== undefined && body.source !== 'ollama' && body.source !== 'hugging-face')
      throw new AppError('Origem de modelos inválida', 400)
    const selection = body.source === 'hugging-face' ? selectionInput(body.selection) : null
    const profile = selection ? hardwareProfile(body.hardware, value.endpoint) : undefined
    const model = selection ? hfReference(selection.repository, selection.filename) : modelName(body.model, true),
      id = requestId(body.requestId)
    if (selection && (body.model !== model || body.networkConsent !== true || body.licenseConfirmed !== true))
      throw new AppError('Confirme explicitamente arquivo, consulta externa e licença Hugging Face', 400)
    if (body.confirm !== true || body.spaceConfirmed !== true)
      throw new AppError(
        'Confirme origem e espaço livre no dispositivo do runtime antes do download.',
        400
      )
    if (operations.has(value.endpoint))
      throw new AppError('Já existe uma operação de modelos neste runtime.', 409)
    const controller = new AbortController()
    const entry = { uid, scope, id, controller }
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
      try {
        const available = await runtime(uid, controller.signal)
        if (available.endpoint !== value.endpoint) throw new RuntimeConnectionError('ENDPOINT_UNAUTHORIZED')
        if (selection) {
          const verified = await huggingFace.verify(uid, selection, controller.signal)
          const current = configured(uid)
          if (current.endpoint !== value.endpoint) throw new AppError('O runtime mudou; revise a seleção', 409)
          if (!available.huggingFaceSupported)
            throw new AppError('Hugging Face requer baseline Ollama estável 0.30.0+ nesta integração', 409)
          if (estimateHardware(verified.file.size, profile).diskSufficient === false)
            throw new AppError('Espaço informado no dispositivo do runtime é insuficiente', 409)
          if (configured(uid).endpoint !== value.endpoint)
            throw new AppError('O runtime mudou; revise a seleção', 409)
        }
        controller.signal.throwIfAborted()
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
            layers.set(record.digest, { total, completed })
          }
          const total = [...layers.values()].reduce((sum, layer) => sum + layer.total, 0)
          const completed = [...layers.values()].reduce((sum, layer) => sum + layer.completed, 0)
          if (!Number.isSafeInteger(total) || !Number.isSafeInteger(completed))
            throw new AIError('LIMIT', 'Contagem agregada de bytes excessiva.')
          yield {
            type: 'progress',
            status: record.status.slice(0, 200),
            total,
            completed,
            percent: total ? Math.min(100, Math.floor((completed / total) * 100)) : null
          }
          if (record.status === 'success') {
            success = true
            break
          }
        }
        if (controller.signal.aborted) throw controller.signal.reason
        if (!success)
          throw new AIError(
            'DISCONNECTED',
            'Download interrompido antes da confirmação do runtime. Tente retomar.'
          )
        {
          const installed = await new OllamaAdapter().models(value.endpoint, controller.signal)
          if (!installed.some((item) => item.name.toLowerCase() === model.toLowerCase()))
            throw new AIError('INSTALLATION', 'O runtime concluiu o pull, mas não confirmou o modelo na lista de instalados.')
        }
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
  async function removeModel(uid: string, data: unknown, signal: AbortSignal) {
    const value = configured(uid),
      body = input(data),
      model = modelName(body.model)
    if (body.confirm !== true) throw new AppError('Confirme a exclusão do modelo no runtime.', 400)
    if (operations.has(value.endpoint))
      throw new AppError('Aguarde ou cancele a operação do runtime.', 409)
    const controller = new AbortController()
    const entry = { uid, scope, id: '', controller }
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
      const current = permissions.readSettings(uid)
      if (current.endpoint === value.endpoint && current.model === model)
        permissions.writeSettings(uid, { ...current, model: '' })
      return { ok: true }
    } finally {
      if (operations.get(value.endpoint) === entry) operations.delete(value.endpoint)
    }
  }
  async function chooseModel(uid: string, data: unknown, signal: AbortSignal) {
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

  return { runtime, cancelModels, pull, removeModel, chooseModel, modelName, authorize: configured,
    catalogEndpoint: (uid: string) => permissions.readSettings(uid).endpoint }
}
export type ModelManager = ReturnType<typeof createModelManager>
