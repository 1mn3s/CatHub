import { randomUUID } from 'node:crypto'
import { db, stmt } from '../../persistence/connection.js'
import { findBlockingLockedFolder, getUnlockedFolderIds } from '../library/folder-lock.js'
import { buildUserLockMap } from '../library/service.js'
import { defaultModelProfile } from './types.js'
import { documentSource, noteDocumentText, retrievalTerms } from './document-retrieval.js'
import type { RetrievalDocument } from './document-retrieval.js'
import type {
  AISettings,
  ChatSource,
  ConversationDetail,
  ConversationMessage,
  ConversationSummary,
  ModelProfile
} from './types.js'

export const offSettings = (): AISettings => ({
  mode: 'OFF',
  endpoint: '',
  model: '',
  consent: false,
  historyEnabled: false
})

export function readSettings(uid: string): AISettings {
  const row = stmt(
    'SELECT mode,endpoint,model,consent,history_enabled FROM ai_settings WHERE user_id=?'
  ).get(uid) as
    | {
        mode: AISettings['mode']
        endpoint: string
        model: string
        consent: number
        history_enabled: number
      }
    | undefined
  return row
    ? {
        mode: row.mode,
        endpoint: row.endpoint,
        model: row.model,
        consent: !!row.consent,
        historyEnabled: !!row.history_enabled
      }
    : offSettings()
}

export function writeSettings(uid: string, settings: AISettings) {
  stmt(
    `INSERT INTO ai_settings VALUES(?,?,?,?,?,?,?) ON CONFLICT(user_id) DO UPDATE SET mode=excluded.mode,endpoint=excluded.endpoint,model=excluded.model,consent=excluded.consent,history_enabled=excluded.history_enabled,updated_at=excluded.updated_at`
  ).run(
    uid,
    settings.mode,
    settings.endpoint,
    settings.model,
    +settings.consent,
    +settings.historyEnabled,
    new Date().toISOString()
  )
}

export function history(uid: string) {
  return stmt(
    'SELECT id,prompt,response,model,created_at AS createdAt FROM ai_history WHERE user_id=? ORDER BY created_at,id'
  ).all(uid)
}

export function saveExchange(uid: string, prompt: string, response: string, model: string) {
  db.transaction(() => {
    stmt('INSERT INTO ai_history VALUES(?,?,?,?,?,?)').run(
      randomUUID(),
      uid,
      prompt,
      response,
      model,
      new Date().toISOString()
    )
    stmt(
      'DELETE FROM ai_history WHERE user_id=? AND id NOT IN (SELECT id FROM ai_history WHERE user_id=? ORDER BY created_at DESC,rowid DESC LIMIT 50)'
    ).run(uid, uid)
  })()
}

export function deleteData(uid: string) {
  db.transaction(() => {
    stmt('DELETE FROM ai_history WHERE user_id=?').run(uid)
    stmt('DELETE FROM ai_settings WHERE user_id=?').run(uid)
    stmt('DELETE FROM chat_conversations WHERE user_id=?').run(uid)
    stmt('DELETE FROM chat_model_profiles WHERE user_id=?').run(uid)
  })()
}

// --- Persistent conversations (migration 008 + 015) ---

export function listConversations(
  uid: string,
  options: { q?: string; archived?: 'false' | 'true' | 'all' } = {}
): ConversationSummary[] {
  const archivedFilter = options.archived || 'false'
  const query = options.q?.trim().toLowerCase() || ''
  const clauses = ['c.user_id=?']
  const params: unknown[] = [uid]

  if (archivedFilter === 'false') clauses.push('c.archived=0')
  else if (archivedFilter === 'true') clauses.push('c.archived=1')

  if (query) {
    const pattern = `%${escapeLike(query)}%`
    clauses.push(
      `(lower(c.title) LIKE ? ESCAPE '\\' OR EXISTS (SELECT 1 FROM chat_messages m2 WHERE m2.conversation_id=c.id AND m2.user_id=c.user_id AND lower(m2.content) LIKE ? ESCAPE '\\'))`
    )
    params.push(pattern, pattern)
  }

  const sql = `SELECT c.id, c.title, c.model, c.archived, c.created_at, c.updated_at,
      (SELECT COUNT(*) FROM chat_messages m WHERE m.conversation_id=c.id AND m.user_id=c.user_id) AS message_count
    FROM chat_conversations c
    WHERE ${clauses.join(' AND ')}
    ORDER BY c.updated_at DESC, c.id DESC
    LIMIT 100`

  const rows = db.prepare(sql).all(...params) as Array<{
    id: string
    title: string
    model: string
    archived: number
    created_at: string
    updated_at: string
    message_count: number
  }>
  return rows.map((row) => ({
    id: row.id,
    title: row.title,
    model: row.model,
    archived: !!row.archived,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    messageCount: row.message_count
  }))
}

