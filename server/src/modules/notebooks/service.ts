import { createHash, randomUUID } from 'node:crypto'
import { db, stmt } from '../../persistence/connection.js'
import { offlineVault } from '../../persistence/vault-crypto.js'
import { AppError } from '../../http/errors.js'
import { readRetrievalDocument, retrievalDocumentAccessible } from '../ai/repository.js'
import { approvedEndpoint } from '../ai/validation.js'
import { retrievalTerms } from '../ai/document-retrieval.js'
import { resolveFolderLockScope, runWithFolderLockScope } from '../library/folder-lock.js'
import type { ChatSource, NotebookCitation } from '../ai/types.js'
import { chunkText, cosine } from './chunks.js'

type Notebook = { id: string; user_id: string; title: string; embedding_endpoint: string; embedding_model: string }
export type AnalysisSource = {
  id: string; notebook_id: string; kind: 'text' | 'pdf' | 'note' | 'document'; original_id: string | null
  title: string; text: string; asset_url: string; enabled: number; status: string; cursor: number
  chunk_count: number; semantic_status: string; error: string; digest: string; revision: number
  char_count?: number
}
type Source = AnalysisSource
export type Chunk = { id: string; source_id: string; ordinal: number; start: number; end: number; page: number | null; line: number; section: string; text: string; embedding_json: string | null }
const scopes = new Map<string, string>()
const digest = (text: string) => createHash('sha256').update(text).digest('hex')
const now = () => new Date().toISOString()
const object = (value: unknown): Record<string, unknown> => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new AppError('Dados inválidos', 400)
  return value as Record<string, unknown>
}
const titleInput = (value: unknown) => {
  if (typeof value !== 'string' || !value.trim() || value.length > 180) throw new AppError('Informe um título de até 180 caracteres', 400)
  return value.trim()
}

