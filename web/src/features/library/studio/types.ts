export const STUDIO_LANGUAGES = [
  'datatable',
  'kanban',
  'geomap',
  'dashboard',
  'spreadsheet',
  'canvas',
  'handwriting',
  'mindmap'
] as const

export type StudioLanguage = (typeof STUDIO_LANGUAGES)[number]

export function isStudioLanguage(lang: string): lang is StudioLanguage {
  return (STUDIO_LANGUAGES as readonly string[]).includes(lang)
}

export const STUDIO_LABELS: Record<StudioLanguage, string> = {
  datatable: 'Tabela Estruturada',
  kanban: 'Quadro Kanban',
  geomap: 'Geomapa',
  dashboard: 'Apresentação Dashboard',
  spreadsheet: 'Spreadsheet',
  canvas: 'Tela',
  handwriting: 'Handwriting',
  mindmap: 'Mapa Mental'
}

export function safeParseJson<T>(source: string, fallback: T): T {
  const trimmed = source.trim()
  if (!trimmed) return fallback
  try {
    const parsed = JSON.parse(trimmed)
    if (parsed && typeof parsed === 'object') return parsed as T
    return fallback
  } catch {
    return fallback
  }
}

export function makeId(prefix: string): string {
  return `${prefix}-${Math.random().toString(36).slice(2, 8)}`
}

// 1. Tabela Estruturada (DataTable)
export type DataTableColumnType = 'text' | 'number' | 'status' | 'check'

export type DataTableColumn = {
  id: string
  name: string
  type: DataTableColumnType
}

export type DataTableRow = {
  id: string
  cells: Record<string, string | boolean>
}

export type DataTableData = {
  title: string
  columns: DataTableColumn[]
  rows: DataTableRow[]
}

export function defaultDataTable(): DataTableData {
  return {
    title: 'Tabela de Estudos',
    columns: [
      { id: 'c1', name: 'Tópico', type: 'text' },
      { id: 'c2', name: 'Status', type: 'status' },
      { id: 'c3', name: 'Horas', type: 'number' },
      { id: 'c4', name: 'Revisado', type: 'check' }
    ],
    rows: [
      { id: 'r1', cells: { c1: 'Estruturas de Dados', c2: 'Concluído', c3: '4', c4: true } },
      { id: 'r2', cells: { c1: 'Algoritmos de Grafos', c2: 'Em progresso', c3: '2.5', c4: false } },
      { id: 'r3', cells: { c1: 'Programação Dinâmica', c2: 'Pendente', c3: '0', c4: false } }
    ]
  }
}

// 2. Quadro Kanban
export type KanbanCard = {
  id: string
  title: string
  tag: string
  priority: 'baixa' | 'media' | 'alta'
}

export type KanbanColumn = {
  id: string
  title: string
  cards: KanbanCard[]
}

export type KanbanData = {
  title: string
  columns: KanbanColumn[]
}

export function defaultKanban(): KanbanData {
  return {
    title: 'Quadro Kanban',
    columns: [
      {
        id: 'todo',
        title: 'A Fazer',
        cards: [
          { id: 'k1', title: 'Ler capítulo 3 e anotar dúvidas', tag: 'Leitura', priority: 'media' },
          { id: 'k2', title: 'Criar flashcards de revisão', tag: 'Revisão', priority: 'baixa' }
        ]
      },
      {
        id: 'doing',
        title: 'Em Andamento',
        cards: [
          { id: 'k3', title: 'Resolver lista de exercícios', tag: 'Prática', priority: 'alta' }
        ]
      },
      {
        id: 'done',
        title: 'Concluído',
        cards: [
          { id: 'k4', title: 'Organizar cronograma da semana', tag: 'Planejamento', priority: 'baixa' }
        ]
      }
    ]
  }
}

// 3. Geomapa
export type GeomapPin = {
  id: string
  label: string
  lat: number
  lon: number
  color: string
  note: string
}

export type GeomapData = {
  title: string
  region: 'world' | 'south-america' | 'europe' | 'north-america' | 'asia'
  pins: GeomapPin[]
}