export function createConversation(
  uid: string,
  title = 'Nova conversa',
  model = ''
): ConversationSummary {
  const id = randomUUID()
  const now = new Date().toISOString()
  stmt(
    'INSERT INTO chat_conversations(id,user_id,title,model,archived,created_at,updated_at) VALUES(?,?,?,?,0,?,?)'
  ).run(id, uid, title.slice(0, 120) || 'Nova conversa', model.slice(0, 160), now, now)
  return {
    id,
    title: title.slice(0, 120) || 'Nova conversa',
    model: model.slice(0, 160),
    archived: false,
    createdAt: now,
    updatedAt: now,
    messageCount: 0
  }
}

export function getConversation(uid: string, id: string): ConversationDetail | null {
  const row = stmt(
    'SELECT id,title,model,archived,created_at,updated_at,notebook_id FROM chat_conversations WHERE id=? AND user_id=?'
  ).get(id, uid) as
    | {
        id: string
        title: string
        model: string
        archived: number
        notebook_id: string | null
        created_at: string
        updated_at: string
      }
    | undefined
  if (!row) return null
  const msgRows = stmt(
    `SELECT m.id, m.role, m.content, m.model, m.created_at, s.sources_json
     FROM chat_messages m
     LEFT JOIN chat_message_sources s ON s.message_id=m.id AND s.user_id=m.user_id
     WHERE m.conversation_id=? AND m.user_id=?
     ORDER BY m.position ASC`
  ).all(id, uid) as Array<{
    id: string
    role: 'user' | 'assistant'
    content: string
    model: string
    created_at: string
    sources_json: string | null
  }>
  const messages: ConversationMessage[] = msgRows.map((m) => {
    let sources: ChatSource[] = []
    if (m.sources_json) {
      try {
        const parsed = JSON.parse(m.sources_json)
        if (Array.isArray(parsed)) sources = parsed as ChatSource[]
      } catch {}
    }
    return {
      id: m.id,
      role: m.role,
      content: m.content,
      model: m.model,
      createdAt: m.created_at,
      sources
    }
  })
  return {
    id: row.id,
    title: row.title,
    model: row.model,
    archived: !!row.archived,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    messageCount: messages.length,
    notebookId: row.notebook_id,
    messages
  }
}

export function renameConversation(uid: string, id: string, title: string): boolean {
  const res = stmt(
    'UPDATE chat_conversations SET title=?, updated_at=? WHERE id=? AND user_id=?'
  ).run(title.slice(0, 120), new Date().toISOString(), id, uid)
  return res.changes > 0
}

export function setConversationArchived(uid: string, id: string, archived: boolean): boolean {
  const res = stmt(
    'UPDATE chat_conversations SET archived=?, updated_at=? WHERE id=? AND user_id=?'
  ).run(+archived, new Date().toISOString(), id, uid)
  return res.changes > 0
}

export function replaceLastAssistantReply(
  uid: string,
  conversationId: string,
  assistantContent: string,
  model: string,
  sources: ChatSource[]
) {
  db.transaction(() => {
    const conv = stmt('SELECT id FROM chat_conversations WHERE id=? AND user_id=?').get(
      conversationId,
      uid
    )
    if (!conv) return
    const last = stmt(
      'SELECT id, role, position FROM chat_messages WHERE conversation_id=? AND user_id=? ORDER BY position DESC LIMIT 1'
    ).get(conversationId, uid) as { id: string; role: string; position: number } | undefined
    const now = new Date().toISOString()
    if (last?.role === 'assistant') {
      stmt('DELETE FROM chat_messages WHERE id=? AND user_id=?').run(last.id, uid)
    }
    const maxRow = stmt(
      'SELECT COALESCE(MAX(position), 0) AS max_pos FROM chat_messages WHERE conversation_id=? AND user_id=?'
    ).get(conversationId, uid) as { max_pos: number }
    const assistantMsgId = randomUUID()
    stmt(
      'INSERT INTO chat_messages(id,conversation_id,user_id,position,role,content,model,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?)'
    ).run(
      assistantMsgId,
      conversationId,
      uid,
      maxRow.max_pos + 1,
      'assistant',
      assistantContent,
      model.slice(0, 160),
      now,
      now
    )
    if (sources.length) {
      stmt(
        'INSERT OR REPLACE INTO chat_message_sources(message_id,user_id,sources_json) VALUES(?,?,?)'
      ).run(assistantMsgId, uid, JSON.stringify(sources))
    }
    stmt('UPDATE chat_conversations SET model=?, updated_at=? WHERE id=? AND user_id=?').run(
      model.slice(0, 160),
      now,
      conversationId,
      uid
    )
  })()
}