export function notebook(uid: string, id: string): Notebook {
  const row = stmt('SELECT * FROM analysis_notebooks WHERE id=? AND user_id=?').get(id, uid) as Notebook | undefined
  if (!row) throw new AppError('Caderno não encontrado', 404)
  return row
}
function sources(id: string, includeText = false) {
  return stmt(`SELECT ${includeText ? '*' : "id,notebook_id,kind,original_id,title,'' AS text,asset_url,enabled,status,cursor,chunk_count,semantic_status,error,digest,revision,text_length AS char_count"}
    FROM analysis_sources WHERE notebook_id=? ORDER BY created_at,id`).all(id) as Source[]
}
function readable(uid: string, source: Source) {
  return !source.original_id || retrievalDocumentAccessible(uid, source.original_id)
}
export function list(uid: string) {
  return stmt(`SELECT id,title,created_at AS createdAt,updated_at AS updatedAt,
    (SELECT count(*) FROM analysis_sources s WHERE s.notebook_id=n.id) AS sourceCount
    FROM analysis_notebooks n WHERE user_id=? ORDER BY updated_at DESC,id`).all(uid)
}
export function detail(uid: string, id: string) {
  const row = notebook(uid, id)
  return {
    id: row.id, title: row.title, embeddingEndpoint: row.embedding_endpoint, embeddingModel: row.embedding_model,
    sources: sources(id).map(source => {
      const allowed = readable(uid, source)
      return { id: source.id, title: allowed ? source.title : 'Fonte bloqueada ou removida', kind: source.kind,
        enabled: Boolean(source.enabled), status: allowed ? source.status : 'blocked',
        charCount: allowed ? source.char_count! : 0, chunkCount: allowed ? source.chunk_count : 0,
        progress: allowed ? (source.char_count ? Math.min(100, Math.floor(source.cursor / source.char_count * 100)) : 0) : 0,
        semanticStatus: allowed ? source.semantic_status : 'off', error: allowed ? source.error : '',
        originalId: allowed ? source.original_id : null }
    })
  }
}
export function create(uid: string, input: unknown) {
  const data = object(input), id = randomUUID(), date = now()
  stmt('INSERT INTO analysis_notebooks(id,user_id,title,created_at,updated_at) VALUES(?,?,?,?,?)').run(id, uid, titleInput(data.title), date, date)
  return detail(uid, id)
}
export function update(uid: string, id: string, input: unknown) {
  const row = notebook(uid, id), data = object(input)
  const title = data.title === undefined ? row.title : titleInput(data.title)
  let endpoint = row.embedding_endpoint, model = row.embedding_model
  if (data.embeddingModel !== undefined) {
    if (typeof data.embeddingModel !== 'string' || (data.embeddingModel && !/^[a-zA-Z0-9][a-zA-Z0-9_.:/-]{0,159}$/.test(data.embeddingModel)))
      throw new AppError('Modelo de embeddings inválido', 400)
    model = data.embeddingModel
    endpoint = model ? approvedEndpoint(String(data.embeddingEndpoint || '')) : ''
  }
  db.transaction(() => {
    stmt('UPDATE analysis_notebooks SET title=?,embedding_endpoint=?,embedding_model=?,updated_at=? WHERE id=?').run(title, endpoint, model, now(), id)
    if (model !== row.embedding_model || endpoint !== row.embedding_endpoint) {
      stmt('UPDATE analysis_chunks SET embedding_json=NULL WHERE source_id IN (SELECT id FROM analysis_sources WHERE notebook_id=?)').run(id)
      stmt("UPDATE analysis_sources SET semantic_status=?,error='',revision=revision+1 WHERE notebook_id=?").run(model ? 'queued' : 'off', id)
    }
  })()
  for (const source of sources(id)) scopes.set(source.id, resolveFolderLockScope(uid))
  wakeNotebookWorker()
  return detail(uid, id)
}
export function remove(uid: string, id: string) {
  notebook(uid, id)
  for (const source of sources(id)) scopes.delete(source.id)
  stmt('DELETE FROM analysis_notebooks WHERE id=? AND user_id=?').run(id, uid)
  return { ok: true }
}
export function addSource(uid: string, id: string, input: unknown) {
  const book = notebook(uid, id), data = object(input)
  if (sources(id).length >= 100) throw new AppError('Este caderno já tem 100 fontes. Crie outro caderno.', 400)
  const kind = data.kind
  if (!['text', 'pdf', 'note', 'document'].includes(String(kind))) throw new AppError('Tipo de fonte inválido', 400)
  let text: string, title: string, asset = '', original: string | null = null
  if (kind === 'note' || kind === 'document') {
    if (typeof data.originalId !== 'string') throw new AppError('Selecione a fonte da biblioteca', 400)
    original = data.originalId
    const doc = readRetrievalDocument(uid, original)
    if (!doc?.text.trim()) throw new AppError('Fonte vazia, bloqueada ou não encontrada', 404)
    // Prevent treating an arbitrary imported snapshot as an authorized reference.
    text = doc.text; title = doc.title; asset = doc.assetUrl || ''
    const existing = sources(id).find(s => s.original_id === original)
    if (existing) return detail(uid, id)
  } else {
    title = titleInput(data.title)
    if (typeof data.text !== 'string' || !data.text.trim() || data.text.length > 20_000_000)
      throw new AppError('Envie texto não vazio de até 20 milhões de caracteres; o conteúdo não será cortado.', 400)
    text = data.text
  }
  const sourceId = randomUUID(), date = now()
  stmt(`INSERT INTO analysis_sources(id,notebook_id,kind,original_id,title,text,text_length,asset_url,semantic_status,digest,created_at,updated_at)
    VALUES(?,?,?,?,?,?,?,?,?,?,?,?)`).run(sourceId, id, kind, original, title, text, text.length, asset, book.embedding_model ? 'queued' : 'off', digest(text), date, date)
  scopes.set(sourceId, resolveFolderLockScope(uid))
  stmt('UPDATE analysis_notebooks SET updated_at=? WHERE id=?').run(date, id)
  wakeNotebookWorker()
  return detail(uid, id)
}
function sourceFor(uid: string, id: string, sourceId: string) {
  notebook(uid, id)
  const source = stmt('SELECT * FROM analysis_sources WHERE id=? AND notebook_id=?').get(sourceId, id) as Source | undefined
  if (!source) throw new AppError('Fonte não encontrada', 404)
  return source
}
function reset(source: Source, text: string, title: string, asset: string, semantic: boolean) {
  db.transaction(() => {
    stmt('DELETE FROM analysis_chunks WHERE source_id=?').run(source.id)
    stmt(`UPDATE analysis_sources SET text=?,text_length=?,title=?,asset_url=?,digest=?,status='queued',cursor=0,chunk_count=0,
      semantic_status=?,error='',revision=revision+1,updated_at=? WHERE id=?`).run(text, text.length, title, asset, digest(text), semantic ? 'queued' : 'off', now(), source.id)
  })()
  wakeNotebookWorker()
}
export function changeSource(uid: string, id: string, sourceId: string, input: unknown) {
  const source = sourceFor(uid, id, sourceId), data = object(input)
  if (data.enabled !== undefined) {
    if (typeof data.enabled !== 'boolean') throw new AppError('Seleção de fonte inválida', 400)
    stmt('UPDATE analysis_sources SET enabled=? WHERE id=?').run(+data.enabled, sourceId)
  }
  if (data.retry === true) {
    if (!readable(uid, source)) throw new AppError('Desbloqueie a fonte antes de reprocessar', 409)
    const doc = source.original_id ? readRetrievalDocument(uid, source.original_id)! : null
    reset(source, doc?.text ?? source.text, doc?.title ?? source.title, doc?.assetUrl ?? source.asset_url, Boolean(notebook(uid, id).embedding_model))
    scopes.set(source.id, resolveFolderLockScope(uid))
  }
  return detail(uid, id)
}
export function removeSource(uid: string, id: string, sourceId: string) {
  sourceFor(uid, id, sourceId)
  stmt('DELETE FROM analysis_sources WHERE id=?').run(sourceId)
  scopes.delete(sourceId)
  return detail(uid, id)
}
export function sourceText(uid: string, id: string, sourceId: string) {
  const source = sourceFor(uid, id, sourceId)
  if (!readable(uid, source)) throw new AppError('Fonte bloqueada ou removida', 404)
  return source.text
}

