export type ParsedCalendarEvent = {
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

function unescapeIcsText(raw: string): string {
  return raw
    .replace(/\\n/gi, '\n')
    .replace(/\\,/g, ',')
    .replace(/\\;/g, ';')
    .replace(/\\\\/g, '\\')
    .trim()
}

function unfoldLines(raw: string): string[] {
  const normalized = raw.replace(/\r\n/g, '\n').replace(/\r/g, '\n')
  const unfolded = normalized.replace(/\n[ \t]/g, '')
  return unfolded.split('\n').filter((line) => line.length > 0)
}

type ParsedProp = {
  name: string
  params: Record<string, string>
  value: string
}

function parseLine(line: string): ParsedProp | null {
  const colonIndex = line.indexOf(':')
  if (colonIndex <= 0) return null
  const left = line.slice(0, colonIndex)
  const value = line.slice(colonIndex + 1)
  const parts = left.split(';')
  const name = parts[0].trim().toUpperCase()
  const params: Record<string, string> = {}
  for (let i = 1; i < parts.length; i++) {
    const eq = parts[i].indexOf('=')
    if (eq > 0) {
      const k = parts[i].slice(0, eq).trim().toUpperCase()
      const v = parts[i].slice(eq + 1).trim().replace(/^"|"$/g, '')
      params[k] = v
    }
  }
  return { name, params, value }
}

function parseIcsDate(
  value: string,
  params: Record<string, string>
): { date: Date; allDay: boolean } | null {
  const clean = value.trim()
  const isDateOnly = params.VALUE?.toUpperCase() === 'DATE' || /^\d{8}$/.test(clean)
  if (isDateOnly) {
    const m = clean.match(/^(\d{4})(\d{2})(\d{2})/)
    if (!m) return null
    const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 0, 0, 0))
    return Number.isNaN(d.getTime()) ? null : { date: d, allDay: true }
  }

  const m = clean.match(/^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})(Z)?$/i)
  if (!m) return null
  const [, yr, mo, da, hr, mi, se, z] = m
  if (z) {
    const d = new Date(
      Date.UTC(Number(yr), Number(mo) - 1, Number(da), Number(hr), Number(mi), Number(se))
    )
    return Number.isNaN(d.getTime()) ? null : { date: d, allDay: false }
  }

  const tzid = params.TZID
  if (tzid) {
    try {
      // Approximate conversion from named IANA timezone to UTC using Intl.DateTimeFormat
      const guessUtc = Date.UTC(
        Number(yr),
        Number(mo) - 1,
        Number(da),
        Number(hr),
        Number(mi),
        Number(se)
      )
      const formatter = new Intl.DateTimeFormat('en-US', {
        timeZone: tzid,
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        hourCycle: 'h23'
      })
      const parts = Object.fromEntries(
        formatter.formatToParts(new Date(guessUtc)).map((p) => [p.type, p.value])
      )
      const asUtc = Date.UTC(
        Number(parts.year),
        Number(parts.month) - 1,
        Number(parts.day),
        Number(parts.hour === '24' ? '0' : parts.hour),
        Number(parts.minute),
        Number(parts.second)
      )
      const offsetMs = asUtc - guessUtc
      const resolved = new Date(guessUtc - offsetMs)
      if (!Number.isNaN(resolved.getTime())) return { date: resolved, allDay: false }
    } catch {
      // Fallback to local interpretation if TZID is non-IANA (e.g., Windows timezone name)
    }
  }

  const localDate = new Date(
    Number(yr),
    Number(mo) - 1,
    Number(da),
    Number(hr),
    Number(mi),
    Number(se)
  )
  return Number.isNaN(localDate.getTime()) ? null : { date: localDate, allDay: false }
}

function parseDurationMs(raw: string): number {
  const m = raw.trim().match(/^([+-])?P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/i)
  if (!m) return 60 * 60 * 1000
  const weeks = Number(m[2] || 0)
  const days = Number(m[3] || 0)
  const hours = Number(m[4] || 0)
  const mins = Number(m[5] || 0)
  const secs = Number(m[6] || 0)
  const total = (((weeks * 7 + days) * 24 + hours) * 60 + mins) * 60 + secs
  return total > 0 ? total * 1000 : 60 * 60 * 1000
}

