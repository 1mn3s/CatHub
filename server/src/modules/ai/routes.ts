import { Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { stream } from 'hono/streaming'
import type { AppEnv } from '../../http/types.js'
import { chatInput, requestId } from './validation.js'
import * as service from './service.js'
import * as manager from './model-manager.js'
import { modelRoutes } from '../runtime/routes.js'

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
  r.route('/ai', modelRoutes(manager, service.configure))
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
