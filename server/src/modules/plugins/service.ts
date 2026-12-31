import { db } from '../../persistence/connection.js'
import { AppError } from '../../http/errors.js'
import {
  ALL_MODULES,
  BUILTIN_PLUGINS,
  CORE_PLUGINS,
  getPluginManifest,
  validatePluginManifest
} from './registry.js'
import {
  getInstalledPluginRow,
  listInstalledPluginRows,
  readLocalDistCatalog,
  readRemoteDistCatalog
} from './installer.js'
import { compareSemver } from '../updates/semver.js'
import type { PluginManifest } from './types.js'
import { SCIENCE_LEGACY_SUITES } from './suites.js'

export type PluginRecord = PluginManifest & {
  enabled: boolean
  installed: boolean
  installKind: 'core' | 'installed' | 'catalog'
  downloadReady?: boolean
  availableVersion?: string
  updateAvailable?: boolean
  entryUrl?: string | null
  installedSha256?: string | null
  sizeBytes?: number
  config: Record<string, unknown>
  updatedAt: string | null
}

type StateRow = {
  plugin_id: string
  enabled: number
  config_json: string
  updated_at: string
}

const CORE_IDS = new Set(CORE_PLUGINS.map((p) => p.id))

function parseConfig(raw: string | undefined): Record<string, unknown> {
  if (!raw) return {}
  try {
    const parsed = JSON.parse(raw)
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : {}
  } catch {
    return {}
  }
}

function defaultConfigFor(manifest: PluginManifest): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  for (const field of manifest.settingsSchema) {
    out[field.key] = field.defaultValue
  }
  return out
}

function sanitizeConfigPatch(
  manifest: PluginManifest,
  current: Record<string, unknown>,
  patch: Record<string, unknown>
): Record<string, unknown> {
  const next = { ...defaultConfigFor(manifest), ...current }
  const schemaMap = new Map(manifest.settingsSchema.map((f) => [f.key, f]))
  const keys = Object.keys(patch).slice(0, 64)
  for (const key of keys) {
    if (!/^[a-zA-Z0-9_.-]{1,64}$/.test(key) || ['__proto__', 'constructor', 'prototype'].includes(key)) continue
    const val = patch[key]
    const field = schemaMap.get(key)
    if (field) {
      if (field.type === 'boolean' && typeof val === 'boolean') next[key] = val
      else if (field.type === 'number' && typeof val === 'number' && Number.isFinite(val)) next[key] = val
      else if (field.type === 'string' && typeof val === 'string') next[key] = val.slice(0, 2000)
      else if (field.type === 'select' && typeof val === 'string') {
        const allowed = field.options?.some((opt) => opt.value === val)
        if (!field.options || allowed) next[key] = val
      }
    } else if (
      typeof val === 'string' ||
      typeof val === 'number' ||
      typeof val === 'boolean' ||
      Array.isArray(val) ||
      (val && typeof val === 'object')
    ) {
      const serialized = JSON.stringify(val)
      if (serialized.length <= 120_000) next[key] = val
    }
  }
  return next
}