export function deleteConversation(uid: string, id: string): boolean {
  const res = stmt('DELETE FROM chat_conversations WHERE id=? AND user_id=?').run(id, uid)
  return res.changes > 0
}

export function appendConversationTurn(
  uid: string,
  conversationId: string,
  userContent: string,
  assistantContent: string,
  model: string,
  sources: ChatSource[]
) {
  db.transaction(() => {
    const conv = stmt('SELECT id,title FROM chat_conversations WHERE id=? AND user_id=?').get(
      conversationId,
      uid
    ) as { id: string; title: string } | undefined
    if (!conv) return
    const maxRow = stmt(
      'SELECT COALESCE(MAX(position), 0) AS max_pos FROM chat_messages WHERE conversation_id=? AND user_id=?'
    ).get(conversationId, uid) as { max_pos: number }
    const now = new Date().toISOString()
    const userMsgId = randomUUID()
    const assistantMsgId = randomUUID()
    stmt(
      'INSERT INTO chat_messages(id,conversation_id,user_id,position,role,content,model,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?)'
    ).run(userMsgId, conversationId, uid, maxRow.max_pos + 1, 'user', userContent, '', now, now)
    stmt(
      'INSERT INTO chat_messages(id,conversation_id,user_id,position,role,content,model,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?)'
    ).run(
      assistantMsgId,
      conversationId,
      uid,
      maxRow.max_pos + 2,
      'assistant',
      assistantContent,
      model.slice(0, 160),
      now,
      now
    )
    if (sources.length) {
      stmt(
        'INSERT OR REPLACE INTO chat_message_sources(message_id,user_id,sources_json) VALUES(?,?,?)'
      ).run(assistantMsgId, uid, JSON.stringify(sources))
    }
    const nextTitle =
      conv.title === 'Nova conversa' && maxRow.max_pos === 0
        ? userContent.replace(/\s+/g, ' ').trim().slice(0, 64) || 'Nova conversa'
        : conv.title
    stmt(
      'UPDATE chat_conversations SET title=?, model=?, updated_at=? WHERE id=? AND user_id=?'
    ).run(nextTitle, model.slice(0, 160), now, conversationId, uid)
  })()
}

// --- Model profiles (migration 009) ---

export function readModelProfile(uid: string, endpoint: string, model: string): ModelProfile {
  if (!endpoint || !model) return defaultModelProfile()
  const row = stmt(
    'SELECT settings_json FROM chat_model_profiles WHERE user_id=? AND endpoint=? AND model=?'
  ).get(uid, endpoint, model) as { settings_json: string } | undefined
  if (!row) return defaultModelProfile()
  try {
    const parsed = JSON.parse(row.settings_json) as Partial<ModelProfile>
    return { ...defaultModelProfile(), ...parsed }
  } catch {
    return defaultModelProfile()
  }
}

export function writeModelProfile(
  uid: string,
  endpoint: string,
  model: string,
  profile: ModelProfile
) {
  stmt(
    `INSERT INTO chat_model_profiles(user_id,endpoint,model,settings_json,updated_at)
     VALUES(?,?,?,?,?)
     ON CONFLICT(user_id,endpoint,model) DO UPDATE SET settings_json=excluded.settings_json, updated_at=excluded.updated_at`
  ).run(uid, endpoint, model, JSON.stringify(profile), new Date().toISOString())
}

// --- Authorized local library sources & FTS5 RAG (migration 016) ---

