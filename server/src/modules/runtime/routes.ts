import { Hono } from 'hono'
import { stream } from 'hono/streaming'
import type { AppEnv } from '../../http/types.js'
import { AppError } from '../../http/errors.js'
import { AIError } from '../ai/types.js'
import type { AISettings } from '../ai/types.js'
import { requestId } from '../ai/validation.js'
import { catalog } from '../ai/model-catalog.js'
import type { ModelManager } from './model-manager.js'
import { huggingFace, repositoryId } from './hugging-face.js'
import { estimateHardware, hardwareProfile } from './hardware.js'
import { RuntimeConnectionError } from './connection.js'

// Mounted inside each module's authenticated, Origin-checked, body-limited router.
export function modelRoutes(manager: ModelManager, configure: (uid: string, value: AISettings) => unknown) {
  const r = new Hono<AppEnv>()
  const managed = async <T>(work: () => Promise<T>) => {
    try { return await work() } catch (error) {
      if (error instanceof AppError) throw error
      throw new AppError(error instanceof AIError ? error.message : 'Não foi possível consultar o runtime local.', 409)
    }
  }
  r.get('/models/catalog', (c) => c.json(catalog(c.req.query('q'))))
  for (const action of ['search', 'details'] as const) {
    r.post(`/models/hugging-face/${action}`, async (c) => {
      const body = await c.req.json().catch(() => null)
      if (!body || typeof body !== 'object' || Array.isArray(body) || body.networkConsent !== true ||
          Object.keys(body).some((key) => !(action === 'search'
            ? ['query', 'author', 'networkConsent'] : ['repository', 'hardware', 'networkConsent']).includes(key)))
        throw new AppError('Autorize explicitamente a consulta pública ao Hugging Face', 400)
      const owner = c.get('userId') // Internal module/user key never goes upstream.
      if (action === 'search') {
        if (typeof body.query !== 'string' || (body.author !== undefined && typeof body.author !== 'string'))
          throw new AppError('Pesquisa inválida', 400)
        return c.json(await huggingFace.search(owner, body.query, body.author, c.req.raw.signal))
      }
      // Public metadata consent is independent of inference consent. Parent routers
      // still authenticate the owner and enforce Origin/body limits.
      const endpoint = manager.catalogEndpoint(c.get('userId'))
      const profile = hardwareProfile(body.hardware, endpoint)
      const details = await huggingFace.details(owner, repositoryId(body.repository), c.req.raw.signal)
      return c.json({ ...details, runtime: 'ollama', executionEndpoint: endpoint,
        files: details.files.map((file) => ({ ...file, estimate: estimateHardware(file.size, profile) })) })
    })
  }
  r.get('/models/runtime', async (c) => {
    try { return c.json(await manager.runtime(c.get('userId'), c.req.raw.signal)) }
    catch (error) {
      if (!(error instanceof RuntimeConnectionError)) throw error
      return c.json({ error: error.message, code: error.code, path: error.path,
        ...(error.httpStatus ? { httpStatus: error.httpStatus } : {}) }, 409)
    }
  })
  r.put('/models/default', async (c) => {
    const body = await c.req.json().catch(() => null)
    const value = await managed(() => manager.chooseModel(c.get('userId'), body, c.req.raw.signal))
    return c.json(configure(c.get('userId'), value))
  })
  r.delete('/models', async (c) => {
    const body = await c.req.json().catch(() => null)
    return c.json(await managed(() => manager.removeModel(c.get('userId'), body, c.req.raw.signal)))
  })
  r.post('/models/pull/cancel', async (c) => {
    const body = await c.req.json().catch(() => null)
    manager.cancelModels(c.get('userId'), requestId(body?.requestId))
    return c.json({ ok: true })
  })
  r.post('/models/pull', async (c) => {
    const operation = manager.pull(c.get('userId'), await c.req.json().catch(() => null))
    c.req.raw.signal.addEventListener('abort', operation.cancel, { once: true })
    if (c.req.raw.signal.aborted) operation.cancel()
    c.header('Content-Type', 'application/x-ndjson; charset=utf-8')
    c.header('X-Accel-Buffering', 'no')
    return stream(c, async (output) => {
      output.onAbort(operation.cancel)
      try {
        for await (const event of operation.output) await output.write(JSON.stringify(event) + '\n')
        await output.write(JSON.stringify({ type: 'done' }) + '\n')
      } catch (error) {
        const cause = operation.signal.aborted ? operation.signal.reason : error
        const safe = cause instanceof AIError ? cause : cause instanceof AppError
          ? new AIError('VALIDATION', cause.message) : new AIError('UNAVAILABLE', 'Runtime local indisponível.')
        if (!output.aborted) await output.write(JSON.stringify({ type: 'error', code: safe.code, error: safe.message }) + '\n')
      } finally {
        operation.cancel(); operation.dispose()
        c.req.raw.signal.removeEventListener('abort', operation.cancel)
      }
    })
  })
  return r
}
