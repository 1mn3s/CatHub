import { Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { stream } from 'hono/streaming'
import type { AppEnv } from '../../http/types.js'
import { chatInput, requestId } from './validation.js'
import * as service from './service.js'
import * as manager from './model-manager.js'
import { catalog } from './model-catalog.js'
import { AppError } from '../../http/errors.js'

export function aiRoutes() {
  const r = new Hono<AppEnv>()
  r.use(
    '/ai/*',
    bodyLimit({
      maxSize: 48000,
      onError: (c) => c.json({ error: 'Contexto de IA muito grande' }, 413)
    })
  )
  r.use('/ai/*', async (c, next) => {
    // Existing middleware validates this Origin; AI mutations additionally require it.
    if (!['GET', 'HEAD'].includes(c.req.method) && !c.req.header('origin'))
      return c.json({ error: 'Origem obrigatória' }, 403)
    await next()
  })
  r.get('/ai/settings', (c) => c.json(service.settings(c.get('userId'))))
  const managed = async <T>(work: () => Promise<T>) => {
    try {
      return await work()
    } catch (error) {
      if (error instanceof AppError) throw error
      if (error instanceof Error && error.name === 'TimeoutError')
        throw new AppError('Tempo esgotado ao consultar o runtime Ollama.', 409)
      throw new AppError(service.aiError(error, new AbortController().signal).message, 409)
    }
  }
  r.get('/ai/models/catalog', (c) => c.json(catalog(c.req.query('q'))))
  r.get('/ai/models/runtime', async (c) =>
    c.json(await managed(() => manager.runtime(c.get('userId'), c.req.raw.signal)))
  )
  r.put('/ai/models/default', async (c) => {
    const data = await c.req.json().catch(() => null)
    const settings = await managed(() =>
      manager.chooseModel(c.get('userId'), data, c.req.raw.signal)
    )
    return c.json(service.configure(c.get('userId'), settings))
  })
  r.delete('/ai/models', async (c) => {
    const data = await c.req.json().catch(() => null)
    return c.json(await managed(() => manager.removeModel(c.get('userId'), data, c.req.raw.signal)))
  })
  r.post('/ai/models/pull/cancel', async (c) => {
    const data = await c.req.json().catch(() => null)
    manager.cancelModels(c.get('userId'), requestId(data?.requestId))
    return c.json({ ok: true })
  })
  r.post('/ai/models/pull', async (c) => {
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
        const safe = service.aiError(error, operation.signal)
        if (!output.aborted)
          await output.write(
            JSON.stringify({ type: 'error', code: safe.code, error: safe.message }) + '\n'
          )
      } finally {
        operation.cancel()
        operation.dispose()
        c.req.raw.signal.removeEventListener('abort', operation.cancel)
      }
    })
  })
  r.put('/ai/settings', async (c) =>
    c.json(service.configure(c.get('userId'), await c.req.json().catch(() => null)))
  )
  r.get('/ai/models', async (c) =>
    c.json({ models: await service.models(c.get('userId'), c.req.raw.signal) })
  )
  r.get('/ai/export', (c) => {
    c.header('Content-Disposition', 'attachment; filename="catstudy-ai.json"')
    return c.json(service.exportData(c.get('userId')))
  })
  r.delete('/ai/data', (c) => {
    service.remove(c.get('userId'))
    return c.json({ ok: true })
  })
  r.post('/ai/cancel', async (c) => {
    const data = await c.req.json().catch(() => null)
    service.stop(c.get('userId'), requestId(data?.requestId))
    return c.json({ ok: true })
  })
  r.post('/ai/chat', async (c) => {
    const input = chatInput(await c.req.json().catch(() => null))
    const operation = service.start(c.get('userId'), input)
    c.req.raw.signal.addEventListener('abort', operation.cancel, { once: true })
    if (c.req.raw.signal.aborted) operation.cancel()
    c.header('Content-Type', 'application/x-ndjson; charset=utf-8')
    c.header('X-Accel-Buffering', 'no')
    return stream(c, async (output) => {
      output.onAbort(operation.cancel)
      try {
        for await (const text of operation.output)
          await output.write(JSON.stringify({ type: 'token', text }) + '\n')
        await output.write(JSON.stringify({ type: 'done' }) + '\n')
      } catch (error) {
        const safe = service.aiError(error, operation.signal)
        if (!output.aborted)
          await output.write(
            JSON.stringify({ type: 'error', code: safe.code, error: safe.message }) + '\n'
          )
      } finally {
        operation.cancel()
        operation.dispose()
        c.req.raw.signal.removeEventListener('abort', operation.cancel)
      }
    })
  })
  return r
}