async function embed(book: Notebook, texts: string[], signal?: AbortSignal): Promise<number[][]> {
  const endpoint = approvedEndpoint(book.embedding_endpoint)
  const response = await fetch(endpoint + '/api/embed', {
    method: 'POST', redirect: 'error', credentials: 'omit',
    signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(60_000)]) : AbortSignal.timeout(60_000),
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ model: book.embedding_model, input: texts, truncate: false, keep_alive: '5m' })
  })
  if (!response.ok) { await response.body?.cancel(); throw new Error('Embeddings indisponíveis. Confira o modelo instalado no Ollama e tente novamente.') }
  const body = await response.text()
  if (body.length > 4_000_000) throw new Error('Resposta de embeddings muito grande')
  const data = JSON.parse(body) as { embeddings?: unknown }
  if (!Array.isArray(data.embeddings) || data.embeddings.length !== texts.length) throw new Error('Resposta de embeddings inválida')
  let dimensions = 0
  return data.embeddings.map(vector => {
    if (!Array.isArray(vector) || !vector.length || vector.length > 8192 || vector.some(n => typeof n !== 'number' || !Number.isFinite(n)) || !vector.some(n => n !== 0))
      throw new Error('Vetor de embeddings inválido')
    dimensions ||= vector.length
    if (vector.length !== dimensions) throw new Error('Dimensões de embeddings incompatíveis')
    return vector as number[]
  })
}

let timer: ReturnType<typeof setTimeout> | undefined
let workerStarted = false
let busy = false, recoveredEpoch = -1

function scheduleNotebookTick(delayMs: number) {
  if (!workerStarted) return
  if (timer) clearTimeout(timer)
  timer = setTimeout(() => {
    timer = undefined
    void processNotebookQueue()
      .then((didWork) => scheduleNotebookTick(didWork ? 500 : 15_000))
      .catch(() => scheduleNotebookTick(5_000))
  }, delayMs)
  timer.unref()
}

export function wakeNotebookWorker() {
  if (!workerStarted) return
  scheduleNotebookTick(50)
}

