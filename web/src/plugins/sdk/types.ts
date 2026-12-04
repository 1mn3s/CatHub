export type PluginCategory =
  | 'productivity'
  | 'finance'
  | 'integrations'
  | 'knowledge'
  | 'languages'
  | 'geography'
  | 'science'
  | 'tech'
  | 'media'
  | 'data'

export type PluginLifecycle = 'core' | 'stable' | 'experimental'
export type PluginTier = 'core' | 'featured' | 'specialized' | 'module'
export type PluginConnectivity = 'offline' | 'online' | 'hybrid'
export type PlatformSupport = 'full' | 'partial' | 'limited' | 'unsupported'

export type PluginSubmoduleRef = {
  id: string
  name: string
  shortName: string
  icon: string
  tagline: string
  connectivity: PluginConnectivity
}

export type PluginPlatformMatrix = {
  windows: PlatformSupport
  linux: PlatformSupport
  web: PlatformSupport
  android: PlatformSupport
  notes?: string
}

export type PluginDependency = {
  name: string
  version?: string
  kind: 'npm' | 'wasm' | 'binary' | 'api' | 'dataset' | 'browser'
  license: string
  optional: boolean
  status: 'bundled' | 'available' | 'external' | 'planned'
  notes?: string
}

export type PluginLicense = {
  spdx: string
  name: string
  url?: string
  redistributionNotes: string
}

export type PluginSettingField = {
  key: string
  label: string
  type: 'boolean' | 'string' | 'number' | 'select'
  defaultValue: boolean | string | number
  options?: Array<{ value: string; label: string }>
  description?: string
}

export type PluginDistribution = {
  packageName: string
  extractable: boolean
  minCoreVersion: string
  sha256: string | null
  catalogUrl: string | null
}

export type PluginStatusNotes = {
  implemented: string[]
  pending: string[]
  blockers?: string[]
}

export type PluginRecord = {
  id: string
  name: string
  shortName: string
  tagline: string
  description: string
  category: PluginCategory
  version: string
  lifecycle: PluginLifecycle
  tier?: PluginTier
  suiteId?: string
  modules?: PluginSubmoduleRef[]
  icon: string
  route: string
  defaultEnabled: boolean
  readOnly?: boolean
  connectivity: PluginConnectivity
  platforms: PluginPlatformMatrix
  license: PluginLicense
  dependencies: PluginDependency[]
  permissions: string[]
  capabilities: string[]
  integrations: string[]
  settingsSchema: PluginSettingField[]
  resourceIds: string[]
  distribution: PluginDistribution
  statusNotes: PluginStatusNotes
  enabled: boolean
  installed?: boolean
  installKind?: 'core' | 'installed' | 'catalog'
  downloadReady?: boolean
  entryUrl?: string | null
  installedSha256?: string | null
  sizeBytes?: number
  availableVersion?: string
  updateAvailable?: boolean
  config: Record<string, unknown>
  updatedAt: string | null
}

export type ResourceTransferState = {
  resourceId: string
  status: 'idle' | 'downloading' | 'paused' | 'verifying' | 'installed' | 'error' | 'cancelled'
  downloadedBytes: number
  totalBytes: number
  percent: number
  error: string | null
  updatedAt: string
}

export type ResourceView = {
  id: string
  pluginId: string
  name: string
  description: string
  version: string
  installedVersion: string | null
  updateAvailable: boolean
  category: string
  format: string
  estimatedSizeBytes: number
  installedSizeBytes: number
  downloadUrl: string | null
  homepageUrl: string | null
  expectedSha256: string | null
  installedSha256: string | null
  verified: boolean
  license: string
  offlineCapable: boolean
  manualImportOnly: boolean
  installed: boolean
  sourceKind: 'catalog' | 'download' | 'manual'
  fileName: string | null
  notes?: string
  transfer: ResourceTransferState | null
}

export type ResourceStorageInfo = {
  storageDir: string
  isCustomDir: boolean
  maxDiskMb: number
  usedBytes: number
  installedCount: number
  byPlugin: Record<string, number>
}

export type ProxyResponse = {
  ok: boolean
  status: number
  statusText: string
  durationMs: number
  sizeBytes: number
  contentType: string
  headers: Record<string, string>
  body: string
}

export type RuntimeCapabilities = {
  os: { platform: string; arch: string; release: string; nodeVersion: string }
  binaries: Record<string, { available: boolean; version: string | null }>
}

export type CatHubPluginHost = {
  theme: 'light' | 'dark'
  initialQuery: string
  notify: (msg: string, tone?: 'info' | 'ok' | 'error') => void
  createNote: (title: string, markdown: string) => Promise<{ id: string; title: string }>
  createFlashcard: (front: string, back: string, deck?: string) => Promise<{ id: string }>
  indexKnowledgeForAI: (params: {
    title: string
    extractedText: string
    description?: string
    kind?: 'book' | 'pdf' | 'image'
  }) => Promise<{ id: string }>
  uploadAttachment: (file: File) => Promise<string>
  proxyFetch: (params: {
    url: string
    method?: string
    headers?: Record<string, string>
    body?: string
  }) => Promise<ProxyResponse>
  getCapabilities: () => Promise<RuntimeCapabilities>
  openPlugin: (pluginId: string, query?: string, tab?: string) => void
  openNote: (pageId: string) => void
  openResourceManager: () => void
  loadInstalledResourceText: (resourceId: string) => Promise<string>
}

export type PluginViewProps = {
  plugin: PluginRecord
  config: Record<string, unknown>
  saveConfig: (patch: Record<string, unknown>) => Promise<void>
  resources: ResourceView[]
  host: CatHubPluginHost
}

export const CATEGORY_META: Record<
  PluginCategory,
  { label: string; description: string }
> = {
  productivity: { label: 'Produtividade', description: 'Estudos, tarefas e rotina' },
  finance: { label: 'Finanças', description: 'Gestão financeira pessoal' },
  integrations: { label: 'Integrações', description: 'Agenda e cofres externos' },
  knowledge: { label: 'Conhecimento e Pesquisa', description: 'Enciclopédias, dicionários, livros, artigos e docs' },
  languages: { label: 'Idiomas e Comunicação', description: 'Tradução, idiomas, voz e revisão gramatical' },
  geography: { label: 'Geografia e Astronomia', description: 'Mapas, rotas, países, clima, céu e espaço' },
  science: { label: 'Ciência e Matemática', description: 'Cálculo, química, unidades, estatística e física' },
  tech: { label: 'Tecnologia e Segurança', description: 'Criptografia, Dev/IT, redes, regex, API, SQL, terminal e Git' },
  media: { label: 'Multimídia e Documentos', description: 'Vídeo, imagem, OCR, PDF, EPUB e áudio' },
  data: { label: 'Dados e Economia', description: 'IBGE/BCB, câmbio, SQL tabular e gráficos' }
}
