import {approved} from '../knowledge-sources/service.js'
import { Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { stream } from 'hono/streaming'
import type { AppEnv } from '../../http/types.js'
import { db } from '../../persistence/connection.js'
import { ChatRepository } from './repository.js'
import { ChatService } from './service.js'
import * as v from './validation.js'
import { modelRoutes } from '../runtime/routes.js'
import { CHAT_BACKUP_BYTES } from './backup.js'
import { AppError } from '../../http/errors.js'

// One service per process: concurrency/cancellation and temporary threads span HTTP requests.
const chat = new ChatService(new ChatRepository(db),undefined,{approved})
export function chatRoutes(service = chat) {
  const r = new Hono<AppEnv>()
  r.use('/chat/*', (c, next) => bodyLimit({ maxSize: c.req.path === '/api/chat/import' ? CHAT_BACKUP_BYTES : 24000,
    onError: (c) => c.json({ error: 'Arquivo ou requisição do Cat Chat acima do limite', }, 413) })(c, next))
  r.use('/chat/*', async (c, next) => {
    if (!['GET', 'HEAD'].includes(c.req.method) && !c.req.header('origin'))
      return c.json({ error: 'Origin required' }, 403)
    await next()
  })
  r.get('/chat/settings', (c) => c.json(service.settings(c.get('userId'))))
  r.get('/chat/models', async (c) => c.json({ models: await service.models(c.get('userId'), c.req.raw.signal) }))
  r.put('/chat/settings', async (c) => c.json(service.configure(c.get('userId'), await c.req.json().catch(() => null))))
  r.post('/chat/models/profile', async (c) => c.json(await service.modelProfile(c.get('userId'), await c.req.json().catch(() => null), c.req.raw.signal)))
  r.put('/chat/models/profile', async (c) => c.json(await service.saveProfile(c.get('userId'), await c.req.json().catch(() => null), c.req.raw.signal)))
  r.post('/chat/models/unload', async (c) => c.json(await service.unloadModel(c.get('userId'), await c.req.json().catch(() => null), c.req.raw.signal)))
  r.route('/chat', modelRoutes(service.modelManager, (uid, value) => service.configure(uid, {
    ...service.settings(uid).settings, model: value.model
  })))
  r.get('/chat/export', (c) => {
    c.header('Content-Disposition', 'attachment; filename="cat-chat-backup.json"')
    return c.json(service.exportAll(c.get('userId')))
  })
  r.post('/chat/import', async (c) => {
    const input = await c.req.json().catch(() => { throw new AppError('JSON de backup inválido', 400) })
    return c.json(service.importAll(c.get('userId'), input))
  })
  r.get('/chat/conversations', (c) => c.json(service.list(c.get('userId'), v.pagination(c.req.query()))))
  r.post('/chat/conversations', async (c) =>
    c.json({ conversation: service.create(c.get('userId'), await c.req.json().catch(() => null)) }, 201))
  r.get('/chat/conversations/:id', (c) => c.json({ conversation: service.get(c.get('userId'), v.identifier(c.req.param('id'))) }))
  r.patch('/chat/conversations/:id', async (c) => c.json({ conversation: service.patch(c.get('userId'),
    v.identifier(c.req.param('id')), await c.req.json().catch(() => null)) }))
  r.delete('/chat/conversations/:id', (c) => {
    service.delete(c.get('userId'), v.identifier(c.req.param('id')))
    return c.json({ ok: true })
  })
  r.get('/chat/conversations/:id/messages', (c) => c.json(service.messages(c.get('userId'),
    v.identifier(c.req.param('id')), v.pagination(c.req.query(), false))))
  r.post('/chat/conversations/:id/messages', async (c) => c.json({ message: service.append(c.get('userId'),
    v.identifier(c.req.param('id')), await c.req.json().catch(() => null)) }, 201))
  r.get('/chat/conversations/:id/export', (c) => {
    const id = v.identifier(c.req.param('id')), format = c.req.query('format') ?? 'json'
    const data = service.exportConversation(c.get('userId'), id, format)
    c.header('Content-Disposition', `attachment; filename="cat-chat-${id}.${format === 'markdown' ? 'md' : 'json'}"`)
    return typeof data === 'string' ? c.text(data) : c.json(data)
  })
  r.post('/chat/conversations/:id/cancel', async (c) => {
    const data = v.object(await c.req.json().catch(() => null), ['requestId'])
    service.cancel(c.get('userId'), v.identifier(c.req.param('id')), v.identifier(data.requestId))
    return c.json({ ok: true })
  })
  for (const action of ['generate', 'regenerate'] as const) {
    r.post(`/chat/conversations/:id/${action}`, async (c) => {
      const operation = service.start(c.get('userId'), v.identifier(c.req.param('id')),
        v.generation(await c.req.json().catch(() => null), action === 'regenerate'), action === 'regenerate')
      c.req.raw.signal.addEventListener('abort', operation.cancel, { once: true })
      if (c.req.raw.signal.aborted) operation.cancel()
      c.header('Content-Type', 'application/x-ndjson; charset=utf-8')
      c.header('X-Accel-Buffering', 'no')
      return stream(c, async (output) => {
        output.onAbort(operation.cancel)
        try {
          for await (const event of operation.output) await output.write(JSON.stringify(event) + '\n')
        } finally {
          operation.cancel(); operation.dispose()
          c.req.raw.signal.removeEventListener('abort', operation.cancel)
        }
      })
    })
  }
  return r
}