export function readContextDocuments(uid: string, pageIds: string[]): RetrievalDocument[] {
  const documents: RetrievalDocument[] = []
  const unique = [...new Set(pageIds)].slice(0, 6)
  const lockMap = buildUserLockMap(uid)
  const unlockedIds = getUnlockedFolderIds(uid)
  for (const id of unique) {
    if (findBlockingLockedFolder(id, lockMap, unlockedIds) !== null) continue
    const row = stmt('SELECT id,title,plain_text,content_json FROM pages WHERE id=? AND user_id=?').get(
      id,
      uid
    ) as { id: string; title: string; plain_text: string; content_json: string } | undefined
    if (!row) continue
    const urls = [...new Set(row.content_json.match(/\/api\/(?:workspace\/assets|uploads)\/[a-zA-Z0-9_-]+/g) || [])]
    const linked = stmt(`SELECT d.id,d.title,d.extracted_text,d.url FROM knowledge_documents d
      WHERE d.user_id=? AND d.deleted_at IS NULL AND length(trim(d.extracted_text)) > 0
      AND (EXISTS (SELECT 1 FROM knowledge_links l WHERE l.document_id=d.id AND l.page_id=?)
        OR d.url IN (SELECT value FROM json_each(?))) ORDER BY d.updated_at DESC`
    ).all(uid, id, JSON.stringify(urls)) as Array<{ id: string; title: string; extracted_text: string; url: string }>
    const readable = linked.filter(doc => knowledgeDocumentUnlocked(uid, doc.id))
    const text = noteDocumentText(row.content_json, row.plain_text)
    if (text && (!readable.length || noteDocumentText(row.content_json, '', true).trim()))
      documents.push({ id: row.id, title: row.title, text, pageId: row.id })
    for (const doc of readable) {
      if (documents.some(existing => existing.id === doc.id)) continue
      documents.push({ id: doc.id, title: `[PDF/OCR] ${doc.title}`, text: doc.extracted_text, pageId: row.id, assetUrl: doc.url })
    }
  }
  return documents
}

function knowledgeDocumentUnlocked(uid: string, documentId: string) {
  const links = stmt(`SELECT p.id FROM pages p JOIN knowledge_documents d ON d.id=? AND d.user_id=p.user_id
    WHERE p.user_id=? AND (EXISTS (SELECT 1 FROM knowledge_links l WHERE l.document_id=d.id AND l.page_id=p.id)
      OR (d.url<>'' AND instr(p.content_json,d.url)>0))`).all(documentId, uid) as Array<{ id: string }>
  const map = buildUserLockMap(uid), unlocked = getUnlockedFolderIds(uid)
  return links.every(link => findBlockingLockedFolder(link.id, map, unlocked) === null)
}

/** Permission check without loading document bodies, used by notebook polling and workers. */
export function retrievalDocumentAccessible(uid: string, id: string) {
  const page = stmt('SELECT id FROM pages WHERE id=? AND user_id=?').get(id, uid)
  if (page) return findBlockingLockedFolder(id, buildUserLockMap(uid), getUnlockedFolderIds(uid)) === null
  const doc = stmt('SELECT id FROM knowledge_documents WHERE id=? AND user_id=? AND deleted_at IS NULL').get(id, uid)
  return Boolean(doc) && knowledgeDocumentUnlocked(uid, id)
}

export function readPagesForContext(uid: string, pageIds: string[], maxTotalChars = 5000, query = ''): ChatSource[] {
  if (maxTotalChars <= 0) return []
  const documents = readContextDocuments(uid, pageIds)
  const maxSources = Math.max(1, Math.min(6, Math.floor(maxTotalChars / 600)))
  const perDocument = Math.floor(maxTotalChars / Math.max(1, Math.min(documents.length, maxSources)))
  const candidates = documents.map(document => documentSource(document, query, perDocument, 'attached'))
  candidates.sort((a, b) => (b.retrieval?.relevance || 0) - (a.retrieval?.relevance || 0) ||
    (b.retrieval?.occurrences || 0) - (a.retrieval?.occurrences || 0))
  const sources = candidates.slice(0, maxSources)
  if (candidates.length > sources.length) {
    for (const source of sources) {
      source.retrieval!.omittedDocuments = candidates.length - sources.length
      source.retrieval!.incomplete = true
    }
  }
  return sources
}

export function readRetrievalDocument(uid: string, id: string): RetrievalDocument | undefined {
  const note = readContextDocuments(uid, [id])
  if (note.length) return note.find(doc => doc.id === id) || note[0]
  const doc = stmt(`SELECT id,title,extracted_text,url FROM knowledge_documents
    WHERE id=? AND user_id=? AND deleted_at IS NULL`).get(id, uid) as
      { id: string; title: string; extracted_text: string; url: string } | undefined
  if (!doc || !knowledgeDocumentUnlocked(uid, id)) return undefined
  return { id: doc.id, title: doc.title, text: doc.extracted_text, assetUrl: doc.url }
}

