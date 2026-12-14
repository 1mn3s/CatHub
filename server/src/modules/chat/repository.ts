import type {SourceReference} from '../knowledge-sources/contracts.js'
import { randomUUID } from 'node:crypto'
import type Database from 'better-sqlite3'
import { AppError } from '../../http/errors.js'
import type { ChatSettings, Conversation, Message, PageQuery, Thread } from './types.js'
import { MAX_MESSAGES } from './types.js'
import type { ImportedConversation } from './backup.js'
import { defaultProfile, validateProfile } from './model-profile.js'
import type { ModelProfile } from './model-profile.js'

const conversationColumns = `id,title,model,archived,created_at AS createdAt,updated_at AS updatedAt`
const messageColumns = `id,conversation_id AS conversationId,position,role,content,model,
  created_at AS createdAt,updated_at AS updatedAt`
export const offSettings = (): ChatSettings => ({ mode: 'OFF', endpoint: '', model: '',
  consent: false, persistenceEnabled: false })

export class ChatRepository {
  private temporary = new Map<string, { thread: Thread; expires: number; chars: number }>()
  constructor(private db: Database.Database) {
    // SQLite lower() only folds ASCII; match temporary and persistent Unicode search behavior.
    db.function('cat_chat_contains', { deterministic: true }, (haystack, needle) =>
      +(String(haystack).toLowerCase().includes(String(needle).toLowerCase())))
  }
  private prune() {
    for (const [id, entry] of this.temporary) if (entry.expires <= Date.now()) this.temporary.delete(id)
  }
  settings(uid: string): ChatSettings {
    const row = this.db.prepare(`SELECT mode,endpoint,model,consent,
      persistence_enabled AS persistenceEnabled FROM chat_settings WHERE user_id=?`).get(uid) as
      (Omit<ChatSettings, 'consent' | 'persistenceEnabled'> & { consent: number; persistenceEnabled: number }) | undefined
    return row ? { ...row, consent: !!row.consent, persistenceEnabled: !!row.persistenceEnabled } : offSettings()
  }
  configure(uid: string, value: ChatSettings) {
    this.db.prepare(`INSERT INTO chat_settings VALUES(?,?,?,?,?,?,?) ON CONFLICT(user_id)
      DO UPDATE SET mode=excluded.mode,endpoint=excluded.endpoint,model=excluded.model,
      consent=excluded.consent,persistence_enabled=excluded.persistence_enabled,updated_at=excluded.updated_at`)
      .run(uid, value.mode, value.endpoint, value.model, +value.consent, +value.persistenceEnabled, new Date().toISOString())
  }
  modelProfile(uid: string, endpoint: string, model: string): ModelProfile {
    const row = this.db.prepare('SELECT settings_json FROM chat_model_profiles WHERE user_id=? AND endpoint=? AND model=?')
      .get(uid, endpoint, model) as { settings_json: string } | undefined
    return row ? validateProfile(JSON.parse(row.settings_json)) : defaultProfile()
  }
  saveModelProfile(uid: string, endpoint: string, model: string, profile: ModelProfile) {
    const count = this.db.prepare('SELECT COUNT(*) n FROM chat_model_profiles WHERE user_id=?').get(uid) as { n: number }
    const existing = this.db.prepare('SELECT 1 FROM chat_model_profiles WHERE user_id=? AND endpoint=? AND model=?').get(uid, endpoint, model)
    if (!existing && count.n >= 256) throw new AppError('Limite de perfis por proprietário atingido', 429)
    this.db.prepare(`INSERT INTO chat_model_profiles VALUES(?,?,?,?,?) ON CONFLICT(user_id,endpoint,model)
      DO UPDATE SET settings_json=excluded.settings_json,updated_at=excluded.updated_at`)
      .run(uid, endpoint, model, JSON.stringify(profile), new Date().toISOString())
  }
  create(uid: string, title: string, model: string, storage: Conversation['storage']) {
    this.prune()
    const now = new Date().toISOString()
    const conversation: Conversation = { id: randomUUID(), title, model, archived: false, storage,
      createdAt: now, updatedAt: now }
    if (storage === 'persistent') {
      this.db.prepare(`INSERT INTO chat_conversations VALUES(?,?,?,?,?,?,?)`)
        .run(conversation.id, uid, title, model, 0, now, now)
    } else {
      if ([...this.temporary.values()].filter((v) => v.thread.owner === uid).length >= 20)
        throw new AppError('Temporary conversation limit (20)', 429)
      if (this.temporary.size >= 1000) throw new AppError('Temporary chat capacity reached', 429)
      this.temporary.set(conversation.id, { thread: { owner: uid, conversation, messages: [] },
        expires: Date.now() + 3600000, chars: 0 })
    }
    return conversation
  }
  get(uid: string, id: string): Thread {
    this.prune()
    const entry = this.temporary.get(id)
    if (entry?.thread.owner === uid) {
      entry.expires = Date.now() + 3600000
      return structuredClone(entry.thread)
    }
    const row = this.db.prepare(`SELECT ${conversationColumns} FROM chat_conversations WHERE id=? AND user_id=?`)
      .get(id, uid) as (Omit<Conversation, 'storage' | 'archived'> & { archived: number }) | undefined
    if (!row) throw new AppError('Conversation not found', 404)
    const messages = this.db.prepare(`SELECT ${messageColumns} FROM chat_messages
      WHERE conversation_id=? AND user_id=? ORDER BY position`).all(id, uid) as Message[]
    for(const m of messages){const r=this.db.prepare('SELECT sources_json FROM chat_message_sources WHERE message_id=? AND user_id=?').get(m.id,uid) as {sources_json:string}|undefined;if(r)m.sources=JSON.parse(r.sources_json)}
    return { owner: uid, conversation: { ...row, archived: !!row.archived, storage: 'persistent' }, messages }
  }
  list(uid: string, query: PageQuery) {
    this.prune()
    const rows = this.db.prepare(`SELECT ${conversationColumns} FROM chat_conversations c
      WHERE user_id=? AND (?='all' OR archived=?) AND
      (?='' OR cat_chat_contains(title,?)=1 OR EXISTS(SELECT 1 FROM chat_messages m
        WHERE m.conversation_id=c.id AND m.user_id=c.user_id AND cat_chat_contains(m.content,?)=1))`)
      .all(uid, query.archived, query.archived === 'true' ? 1 : 0, query.q, query.q, query.q) as
      Array<Omit<Conversation, 'storage' | 'archived'> & { archived: number }>
    const persistent: Conversation[] = rows.map((row) => ({ ...row, archived: !!row.archived, storage: 'persistent' }))
    const temporary = [...this.temporary.values()].map((v) => v.thread).filter((t) =>
      t.owner === uid && (query.archived === 'all' || t.conversation.archived === (query.archived === 'true')) &&
      (!query.q || t.conversation.title.toLowerCase().includes(query.q.toLowerCase()) ||
        t.messages.some((m) => m.content.toLowerCase().includes(query.q.toLowerCase()))))
      .map((t) => t.conversation)
    const all = [...persistent, ...temporary].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt) || b.id.localeCompare(a.id))
    return { conversations: all.slice(query.offset, query.offset + query.limit), total: all.length,
      limit: query.limit, offset: query.offset }
  }
  update(uid: string, id: string, patch: Partial<Pick<Conversation, 'title' | 'model' | 'archived'>>) {
    const thread = this.get(uid, id)
    Object.assign(thread.conversation, patch, { updatedAt: new Date().toISOString() })
    this.write(thread)
    return thread.conversation
  }
  private write(thread: Thread, message?: Message, replaceId?: string) {
    const c = thread.conversation
    if (c.storage === 'temporary') {
      const chars = thread.messages.reduce((sum, message) => sum + message.content.length + (message.sources?JSON.stringify(message.sources).length:0), 0)
      const total = [...this.temporary.entries()].reduce((sum, [id, value]) => sum + (id === c.id ? 0 : value.chars), chars)
      if (chars > 1000000 || total > 8000000) throw new AppError('Temporary chat memory capacity reached', 429)
      this.temporary.set(c.id, { thread: structuredClone(thread), expires: Date.now() + 3600000, chars })
      return
    }
    this.db.transaction(() => {
      this.db.prepare(`UPDATE chat_conversations SET title=?,model=?,archived=?,updated_at=?
        WHERE id=? AND user_id=?`).run(c.title, c.model, +c.archived, c.updatedAt, c.id, thread.owner)
      if (replaceId)
        this.db.prepare('DELETE FROM chat_messages WHERE id=? AND conversation_id=? AND user_id=?')
          .run(replaceId, c.id, thread.owner)
      if (message)
        this.db.prepare('INSERT INTO chat_messages VALUES(?,?,?,?,?,?,?,?,?)')
          .run(message.id, c.id, thread.owner, message.position, message.role, message.content,
            message.model, message.createdAt, message.updatedAt)
      if(message?.sources?.length)this.db.prepare('INSERT INTO chat_message_sources VALUES(?,?,?)').run(message.id,thread.owner,JSON.stringify(message.sources))
    })()
  }
  append(uid: string, id: string, role: Message['role'], content: string, model = '', replaceId?: string, sources?:SourceReference[]) {
    const thread = this.get(uid, id)
    if (replaceId) {
      if (thread.messages.at(-1)?.id !== replaceId) throw new AppError('Conversation changed', 409)
      thread.messages.pop()
    }
    if (thread.messages.length >= MAX_MESSAGES) throw new AppError('Message limit (1000)', 409)
    const now = new Date().toISOString()
    const message: Message = { id: randomUUID(), conversationId: id,
      position: (thread.messages.at(-1)?.position ?? 0) + 1, role, content, model, createdAt: now, updatedAt: now }
    if(sources?.length)message.sources=sources
    thread.messages.push(message)
    thread.conversation.updatedAt = now
    this.write(thread, message, replaceId)
    return message
  }
  delete(uid: string, id: string) {
    const { conversation } = this.get(uid, id)
    if (conversation.storage === 'temporary') this.temporary.delete(id)
    else this.db.prepare('DELETE FROM chat_conversations WHERE id=? AND user_id=?').run(id, uid)
  }
  exportPersistent(uid: string) {
    const totals = this.db.prepare(`SELECT COUNT(*) AS count,COALESCE(SUM(length(content)+COALESCE((SELECT length(sources_json) FROM chat_message_sources s WHERE s.message_id=chat_messages.id AND s.user_id=chat_messages.user_id),0)),0) AS size
      FROM chat_messages WHERE user_id=?`).get(uid) as { count: number; size: number }
    const count = this.db.prepare('SELECT COUNT(*) AS count FROM chat_conversations WHERE user_id=?').get(uid) as { count: number }
    if (count.count > 1000 || totals.count > 10000 || totals.size > 10000000)
      throw new AppError('Export too large; export individual conversations or back up DATA_DIR offline', 413)
    const rows = this.db.prepare('SELECT id FROM chat_conversations WHERE user_id=? ORDER BY created_at,id')
      .all(uid) as { id: string }[]
    return rows.map(({ id }) => { const t = this.get(uid, id); return { ...t.conversation, messages: t.messages } })
  }
  importPersistent(uid: string, rows: ImportedConversation[]) {
    return this.db.transaction(() => {
      const existing = this.db.prepare(`SELECT COUNT(*) AS count FROM chat_conversations WHERE user_id=?`).get(uid) as { count: number }
      const totals = this.db.prepare(`SELECT COUNT(*) AS count,COALESCE(SUM(length(content)+COALESCE((SELECT length(sources_json) FROM chat_message_sources s WHERE s.message_id=chat_messages.id AND s.user_id=chat_messages.user_id),0)),0) AS size
        FROM chat_messages WHERE user_id=?`).get(uid) as { count: number; size: number }
      const messages = rows.flatMap((c) => c.messages)
      if (existing.count + rows.length > 1000 || totals.count + messages.length > 10000 ||
          totals.size + messages.reduce((sum, m) => sum + Array.from(m.content).length+(m.sources?JSON.stringify(m.sources).length:0), 0) > 10000000)
        throw new AppError('Importação excede a capacidade exportável do Cat Chat; nenhum registro foi importado', 413)
      const mapping: { originalId: string; id: string }[] = []
      let importedMessages = 0
      const insertConversation = this.db.prepare('INSERT INTO chat_conversations VALUES(?,?,?,?,?,?,?)')
      const insertMessage = this.db.prepare('INSERT INTO chat_messages VALUES(?,?,?,?,?,?,?,?,?)')
      for (const c of rows) {
        const id = randomUUID()
        mapping.push({ originalId: c.id, id })
        insertConversation.run(id, uid, c.title, c.model, +c.archived, c.createdAt, c.updatedAt)
        for (const m of c.messages) {
          const messageId=randomUUID()
          insertMessage.run(messageId, id, uid, m.position, m.role, m.content, m.model, m.createdAt, m.updatedAt)
          if(m.sources?.length)this.db.prepare('INSERT INTO chat_message_sources VALUES(?,?,?)').run(messageId,uid,JSON.stringify(m.sources))
          importedMessages++
        }
      }
      return { ok: true, importedConversations: rows.length, importedMessages, mapping }
    })()
  }
}
