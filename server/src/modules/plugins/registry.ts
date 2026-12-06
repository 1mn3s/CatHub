import { ECOSYSTEM_PLUGINS } from './catalog.js'
import { APP_VERSION } from '../../version.js'
import { MODULE_TO_SUITE, SUITE_PLUGINS, getSuiteMemberIds } from './suites.js'
import { validatePluginManifest } from './types.js'
import type { PluginCategory, PluginManifest, PluginPlatformMatrix } from './types.js'

export type {
  PluginCategory,
  PluginConnectivity,
  PluginDependency,
  PluginDistribution,
  PluginIntegrationTarget,
  PluginLicense,
  PluginLifecycle,
  PluginManifest,
  PluginPermission,
  PluginPlatformMatrix,
  PluginSettingField,
  PluginStatusNotes,
  PluginSubmoduleRef,
  PluginTier,
  PlatformSupport
} from './types.js'

export { PLUGIN_CATEGORIES, validatePluginManifest } from './types.js'
export { ECOSYSTEM_PLUGINS } from './catalog.js'
export { MODULE_TO_SUITE, SUITE_PLUGINS, getSuiteMemberIds } from './suites.js'

const CORE_PLATFORMS: PluginPlatformMatrix = {
  windows: 'full',
  linux: 'full',
  web: 'full',
  android: 'full'
}

const NATIVE_PLUGINS: readonly PluginManifest[] = [
  {
    id: 'studies',
    name: 'Estudos',
    shortName: 'Estudos',
    tagline: 'Painel de aprendizagem, Pomodoro, trilhas, plano de estudos e flashcards SM-2',
    description:
      'Unifica em um único módulo o Painel de Aprendizagem (sessões reais, Pomodoro, metas, heatmap e gráficos), o Planejamento de Estudos (trilhas, Kanban, exercícios, avaliações e CSV) e os Flashcards com repetição espaçada (SM-2).',
    category: 'productivity',
    version: '1.0.0',
    lifecycle: 'stable',
    tier: 'featured',
    icon: 'graduation',
    route: '#/studies',
    defaultEnabled: false,
    connectivity: 'offline',
    platforms: CORE_PLATFORMS,
    license: {
      spdx: 'MIT',
      name: 'CatHub Core MIT',
      redistributionNotes: 'Módulo nativo do CatHub Core.'
    },
    dependencies: [],
    permissions: ['storage', 'notes:read', 'flashcards:write', 'curriculum:write'],
    capabilities: [
      'Painel de aprendizagem com Pomodoro, metas, heatmap e gráficos',
      'Planejamento hierárquico com visualização em lista e Kanban',
      'Flashcards com algoritmo SM-2, decks e revisão integrada',
      'Exercícios, avaliações e importação CSV no mesmo plugin'
    ],
    integrations: ['notes', 'flashcards', 'planner', 'exercises', 'search', 'sync'],
    settingsSchema: [],
    resourceIds: [],
    distribution: {
      packageName: '@cathub/core-studies',
      extractable: true,
      minCoreVersion: '1.0.0',
      sha256: null,
      catalogUrl: null
    },
    statusNotes: {
      implemented: ['Painel, Pomodoro, Planejamento, Exercícios e Flashcards SM-2'],
      pending: []
    }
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
    lifecycle: 'core',
    tier: 'core',
    icon: 'calendar',
    route: '#/calendar',
    defaultEnabled: true,
    readOnly: true,
    connectivity: 'hybrid',
    platforms: CORE_PLATFORMS,
    license: {
      spdx: 'MIT',
      name: 'CatHub Core MIT',
      redistributionNotes: 'Módulo nativo do CatHub Core.'
    },
    dependencies: [],
    permissions: ['network', 'storage'],
    capabilities: [
      'Sincronização somente leitura via link iCal (.ics)',
      'Suporte a múltiplos calendários com cores personalizadas',
      'Expansão automática de eventos recorrentes (RRULE)',
      'Cache local no SQLite para consulta rápida offline'
    ],
    integrations: ['planner', 'sync'],
    settingsSchema: [],
    resourceIds: [],
    distribution: {
      packageName: '@cathub/core-calendar',
      extractable: true,
      minCoreVersion: '1.0.0',
      sha256: null,
      catalogUrl: null
    },
    statusNotes: {
      implemented: ['Feeds iCal (.ics), RRULE e cache SQLite'],
      pending: []
    }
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
    lifecycle: 'core',
    tier: 'core',
    icon: 'wallet',
    route: '#/finance',
    defaultEnabled: true,
    connectivity: 'offline',
    platforms: CORE_PLATFORMS,
    license: {
      spdx: 'MIT',
      name: 'CatHub Core MIT',
      redistributionNotes: 'Módulo nativo do CatHub Core.'
    },
    dependencies: [],
    permissions: ['storage'],
    capabilities: [
      'Contas bancárias, carteira, poupança, investimentos e cartões de crédito',
      'Lançamentos únicos, parcelados (2x–48x), recorrentes e transferências',
      'Orçamentos mensais por categoria com alerta de consumo',
      'Metas financeiras, fluxo de caixa e painel visual de 6 meses'
    ],
    integrations: ['sync'],
    settingsSchema: [],
    resourceIds: [],
    distribution: {
      packageName: '@cathub/core-finance',
      extractable: true,
      minCoreVersion: '1.0.0',
      sha256: null,
      catalogUrl: null
    },
    statusNotes: {
      implemented: ['Contas, cartões, lançamentos, orçamentos e metas no SQLite'],
      pending: []
    }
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
    lifecycle: 'core',
    tier: 'core',
    icon: 'cloud-lock',
    route: '#/drive-vault',
    defaultEnabled: true,
    connectivity: 'hybrid',
    platforms: CORE_PLATFORMS,
    license: {
      spdx: 'MIT',
      name: 'CatHub Core MIT',
      redistributionNotes: 'Módulo nativo do CatHub Core.'
    },
    dependencies: [],
    permissions: ['network', 'filesystem', 'storage'],
    capabilities: [
      'Criptografia local AES-256-GCM + scrypt antes de enviar qualquer byte',
      'Escopo mínimo drive.file: acessa apenas a pasta CatHub Vault criada pelo app',
      'Exportação e restauração de cofre portátil (.cathub.enc) mesmo sem OAuth',
      'Zero acesso do Google ao texto, títulos ou anexos das suas notas locais'
    ],
    integrations: ['notes', 'sync'],
    settingsSchema: [],
    resourceIds: [],
    distribution: {
      packageName: '@cathub/core-drive-vault',
      extractable: true,
      minCoreVersion: '1.0.0',
      sha256: null,
      catalogUrl: null
    },
    statusNotes: {
      implemented: ['Criptografia AES-256-GCM + scrypt + backup portátil e Google Drive'],
      pending: []
    }
  }
] as const

