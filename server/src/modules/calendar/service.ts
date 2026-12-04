import { randomUUID } from 'node:crypto'
import { db } from '../../persistence/connection.js'
import { AppError } from '../../http/errors.js'
import { safeOutboundFetch, validateOutboundUrlSync } from '../../http/outbound-policy.js'
import { readResponseTextWithLimit } from '../../http/stream-limits.js'
import { parseIcsCalendar } from './ics.js'

export type CalendarProvider = 'google' | 'outlook' | 'apple' | 'ical'

export type CalendarFeed = {
  id: string
  name: string
  provider: CalendarProvider
  url: string
  color: string
  enabled: boolean
  lastSyncedAt: string | null
  lastError: string | null
  eventCount: number
  createdAt: string
  updatedAt: string
}

export type CalendarEvent = {
  id: string
  feedId: string
  feedName: string
  feedColor: string
  feedProvider: CalendarProvider
  uid: string
  title: string
  description: string
  location: string
  url: string
  startAt: string
  endAt: string
  allDay: boolean
  status: string
  recurrenceRule: string | null
}

type FeedRow = {
  id: string
  user_id: string
  name: string
  provider: string
  url: string
  color: string
  enabled: number
  last_synced_at: string | null
  last_error: string | null
  event_count: number
  created_at: string
  updated_at: string
}

type EventJoinRow = {
  id: string
  feed_id: string
  feed_name: string
  feed_color: string
  feed_provider: string
  uid: string
  title: string
  description: string
  location: string
  url: string
  start_at: string
  end_at: string
  all_day: number
  status: string
  recurrence_rule: string | null
}

const VALID_COLORS = /^#[0-9a-fA-F]{6}$/