export function startNotebookWorker() {
  if (workerStarted) return
  workerStarted = true
  scheduleNotebookTick(500)
}
export function stopNotebookWorker() {
  workerStarted = false
  if (timer) clearTimeout(timer)
  timer = undefined
}
/** One bounded batch per tick; SQLite is the durable queue and checkpoint. */
export async function processNotebookQueue(): Promise<boolean> {
  if (busy || offlineVault.locked || !db.open) return false
  busy = true
  try {
    if (recoveredEpoch !== offlineVault.epoch) {
      stmt("UPDATE analysis_sources SET status='queued' WHERE status='indexing'").run()
      stmt("UPDATE analysis_sources SET semantic_status='queued' WHERE semantic_status='indexing'").run()
      recoveredEpoch = offlineVault.epoch
    }
    const row = stmt(`SELECT s.*,n.user_id FROM analysis_sources s JOIN analysis_notebooks n ON n.id=s.notebook_id
      WHERE s.status IN ('queued','indexing') OR (s.status='ready' AND s.semantic_status IN ('queued','indexing'))
      ORDER BY CASE WHEN s.status='ready' THEN 1 ELSE 0 END,s.updated_at,s.id LIMIT 1`).get() as (Source & { user_id: string }) | undefined
    if (!row) return false
    await runWithFolderLockScope(scopes.get(row.id) || `local:${row.user_id}`, async () => {
      const book = notebook(row.user_id, row.notebook_id), epoch = offlineVault.epoch
      const valid = () => db.open && !offlineVault.locked && epoch === offlineVault.epoch &&
        (stmt('SELECT revision FROM analysis_sources WHERE id=?').get(row.id) as { revision: number } | undefined)?.revision === row.revision && readable(row.user_id, row)
      if (!readable(row.user_id, row)) { stmt("UPDATE analysis_sources SET status='blocked',error='Desbloqueie ou restaure a fonte e reprocese.' WHERE id=?").run(row.id); scopes.delete(row.id); return }
      try {
        if (row.status !== 'ready') {
          const batch = chunkText(row.text, row.cursor, 32)
          const doneChunking = batch.cursor >= row.text.length
          db.transaction(() => {
            const current = stmt('SELECT cursor,revision,status FROM analysis_sources WHERE id=?').get(row.id) as { cursor: number; revision: number; status: string } | undefined
            if (!current || current.cursor !== row.cursor || current.revision !== row.revision || current.status === 'ready') return
            batch.chunks.forEach((chunk, i) => stmt(`INSERT OR IGNORE INTO analysis_chunks(id,source_id,ordinal,start,end,page,line,section,text)
              VALUES(?,?,?,?,?,?,?,?,?)`).run(randomUUID(), row.id, row.chunk_count + i, chunk.start, chunk.end, chunk.page, chunk.line, chunk.section, chunk.text))
            stmt('UPDATE analysis_sources SET cursor=?,chunk_count=chunk_count+?,status=?,updated_at=? WHERE id=?').run(batch.cursor, batch.chunks.length, doneChunking ? 'ready' : 'indexing', now(), row.id)
          }).immediate()
          if (doneChunking && !book.embedding_model) scopes.delete(row.id)
        } else if (book.embedding_model) {
          const batch = stmt('SELECT * FROM analysis_chunks WHERE source_id=? AND embedding_json IS NULL ORDER BY ordinal LIMIT 8').all(row.id) as Chunk[]
          if (!batch.length) { stmt("UPDATE analysis_sources SET semantic_status='ready',error='' WHERE id=?").run(row.id); scopes.delete(row.id); return }
          stmt("UPDATE analysis_sources SET semantic_status='indexing' WHERE id=?").run(row.id)
          const vectors = await embed(book, batch.map(chunk => chunk.text))
          if (!valid()) return
          const previous = stmt('SELECT embedding_json FROM analysis_chunks WHERE source_id=? AND embedding_json IS NOT NULL LIMIT 1').get(row.id) as { embedding_json: string } | undefined
          if (previous && (JSON.parse(previous.embedding_json) as number[]).length !== vectors[0].length)
            throw new Error('O modelo mudou as dimensões dos vetores. Reprocesse a fonte.')
          db.transaction(() => {
            batch.forEach((chunk, i) => stmt('UPDATE analysis_chunks SET embedding_json=? WHERE id=?').run(JSON.stringify(vectors[i]), chunk.id))
            stmt('UPDATE analysis_sources SET updated_at=? WHERE id=?').run(now(), row.id)
          })()
        } else {
          stmt("UPDATE analysis_sources SET semantic_status='off' WHERE id=?").run(row.id)
          scopes.delete(row.id)
        }
      } catch (error) {
        if (!valid()) return
        scopes.delete(row.id)
        stmt(`UPDATE analysis_sources SET status=?,semantic_status=?,error=?,updated_at=? WHERE id=?`).run(
          row.status === 'ready' ? 'ready' : 'error', row.status === 'ready' ? 'error' : row.semantic_status,
          error instanceof Error ? error.message.slice(0, 300) : 'Falha no processamento', now(), row.id)
      }
    })
    return true
  } finally { busy = false }
}

