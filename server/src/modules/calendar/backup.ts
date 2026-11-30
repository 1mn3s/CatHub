import { randomUUID } from 'node:crypto'
import { stmt } from '../../persistence/connection.js'

const VALID_PROVIDERS = new Set(['google', 'outlook', 'apple', 'ical'])
const VALID_COLOR = /^#[0-9a-fA-F]{6}$/

type FeedRow = {
  id: string
  name: string
  provider: string
  url: string
  color: string
  enabled: number
  created_at: string
  updated_at: string
}

function normalizeUrl(raw: unknown): string | null {
  if (typeof raw !== 'string') return null
  const trimmed = raw.trim()
  if (!trimmed || trimmed.length > 2000) return null
  const normalized = trimmed.replace(/^webcals?:\/\//i, 'https://')
  try {
    const parsed = new URL(normalized)
    if (!['http:', 'https:'].includes(parsed.protocol)) return null
    return parsed.toString()
  } catch {
    return null
  }
}

export function exportCalendar(userId: string) {
  const feeds = (
    stmt('SELECT * FROM calendar_feeds WHERE user_id = ? ORDER BY created_at ASC, id ASC').all(
      userId
    ) as FeedRow[]
  ).map((r) => ({
    id: r.id,
    name: r.name,
    provider: r.provider,
    url: r.url,
    color: r.color,
    enabled: r.enabled === 1,
    createdAt: r.created_at,
    updatedAt: r.updated_at
  }))
  return { feeds }
}

export function importCalendar(userId: string, raw: unknown): number {
  if (!raw || typeof raw !== 'object') return 0
  const feeds = (raw as Record<string, unknown>).feeds
  if (!Array.isArray(feeds) || !feeds.length) return 0

  const existing = stmt('SELECT url FROM calendar_feeds WHERE user_id = ?').all(userId) as Array<{
    url: string
  }>
  const existingUrls = new Set(existing.map((e) => e.url))

  const ins = stmt(
    `INSERT INTO calendar_feeds
     (id, user_id, name, provider, url, color, enabled, last_synced_at, last_error, event_count, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, NULL, NULL, 0, ?, ?)`
  )
  const now = new Date().toISOString()
  let count = 0

  for (const item of feeds.slice(0, 100)) {
    if (!item || typeof item !== 'object') continue
    const f = item as Record<string, unknown>
    const url = normalizeUrl(f.url)
    if (!url || existingUrls.has(url)) continue
    const name = typeof f.name === 'string' && f.name.trim() ? f.name.trim().slice(0, 100) : 'Agenda importada'
    const provider =
      typeof f.provider === 'string' && VALID_PROVIDERS.has(f.provider) ? f.provider : 'ical'
    const color =
      typeof f.color === 'string' && VALID_COLOR.test(f.color.trim()) ? f.color.trim() : '#3b82f6'
    const createdAt =
      typeof f.createdAt === 'string' && !Number.isNaN(Date.parse(f.createdAt)) ? f.createdAt : now
    const updatedAt =
      typeof f.updatedAt === 'string' && !Number.isNaN(Date.parse(f.updatedAt)) ? f.updatedAt : now

    ins.run(randomUUID(), userId, name, provider, url, color, f.enabled === false ? 0 : 1, createdAt, updatedAt)
    existingUrls.add(url)
    count++
  }

  return count
}