export function listPlugins(userId: string): PluginRecord[] {
  const stateRows = db
    .prepare('SELECT plugin_id, enabled, config_json, updated_at FROM plugin_states WHERE user_id = ?')
    .all(userId) as StateRow[]
  const stateById = new Map(stateRows.map((r) => [r.plugin_id, r]))

  const installedRows = listInstalledPluginRows(userId)
  const installedById = new Map(installedRows.map((r) => [r.plugin_id, r]))
  const scienceModules = new Set<string>(JSON.parse(installedById.get('catstem')?.manifest_json || '{}').modules?.map((module: { id: string }) => module.id) || [])
  const replacedSuites = new Set(Object.entries(SCIENCE_LEGACY_SUITES).filter(([, ids]) => ids.every(id => scienceModules.has(id))).map(([id]) => id))
  const localDist = [...readLocalDistCatalog(), ...readRemoteDistCatalog(userId)]
  const localDistIds = new Set(localDist.map((p) => p.id))

  const result: PluginRecord[] = []
  const seen = new Set<string>()

  // 1. Core + official catalog suites (marked installed only when core or downloaded)
  for (const catalogManifest of BUILTIN_PLUGINS) {
    const row = installedById.get(catalogManifest.id)
    const manifest: PluginManifest = row ? JSON.parse(row.manifest_json) : catalogManifest
    seen.add(manifest.id)
    const saved = stateById.get(manifest.id)
    const inst = installedById.get(manifest.id)
    const isCore = CORE_IDS.has(manifest.id)
    const installed = isCore || Boolean(inst)
    result.push({
      ...manifest,
      enabled: installed ? (saved ? saved.enabled === 1 : manifest.defaultEnabled) : false,
      installed,
      installKind: isCore ? 'core' : inst ? 'installed' : 'catalog',
      downloadReady: localDistIds.has(manifest.id) || !isCore,
      availableVersion: localDist.find(entry => entry.id === manifest.id)?.version || catalogManifest.version,
      updateAvailable: !!inst && compareSemver(localDist.find(entry => entry.id === manifest.id)?.version || catalogManifest.version, inst.version) > 0,
      entryUrl: inst
        ? `/api/plugins/installed/${encodeURIComponent(manifest.id)}/files/${inst.entry_file}`
        : null,
      installedSha256: inst?.sha256 ?? null,
      sizeBytes: inst?.size_bytes ?? 0,
      config: { ...defaultConfigFor(manifest), ...parseConfig(saved?.config_json) },
      updatedAt: saved?.updated_at ?? inst?.updated_at ?? null
    })
  }

  // 2. Installed community / external plugins not in BUILTIN_PLUGINS
  for (const inst of installedRows) {
    if (replacedSuites.has(inst.plugin_id)) continue
    if (seen.has(inst.plugin_id)) continue
    seen.add(inst.plugin_id)
    try {
      const manifest = JSON.parse(inst.manifest_json) as PluginManifest
      const saved = stateById.get(inst.plugin_id)
      result.push({
        ...manifest,
        enabled: saved ? saved.enabled === 1 : true,
        installed: true,
        installKind: 'installed',
        downloadReady: true,
        entryUrl: `/api/plugins/installed/${encodeURIComponent(inst.plugin_id)}/files/${inst.entry_file}`,
        installedSha256: inst.sha256,
        sizeBytes: inst.size_bytes,
        config: { ...defaultConfigFor(manifest), ...parseConfig(saved?.config_json) },
        updatedAt: saved?.updated_at ?? inst.updated_at
      })
    } catch {}
  }

  // 3. Built packages available in local plugins-workspace/dist-packages/ (e.g., template-plugin / community)
  for (const entry of localDist) {
    if (Object.hasOwn(SCIENCE_LEGACY_SUITES, entry.id)) continue
    if (seen.has(entry.id)) continue
    seen.add(entry.id)
    result.push({
      ...entry.manifest,
      enabled: false,
      installed: false,
      installKind: 'catalog',
      downloadReady: true,
      entryUrl: null,
      installedSha256: null,
      sizeBytes: entry.sizeBytes,
      config: defaultConfigFor(entry.manifest),
      updatedAt: null
    })
  }

  return result
}

export function listAllSubmodules(userId: string): PluginRecord[] {
  const rows = db
    .prepare('SELECT plugin_id, enabled, config_json, updated_at FROM plugin_states WHERE user_id = ?')
    .all(userId) as StateRow[]
  const byId = new Map(rows.map((r) => [r.plugin_id, r]))
  const installedRows = listInstalledPluginRows(userId)
  const installedIds = new Set(installedRows.map((r) => r.plugin_id))
  const installedManifests = new Map(installedRows.map(row => [row.plugin_id, JSON.parse(row.manifest_json) as PluginManifest]))

  return ALL_MODULES.map((manifest) => {
    const saved = byId.get(manifest.id)
    const canonicalSuite = manifest.suiteId ? installedManifests.get(manifest.suiteId) : undefined
    const ownerId = canonicalSuite?.modules?.some(module => module.id === manifest.id)
      ? manifest.suiteId
      : Object.entries(SCIENCE_LEGACY_SUITES).find(([id, ids]) => ids.includes(manifest.id) && installedManifests.get(id)?.modules?.some(module => module.id === manifest.id))?.[0]
    const suiteState = ownerId ? byId.get(ownerId) : undefined
    const suiteConfig = parseConfig(suiteState?.config_json)
    const inheritedConfig = Object.fromEntries(Object.entries(suiteConfig).filter(([key]) => key.startsWith(`${manifest.id}.`)).map(([key, value]) => [key.slice(manifest.id.length + 1), value]))
    const installed = installedIds.has(manifest.id) || Boolean(ownerId)
    return {
      ...manifest,
      enabled: installed && (saved ? saved.enabled === 1 : manifest.defaultEnabled) && suiteState?.enabled !== 0,
      installed,
      installKind: installed ? 'installed' : 'catalog',
      config: { ...defaultConfigFor(manifest), ...parseConfig(saved?.config_json), ...inheritedConfig },
      updatedAt: saved?.updated_at ?? null
    }
  })
}