const WEEKDAY_MAP: Record<string, number> = {
  SU: 0,
  MO: 1,
  TU: 2,
  WE: 3,
  TH: 4,
  FR: 5,
  SA: 6
}

function addDaysUtc(d: Date, days: number): Date {
  return new Date(d.getTime() + days * 86_400_000)
}

function expandRrule(
  baseStart: Date,
  durationMs: number,
  allDay: boolean,
  rruleRaw: string,
  exdates: Set<string>,
  windowStart: Date,
  windowEnd: Date
): Array<{ start: Date; end: Date }> {
  const rule: Record<string, string> = {}
  for (const part of rruleRaw.split(';')) {
    const [k, v] = part.split('=')
    if (k && v) rule[k.trim().toUpperCase()] = v.trim().toUpperCase()
  }

  const freq = rule.FREQ
  if (!freq) return [{ start: baseStart, end: new Date(baseStart.getTime() + durationMs) }]

  const interval = Math.max(1, Number(rule.INTERVAL || 1) || 1)
  const countLimit = rule.COUNT ? Math.min(400, Math.max(1, Number(rule.COUNT) || 1)) : 400
  let untilDate: Date | null = null
  if (rule.UNTIL) {
    const parsedUntil = parseIcsDate(rule.UNTIL, {})
    if (parsedUntil) untilDate = parsedUntil.date
  }
  const hardEnd = untilDate && untilDate < windowEnd ? untilDate : windowEnd

  const byDays = rule.BYDAY
    ? rule.BYDAY.split(',')
        .map((token) => WEEKDAY_MAP[token.slice(-2)])
        .filter((n): n is number => n !== undefined)
    : []

  const results: Array<{ start: Date; end: Date }> = []
  let generatedCount = 0
  const maxIterations = 1200

  const maybePush = (candidate: Date) => {
    if (candidate < baseStart) return false
    if (candidate > hardEnd) return true
    generatedCount++
    const key = allDay ? candidate.toISOString().slice(0, 10) : candidate.toISOString()
    if (!exdates.has(key) && candidate >= windowStart && candidate <= windowEnd) {
      results.push({ start: candidate, end: new Date(candidate.getTime() + durationMs) })
    }
    return generatedCount >= countLimit
  }

  if (freq === 'DAILY') {
    let cursor = new Date(baseStart.getTime())
    for (let i = 0; i < maxIterations; i++) {
      if (maybePush(cursor)) break
      cursor = addDaysUtc(cursor, interval)
    }
  } else if (freq === 'WEEKLY') {
    const daysToUse = byDays.length > 0 ? [...new Set(byDays)].sort((a, b) => a - b) : [baseStart.getUTCDay()]
    // Start at Sunday of baseStart's week
    const weekStart = addDaysUtc(baseStart, -baseStart.getUTCDay())
    let stop = false
    for (let w = 0; w < maxIterations && !stop; w++) {
      const currentWeekStart = addDaysUtc(weekStart, w * interval * 7)
      if (currentWeekStart > addDaysUtc(hardEnd, 7)) break
      for (const wd of daysToUse) {
        const candidate = addDaysUtc(currentWeekStart, wd)
        if (maybePush(candidate)) {
          stop = true
          break
        }
      }
    }
  } else if (freq === 'MONTHLY') {
    for (let m = 0; m < maxIterations; m++) {
      const candidate = new Date(baseStart.getTime())
      candidate.setUTCMonth(candidate.getUTCMonth() + m * interval)
      if (maybePush(candidate)) break
    }
  } else if (freq === 'YEARLY') {
    for (let y = 0; y < 80; y++) {
      const candidate = new Date(baseStart.getTime())
      candidate.setUTCFullYear(candidate.getUTCFullYear() + y * interval)
      if (maybePush(candidate)) break
    }
  } else {
    results.push({ start: baseStart, end: new Date(baseStart.getTime() + durationMs) })
  }

  return results
}

