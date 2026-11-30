export type PluginCategory = 'productivity' | 'finance' | 'integrations'

export type PluginManifest = {
  id: string
  name: string
  shortName: string
  tagline: string
  description: string
  category: PluginCategory
  version: string
  icon: 'graduation' | 'calendar' | 'wallet' | 'cloud-lock'
  route: string
  defaultEnabled: boolean
  readOnly?: boolean
  capabilities: string[]
}

export const BUILTIN_PLUGINS: readonly PluginManifest[] = [
  {
    id: 'studies',
    name: 'Estudos',
    shortName: 'Estudos',
    tagline: 'Painel de aprendizagem, Pomodoro, trilhas, plano de estudos e flashcards SM-2',
    description:
      'Unifica em um único módulo o Painel de Aprendizagem (sessões reais, Pomodoro, metas, heatmap e gráficos), o Planejamento de Estudos (trilhas, Kanban, exercícios, avaliações e CSV) e os Flashcards com repetição espaçada (SM-2).',
    category: 'productivity',
    version: '1.0.0',
    icon: 'graduation',
    route: '#/studies',
    defaultEnabled: true,
    capabilities: [
      'Painel de aprendizagem com Pomodoro, metas, heatmap e gráficos',
      'Planejamento hierárquico com visualização em lista e Kanban',
      'Flashcards com algoritmo SM-2, decks e revisão integrada',
      'Exercícios, avaliações e importação CSV no mesmo plugin'
    ]
  },
  {
    id: 'calendar',
    name: 'Agenda Conectada',
    shortName: 'Agenda',
    tagline: 'Receba eventos do Google Agenda, Outlook e iCal (somente leitura)',
    description:
      'Conecte links iCal (.ics) do Google Agenda, Outlook, Apple Calendar ou qualquer feed WebCal para acompanhar compromissos, provas e aulas em visualização mensal, semanal ou lista — sempre em modo somente leitura.',
    category: 'integrations',
    version: '1.0.0',
    icon: 'calendar',
    route: '#/calendar',
    defaultEnabled: true,
    readOnly: true,
    capabilities: [
      'Sincronização somente leitura via link iCal (.ics)',
      'Suporte a múltiplos calendários com cores personalizadas',
      'Expansão automática de eventos recorrentes (RRULE)',
      'Cache local no SQLite para consulta rápida offline'
    ]
  },
  {
    id: 'finance',
    name: 'Gestão Financeira',
    shortName: 'Financeiro',
    tagline: 'Contas, cartões, lançamentos parcelados, orçamentos e metas',
    description:
      'Controle completo das finanças pessoais integrado ao seu Hub: gerencie contas, cartões de crédito com fechamento e faturas, receitas e despesas recorrentes ou parceladas, orçamentos mensais por categoria e metas financeiras.',
    category: 'finance',
    version: '1.0.0',
    icon: 'wallet',
    route: '#/finance',
    defaultEnabled: true,
    capabilities: [
      'Contas bancárias, carteira, poupança, investimentos e cartões de crédito',
      'Lançamentos únicos, parcelados (2x–48x), recorrentes e transferências',
      'Orçamentos mensais por categoria com alerta de consumo',
      'Metas financeiras, fluxo de caixa e painel visual de 6 meses'
    ]
  },
  {
    id: 'drive-vault',
    name: 'Cofre Google Drive',
    shortName: 'Drive',
    tagline: 'Backup e pastas no Google Drive com criptografia ponta-a-ponta (AES-256-GCM)',
    description:
      'Use o Google Drive como cofre criptografado para suas notas e estudos: tudo é compactado e cifrado localmente com sua frase-secreta antes do upload (escopo mínimo drive.file), garantindo que o Google nunca consiga ler suas notas locais.',
    category: 'integrations',
    version: '1.0.0',
    icon: 'cloud-lock',
    route: '#/drive-vault',
    defaultEnabled: true,
    capabilities: [
      'Criptografia local AES-256-GCM + scrypt antes de enviar qualquer byte',
      'Escopo mínimo drive.file: acessa apenas a pasta CatHub Vault criada pelo app',
      'Exportação e restauração de cofre portátil (.cathub.enc) mesmo sem OAuth',
      'Zero acesso do Google ao texto, títulos ou anexos das suas notas locais'
    ]
  }
] as const

export function getPluginManifest(id: string): PluginManifest | undefined {
  return BUILTIN_PLUGINS.find((p) => p.id === id)
}