export async function search(uid: string, id: string, query: string, maxChars = 12000, signal?: AbortSignal) {
  const book = notebook(uid, id)
  const eligible: Source[] = [], warnings: string[] = []
  for (const source of sources(id).filter(s => s.enabled)) {
    if (!readable(uid, source)) { warnings.push('Uma fonte selecionada está bloqueada ou foi removida.'); continue }
    if (source.original_id) {
      const doc = readRetrievalDocument(uid, source.original_id)!
      if (digest(doc.text) !== source.digest) {
        reset(source, doc.text, doc.title, doc.assetUrl || '', Boolean(book.embedding_model))
        scopes.set(source.id, resolveFolderLockScope(uid))
        warnings.push(`${source.title}: conteúdo atualizado; reindexação em andamento.`); continue
      }
    }
    if (source.status !== 'ready') { warnings.push(`${source.title}: processamento ${source.status}.`); continue }
    eligible.push(source)
  }
  if (!eligible.length) return { sources: [] as ChatSource[], warnings, mode: 'textual' }
  const ids = eligible.map(s => s.id), placeholders = ids.map(() => '?').join(',')
  const terms = retrievalTerms(query).slice(0, 16)
  let lexical: Chunk[] = []
  if (terms.length) lexical = stmt(`SELECT c.* FROM analysis_chunks_fts f JOIN analysis_chunks c ON c.id=f.chunk_id
    WHERE analysis_chunks_fts MATCH ? AND c.source_id IN (${placeholders}) ORDER BY bm25(analysis_chunks_fts) LIMIT 100`)
    .all(terms.map(term => `"${term}"*`).join(' OR '), ...ids) as Chunk[]
  const scores = new Map<string, { chunk: Chunk; score: number }>()
  const rank = (rows: Chunk[], weight: number) => rows.forEach((chunk, i) => {
    const current = scores.get(chunk.id)
    scores.set(chunk.id, { chunk, score: (current?.score || 0) + weight / (60 + i + 1) })
  })
  rank(lexical, 1)
  let mode = 'textual'
  if (book.embedding_model && eligible.some(s => s.semantic_status === 'ready')) {
    try {
      const [vector] = await embed(book, [query.slice(0, 4000)], signal)
      const candidates: Array<{ chunk: Chunk; similarity: number }> = []
      // Stream the vectors: prune in batches instead of re-sorting on every chunk.
      for (const row of stmt(`SELECT * FROM analysis_chunks WHERE source_id IN (${placeholders}) AND embedding_json IS NOT NULL`).iterate(...ids)) {
        const chunk = row as Chunk, similarity = cosine(vector, JSON.parse(chunk.embedding_json!) as number[])
        if (similarity <= 0) continue
        candidates.push({ chunk, similarity })
        if (candidates.length >= 200) {
          candidates.sort((a, b) => b.similarity - a.similarity)
          candidates.length = 100
        }
      }
      candidates.sort((a, b) => b.similarity - a.similarity)
      if (candidates.length > 100) candidates.length = 100
      rank(candidates.map(c => c.chunk), 1)
      mode = 'hybrid'
    } catch {
      signal?.throwIfAborted()
      warnings.push('Busca semântica indisponível; usada busca textual.')
    }
    if (eligible.some(s => s.semantic_status !== 'ready')) warnings.push('Busca semântica parcial: algumas fontes ainda não têm embeddings prontos.')
  } else if (book.embedding_model) warnings.push('Embeddings ainda não disponíveis; usada busca textual.')
  if (!scores.size) {
    warnings.push('Sem correspondências na busca; os trechos iniciais são apenas uma amostra, não uma análise completa.')
    rank(eligible.flatMap(s => stmt('SELECT * FROM analysis_chunks WHERE source_id=? ORDER BY ordinal LIMIT 1').all(s.id) as Chunk[]), 1)
  }
  const ranked = [...scores.values()].sort((a, b) => b.score - a.score)
  // Round-robin the best matches per source before taking additional passages.
  const ordered = [...ranked.filter((r, i) => ranked.findIndex(other => other.chunk.source_id === r.chunk.source_id) === i), ...ranked]
  const selected = new Map<string, Chunk[]>(), used = new Set<string>()
  let budget = Math.max(0, Math.min(24000, maxChars))
  for (const { chunk } of ordered) {
    if (used.has(chunk.id) || budget < 150) continue
    used.add(chunk.id)
    const group = selected.get(chunk.source_id) || []
    if (group.length >= 4) continue
    const source = eligible.find(s => s.id === chunk.source_id)!
    const overhead = 80 + chunk.section.length + (group.length ? 2 : source.title.length + 160)
    const available = Math.max(0, budget - overhead)
    if (available < 100) continue
    // With a small context, retain the lexical match instead of clipping away the evidence.
    const match = [...chunk.text.matchAll(/[\p{L}\p{N}]+/gu)].find(m => {
      const word = m[0].normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
      return terms.some(term => word.startsWith(term))
    })
    const offset = Math.max(0, Math.min((match?.index || 0) - Math.floor(available / 3), chunk.text.length - available))
    const clipped = { ...chunk, start: chunk.start + offset, line: chunk.line + (chunk.text.slice(0, offset).match(/\n/g)?.length || 0), text: chunk.text.slice(offset, offset + available) }
    clipped.end = clipped.start + clipped.text.length
    budget -= clipped.text.length + overhead
    group.push(clipped); selected.set(chunk.source_id, group)
  }
  const result: ChatSource[] = []
  for (const [sourceId, chunks] of selected) {
    const source = eligible.find(s => s.id === sourceId)!
    // Revalidate after the asynchronous embed call (lock/delete/selection may have changed).
    const current = sources(id).find(s => s.id === source.id)
    if (!current?.enabled || current.revision !== source.revision || !readable(uid, current)) continue
    result.push({ id: source.id, title: source.title, origin: 'attached',
      url: `/api/notebooks/${id}/sources/${source.id}/text`,
      ...(source.kind === 'note' && source.original_id ? { pageId: source.original_id } : {}),
      citations: chunks.map(c => citation(id, source, c)),
      snippet: chunks.map(c => `[[${c.id}]] [${c.page ? `Página ${c.page}` : 'Página não registrada'}; linha ${c.line}${c.section ? '; ' + c.section : ''}]\n${c.text}`).join('\n\n') })
  }
  const omitted = eligible.length - result.length
  if (omitted > 0) warnings.push(`${omitted} fonte(s) pronta(s) sem trechos enviados nesta resposta por relevância ou limite de contexto.`)
  if ([...selected].some(([sourceId, chunks]) => chunks.length < eligible.find(s => s.id === sourceId)!.chunk_count))
    warnings.push('A resposta usa trechos recuperados; o conteúdo completo das fontes não foi enviado ao modelo.')
  return { sources: result, warnings, mode }
}

