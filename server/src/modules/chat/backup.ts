import {importedSources} from '../knowledge-sources/contracts.js'
import { AppError } from '../../http/errors.js'
import type { Conversation, Message } from './types.js'
import { MAX_MESSAGES } from './types.js'
import * as v from './validation.js'

export const CHAT_BACKUP_BYTES = 64 * 1024 * 1024
export type ImportedConversation = Conversation & { messages: Message[] }
const fail = () => new AppError('Backup do Cat Chat inválido ou acima dos limites; nenhum registro foi importado', 400)
function timestamp(value: unknown): string {
  if (typeof value !== 'string' || value.length !== 24 || !Number.isFinite(Date.parse(value)) ||
      new Date(value).toISOString() !== value) throw fail()
  return value
}
export function validateChatBackup(input: unknown): ImportedConversation[] {
  const envelope = v.object(input, ['format', 'version', 'exportedAt', 'conversations', 'conversation', 'messages'])
  if (envelope.version !== 1 && envelope.version !== 2) throw fail()
  timestamp(envelope.exportedAt)
  let rows: unknown[]
  if (envelope.format === 'cat-chat-backup' && Array.isArray(envelope.conversations) &&
      envelope.conversation === undefined && envelope.messages === undefined) rows = envelope.conversations
  else if (envelope.format === 'cat-chat-conversation' && envelope.conversations === undefined &&
      Array.isArray(envelope.messages)) rows = [{ ...v.object(envelope.conversation,
        ['id', 'title', 'model', 'archived', 'storage', 'createdAt', 'updatedAt']), messages: envelope.messages }]
  else throw fail()
  if (rows.length > 1000) throw fail()
  const ids = new Set<string>(), messageIds = new Set<string>()
  let count = 0, chars = 0
  return rows.map((row) => {
    const c = v.object(row, ['id', 'title', 'model', 'archived', 'storage', 'createdAt', 'updatedAt', 'messages'])
    const id = v.identifier(c.id)
    if (ids.has(id) || typeof c.archived !== 'boolean' || !['persistent', 'temporary'].includes(String(c.storage)) ||
        !Array.isArray(c.messages) || c.messages.length > MAX_MESSAGES) throw fail()
    ids.add(id)
    const createdAt = timestamp(c.createdAt), updatedAt = timestamp(c.updatedAt)
    if (createdAt > updatedAt) throw fail()
    const messages = c.messages.map((row, index): Message => {
      const m = v.object(row, ['id', 'conversationId', 'position', 'role', 'content', 'model', 'createdAt', 'updatedAt', 'sources'])
      const mid = v.identifier(m.id)
      if (messageIds.has(mid) || m.conversationId !== id || m.position !== index + 1 ||
          (m.role !== 'user' && m.role !== 'assistant')) throw fail()
      messageIds.add(mid)
      const content = v.text(m.content, m.role === 'user' ? 4000 : 16000, 'message')
      if (++count > 10000 || (chars += Array.from(content).length) > 10000000) throw fail()
      const mc = timestamp(m.createdAt), mu = timestamp(m.updatedAt)
      if (mc > mu || mc < createdAt || mu > updatedAt) throw fail()
      return { id: mid, conversationId: id, position: index + 1, role: m.role, content,
        model: v.model(m.model), createdAt: mc, updatedAt: mu, ...(m.sources===undefined?{}:{sources:importedSources(m.sources)}) }
    })
    return { id, title: v.text(c.title, 160, 'title'), model: v.model(c.model), archived: c.archived,
      storage: c.storage as Conversation['storage'], createdAt, updatedAt, messages }
  })
}