function normalizeFeedUrl(raw: string): string {
  const trimmed = raw.trim()
  if (!trimmed) throw new AppError('Informe o link iCal (.ics) da agenda.', 400)
  const normalized = trimmed.replace(/^webcals?:\/\//i, 'https://')
  const parsed = validateOutboundUrlSync(normalized, {
    allowLocalhost: false,
    allowPrivateNetwork: false
  })
  return parsed.toString()
}

function detectProvider(url: string, requested?: string): CalendarProvider {
  if (requested === 'google' || requested === 'outlook' || requested === 'apple' || requested === 'ical') {
    return requested
  }
  const lower = url.toLowerCase()
  if (lower.includes('calendar.google.com') || lower.includes('googleusercontent.com')) return 'google'
  if (lower.includes('outlook.live.com') || lower.includes('outlook.office365.com')) return 'outlook'
  if (lower.includes('icloud.com')) return 'apple'
  return 'ical'
}

function mapFeed(row: FeedRow): CalendarFeed {
  return {
    id: row.id,
    name: row.name,
    provider: detectProvider(row.url, row.provider),
    url: row.url,
    color: row.color,
    enabled: row.enabled === 1,
    lastSyncedAt: row.last_synced_at,
    lastError: row.last_error,
    eventCount: row.event_count,
    createdAt: row.created_at,
    updatedAt: row.updated_at
  }
}

export function listFeeds(userId: string): CalendarFeed[] {
  const rows = db
    .prepare('SELECT * FROM calendar_feeds WHERE user_id = ? ORDER BY created_at DESC')
    .all(userId) as FeedRow[]
  return rows.map(mapFeed)
}

export function createFeed(userId: string, rawBody: unknown): CalendarFeed {
  const body = rawBody && typeof rawBody === 'object' ? (rawBody as Record<string, unknown>) : {}
  const name = String(body.name ?? '').trim()
  if (!name) throw new AppError('Dê um nome para a agenda (ex.: Google Agenda Pessoal).', 400)
  if (name.length > 80) throw new AppError('O nome da agenda deve ter no máximo 80 caracteres.', 400)

  const url = normalizeFeedUrl(String(body.url ?? ''))
  const provider = detectProvider(url, typeof body.provider === 'string' ? body.provider : undefined)
  const rawColor = String(body.color ?? '#3b82f6').trim()
  const color = VALID_COLORS.test(rawColor) ? rawColor : '#3b82f6'

  const now = new Date().toISOString()
  const id = randomUUID()
  db.prepare(
    `INSERT INTO calendar_feeds (id, user_id, name, provider, url, color, enabled, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?)`
  ).run(id, userId, name, provider, url, color, now, now)

  const row = db
    .prepare('SELECT * FROM calendar_feeds WHERE id = ? AND user_id = ?')
    .get(id, userId) as FeedRow
  return mapFeed(row)
}

export function updateFeed(userId: string, feedId: string, rawBody: unknown): CalendarFeed {
  const existing = db
    .prepare('SELECT * FROM calendar_feeds WHERE id = ? AND user_id = ?')
    .get(feedId, userId) as FeedRow | undefined
  if (!existing) throw new AppError('Agenda não encontrada.', 404)

  const body = rawBody && typeof rawBody === 'object' ? (rawBody as Record<string, unknown>) : {}
  const name = typeof body.name === 'string' && body.name.trim() ? body.name.trim().slice(0, 80) : existing.name
  const url = typeof body.url === 'string' && body.url.trim() ? normalizeFeedUrl(body.url) : existing.url
  const provider = detectProvider(
    url,
    typeof body.provider === 'string' ? body.provider : existing.provider
  )
  const rawColor = typeof body.color === 'string' ? body.color.trim() : existing.color
  const color = VALID_COLORS.test(rawColor) ? rawColor : existing.color
  const enabled = typeof body.enabled === 'boolean' ? (body.enabled ? 1 : 0) : existing.enabled
  const now = new Date().toISOString()

  db.prepare(
    `UPDATE calendar_feeds
     SET name = ?, provider = ?, url = ?, color = ?, enabled = ?, updated_at = ?
     WHERE id = ? AND user_id = ?`
  ).run(name, provider, url, color, enabled, now, feedId, userId)

  const updated = db
    .prepare('SELECT * FROM calendar_feeds WHERE id = ? AND user_id = ?')
    .get(feedId, userId) as FeedRow
  return mapFeed(updated)
}

export function deleteFeed(userId: string, feedId: string) {
  const res = db
    .prepare('DELETE FROM calendar_feeds WHERE id = ? AND user_id = ?')
    .run(feedId, userId)
  if (res.changes === 0) throw new AppError('Agenda não encontrada.', 404)
  return { ok: true }
}

export async function syncFeed(
  userId: string,
  feedId: string,
  fetcher: typeof fetch = fetch
): Promise<{ feed: CalendarFeed; imported: number }> {
  const existing = db
    .prepare('SELECT * FROM calendar_feeds WHERE id = ? AND user_id = ?')
    .get(feedId, userId) as FeedRow | undefined
  if (!existing) throw new AppError('Agenda não encontrada.', 404)

  const now = new Date().toISOString()
  try {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), 15_000)
    let rawText = ''
    try {
      const { response } = await safeOutboundFetch(
        existing.url,
        {
          method: 'GET',
          headers: {
            Accept: 'text/calendar, text/plain;q=0.9, */*;q=0.1',
            'User-Agent': 'CatHub-Calendar-Sync/1.0'
          },
          signal: controller.signal
        },
        {
          allowLocalhost: false,
          allowPrivateNetwork: false,
          fetchFn: fetcher
        }
      )
      if (!response.ok) {
        throw new Error(`Servidor da agenda respondeu HTTP ${response.status}.`)
      }
      rawText = await readResponseTextWithLimit(
        response,
        5 * 1024 * 1024,
        'Arquivo iCal excede o limite de 5 MB.'
      )
    } finally {
      clearTimeout(timer)
    }

    if (!rawText.includes('BEGIN:VCALENDAR')) {
      throw new Error(
        'O link não retornou um feed iCal (.ics). No Google Agenda, use o "Endereço secreto no formato iCal".'
      )
    }

    const parsed = parseIcsCalendar(rawText)

    db.transaction(() => {
      db.prepare('DELETE FROM calendar_events WHERE feed_id = ? AND user_id = ?').run(
        feedId,
        userId
      )
      const insert = db.prepare(
        `INSERT INTO calendar_events
          (id, feed_id, user_id, uid, title, description, location, url, start_at, end_at, all_day, status, recurrence_rule, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      for (const ev of parsed) {
        insert.run(
          randomUUID(),
          feedId,
          userId,
          ev.uid,
          ev.title,
          ev.description,
          ev.location,
          ev.url,
          ev.startAt,
          ev.endAt,
          ev.allDay ? 1 : 0,
          ev.status,
          ev.recurrenceRule,
          now
        )
      }
      db.prepare(
        `UPDATE calendar_feeds
         SET last_synced_at = ?, last_error = NULL, event_count = ?, updated_at = ?
         WHERE id = ? AND user_id = ?`
      ).run(now, parsed.length, now, feedId, userId)
    })()

    const updated = db
      .prepare('SELECT * FROM calendar_feeds WHERE id = ? AND user_id = ?')
      .get(feedId, userId) as FeedRow
    return { feed: mapFeed(updated), imported: parsed.length }
  } catch (err) {
    const msg =
      err instanceof Error
        ? err.name === 'AbortError'
          ? 'Tempo esgotado ao buscar o feed iCal (15s).'
          : err.message
        : 'Falha ao sincronizar a agenda.'
    db.prepare(
      'UPDATE calendar_feeds SET last_error = ?, updated_at = ? WHERE id = ? AND user_id = ?'
    ).run(msg, now, feedId, userId)
    const updated = db
      .prepare('SELECT * FROM calendar_feeds WHERE id = ? AND user_id = ?')
      .get(feedId, userId) as FeedRow
    return { feed: mapFeed(updated), imported: 0 }
  }
}

export async function syncAllFeeds(userId: string, fetcher: typeof fetch = fetch) {
  const feeds = listFeeds(userId).filter((f) => f.enabled)
  const results = []
  for (const feed of feeds) {
    results.push(await syncFeed(userId, feed.id, fetcher))
  }
  return {
    syncedCount: results.length,
    feeds: listFeeds(userId)
  }
}

export function listEvents(
  userId: string,
  filters: { from?: string; to?: string; feedId?: string; q?: string } = {}
): CalendarEvent[] {
  const where = ['e.user_id = ?', 'f.enabled = 1']
  const params: unknown[] = [userId]

  if (filters.feedId) {
    where.push('e.feed_id = ?')
    params.push(filters.feedId)
  }
  if (filters.from) {
    where.push('e.end_at >= ?')
    params.push(filters.from)
  }
  if (filters.to) {
    where.push('e.start_at <= ?')
    params.push(filters.to)
  }
  if (filters.q?.trim()) {
    const like = `%${filters.q.trim().toLowerCase()}%`
    where.push('(LOWER(e.title) LIKE ? OR LOWER(e.description) LIKE ? OR LOWER(e.location) LIKE ?)')
    params.push(like, like, like)
  }

  const rows = db
    .prepare(
      `SELECT
         e.id, e.feed_id, f.name AS feed_name, f.color AS feed_color, f.provider AS feed_provider,
         e.uid, e.title, e.description, e.location, e.url,
         e.start_at, e.end_at, e.all_day, e.status, e.recurrence_rule
       FROM calendar_events e
       JOIN calendar_feeds f ON f.id = e.feed_id
       WHERE ${where.join(' AND ')}
       ORDER BY e.start_at ASC
       LIMIT 1000`
    )
    .all(...params) as EventJoinRow[]

  return rows.map((r) => ({
    id: r.id,
    feedId: r.feed_id,
    feedName: r.feed_name,
    feedColor: r.feed_color,
    feedProvider: detectProvider('', r.feed_provider),
    uid: r.uid,
    title: r.title,
    description: r.description,
    location: r.location,
    url: r.url,
    startAt: r.start_at,
    endAt: r.end_at,
    allDay: r.all_day === 1,
    status: r.status,
    recurrenceRule: r.recurrence_rule
  }))
}
