import type { NoteDoc } from '../../types'

export const kinds = ['area', 'subject', 'course', 'module', 'lesson', 'topic'] as const
export type Kind = (typeof kinds)[number]
export const labels: Record<Kind, string> = {
  area: 'Área de conhecimento',
  subject: 'Disciplina',
  course: 'Curso / trilha',
  module: 'Módulo',
  lesson: 'Aula',
  topic: 'Tópico / atividade'
}
export const statuses = {
  diagnose: 'A diagnosticar',
  studying: 'Estudando',
  mastered: 'Dominado',
  review: 'Revisar',
  paused: 'Em pausa'
} as const
export const priorities = {
  low: 'Baixa',
  normal: 'Normal',
  high: 'Alta',
  urgent: 'Urgente'
} as const
export const difficulties = {
  beginner: 'Inicial',
  intermediate: 'Intermediário',
  advanced: 'Avançado'
} as const
export type Item = {
  id: string
  kind: Kind
  parentId: string | null
  title: string
  description: string
  position: number
  priority: keyof typeof priorities
  difficulty: keyof typeof difficulties
  estimatedMinutes: number
  tags: string[]
  status: keyof typeof statuses | null
  topicType: 'topic' | 'activity' | null
  progress: { total: number; mastered: number; percent: number }
  createdAt: string
  updatedAt: string
}
export type Detail = Item & {
  content: NoteDoc | null
  linkedNotes: { id: string; title: string }[]
}
export type Filters = {
  search: string
  kind: string
  status: string
  priority: string
  difficulty: string
  tag: string
}
export const emptyFilters: Filters = {
  search: '',
  kind: '',
  status: '',
  priority: '',
  difficulty: '',
  tag: ''
}
export const nextKind = (kind: Kind): Kind | undefined => kinds[kinds.indexOf(kind) + 1]
export const sortItems = (a: Item, b: Item) => a.position - b.position || a.id.localeCompare(b.id)
