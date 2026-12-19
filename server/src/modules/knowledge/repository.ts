import { createHash, randomUUID } from 'node:crypto'
import { db, stmt } from '../../persistence/connection.js'

export type KnowledgeDocRow = {
  id: string
  user_id: string
  kind: string
  title: string
  description: string
  url: string
  author: string
  imported_at: string
  updated_at: string
  tags_json: string
  sha256: string
  extracted_text: string
  text_origin: string
  status: string
  deleted_at: string | null
}

export type KnowledgeDocSummary = {
  id: string
  kind: string
  title: string
  description: string
  assetUrl: string
  textOrigin: string
  charCount: number
  snippet: string
  importedAt: string
  updatedAt: string
}

export type KnowledgeDocDetail = KnowledgeDocSummary & {
  extractedText: string
}

const toSummary = (row: KnowledgeDocRow, customSnippet?: string): KnowledgeDocSummary => ({
  id: row.id,
  kind: row.kind,
  title: row.title,
  description: row.description,
  assetUrl: row.url,
  textOrigin: row.text_origin,
  charCount: row.extracted_text.length,
  snippet: (customSnippet ?? row.extracted_text.slice(0, 260)).trim(),
  importedAt: row.imported_at,
  updatedAt: row.updated_at
})

export function hashContent(text: string, title: string, assetUrl: string): string {
  return createHash('sha256')
    .update(title).update('\0').update(assetUrl).update('\0').update(text)
    .digest('hex')
}

export function upsertDocument(input: {
  userId: string
  kind: 'pdf' | 'image' | 'book'
  title: string
  description: string
  assetUrl: string
  extractedText: string
  textOrigin: 'pdf-text' | 'ocr-local' | 'ai-vision'
  pageId: string | null
}): KnowledgeDocDetail {
  const sha = hashContent(input.extractedText, input.title, input.assetUrl)
  const now = new Date().toISOString()
  const existing = stmt(
    `SELECT * FROM knowledge_documents WHERE user_id=? AND kind=? AND
      (sha256=? OR (title=? AND url=? AND extracted_text=?))
      ORDER BY (sha256=?) DESC LIMIT 1`
  ).get(input.userId, input.kind, sha, input.title, input.assetUrl, input.extractedText, sha) as KnowledgeDocRow | undefined

  let docId: string
  db.transaction(() => {
    if (existing) {
      docId = existing.id
      stmt(
        `UPDATE knowledge_documents
         SET title=?, description=?, url=?, extracted_text=?, text_origin=?, status='ready', deleted_at=NULL, updated_at=?, sha256=?
         WHERE id=? AND user_id=?`
      ).run(
        input.title,
        input.description,
        input.assetUrl,
        input.extractedText,
        input.textOrigin,
        now,
        sha,
        docId,
        input.userId
      )
    } else {
      docId = randomUUID()
      stmt(
        `INSERT INTO knowledge_documents
         (id, user_id, kind, title, description, url, imported_at, updated_at, sha256, extracted_text, text_origin, status)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,'ready')`
      ).run(
        docId,
        input.userId,
        input.kind,
        input.title,
        input.description,
        input.assetUrl,
        now,
        now,
        sha,
        input.extractedText,
        input.textOrigin
      )
    }
    if (input.pageId) {
      stmt(
        'INSERT OR IGNORE INTO knowledge_links(document_id, page_id) VALUES (?,?)'
      ).run(docId, input.pageId)
    }
  })()

  const row = getDocumentRow(docId!, input.userId)!
  return { ...toSummary(row), extractedText: row.extracted_text }
}

export function getDocumentRow(id: string, userId: string): KnowledgeDocRow | undefined {
  return stmt(
    'SELECT * FROM knowledge_documents WHERE id=? AND user_id=? AND deleted_at IS NULL'
  ).get(id, userId) as KnowledgeDocRow | undefined
}

export function getDocumentDetail(id: string, userId: string): KnowledgeDocDetail | null {
  const row = getDocumentRow(id, userId)
  if (!row) return null
  return { ...toSummary(row), extractedText: row.extracted_text }
}

type KnowledgeDocSummaryRow = {
  id: string
  kind: string
  title: string
  description: string
  url: string
  text_origin: string
  char_count: number
  preview_snippet: string
  imported_at: string
  updated_at: string
}

const summaryRowToDto = (row: KnowledgeDocSummaryRow): KnowledgeDocSummary => ({
  id: row.id,
  kind: row.kind,
  title: row.title,
  description: row.description,
  assetUrl: row.url,
  textOrigin: row.text_origin,
  charCount: row.char_count ?? 0,
  snippet: (row.preview_snippet || '').trim(),
  importedAt: row.imported_at,
  updatedAt: row.updated_at
})

export function listOrSearchDocuments(userId: string, query = ''): KnowledgeDocSummary[] {
  const cleaned = query.trim().slice(0, 160)
  if (!cleaned) {
    const rows = stmt(
      `SELECT id, kind, title, description, url, text_origin,
         length(extracted_text) AS char_count,
         substr(extracted_text, 1, 260) AS preview_snippet,
         imported_at, updated_at
       FROM knowledge_documents
       WHERE user_id=? AND deleted_at IS NULL
       ORDER BY updated_at DESC LIMIT 100`
    ).all(userId) as KnowledgeDocSummaryRow[]
    return rows.map(summaryRowToDto)
  }

  const tokens = (cleaned.match(/[\p{L}\p{N}_]+/gu) || []).slice(0, 8)
  if (tokens.length) {
    try {
      const ftsExpr = tokens.map((t) => `"${t.replaceAll('"', '""')}"*`).join(' ')
      const rows = stmt(
        `SELECT d.id, d.kind, d.title, d.description, d.url, d.text_origin,
           length(d.extracted_text) AS char_count,
           COALESCE(NULLIF(snippet(knowledge_fts, 4, '«', '»', '…', 36), ''), substr(d.extracted_text, 1, 260)) AS preview_snippet,
           d.imported_at, d.updated_at
         FROM knowledge_fts
         JOIN knowledge_documents d ON d.id = knowledge_fts.entity_id
         WHERE knowledge_fts MATCH ? AND knowledge_fts.kind <> 'note' AND d.user_id=? AND d.deleted_at IS NULL
         ORDER BY bm25(knowledge_fts, 0, 0, 0, 5.0, 1.0, 2.0), d.updated_at DESC
         LIMIT 50`
      ).all(ftsExpr, userId) as KnowledgeDocSummaryRow[]
      if (rows.length) return rows.map(summaryRowToDto)
    } catch {
      /* Fallback to LIKE below */
    }
  }

  const like = `%${cleaned.toLowerCase().replaceAll('\\', '\\\\').replaceAll('%', '\\%').replaceAll('_', '\\_')}%`
  const rows = stmt(
    `SELECT id, kind, title, description, url, text_origin,
       length(extracted_text) AS char_count,
       substr(extracted_text, 1, 260) AS preview_snippet,
       imported_at, updated_at
     FROM knowledge_documents
     WHERE user_id=? AND deleted_at IS NULL
       AND (lower(title) LIKE ? ESCAPE '\\' OR lower(extracted_text) LIKE ? ESCAPE '\\' OR lower(description) LIKE ? ESCAPE '\\')
     ORDER BY updated_at DESC LIMIT 50`
  ).all(userId, like, like, like) as KnowledgeDocSummaryRow[]
  return rows.map(summaryRowToDto)
}

export function deleteDocumentRow(id: string, userId: string): boolean {
  return (
    stmt('DELETE FROM knowledge_documents WHERE id=? AND user_id=?').run(id, userId).changes > 0
  )
}