export function citation(id: string, source: Source, chunk: Pick<Chunk, 'id' | 'start' | 'end' | 'page' | 'line'>): NotebookCitation {
  return { id: chunk.id, sourceId: source.id, start: chunk.start, end: chunk.end, page: chunk.page, line: chunk.line, revision: source.revision,
    url: `/api/notebooks/${id}/sources/${source.id}/chunks/${chunk.id}?revision=${source.revision}&start=${chunk.start}&end=${chunk.end}` }
}

/** Exhaustive analyses fail explicitly instead of silently omitting selected sources. */
export function selectedSources(uid: string, id: string, onlyIds?: Set<string>) {
  const book = notebook(uid, id), selected = sources(id).filter(s => s.enabled && (!onlyIds || onlyIds.has(s.id)))
  if (!selected.length) throw new AppError('Selecione ao menos uma fonte no caderno.', 400)
  for (const source of selected) {
    if (!readable(uid, source)) throw new AppError('Uma fonte selecionada está bloqueada ou foi removida. Ajuste a seleção do caderno.', 409)
    if (source.original_id) {
      const doc = readRetrievalDocument(uid, source.original_id)!
      if (digest(doc.text) !== source.digest) {
        reset(source, doc.text, doc.title, doc.assetUrl || '', Boolean(book.embedding_model))
        scopes.set(source.id, resolveFolderLockScope(uid))
        throw new AppError('Uma fonte foi atualizada. Aguarde a reindexação e repita a análise.', 409)
      }
    }
    if (source.status !== 'ready' || !source.chunk_count) throw new AppError('Aguarde todas as fontes selecionadas ficarem prontas antes da análise completa.', 409)
  }
  return selected
}

