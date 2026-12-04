import { Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { stream } from 'hono/streaming'
import type { AppEnv } from '../../http/types.js'
import { chatInput, requestId } from './validation.js'
import * as service from './service.js'
import * as manager from './model-manager.js'
import { catalog } from './model-catalog.js'
import { AppError } from '../../http/errors.js'
import { logError, logInfo, logWarn } from '../../diagnostics/logger.js'

export function aiRoutes() {
  const r = new Hono<AppEnv>()
  r.use('/ai/chat', bodyLimit({
    maxSize: 6_500_000,
    onError: (c) => c.json({ error: 'Contexto ou imagens acima do limite de 6 MB' }, 413)
  }))
  r.use('/ai/*', async (c, next) => {
    if (c.req.path === '/api/ai/chat') return next()
    return bodyLimit({
      maxSize: 128000,
      onError: (ctx) => ctx.json({ error: 'Contexto de IA muito grande' }, 413)
    })(c, next)
  })
  r.use('/ai/*', async (c, next) => {
    // Existing middleware validates this Origin; AI mutations additionally require it.
    if (!['GET', 'HEAD'].includes(c.req.method) && !c.req.header('origin'))
      return c.json({ error: 'Origem obrigatória' }, 403)
    await next()
  })
  r.get('/ai/settings', (c) => c.json(service.settings(c.get('userId'))))
  r.get('/ai/cloud/providers', (c) =>
    c.json({ providers: service.settings(c.get('userId')).cloudProviders })
  )
  r.put('/ai/cloud/key', async (c) =>
    c.json(service.saveCloudKey(c.get('userId'), await c.req.json().catch(() => null)))
  )
  r.post('/ai/cloud/test', async (c) =>
    c.json(
      await service.testCloudProvider(
        c.get('userId'),
        await c.req.json().catch(() => null),
        c.req.raw.signal
      )
    )
  )
  const managed = async <T>(work: () => Promise<T>, label = 'ai.managed') => {
    try {
      return await work()
    } catch (error) {
      logError(label, 'Erro ao consultar runtime de IA', error)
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
  r.post('/ai/models/unload', async (c) => {
    const data = await c.req.json().catch(() => null)
    return c.json(await managed(() => manager.unloadModel(c.get('userId'), data, c.req.raw.signal)))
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
        logError('ai.pull', `Falha ao baixar modelo: ${safe.message}`, error, { code: safe.code })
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
  r.get('/ai/profiles', (c) => c.json(service.getProfile(c.get('userId'), c.req.query('model'))))
  r.put('/ai/profiles', async (c) =>
    c.json(service.saveProfile(c.get('userId'), await c.req.json().catch(() => null)))
  )
  r.get('/ai/conversations', (c) => {
    const rawArchived = c.req.query('archived')
    const archived =
      rawArchived === 'true' || rawArchived === 'all' ? rawArchived : 'false'
    return c.json({
      conversations: service.listConversations(c.get('userId'), {
        q: c.req.query('q'),
        archived
      })
    })
  })
  r.post('/ai/conversations', async (c) =>
    c.json(
      { conversation: service.createConversation(c.get('userId'), await c.req.json().catch(() => null)) },
      201
    )
  )
  r.get('/ai/conversations/:id', (c) =>
    c.json({ conversation: service.getConversation(c.get('userId'), c.req.param('id')) })
  )
  r.get('/ai/conversations/:id/export', (c) => {
    const format = c.req.query('format') === 'json' ? 'json' : 'markdown'
    const exported = service.exportConversation(c.get('userId'), c.req.param('id'), format)
    c.header('Content-Type', exported.contentType)
    c.header('Content-Disposition', `attachment; filename="${exported.filename}"`)
    return c.body(exported.body)
  })
  r.patch('/ai/conversations/:id', async (c) =>
    c.json({
      conversation: service.updateConversation(
        c.get('userId'),
        c.req.param('id'),
        await c.req.json().catch(() => null)
      )
    })
  )
  r.delete('/ai/conversations/:id', (c) =>
    c.json(service.deleteConversation(c.get('userId'), c.req.param('id')))
  )
  r.post('/ai/sources/search', async (c) =>
    c.json(service.searchSources(c.get('userId'), await c.req.json().catch(() => null)))
  )
  r.get('/ai/sources/:id/occurrences', (c) => {
    c.header('Content-Type', 'text/plain; charset=utf-8')
    return c.body(service.sourceOccurrences(c.get('userId'), c.req.param('id'), c.req.query('query') || ''))
  })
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
    const startedAt = Date.now()
    const input = chatInput(await c.req.json().catch(() => null))
    logInfo('ai.chat.start', 'Iniciando geração de IA', {
      action: input.action,
      conversationId: input.conversationId || null,
      attachments: input.attachments?.length || 0,
      hasSelection: Boolean(input.selection),
      webSearch: Boolean(input.useWebSearch)
    })
    const operation = service.start(c.get('userId'), input)
    c.req.raw.signal.addEventListener('abort', operation.cancel, { once: true })
    if (c.req.raw.signal.aborted) operation.cancel()
    c.header('Content-Type', 'application/x-ndjson; charset=utf-8')
    c.header('X-Accel-Buffering', 'no')
    return stream(c, async (output) => {
      output.onAbort(() => {
        logWarn('ai.chat.abort', 'Stream de IA abortado pelo cliente', {
          durationMs: Date.now() - startedAt
        })
        operation.cancel()
      })
      // Transport keepalive is independent of actual provider activity.
      const heartbeat = setInterval(() => {
        if (!output.aborted) void output.write(JSON.stringify({ type: 'heartbeat' }) + '\n')
          .catch(() => operation.cancel())
      }, 10000)
      try {
        for await (const chunk of operation.output)
          await output.write(JSON.stringify(chunk) + '\n')
        await output.write(JSON.stringify({ type: 'done' }) + '\n')
        logInfo('ai.chat.done', 'Geração de IA concluída', {
          durationMs: Date.now() - startedAt
        })
      } catch (error) {
        const safe = service.aiError(error, operation.signal)
        logError('ai.chat.error', `Falha durante stream de IA: ${safe.message}`, error, {
          code: safe.code,
          action: input.action,
          durationMs: Date.now() - startedAt,
          aborted: output.aborted
        })
        if (!output.aborted)
          await output.write(
            JSON.stringify({ type: 'error', code: safe.code, error: safe.message }) + '\n'
          )
      } finally {
        clearInterval(heartbeat)
        operation.cancel()
        operation.dispose()
        c.req.raw.signal.removeEventListener('abort', operation.cancel)
      }
    })
  })
  return r
}