function resolveAnyManifest(userId: string, pluginId: string): PluginManifest | undefined {
  const inst = getInstalledPluginRow(userId, pluginId)
  if (inst) {
    try {
      return JSON.parse(inst.manifest_json) as PluginManifest
    } catch {}
  }
  return getPluginManifest(pluginId)
}

export function getPlugin(userId: string, pluginId: string): PluginRecord {
  const manifest = resolveAnyManifest(userId, pluginId)
  if (!manifest) throw new AppError('Plugin não encontrado', 404)
  if (manifest.suiteId) return listAllSubmodules(userId).find(module => module.id === pluginId)!
  const saved = db
    .prepare('SELECT plugin_id, enabled, config_json, updated_at FROM plugin_states WHERE user_id = ? AND plugin_id = ?')
    .get(userId, pluginId) as StateRow | undefined
  const inst = getInstalledPluginRow(userId, pluginId)
  const isCore = CORE_IDS.has(pluginId)
  const installed = isCore || Boolean(inst)
  return {
    ...manifest,
    enabled: installed ? (saved ? saved.enabled === 1 : manifest.defaultEnabled) : false,
    installed,
    installKind: isCore ? 'core' : inst ? 'installed' : 'catalog',
    entryUrl: inst
      ? `/api/plugins/installed/${encodeURIComponent(pluginId)}/files/${inst.entry_file}`
      : null,
    installedSha256: inst?.sha256 ?? null,
    sizeBytes: inst?.size_bytes ?? 0,
    config: { ...defaultConfigFor(manifest), ...parseConfig(saved?.config_json) },
    updatedAt: saved?.updated_at ?? inst?.updated_at ?? null
  }
}

export function updatePluginState(
  userId: string,
  pluginId: string,
  rawBody: unknown
): PluginRecord {
  const manifest = resolveAnyManifest(userId, pluginId)
  if (!manifest) throw new AppError('Plugin não encontrado', 404)

  const body = rawBody && typeof rawBody === 'object' ? (rawBody as Record<string, unknown>) : {}
  const existing = db
    .prepare('SELECT plugin_id, enabled, config_json, updated_at FROM plugin_states WHERE user_id = ? AND plugin_id = ?')
    .get(userId, pluginId) as StateRow | undefined

  const enabled =
    typeof body.enabled === 'boolean'
      ? body.enabled
      : existing
        ? existing.enabled === 1
        : manifest.defaultEnabled

  const currentConfig = parseConfig(existing?.config_json)
  const nextConfig =
    body.config && typeof body.config === 'object' && !Array.isArray(body.config)
      ? sanitizeConfigPatch(manifest, currentConfig, body.config as Record<string, unknown>)
      : { ...defaultConfigFor(manifest), ...currentConfig }

  const now = new Date().toISOString()
  db.prepare(
    `INSERT INTO plugin_states (user_id, plugin_id, enabled, config_json, updated_at)
     VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(user_id, plugin_id) DO UPDATE SET
       enabled = excluded.enabled,
       config_json = excluded.config_json,
       updated_at = excluded.updated_at`
  ).run(userId, pluginId, enabled ? 1 : 0, JSON.stringify(nextConfig), now)

  const inst = getInstalledPluginRow(userId, pluginId)
  const isCore = CORE_IDS.has(pluginId)
  const installed = isCore || Boolean(inst)

  return {
    ...manifest,
    enabled,
    installed,
    installKind: isCore ? 'core' : inst ? 'installed' : 'catalog',
    entryUrl: inst
      ? `/api/plugins/installed/${encodeURIComponent(pluginId)}/files/${inst.entry_file}`
      : null,
    installedSha256: inst?.sha256 ?? null,
    sizeBytes: inst?.size_bytes ?? 0,
    config: nextConfig,
    updatedAt: now
  }
}

export function checkExternalManifest(raw: unknown) {
  return validatePluginManifest(raw)
}
