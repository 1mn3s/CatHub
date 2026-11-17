import type { RichNode } from '../../content.js'

export const kinds = ['area', 'subject', 'course', 'module', 'lesson', 'topic'] as const
export type Kind = (typeof kinds)[number]
export const statuses = ['diagnose', 'studying', 'mastered', 'review', 'paused'] as const
export type TopicStatus = (typeof statuses)[number]
export type Priority = 'low' | 'normal' | 'high' | 'urgent'
export type Difficulty = 'beginner' | 'intermediate' | 'advanced'
export type TopicType = 'topic' | 'activity'
export type ItemRow = {
  id: string
  user_id: string
  kind: Kind
  parent_id: string | null
  title: string
  description: string
  position: number
  priority: Priority
  difficulty: Difficulty
  estimated_minutes: number
  created_at: string
  updated_at: string
  status: TopicStatus | null
  topic_type: TopicType | null
}
export type CurriculumItem = {
  id: string
  kind: Kind
  parentId: string | null
  title: string
  description: string
  position: number
  priority: Priority
  difficulty: Difficulty
  estimatedMinutes: number
  tags: string[]
  createdAt: string
  updatedAt: string
  status: TopicStatus | null
  topicType: TopicType | null
  progress: { total: number; mastered: number; percent: number }
}
export type ItemDetail = CurriculumItem & {
  content: RichNode | null
  linkedNotes: Array<{ id: string; title: string }>
}
export type ItemValues = {
  title: string
  description: string
  priority: Priority
  difficulty: Difficulty
  estimatedMinutes: number
  tags: string[]
  status: TopicStatus
  topicType: TopicType
  content?: RichNode
}
