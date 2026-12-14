import type { SourceReference, SourcePreview } from './contracts.js'
import { createHmac, randomBytes, timingSafeEqual, createHash } from 'node:crypto'
import { AppError } from '../../http/errors.js'
import { getPage, listPages } from '../library/repository.js'
import { requireDocument } from '../knowledge-ingest/service.js'
import { documents, links } from '../knowledge-ingest/repository.js'
import { search } from '../knowledge-search/service.js'
const secret = randomBytes(32)
const digest = (v: string) => createHash('sha256').update(v).digest('hex')
export function source(
  uid: string,
  resource: string,
  maxChars: number,
  query = ''
): SourceReference {
  const [kind, id] = resource.split(':')
  if (!['note', 'document'].includes(kind) || !/^[a-f0-9-]{36}$/.test(id || ''))
    throw new AppError('Fonte invalida', 400)
  let title, body, updatedAt
  if (kind === 'note') {
    const p = getPage(id, uid)
    if (!p) throw new AppError('Fonte nao encontrada', 404)
    title = p.title
    body = p.plain_text
    updatedAt = p.updated_at
  } else {
    const d = requireDocument(uid, id)
    title = d.title
    body = d.extracted_text
    updatedAt = d.updated_at
  }
  if (!body.trim())
    throw new AppError('Fonte sem texto. Extraia o PDF/OCR antes de selecionar.', 409)
  const term = query.replaceAll('"', '').split(/\s+/).find(Boolean) || '',
    index = term ? body.toLowerCase().indexOf(term.toLowerCase()) : -1,
    start = Math.max(0, index - 100),
    excerpt = body.slice(start, start + maxChars)
  return {
    key: '',
    id,
    kind: kind as SourceReference['kind'],
    title,
    excerpt,
    hash: digest(JSON.stringify({ id, title, body, updatedAt })),
    href: kind === 'note' ? `/?note=${id}` : `/?document=${id}`,
    cited: false
  }
}
export function preview(uid: string, input: unknown): SourcePreview {
  const b = input as Record<string, unknown>
  if (
    !b ||
    typeof b !== 'object' ||
    !Array.isArray(b.ids) ||
    b.ids.some((id) => typeof id !== 'string') ||
    b.ids.length > 100
  )
    throw new AppError('Selecione fontes validas', 400)
  let ids = [...new Set(b.ids as string[])]
  const query = typeof b.query === 'string' ? b.query.trim() : ''
  if (query.length > 200) throw new AppError('Consulta excede limite', 400)
  const maxChars = Number(b.maxChars ?? 200)
  if (!Number.isInteger(maxChars) || maxChars < 100 || maxChars > 1200)
    throw new AppError('Trechos entre 100 e 1200 caracteres', 400)
  if (b.folder) {
    if (typeof b.folder !== 'string' || !getPage(b.folder, uid))
      throw new AppError('Pasta nao autorizada', 404)
    const pages = listPages(uid),
      scope = new Set([b.folder])
    for (let changed = true; changed;) {
      changed = false
      for (const p of pages)
        if (p.parent_id && scope.has(p.parent_id) && !scope.has(p.id)) {
          scope.add(p.id)
          changed = true
        }
    }
    ids = [
      ...new Set([
        ...ids,
        ...[...scope].map((id) => 'note:' + id),
        ...documents(uid)
          .filter((d) => links(d.id).some((id) => scope.has(id)))
          .map((d) => 'document:' + d.id)
      ])
    ]
  }
  if (query && ids.length) {
    const raw = ids.map((id) => id.split(':')[1])
    const result = search(uid, { q: query, limit: '8' }, raw)
    const matches = new Set((result.results as { id: string }[]).map((r) => r.id))
    ids = ids.filter((id) => matches.has(id.split(':')[1]))
  }
  if (!ids.length || ids.length > 8 || ids.length * maxChars > 6000)
    throw new AppError(
      'Selecione de 1 a 8 fontes, ate 6000 caracteres de trechos; use a busca para limitar pastas grandes',
      400
    )
  const sources = ids.map((id, i) => ({ ...source(uid, id, maxChars, query), key: 'S' + (i + 1) })),
    expiresAt = Date.now() + 10 * 60000
  const payload = Buffer.from(
      JSON.stringify({ uid, expiresAt, maxChars, query, ids, sources: sources.map((s) => s.hash) })
    ).toString('base64url'),
    signature = createHmac('sha256', secret).update(payload).digest('base64url')
  return {
    sources,
    approval: payload + '.' + signature,
    expiresAt,
    characters: sources.reduce((n, s) => n + s.excerpt.length, 0)
  }
}
export function approved(uid: string, approval: unknown) {
  if (typeof approval !== 'string' || approval.length > 10000)
    throw new AppError('Aprove a previa das fontes antes de enviar', 400)
  try {
    const [payload, signature, ...rest] = approval.split('.'),
      expected = createHmac('sha256', secret).update(payload).digest()
    const actual = Buffer.from(signature, 'base64url')
    if (rest.length || actual.length !== expected.length || !timingSafeEqual(actual, expected))
      throw Error()
    const b = JSON.parse(Buffer.from(payload, 'base64url').toString())
    if (b.uid !== uid || b.expiresAt < Date.now()) throw Error()
    const sources = (b.ids as string[]).map((id, i) => ({
      ...source(uid, id, b.maxChars, b.query),
      key: 'S' + (i + 1)
    }))
    if (sources.some((s, i) => s.hash !== b.sources[i]))
      throw new AppError('Uma fonte mudou. Revise e aprove a previa novamente.', 409)
    return sources
  } catch (e) {
    if (e instanceof AppError) throw e
    throw new AppError('Previa expirada ou invalida. Selecione as fontes novamente.', 409)
  }
}
