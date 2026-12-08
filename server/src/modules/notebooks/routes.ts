import { Hono } from 'hono'
import type { AppEnv } from '../../http/types.js'
import { AppError } from '../../http/errors.js'
import * as service from './service.js'

export function notebookRoutes() {
  const r = new Hono<AppEnv>()
  const guard: import('hono').MiddlewareHandler<AppEnv> = async (c, next) => {
    if (!['GET','HEAD'].includes(c.req.method) && !c.req.header('origin')) throw new AppError('Origem obrigatória', 403)
    await next()
  }
  r.use('/notebooks', guard)
  r.use('/notebooks/*', guard)
  r.get('/notebooks', c => c.json({ notebooks: service.list(c.get('userId')) }))
  r.post('/notebooks', async c => c.json({ notebook: service.create(c.get('userId'), await c.req.json().catch(() => null)) }, 201))
  r.get('/notebooks/:id', c => c.json({ notebook: service.detail(c.get('userId'), c.req.param('id')) }))
  r.patch('/notebooks/:id', async c => c.json({ notebook: service.update(c.get('userId'), c.req.param('id'), await c.req.json().catch(() => null)) }))
  r.delete('/notebooks/:id', c => c.json(service.remove(c.get('userId'), c.req.param('id'))))
  r.post('/notebooks/:id/sources', async c => c.json({ notebook: service.addSource(c.get('userId'), c.req.param('id'), await c.req.json().catch(() => null)) }, 201))
  r.patch('/notebooks/:id/sources/:sourceId', async c => c.json({ notebook: service.changeSource(c.get('userId'), c.req.param('id'), c.req.param('sourceId'), await c.req.json().catch(() => null)) }))
  r.delete('/notebooks/:id/sources/:sourceId', c => c.json({ notebook: service.removeSource(c.get('userId'), c.req.param('id'), c.req.param('sourceId')) }))
  r.get('/notebooks/:id/sources/:sourceId/text', c => {
    c.header('Content-Type', 'text/plain; charset=utf-8')
    return c.body(service.sourceText(c.get('userId'), c.req.param('id'), c.req.param('sourceId')))
  })
  r.get('/notebooks/:id/sources/:sourceId/chunks/:chunkId', c => {
    const revision = Number(c.req.query('revision'))
    const start = c.req.query('start'), end = c.req.query('end')
    if (!Number.isSafeInteger(revision) || revision < 1) throw new AppError('Versão da referência inválida', 400)
    const evidence = service.chunkEvidence(c.get('userId'), c.req.param('id'), c.req.param('sourceId'), c.req.param('chunkId'), revision,
      start === undefined ? undefined : Number(start), end === undefined ? undefined : Number(end))
    if (c.req.query('format') === 'json') return c.json(evidence)
    const escape = (value: string) => value.replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]!)
    c.header('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'")
    const sectionMeta = evidence.section ? ` · seção “${escape(evidence.section)}”` : ''
    return c.html(`<!doctype html><html lang="pt-BR"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Referência — ${escape(evidence.title)}</title>
      <style>:root{color-scheme:light dark}body{font:16px/1.75 system-ui,-apple-system,sans-serif;margin:32px auto;padding:0 20px;max-width:860px;color:#20251f;background:#fafaf7}header{border-bottom:1px solid #e1e3dc;padding-bottom:14px;margin-bottom:20px}h1{font-size:22px;margin:0 0 6px}.meta{margin:0 0 8px;font-size:14px;color:#4f584d}pre{font:inherit;white-space:pre-wrap;overflow-wrap:anywhere;background:#ffffff;border:1px solid #e1e3dc;border-radius:12px;padding:18px 20px}.context{color:#687066}mark{background:#e5edb0;color:inherit;padding:2px 3px;border-radius:4px}small{display:block;color:#687066;font-size:13px}@media (prefers-color-scheme:dark){body{color:#e7ebe5;background:#151815}header{border-color:#2a3029}.meta,small,.context{color:#9aa398}pre{background:#1c201c;border-color:#2a3029}mark{background:#475427;color:#f3f7e8}}</style>
      <header><h1>${escape(evidence.title)}</h1><p class="meta">${evidence.page ? `Página ${evidence.page}` : 'Página não registrada'} · linha ${evidence.line}${sectionMeta}</p>
      <small>O destaque corresponde ao trecho da fonte. A existência da referência não garante que a interpretação da IA esteja correta.</small></header>
      <pre><span class="context">${escape(evidence.before)}</span><mark>${escape(evidence.quote)}</mark><span class="context">${escape(evidence.after)}</span></pre></html>`)
  })
  r.post('/notebooks/:id/search', async c => {
    const data = await c.req.json().catch(() => null)
    if (typeof data?.query !== 'string' || !data.query.trim() || data.query.length > 4000) throw new AppError('Consulta inválida', 400)
    return c.json(await service.search(c.get('userId'), c.req.param('id'), data.query, 12000, c.req.raw.signal))
  })
  return r
}
