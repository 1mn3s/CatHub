import { db } from '../../persistence/connection.js'
import { AppError } from '../../http/errors.js'
import { BUILTIN_PLUGINS, getPluginManifest } from './registry.js'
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
      config: parseConfig(saved?.config_json),
      updatedAt: saved?.updated_at ?? null
    }
  })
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
      ? { ...currentConfig, ...(body.config as Record<string, unknown>) }
      : currentConfig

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