export const CORE_PLUGINS = NATIVE_PLUGINS.filter(p => p.id !== 'studies')
export const STUDIES_PLUGIN = NATIVE_PLUGINS.find(p => p.id === 'studies')!

// Top-level Hub list includes core modules, optional native Studies and suites.
export const BUILTIN_PLUGINS: readonly PluginManifest[] = [
  ...NATIVE_PLUGINS,
  ...SUITE_PLUGINS
] as const

// Full registry including all 39 underlying modules (resolvable individually for settings, routes & future extraction)
export const ALL_MODULES: readonly PluginManifest[] = ECOSYSTEM_PLUGINS.map((m) => ({
  ...m,
  tier: 'module',
  suiteId: MODULE_TO_SUITE[m.id]
}))

const manifestById = new Map<string, PluginManifest>([
  ...BUILTIN_PLUGINS.map((p) => [p.id, p] as const),
  ...ALL_MODULES.map((m) => [m.id, m] as const)
])

// Valida todos os manifestos no bootstrap para garantir integridade estrutural.
for (const manifest of manifestById.values()) {
  const check = validatePluginManifest(manifest)
  if (!check.valid) {
    throw new Error(`Manifesto inválido para plugin ${manifest.id}: ${check.errors.join('; ')}`)
  }
}

export function getPluginManifest(id: string): PluginManifest | undefined {
  return manifestById.get(id)
}

export function listPluginsByCategory(category: PluginCategory): PluginManifest[] {
  return BUILTIN_PLUGINS.filter((p) => p.category === category)
}

export function getDistributionCatalog() {
  return {
    schemaVersion: 2,
    coreVersion: APP_VERSION,
    generatedAt: new Date().toISOString(),
    remoteCatalogSupported: true,
    suites: SUITE_PLUGINS.map((s) => ({
      id: s.id,
      name: s.name,
      tier: s.tier,
      version: s.version,
      category: s.category,
      modules: s.modules?.map((m) => m.id) ?? [],
      distribution: s.distribution
    })),
    packages: [...BUILTIN_PLUGINS, ...ALL_MODULES].map((p) => ({
      id: p.id,
      name: p.name,
      tier: p.tier,
      suiteId: p.suiteId ?? null,
      version: p.version,
      category: p.category,
      lifecycle: p.lifecycle,
      connectivity: p.connectivity,
      platforms: p.platforms,
      license: p.license,
      distribution: p.distribution,
      resourceIds: p.resourceIds
    }))
  }
}
