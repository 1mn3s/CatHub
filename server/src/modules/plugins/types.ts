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

export type PluginConnectivity = 'offline' | 'online' | 'hybrid'

export type PlatformSupport = 'full' | 'partial' | 'limited' | 'unsupported'

export type PluginPlatformMatrix = {
  windows: PlatformSupport
  linux: PlatformSupport
  web: PlatformSupport
  android: PlatformSupport
  notes?: string
}

export type PluginPermission =
  | 'network'
  | 'filesystem'
  | 'storage'
  | 'microphone'
  | 'camera'
  | 'process'
  | 'notes:read'
  | 'notes:write'
  | 'flashcards:write'
  | 'ai:knowledge'
  | 'curriculum:write'
  | 'attachments:write'

export type PluginIntegrationTarget =
  | 'notes'
  | 'editor'
  | 'flashcards'
  | 'planner'
  | 'exercises'
  | 'local-ai'
  | 'search'
  | 'attachments'
  | 'sync'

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

export type PluginTier = 'core' | 'featured' | 'specialized' | 'module'

export type PluginSubmoduleRef = {
  id: string
  name: string
  shortName: string
  icon: string
  tagline: string
  connectivity: PluginConnectivity
}

export type PluginManifest = {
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
  permissions: PluginPermission[]
  capabilities: string[]
  integrations: PluginIntegrationTarget[]
  settingsSchema: PluginSettingField[]
  resourceIds: string[]
  distribution: PluginDistribution
  statusNotes: PluginStatusNotes
}

export const PLUGIN_CATEGORIES: readonly PluginCategory[] = [
  'productivity',
  'finance',
  'integrations',
  'knowledge',
  'languages',
  'geography',
  'science',
  'tech',
  'media',
  'data'
] as const

export const VALID_PLUGIN_PERMISSIONS = new Set<PluginPermission>([
  'network',
  'filesystem',
  'storage',
  'microphone',
  'camera',
  'process',
  'notes:read',
  'notes:write',
  'flashcards:write',
  'ai:knowledge',
  'curriculum:write',
  'attachments:write'
])

const VALID_PLUGIN_ID = /^[a-z][a-z0-9-]{1,48}$/
const VALID_SEMVER = /^\d+\.\d+\.\d+(?:-[a-z0-9.-]+)?$/i
const VALID_ROUTE = /^#\/[a-z0-9/_-]+$/i

export type ManifestValidationResult = {
  valid: boolean
  errors: string[]
}

export function validatePluginManifest(raw: unknown): ManifestValidationResult {
  const errors: string[] = []
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { valid: false, errors: ['Manifesto deve ser um objeto JSON válido'] }
  }
  const m = raw as Partial<PluginManifest>
  if (typeof m.id !== 'string' || !VALID_PLUGIN_ID.test(m.id)) {
    errors.push('id inválido (use apenas letras minúsculas, números e hífen)')
  }
  if (typeof m.name !== 'string' || m.name.trim().length < 2) {
    errors.push('name obrigatório')
  }
  if (typeof m.description !== 'string' || m.description.trim().length < 5) {
    errors.push('description obrigatório')
  }
  if (typeof m.version !== 'string' || !VALID_SEMVER.test(m.version)) {
    errors.push('version deve seguir SemVer (ex.: 0.1.0-alpha.1)')
  }
  if (!m.category || !PLUGIN_CATEGORIES.includes(m.category)) {
    errors.push('category inválida')
  }
  if (typeof m.route !== 'string' || !VALID_ROUTE.test(m.route) || m.route.includes('..')) {
    errors.push('route inválida ou insegura')
  }
  if (!m.connectivity || !['offline', 'online', 'hybrid'].includes(m.connectivity)) {
    errors.push('connectivity deve ser offline, online ou hybrid')
  }
  if (!m.license || typeof m.license.spdx !== 'string' || !m.license.spdx.trim()) {
    errors.push('license.spdx obrigatório')
  }
  if (!m.platforms || typeof m.platforms !== 'object') {
    errors.push('platforms obrigatório')
  }
  if (Array.isArray(m.permissions)) {
    for (const perm of m.permissions) {
      if (!VALID_PLUGIN_PERMISSIONS.has(perm)) {
        errors.push(`permissão desconhecida: ${String(perm)}`)
      }
    }
  } else {
    errors.push('permissions deve ser um array')
  }
  if (typeof m.distribution?.packageName === 'string' && m.distribution.packageName.includes('..')) {
    errors.push('distribution.packageName contém sequência insegura')
  }
  if (!m.distribution || typeof m.distribution.minCoreVersion !== 'string' || !VALID_SEMVER.test(m.distribution.minCoreVersion)) errors.push('distribution.minCoreVersion inválida')
  for (const key of ['shortName', 'tagline', 'icon'] as const) if (typeof m[key] !== 'string') errors.push(`${key} obrigatório`)
  for (const key of ['dependencies', 'capabilities', 'integrations', 'resourceIds'] as const) if (!Array.isArray(m[key])) errors.push(`${key} deve ser um array`)
  if (!m.statusNotes || !Array.isArray(m.statusNotes.implemented) || !Array.isArray(m.statusNotes.pending)) errors.push('statusNotes inválido')
  if (!Array.isArray(m.settingsSchema)) errors.push('settingsSchema deve ser um array')
  else {
    const keys = new Set<string>()
    for (const field of m.settingsSchema) {
      if (!field || typeof field.key !== 'string' || !/^[a-zA-Z0-9_.-]{1,64}$/.test(field.key) || ['__proto__', 'constructor', 'prototype'].includes(field.key) || keys.has(field.key) || typeof field.label !== 'string' || !['boolean', 'string', 'number', 'select'].includes(field.type)) { errors.push('Campo de configuração inválido'); continue }
      keys.add(field.key)
      if (field.type === 'select' && (!Array.isArray(field.options) || field.options.some(option => !option || typeof option.label !== 'string' || typeof option.value !== 'string'))) errors.push('Opções de configuração inválidas')
    }
  }
  return { valid: errors.length === 0, errors }
}
