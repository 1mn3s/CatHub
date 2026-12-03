import type { NoteDoc } from '../../types'
import { defaultSourceForStudio, MERMAID_TEMPLATES } from './studio/types'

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
    category: 'Estudo',
    description: 'Tópicos, anotações e síntese.',
    defaultTitle: 'Estudo Cornell',
    buildDoc: () => ({
      type: 'doc',
      content: [
        h(2, 'Tema'),
        p('Disciplina: '),
        {
          type: 'columns',
          content: [
            {
              type: 'column',
              content: [
                h(3, 'Tópicos e perguntas'),
                {
                  type: 'bulletList',
                  content: [{ type: 'listItem', content: [p('')] }]
                }
              ]
            },
            {
              type: 'column',
              content: [h(3, 'Anotações'), p('')]
            }
          ]
        },
        {
          type: 'callout',
          attrs: { variant: 'tip' },
          content: [h(3, 'Síntese'), p('')]
        }
      ]
    })
  },
  {
    id: 'lesson-summary',
    name: 'Resumo de Aula',
    category: 'Aulas',
    description: 'Objetivos, conceitos, exemplos e dúvidas.',
    defaultTitle: 'Resumo de Aula',
    buildDoc: () => ({
      type: 'doc',
      content: [
        h(2, 'Objetivos'),
        taskList(['']),
        h(2, 'Conceitos'),
        {
          type: 'callout',
          attrs: { variant: 'definition' },
          content: [p('')]
        },
        h(2, 'Exemplos'),
        p(''),
        h(2, 'Dúvidas'),
        taskList([''])
      ]
    })
  },
  {
    id: 'concept-card',
    name: 'Ficha de Conceito',
    category: 'Referência',
    description: 'Definição, exemplo e contraexemplos.',
    defaultTitle: 'Conceito: ',
    buildDoc: () => ({
      type: 'doc',
      content: [
        {
          type: 'callout',
          attrs: { variant: 'definition' },
          content: [p('')]
        },
        h(2, 'Explicação simples'),
        p(''),
        h(2, 'Exemplo'),
        p(''),
        h(2, 'Erros comuns'),
        {
          type: 'callout',
          attrs: { variant: 'warning' },
          content: [p('')]
        },
        h(2, 'Relacionados'),
        p('')
      ]
    })
  },
  {
    id: 'daily-log',
    name: 'Diário de Estudos',
    category: 'Rotina',
    description: 'Metas do dia, notas e pendências.',
    defaultTitle: 'Diário de Estudos',
    buildDoc: (dateStr = new Date().toISOString().slice(0, 10)) => ({
      type: 'doc',
      content: [
        h(2, `Metas · ${dateStr}`),
        taskList(['']),
        h(2, 'Anotações'),
        p(''),
        h(2, 'Pendências'),
        p('')
      ]
    })
  },
  {
    id: 'error-postmortem',
    name: 'Análise de Erro',
    category: 'Prática',
    description: 'Contexto, causa raiz e solução.',
    defaultTitle: 'Análise de Erro',
    buildDoc: () => ({
      type: 'doc',
      content: [
        h(2, 'Problema'),
        p(''),
        h(2, 'Causa'),
        {
          type: 'callout',
          attrs: { variant: 'warning' },
          content: [p('')]
        },
        h(2, 'Solução'),
        p(''),
        h(2, 'Revisão'),
        taskList([''])
      ]
    })
  },
  {
    id: 'project-plan',
    name: 'Projeto',
    category: 'Projetos',
    description: 'Escopo, requisitos e tarefas.',
    defaultTitle: 'Projeto: ',
    buildDoc: () => ({
      type: 'doc',
      content: [
        h(2, 'Escopo'),
        p(''),
        h(2, 'Requisitos'),
        p(''),
        h(2, 'Tarefas'),
        taskList(['']),
        h(2, 'Referências'),
        p('')
      ]
    })
  },
  {
    id: 'studio-datatable',
    name: 'Tabela Estruturada',
    category: 'Estúdio Visual',
    description: 'Tabela interativa com tipos, busca e ordenação.',
    defaultTitle: 'Tabela Estruturada',
    buildDoc: () => ({
      type: 'doc',
      content: [
        {
          type: 'codeBlock',
          attrs: { language: 'datatable' },
          content: [{ type: 'text', text: defaultSourceForStudio('datatable') }]
        }
      ]
    })
  },
  {
    id: 'studio-kanban',
    name: 'Quadro Kanban',
    category: 'Estúdio Visual',
    description: 'Colunas e cartões arrastáveis por etapa.',
    defaultTitle: 'Quadro Kanban',
    buildDoc: () => ({
      type: 'doc',
      content: [
        {
          type: 'codeBlock',
          attrs: { language: 'kanban' },
          content: [{ type: 'text', text: defaultSourceForStudio('kanban') }]
        }
      ]
    })
  },
  {
    id: 'studio-geomap',
    name: 'Geomapa',
    category: 'Estúdio Visual',
    description: 'Mapa interativo offline com marcadores.',
    defaultTitle: 'Geomapa',
    buildDoc: () => ({
      type: 'doc',
      content: [
        {
          type: 'codeBlock',
          attrs: { language: 'geomap' },
          content: [{ type: 'text', text: defaultSourceForStudio('geomap') }]
        }
      ]
    })
  },
  {
    id: 'studio-dashboard',
    name: 'Apresentação Dashboard',
    category: 'Estúdio Visual',
    description: 'KPIs, barras de progresso e modo apresentação.',
    defaultTitle: 'Apresentação Dashboard',
    buildDoc: () => ({
      type: 'doc',
      content: [
        {
          type: 'codeBlock',
          attrs: { language: 'dashboard' },
          content: [{ type: 'text', text: defaultSourceForStudio('dashboard') }]
        }
      ]
    })
  },
  {
    id: 'studio-spreadsheet',
    name: 'Spreadsheet',
    category: 'Estúdio Visual',
    description: 'Planilha com fórmulas (=SUM, =AVG, =MIN, =MAX).',
    defaultTitle: 'Planilha',
    buildDoc: () => ({
      type: 'doc',
      content: [
        {
          type: 'codeBlock',
          attrs: { language: 'spreadsheet' },
          content: [{ type: 'text', text: defaultSourceForStudio('spreadsheet') }]
        }
      ]
    })
  },
  {
    id: 'studio-canvas',
    name: 'Tela',
    category: 'Estúdio Visual',
    description: 'Quadro livre com cartões arrastáveis e conexões.',
    defaultTitle: 'Tela Livre',
    buildDoc: () => ({
      type: 'doc',
      content: [
        {
          type: 'codeBlock',
          attrs: { language: 'canvas' },
          content: [{ type: 'text', text: defaultSourceForStudio('canvas') }]
        }
      ]
    })
  },
  {
    id: 'studio-handwriting',
    name: 'Handwriting',
    category: 'Estúdio Visual',
    description: 'Escrita à mão livre com caneta, marca-texto e borracha.',
    defaultTitle: 'Caderno Handwriting',
    buildDoc: () => ({
      type: 'doc',
      content: [
        {
          type: 'codeBlock',
          attrs: { language: 'handwriting' },
          content: [{ type: 'text', text: defaultSourceForStudio('handwriting') }]
        }
      ]
    })
  },
  {
    id: 'studio-mermaid',
    name: 'Diagramas Mermaid',
    category: 'Estúdio Visual',
    description: 'Fluxogramas, sequência, estados e diagramas.',
    defaultTitle: 'Diagrama Mermaid',
    buildDoc: () => ({
      type: 'doc',
      content: [
        {
          type: 'codeBlock',
          attrs: { language: 'mermaid' },
          content: [{ type: 'text', text: MERMAID_TEMPLATES[0].code }]
        }
      ]
    })
  },
  {
    id: 'studio-mindmap',
    name: 'Mapa Mental',
    category: 'Estúdio Visual',
    description: 'Árvore visual interativa de ideias e subtópicos.',
    defaultTitle: 'Mapa Mental',
    buildDoc: () => ({
      type: 'doc',
      content: [
        {
          type: 'codeBlock',
          attrs: { language: 'mindmap' },
          content: [{ type: 'text', text: defaultSourceForStudio('mindmap') }]
        }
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