export function defaultGeomap(): GeomapData {
  return {
    title: 'Geomapa de Referências',
    region: 'world',
    pins: [
      { id: 'p1', label: 'São Paulo', lat: -23.55, lon: -46.63, color: '#2563eb', note: 'Base principal' },
      { id: 'p2', label: 'Lisboa', lat: 38.72, lon: -9.14, color: '#16a34a', note: 'Referência histórica' },
      { id: 'p3', label: 'Tóquio', lat: 35.68, lon: 139.69, color: '#d97706', note: 'Polo tecnológico' }
    ]
  }
}

// 4. Apresentação Dashboard
export type DashboardKpi = {
  id: string
  label: string
  value: string
  delta: string
  accent: 'blue' | 'green' | 'amber' | 'purple'
}

export type DashboardMetricBar = {
  id: string
  label: string
  value: number
  target: number
}

export type DashboardData = {
  title: string
  subtitle: string
  kpis: DashboardKpi[]
  bars: DashboardMetricBar[]
}

export function defaultDashboard(): DashboardData {
  return {
    title: 'Painel de Indicadores',
    subtitle: 'Resumo executivo do período',
    kpis: [
      { id: 'm1', label: 'Horas de Estudo', value: '24,5h', delta: '+12%', accent: 'blue' },
      { id: 'm2', label: 'Metas Concluídas', value: '8 / 10', delta: '80%', accent: 'green' },
      { id: 'm3', label: 'Taxa de Acerto', value: '87%', delta: '+5%', accent: 'purple' },
      { id: 'm4', label: 'Sequência Atual', value: '9 dias', delta: 'Recorde', accent: 'amber' }
    ],
    bars: [
      { id: 'b1', label: 'Fundamentos', value: 90, target: 100 },
      { id: 'b2', label: 'Prática Guiada', value: 72, target: 100 },
      { id: 'b3', label: 'Simulados', value: 58, target: 100 },
      { id: 'b4', label: 'Revisão Espaçada', value: 84, target: 100 }
    ]
  }
}

// 5. Spreadsheet
export type SpreadsheetData = {
  title: string
  rows: number
  cols: number
  cells: Record<string, string>
}

export function defaultSpreadsheet(): SpreadsheetData {
  return {
    title: 'Planilha de Cálculo',
    rows: 6,
    cols: 5,
    cells: {
      A1: 'Disciplina',
      B1: 'Horas',
      C1: 'Nota',
      D1: 'Peso',
      E1: 'Ponderada',
      A2: 'Matemática',
      B2: '6',
      C2: '8.5',
      D2: '2',
      E2: '=C2*D2',
      A3: 'Física',
      B3: '4',
      C3: '7.8',
      D3: '2',
      E3: '=C3*D3',
      A4: 'História',
      B4: '3',
      C4: '9.2',
      D4: '1',
      E4: '=C4*D4',
      A5: 'Total / Média',
      B5: '=SUM(B2:B4)',
      C5: '=AVG(C2:C4)',
      D5: '=SUM(D2:D4)',
      E5: '=SUM(E2:E4)/D5'
    }
  }
}

// 6. Tela (Canvas / Whiteboard)
export type CanvasNodeItem = {
  id: string
  x: number
  y: number
  w: number
  h: number
  text: string
  color: string
  kind: 'card' | 'sticky' | 'title'
}

export type CanvasEdgeItem = {
  id: string
  from: string
  to: string
}

export type CanvasData = {
  title: string
  nodes: CanvasNodeItem[]
  edges: CanvasEdgeItem[]
}

export function defaultCanvas(): CanvasData {
  return {
    title: 'Tela Livre',
    nodes: [
      { id: 'n1', x: 36, y: 40, w: 170, h: 86, text: 'Tema Central\nExplore ideias livremente', color: '#dbeafe', kind: 'card' },
      { id: 'n2', x: 280, y: 24, w: 160, h: 84, text: 'Conceito A\nArraste para reposicionar', color: '#fef3c7', kind: 'sticky' },
      { id: 'n3', x: 280, y: 146, w: 160, h: 84, text: 'Conceito B\nConecte blocos entre si', color: '#dcfce7', kind: 'sticky' }
    ],
    edges: [
      { id: 'e1', from: 'n1', to: 'n2' },
      { id: 'e2', from: 'n1', to: 'n3' }
    ]
  }
}

