import type { DocumentView } from '../../server/src/document-views'
export type NoteDoc = {
  type: string
  attrs?: Record<string, unknown>
  content?: NoteDoc[]
  text?: string
  marks?: Array<{ type: string; attrs?: Record<string, unknown> }>
}
export type User = { id: string; username: string }
export type PageMeta = {
  id: string
  title: string
  parentId: string | null
  tags: string[]
  pinned: boolean
  version?: number
  createdAt: string
  updatedAt: string
  preview: string
  documentView?: DocumentView
  locked?: boolean
  unlocked?: boolean
}
export type Page = Omit<PageMeta, 'preview'> & { content: NoteDoc; plainText: string }
export type Stats = { pages: number; tags: number; updatedThisWeek: number; attachments: number }