export function assertSnapshot(uid: string, id: string, snapshot: Source[], verifyOriginal = false, allowOtherSources = false) {
  notebook(uid, id)
  const current = sources(id).filter(s => s.enabled && (!allowOtherSources || snapshot.some(source => source.id === s.id)))
  if (current.length !== snapshot.length || snapshot.some(source => !current.some(c => c.id === source.id && c.revision === source.revision && c.digest === source.digest && c.status === 'ready') || !readable(uid, source)))
    throw new AppError('As fontes ou a seleção mudaram durante a análise. Repita com a seleção atual.', 409)
  if (verifyOriginal) for (const source of snapshot) {
    if (source.original_id && digest(readRetrievalDocument(uid, source.original_id)?.text || '') !== source.digest)
      throw new AppError('Uma fonte original mudou durante a análise. Atualize o caderno e repita.', 409)
  }
}

export function sourceChunks(sourceId: string, after = -1, limit = 32): Chunk[] {
  return stmt(`SELECT id,source_id,ordinal,start,end,page,line,section,text,NULL AS embedding_json FROM analysis_chunks
    WHERE source_id=? AND ordinal>? ORDER BY ordinal LIMIT ?`).all(sourceId, after, limit) as Chunk[]
}

export function chunkEvidence(uid: string, id: string, sourceId: string, chunkId: string, revision: number, start?: number, end?: number) {
  const source = sourceFor(uid, id, sourceId)
  if (!readable(uid, source)) throw new AppError('Fonte bloqueada ou removida', 404)
  if (source.revision !== revision) throw new AppError('A fonte foi reprocessada. Esta referência está desatualizada; gere novamente a análise.', 409)
  if (source.original_id && digest(readRetrievalDocument(uid, source.original_id)?.text || '') !== source.digest)
    throw new AppError('A fonte original foi alterada. Esta referência está desatualizada.', 409)
  const chunk = stmt('SELECT * FROM analysis_chunks WHERE id=? AND source_id=?').get(chunkId, sourceId) as Chunk | undefined
  if (!chunk) throw new AppError('Trecho de referência não encontrado', 404)
  const from = start ?? chunk.start, to = end ?? chunk.end
  if (!Number.isSafeInteger(from) || !Number.isSafeInteger(to) || from < chunk.start || to > chunk.end || from >= to)
    throw new AppError('Localização da referência inválida', 400)
  const quote = source.text.slice(from, to)
  if (!quote || quote !== chunk.text.slice(from - chunk.start, to - chunk.start)) throw new AppError('O trecho não corresponde à fonte atual.', 409)
  return { title: source.title, quote, before: source.text.slice(Math.max(0, from - 350), from), after: source.text.slice(to, to + 350),
    page: chunk.page, line: chunk.line + (source.text.slice(chunk.start, from).match(/\n/g)?.length || 0), section: chunk.section || '', start: from, end: to }
}

export function verifiedSources(uid: string, id: string, references: NotebookCitation[]): ChatSource[] {
  const grouped = new Map<string, ChatSource>()
  for (const reference of references) {
    const current = sources(id).find(source => source.id === reference.sourceId)
    if (!current?.enabled) throw new AppError('Uma fonte foi desmarcada durante a análise. Repita com a seleção atual.', 409)
    const evidence = chunkEvidence(uid, id, reference.sourceId, reference.id, reference.revision, reference.start, reference.end)
    let source = grouped.get(reference.sourceId)
    if (!source) {
      source = { id: reference.sourceId, title: evidence.title, origin: 'attached',
        url: `/api/notebooks/${id}/sources/${reference.sourceId}/text`, snippet: '', citations: [] }
      grouped.set(reference.sourceId, source)
    }
    source.citations!.push({ ...reference, quote: evidence.quote.slice(0, 300) })
    if (source.snippet.length < 1200) source.snippet += `${evidence.page ? `Página ${evidence.page}` : 'Página não registrada'}; linha ${evidence.line}: ${evidence.quote.slice(0, 300)}\n`
  }
  return [...grouped.values()]
}
