import type { NoteDoc } from '../../types'

export type NoteTemplate = {
  id: string
  name: string
  category: string
  description: string
  defaultTitle: string
  buildDoc: (dateStr?: string) => NoteDoc
}

const p = (text = ''): NoteDoc => ({
  type: 'paragraph',
  ...(text ? { content: [{ type: 'text', text }] } : {})
})

const h = (level: number, text: string): NoteDoc => ({
  type: 'heading',
  attrs: { level },
  content: [{ type: 'text', text }]
})

const taskList = (items: string[]): NoteDoc => ({
  type: 'taskList',
  content: items.map((text) => ({
    type: 'taskItem',
    attrs: { checked: false },
    content: [p(text)]
  }))
})

export const NOTE_TEMPLATES: NoteTemplate[] = [
  {
    id: 'cornell',
    name: 'Método Cornell',
    category: 'Estudo ativo',
    description: 'Tópicos-chave e perguntas à esquerda, anotações principais à direita e síntese no rodapé.',
    defaultTitle: 'Estudo Cornell',
    buildDoc: () => ({
      type: 'doc',
      content: [
        h(2, 'Tema e objetivo'),
        p('Disciplina / fonte: '),
        {
          type: 'columns',
          content: [
            {
              type: 'column',
              content: [
                h(3, 'Perguntas & Palavras-chave'),
                {
                  type: 'bulletList',
                  content: [
                    { type: 'listItem', content: [p('Qual o conceito central?')] },
                    { type: 'listItem', content: [p('Onde isso se aplica na prática?')] }
                  ]
                }
              ]
            },
            {
              type: 'column',
              content: [
                h(3, 'Anotações principais'),
                p('Registre explicações, exemplos, diagramas e fórmulas aqui.')
              ]
            }
          ]
        },
        {
          type: 'callout',
          attrs: { variant: 'tip' },
          content: [h(3, 'Síntese com minhas palavras'), p('Resuma o essencial em 3 a 5 linhas.')]
        }
      ]
    })
  },
  {
    id: 'lesson-summary',
    name: 'Resumo de Aula',
    category: 'Aulas',
    description: 'Estrutura completa com objetivos, conceitos, exemplos, dúvidas e próximos passos.',
    defaultTitle: 'Resumo de Aula',
    buildDoc: () => ({
      type: 'doc',
      content: [
        h(2, 'Objetivos da aula'),
        taskList(['Compreender os conceitos centrais', 'Resolver exemplos práticos']),
        h(2, 'Conceitos-chave'),
        {
          type: 'callout',
          attrs: { variant: 'definition' },
          content: [p('Escreva aqui a definição principal ou fórmula do tema.')]
        },
        h(2, 'Exemplos e prática'),
        p(''),
        h(2, 'Dúvidas para revisar'),
        taskList(['Revisar pontos em aberto após 24h'])
      ]
    })
  },
  {
    id: 'concept-card',
    name: 'Ficha de Conceito',
    category: 'Referência',
    description: 'Definição formal, analogia intuitiva, contraexemplos e conexões.',
    defaultTitle: 'Conceito: ',
    buildDoc: () => ({
      type: 'doc',
      content: [
        {
          type: 'callout',
          attrs: { variant: 'definition' },
          content: [p('Definição objetiva em 1–2 frases.')]
        },
        h(2, 'Como explicar de forma simples (Feynman)'),
        p(''),
        h(2, 'Exemplo prático'),
        p(''),
        h(2, 'Armadilhas e erros comuns'),
        {
          type: 'callout',
          attrs: { variant: 'warning' },
          content: [p('O que NÃO confundir com este conceito.')]
        },
        h(2, 'Links relacionados'),
        p('Use [[ para conectar notas relacionadas.')
      ]
    })
  },
  {
    id: 'daily-log',
    name: 'Diário de Estudos',
    category: 'Rotina',
    description: 'Planejamento do dia, foco, o que aprendi e pendências para amanhã.',
    defaultTitle: 'Diário de Estudos',
    buildDoc: (dateStr = new Date().toISOString().slice(0, 10)) => ({
      type: 'doc',
      content: [
        h(2, `Metas de estudo — ${dateStr}`),
        taskList(['Revisar flashcards/revisões pendentes', 'Concluir bloco de foco principal']),
        h(2, 'O que aprendi hoje'),
        p(''),
        h(2, 'Dúvidas e bloqueios'),
        p(''),
        {
          type: 'callout',
          attrs: { variant: 'note' },
          content: [p('Próximo passo para amanhã: ')]
        }
      ]
    })
  },
  {
    id: 'error-postmortem',
    name: 'Análise de Erros / Postmortem',
    category: 'Prática',
    description: 'Dissecação estruturada de erros em provas, exercícios ou projetos.',
    defaultTitle: 'Análise de Erro',
    buildDoc: () => ({
      type: 'doc',
      content: [
        h(2, 'Contexto do problema'),
        p('Questão / projeto / sintoma observado: '),
        h(2, 'Causa raiz'),
        {
          type: 'callout',
          attrs: { variant: 'warning' },
          content: [p('Por que errei? (lacuna teórica, leitura apressada, caso de borda...)')]
        },
        h(2, 'Solução correta'),
        p(''),
        h(2, 'Checklist preventivo'),
        taskList(['Criar flashcard ou exercício de reforço', 'Revisar em D+7'])
      ]
    })
  },
  {
    id: 'project-plan',
    name: 'Planejamento de Projeto',
    category: 'Projetos',
    description: 'Escopo, arquitetura, marcos, riscos e checklist de entrega.',
    defaultTitle: 'Projeto: ',
    buildDoc: () => ({
      type: 'doc',
      content: [
        h(2, 'Objetivo e escopo'),
        p(''),
        h(2, 'Requisitos e arquitetura'),
        p(''),
        h(2, 'Marcos e tarefas'),
        taskList(['Definir MVP', 'Implementar núcleo', 'Testar e documentar']),
        h(2, 'Notas e referências'),
        p('')
      ]
    })
  }
]

export function todayIsoLocal(): string {
  const now = new Date()
  const y = now.getFullYear()
  const m = String(now.getMonth() + 1).padStart(2, '0')
  const d = String(now.getDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}