export function parseIcsCalendar(
  rawIcs: string,
  options?: { now?: Date; pastDays?: number; futureDays?: number }
): ParsedCalendarEvent[] {
  if (!rawIcs.includes('BEGIN:VCALENDAR')) {
    throw new Error('O conteúdo recebido não é um arquivo iCal (.ics) válido.')
  }

  const now = options?.now ?? new Date()
  const windowStart = addDaysUtc(now, -(options?.pastDays ?? 120))
  const windowEnd = addDaysUtc(now, options?.futureDays ?? 365)

  const lines = unfoldLines(rawIcs)
  const events: ParsedCalendarEvent[] = []

  let inEvent = false
  let inAlarm = false
  let props: ParsedProp[] = []

  const flushEvent = () => {
    const byName = new Map<string, ParsedProp[]>()
    for (const p of props) {
      const arr = byName.get(p.name) ?? []
      arr.push(p)
      byName.set(p.name, arr)
    }

    const startProp = byName.get('DTSTART')?.[0]
    if (!startProp) return
    const parsedStart = parseIcsDate(startProp.value, startProp.params)
    if (!parsedStart) return

    const endProp = byName.get('DTEND')?.[0]
    const durationProp = byName.get('DURATION')?.[0]
    let endDate: Date
    if (endProp) {
      const parsedEnd = parseIcsDate(endProp.value, endProp.params)
      endDate = parsedEnd?.date ?? new Date(parsedStart.date.getTime() + (parsedStart.allDay ? 86_400_000 : 3_600_000))
    } else if (durationProp) {
      endDate = new Date(parsedStart.date.getTime() + parseDurationMs(durationProp.value))
    } else {
      endDate = new Date(parsedStart.date.getTime() + (parsedStart.allDay ? 86_400_000 : 3_600_000))
    }

    if (endDate <= parsedStart.date) {
      endDate = new Date(parsedStart.date.getTime() + (parsedStart.allDay ? 86_400_000 : 3_600_000))
    }

    const durationMs = endDate.getTime() - parsedStart.date.getTime()
    const uid = byName.get('UID')?.[0]?.value?.trim() || `${parsedStart.date.toISOString()}-${events.length}`
    const title = unescapeIcsText(byName.get('SUMMARY')?.[0]?.value || 'Evento sem título')
    const description = unescapeIcsText(byName.get('DESCRIPTION')?.[0]?.value || '')
    const location = unescapeIcsText(byName.get('LOCATION')?.[0]?.value || '')
    const url = (byName.get('URL')?.[0]?.value || '').trim()
    const status = (byName.get('STATUS')?.[0]?.value || 'confirmed').trim().toLowerCase()
    const rrule = byName.get('RRULE')?.[0]?.value?.trim() || null

    if (status === 'cancelled') return

    const exdates = new Set<string>()
    for (const ex of byName.get('EXDATE') ?? []) {
      for (const token of ex.value.split(',')) {
        const parsed = parseIcsDate(token, ex.params)
        if (parsed) {
          exdates.add(parsedStart.allDay ? parsed.date.toISOString().slice(0, 10) : parsed.date.toISOString())
        }
      }
    }

    if (rrule) {
      const occurrences = expandRrule(
        parsedStart.date,
        durationMs,
        parsedStart.allDay,
        rrule,
        exdates,
        windowStart,
        windowEnd
      )
      for (const occ of occurrences) {
        events.push({
          uid: `${uid}::${occ.start.toISOString()}`,
          title,
          description,
          location,
          url,
          startAt: occ.start.toISOString(),
          endAt: occ.end.toISOString(),
          allDay: parsedStart.allDay,
          status,
          recurrenceRule: rrule
        })
      }
    } else if (endDate >= windowStart && parsedStart.date <= windowEnd) {
      events.push({
        uid,
        title,
        description,
        location,
        url,
        startAt: parsedStart.date.toISOString(),
        endAt: endDate.toISOString(),
        allDay: parsedStart.allDay,
        status,
        recurrenceRule: null
      })
    }
  }

  for (const line of lines) {
    const upper = line.trim().toUpperCase()
    if (upper === 'BEGIN:VEVENT') {
      inEvent = true
      inAlarm = false
      props = []
      continue
    }
    if (upper === 'END:VEVENT') {
      if (inEvent) flushEvent()
      inEvent = false
      inAlarm = false
      props = []
      continue
    }
    if (!inEvent) continue
    if (upper === 'BEGIN:VALARM') {
      inAlarm = true
      continue
    }
    if (upper === 'END:VALARM') {
      inAlarm = false
      continue
    }
    if (inAlarm) continue

    const parsed = parseLine(line)
    if (parsed) props.push(parsed)
  }

  events.sort((a, b) => a.startAt.localeCompare(b.startAt))
  return events
}
