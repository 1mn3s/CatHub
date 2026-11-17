import { AppError } from '../../http/errors.js'
import { headers, normalize, numberValue, dateValue } from './csv.js'
export const pillars = [
  'Tecnologia para o Senac',
  'Docência',
  'Especialização',
  'Formação geral',
  'Idiomas',
  'Faculdade'
]
const status: Record<string, string> = {
  'a diagnosticar': 'diagnose',
  'nao iniciado': 'diagnose',
  pendente: 'diagnose',
  planejado: 'diagnose',
  estudando: 'studying',
  'em andamento': 'studying',
  dominado: 'mastered',
  concluido: 'mastered',
  revisar: 'review',
  'a revisar': 'review',
  'em pausa': 'paused',
  pausado: 'paused'
}
const priority: Record<string, string> = {
  baixa: 'low',
  media: 'normal',
  normal: 'normal',
  alta: 'high',
  urgente: 'urgent'
}
const level: Record<string, string> = {
  basico: 'beginner',
  inicial: 'beginner',
  iniciante: 'beginner',
  '1': 'beginner',
  intermediario: 'intermediate',
  '2': 'intermediate',
  avancado: 'advanced',
  '3': 'advanced'
}
export type Source = Record<(typeof headers)[number], string>
export function validateSource(raw: Source) {
  for (const h of headers)
    if (typeof raw?.[h] !== 'string') throw new AppError('Campo ausente ou inválido: ' + h, 400)
  for (const [h, value] of Object.entries(raw))
    if (
      typeof value !== 'string' ||
      value.length > 10000 ||
      /[\x00-\x08\x0b\x0c\x0e-\x1f]/.test(value)
    )
      throw new AppError('Campo inválido ou muito grande: ' + h, 400)
  const v = Object.fromEntries(headers.map((h) => [h, raw[h].trim()])) as Source
  for (const h of headers)
    if (/[\x00-\x08\x0b\x0c\x0e-\x1f]/.test(v[h]))
      throw new AppError('Caractere de controle inválido: ' + h, 400)
  for (const h of headers)
    if (v[h].length > 10000) throw new AppError('Campo excede 10 mil caracteres: ' + h, 400)
  for (const h of ['ID', 'Pilar', 'Área', 'Módulo', 'Tópico / objetivo específico'] as const)
    if (!v[h]) throw new AppError('Campo obrigatório: ' + h, 400)
  if (v.ID.length > 100 || /[\x00-\x1f]/.test(v.ID)) throw new AppError('ID inválido', 400)
  const pillar = pillars.find((p) => normalize(p) === normalize(v.Pilar))
  if (!pillar) throw new AppError('Pilar não reconhecido', 400)
  if (v.Área.length > 160 || v.Módulo.length > 160 || `${pillar} / ${v.Área}`.length > 160)
    throw new AppError('Nome de área/módulo muito longo', 400)
  const difficulty = level[normalize(v['Nível do módulo'])],
    importance = priority[normalize(v.Prioridade)],
    state = status[normalize(v.Status)]
  if (!difficulty) throw new AppError('Nível do módulo não reconhecido', 400)
  if (!importance) throw new AppError('Prioridade não reconhecida', 400)
  if (!state) throw new AppError('Status não reconhecido', 400)
  const hours = numberValue(v['Carga sugerida (h)'], 0, 10000),
    mastery = numberValue(v['Domínio (0-100)'], 0, 100),
    review = dateValue(v['Revisão prevista'])
  const objective = v['Tópico / objetivo específico']
  const description = [
    `ID de origem: ${v.ID}`,
    objective,
    ...headers
      .filter((h) => !['ID', 'Pilar', 'Área', 'Módulo', 'Tópico / objetivo específico'].includes(h))
      .map((h) => `${h}: ${v[h]}`)
  ].join('\n\n')
  if (description.length > 10000)
    throw new AppError('Descrição consolidada excede 10 mil caracteres', 400)
  return {
    source: raw,
    pillar,
    area: v.Área,
    module: v.Módulo,
    externalId: v.ID,
    title: objective.slice(0, 160),
    description,
    difficulty,
    priority: importance,
    status: state,
    estimatedMinutes: Math.round((hours || 0) * 60),
    mastery,
    review,
    warnings: [
      ...(objective.length > 160
        ? ['Título abreviado; objetivo integral preservado na descrição.']
        : []),
      ...(state === 'mastered' && mastery !== null && mastery < 80
        ? ['Status Dominado e domínio inferior a 80 preservados da origem, sem gerar evidências.']
        : [])
    ]
  }
}
export function namespace(value: unknown) {
  if (typeof value !== 'string' || !/^[-a-zA-Z0-9._:]{1,100}$/.test(value))
    throw new AppError('Identificador de origem inválido', 400)
  return value
}
