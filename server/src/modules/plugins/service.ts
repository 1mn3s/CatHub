import { db } from '../../persistence/connection.js'
import { AppError } from '../../http/errors.js'
import { ALL_MODULES, BUILTIN_PLUGINS, getPluginManifest, validatePluginManifest } from './registry.js'
import type { PluginManifest } from './registry.js'

export type PluginRecord = PluginManifest & {
  enabled: boolean
  config: Record<string, unknown>
  updatedAt: string | null
}

type StateRow = {
  plugin_id: string
  enabled: number
  config_json: string
  updated_at: string
}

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
    if (!/^[a-zA-Z0-9_.-]{1,64}$/.test(key)) continue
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
      // Allow structured plugin data (e.g., saved API requests or favorites) with size guard
      const serialized = JSON.stringify(val)
      if (serialized.length <= 120_000) {
        next[key] = val
      }
    }
  }
  return next
}

export function listPlugins(userId: string): PluginRecord[] {
  const rows = db
    .prepare('SELECT plugin_id, enabled, config_json, updated_at FROM plugin_states WHERE user_id = ?')
    .all(userId) as StateRow[]
  const byId = new Map(rows.map((r) => [r.plugin_id, r]))

  return BUILTIN_PLUGINS.map((manifest) => {
    const saved = byId.get(manifest.id)
    return {
      ...manifest,
      enabled: saved ? saved.enabled === 1 : manifest.defaultEnabled,
      config: { ...defaultConfigFor(manifest), ...parseConfig(saved?.config_json) },
      updatedAt: saved?.updated_at ?? null
    }
  })
}

export function listAllSubmodules(userId: string): PluginRecord[] {
  const rows = db
    .prepare('SELECT plugin_id, enabled, config_json, updated_at FROM plugin_states WHERE user_id = ?')
    .all(userId) as StateRow[]
  const byId = new Map(rows.map((r) => [r.plugin_id, r]))

  return ALL_MODULES.map((manifest) => {
    const saved = byId.get(manifest.id)
    return {
      ...manifest,
      enabled: saved ? saved.enabled === 1 : manifest.defaultEnabled,
      config: { ...defaultConfigFor(manifest), ...parseConfig(saved?.config_json) },
      updatedAt: saved?.updated_at ?? null
    }
  })
}

export function getPlugin(userId: string, pluginId: string): PluginRecord {
  const manifest = getPluginManifest(pluginId)
  if (!manifest) throw new AppError('Plugin não encontrado', 404)
  const saved = db
    .prepare('SELECT plugin_id, enabled, config_json, updated_at FROM plugin_states WHERE user_id = ? AND plugin_id = ?')
    .get(userId, pluginId) as StateRow | undefined
  return {
    ...manifest,
    enabled: saved ? saved.enabled === 1 : manifest.defaultEnabled,
    config: { ...defaultConfigFor(manifest), ...parseConfig(saved?.config_json) },
    updatedAt: saved?.updated_at ?? null
  }
}

export function updatePluginState(
  userId: string,
  pluginId: string,
  rawBody: unknown
): PluginRecord {
  const manifest = getPluginManifest(pluginId)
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

  return {
    ...manifest,
    enabled,
    config: nextConfig,
    updatedAt: now
  }
}

export function checkExternalManifest(raw: unknown) {
  return validatePluginManifest(raw)
}
