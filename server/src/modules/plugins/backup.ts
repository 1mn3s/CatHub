import { stmt } from '../../persistence/connection.js'

type PluginStateRow = {
  plugin_id: string
  enabled: number
  config_json: string
  updated_at: string
}

export function exportPlugins(userId: string) {
  const rows = stmt(
    'SELECT plugin_id, enabled, config_json, updated_at FROM plugin_states WHERE user_id = ? ORDER BY plugin_id ASC'
  ).all(userId) as PluginStateRow[]
  return rows.map((r) => {
    let config: Record<string, unknown> = {}
    try {
      const parsed = JSON.parse(r.config_json)
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        config = parsed as Record<string, unknown>
      }
    } catch {
      config = {}
    }
    return {
      pluginId: r.plugin_id,
      enabled: r.enabled === 1,
      config,
      updatedAt: r.updated_at
    }
  })
}

export function importPlugins(userId: string, raw: unknown): number {
  if (!Array.isArray(raw) || !raw.length) return 0
  const upsert = stmt(
    `INSERT INTO plugin_states (user_id, plugin_id, enabled, config_json, updated_at)
     VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(user_id, plugin_id) DO UPDATE SET
       enabled = excluded.enabled,
       config_json = excluded.config_json,
       updated_at = excluded.updated_at`
  )
  const now = new Date().toISOString()
  let count = 0
  for (const item of raw.slice(0, 250)) {
    if (!item || typeof item !== 'object') continue
    const p = item as Record<string, unknown>
    const pluginId = typeof p.pluginId === 'string' ? p.pluginId.trim() : ''
    // Keep community plugin state even when its package has not been reinstalled yet.
    if (!/^[a-z][a-z0-9-]{1,48}$/.test(pluginId)) continue
    const enabled = p.enabled === false ? 0 : 1
    const config =
      p.config && typeof p.config === 'object' && !Array.isArray(p.config) ? p.config : {}
    if (JSON.stringify(config).length > 2_000_000) continue
    const updatedAt =
      typeof p.updatedAt === 'string' && !Number.isNaN(Date.parse(p.updatedAt)) ? p.updatedAt : now
    upsert.run(userId, pluginId, enabled, JSON.stringify(config), updatedAt)
    count++
  }
  return count
}