// 7. Handwriting
export type HandwritingStroke = {
  id: string
  color: string
  width: number
  opacity: number
  points: Array<[number, number]>
}

export type HandwritingData = {
  title: string
  paper: 'blank' | 'dots' | 'ruled'
  strokes: HandwritingStroke[]
}

export function defaultHandwriting(): HandwritingData {
  return {
    title: 'Caderno Handwriting',
    paper: 'dots',
    strokes: []
  }
}

// 8. Mapa Mental (Mindmap)
export type MindmapNode = {
  id: string
  label: string
  color: string
  collapsed?: boolean
  children: MindmapNode[]
}

export type MindmapData = {
  title: string
  root: MindmapNode
}

export function defaultMindmap(): MindmapData {
  return {
    title: 'Mapa Mental',
    root: {
      id: 'root',
      label: 'Tema Central',
      color: '#2563eb',
      children: [
        {
          id: 'mm-1',
          label: 'Fundamentos',
          color: '#16a34a',
          children: [
            { id: 'mm-1a', label: 'Definições', color: '#16a34a', children: [] },
            { id: 'mm-1b', label: 'Exemplos', color: '#16a34a', children: [] }
          ]
        },
        {
          id: 'mm-2',
          label: 'Aplicações',
          color: '#d97706',
          children: [
            { id: 'mm-2a', label: 'Exercícios', color: '#d97706', children: [] }
          ]
        },
        {
          id: 'mm-3',
          label: 'Revisão',
          color: '#7c3aed',
          children: []
        }
      ]
    }
  }
}

export const MERMAID_TEMPLATES: Array<{ id: string; label: string; code: string }> = [
  {
    id: 'flowchart',
    label: 'Fluxograma',
    code: 'graph LR\n  A[Ideia] --> B[Pesquisa]\n  B --> C{Validado?}\n  C -->|Sim| D[Prática]\n  C -->|Não| A'
  },
  {
    id: 'sequence',
    label: 'Sequência',
    code: 'sequenceDiagram\n  participant U as Estudante\n  participant S as Sistema\n  U->>S: Revisar tópico\n  S-->>U: Próximo flashcard'
  },
  {
    id: 'state',
    label: 'Estados',
    code: 'stateDiagram-v2\n  [*] --> Novo\n  Novo --> Estudando\n  Estudando --> Revisando\n  Revisando --> Dominado\n  Dominado --> [*]'
  },
  {
    id: 'class',
    label: 'Classes',
    code: 'classDiagram\n  class Nota {\n    +String titulo\n    +salvar()\n  }\n  class Bloco {\n    +String tipo\n  }\n  Nota "1" --> "*" Bloco'
  },
  {
    id: 'mindmap',
    label: 'Mindmap',
    code: 'mindmap\n  root((Estudo))\n    Teoria\n      Resumo\n      Conceitos\n    Prática\n      Exercícios\n      Projetos'
  }
]

export function defaultSourceForStudio(lang: StudioLanguage): string {
  switch (lang) {
    case 'datatable':
      return JSON.stringify(defaultDataTable(), null, 2)
    case 'kanban':
      return JSON.stringify(defaultKanban(), null, 2)
    case 'geomap':
      return JSON.stringify(defaultGeomap(), null, 2)
    case 'dashboard':
      return JSON.stringify(defaultDashboard(), null, 2)
    case 'spreadsheet':
      return JSON.stringify(defaultSpreadsheet(), null, 2)
    case 'canvas':
      return JSON.stringify(defaultCanvas(), null, 2)
    case 'handwriting':
      return JSON.stringify(defaultHandwriting(), null, 2)
    case 'mindmap':
      return JSON.stringify(defaultMindmap(), null, 2)
  }
}