function escapeLike(value: string) {
  return value.replaceAll('\\', '\\\\').replaceAll('%', '\\%').replaceAll('_', '\\_')
}

export function searchNotesForRag(
  uid: string,
  query: string,
  excludeIds: Set<string> = new Set(),
  limit = 4,
  maxTotalChars = 4200
): ChatSource[] {
  const cleaned = query.trim().slice(0, 200)
  if (!cleaned) return []
  const tokens = retrievalTerms(cleaned).slice(0, 12)
  let rows: Array<{ id: string; title: string; snippet: string }> = []

  if (tokens.length) {
    try {
      const ftsExpr = tokens.map((t) => `"${t.replaceAll('"', '""')}"*`).join(' OR ')
      const noteRows = stmt(
        `SELECT p.id, p.title,
           COALESCE(NULLIF(snippet(knowledge_fts, 4, '', '', '…', 48), ''), substr(p.plain_text, 1, 900)) AS snippet
         FROM knowledge_fts
         JOIN pages p ON p.id = knowledge_fts.entity_id
         WHERE knowledge_fts MATCH ? AND knowledge_fts.kind='note' AND p.user_id=? AND length(trim(p.plain_text)) > 0
         ORDER BY bm25(knowledge_fts, 0, 0, 0, 5.0, 1.0, 2.0), p.updated_at DESC
         LIMIT ?`
      ).all(ftsExpr, uid, Math.max((limit + excludeIds.size) * 3, 20)) as Array<{
        id: string
        title: string
        snippet: string
      }>
      const docRows = stmt(
        `SELECT d.id, ('[PDF/OCR] ' || d.title) AS title,
           COALESCE(NULLIF(snippet(knowledge_fts, 4, '', '', '…', 48), ''), substr(d.extracted_text, 1, 900)) AS snippet
         FROM knowledge_fts
         JOIN knowledge_documents d ON d.id = knowledge_fts.entity_id
         WHERE knowledge_fts MATCH ? AND knowledge_fts.kind <> 'note' AND d.user_id=? AND d.deleted_at IS NULL AND length(trim(d.extracted_text)) > 0
         ORDER BY bm25(knowledge_fts, 0, 0, 0, 5.0, 1.0, 2.0), d.updated_at DESC
         LIMIT ?`
      ).all(ftsExpr, uid, Math.max((limit + excludeIds.size) * 3, 20)) as Array<{
        id: string
        title: string
        snippet: string
      }>
      rows = [...noteRows, ...docRows]
    } catch {
      rows = []
    }
  }

  if (!rows.length && tokens.length) {
    const pattern = `%${escapeLike(tokens[0].toLowerCase())}%`
    rows = stmt(
      `SELECT id, title, substr(plain_text, 1, 900) AS snippet
       FROM pages
       WHERE user_id=? AND length(trim(plain_text)) > 0 AND (lower(title) LIKE ? ESCAPE '\\' OR lower(plain_text) LIKE ? ESCAPE '\\')
       ORDER BY updated_at DESC
       LIMIT ?`
    ).all(uid, pattern, pattern, Math.max((limit + excludeIds.size) * 3, 20)) as Array<{
      id: string
      title: string
      snippet: string
    }>
  }

  const lockMap = buildUserLockMap(uid)
  const unlockedIds = getUnlockedFolderIds(uid)
  const sources: ChatSource[] = []
  const candidates: ChatSource[] = []
  const seen = new Set<string>()
  let budget = maxTotalChars
  for (const row of rows) {
    if (maxTotalChars <= 120 || limit <= 0) break
    if (excludeIds.has(row.id)) continue
    if (findBlockingLockedFolder(row.id, lockMap, unlockedIds) !== null) continue
    const document = readRetrievalDocument(uid, row.id)
    if (!document?.text || seen.has(document.id) || excludeIds.has(document.id)) continue
    seen.add(document.id)
    candidates.push(documentSource(document, query, Math.min(1600, maxTotalChars), 'rag'))
  }
  candidates.sort((a, b) => (b.retrieval?.relevance || 0) - (a.retrieval?.relevance || 0) ||
    (b.retrieval?.occurrences || 0) - (a.retrieval?.occurrences || 0))
  for (const candidate of candidates) {
    if (sources.length >= limit || budget <= 120) break
    const document = readRetrievalDocument(uid, candidate.id)
    if (!document) continue
    const source = candidate.snippet.length <= budget ? candidate : documentSource(document, query, budget, 'rag')
    budget -= source.snippet.length
    sources.push(source)
  }
  return sources
}
