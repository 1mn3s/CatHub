export type PlanView = 'overview' | 'learning' | 'exercises' | 'import'

export type AppRoute =
  | { section: 'library'; pageId: string | null }
  | { section: 'studies'; tab: 'dashboard' | 'plan' | 'flashcards'; itemId?: string; view?: PlanView }
  | { section: 'plan'; view: PlanView; itemId?: string }
  | { section: 'dashboard' }
  | { section: 'chat' }
  | { section: 'flashcards' }
  | { section: 'graph' }
  | { section: 'plugins' }
  | { section: 'plugin'; pluginId: string; tab?: string; query?: string }
  | { section: 'calendar' }
  | { section: 'finance' }
  | { section: 'drive-vault' }
  | { section: 'studio' }
  | { section: 'gallery' }

const VALID_ID = /^[a-zA-Z0-9_-]{1,100}$/
const VALID_PLUGIN_SLUG = /^[a-z][a-z0-9-]{1,48}$/
const PLAN_VIEWS = new Set<PlanView>(['overview', 'learning', 'exercises', 'import'])

function safeDecode(segment: string): string | null {
  try {
    const decoded = decodeURIComponent(segment).trim()
    return VALID_ID.test(decoded) ? decoded : null
  } catch {
    return null
  }
}

export function parseHash(rawHash: string): AppRoute {
  const cleaned = (rawHash || '').replace(/^#/, '')
  if (!cleaned || cleaned === '/' || cleaned === '/library') {
    return { section: 'library', pageId: null }
  }
  // Ignore internal document anchor hashes like #document=xxx
  if (cleaned.startsWith('document=')) {
    const id = safeDecode(cleaned.slice('document='.length))
    return { section: 'library', pageId: id }
  }

  const [rawPath, rawQuery = ''] = cleaned.split('?')
  const parts = rawPath.replace(/^\/+/, '').split('/').filter(Boolean)
  const head = (parts[0] || '').toLowerCase()

  if (head === 'library') {
    if (parts.length === 2) {
      const pageId = safeDecode(parts[1])
      return { section: 'library', pageId }
    }
    return { section: 'library', pageId: null }
  }

  if (head === 'plan') {
    if (parts[1] === 'items' && parts[2]) {
      const itemId = safeDecode(parts[2])
      if (itemId) return { section: 'plan', view: 'overview', itemId }
    }
    const params = new URLSearchParams(rawQuery)
    const rawView = (params.get('view') || 'overview') as PlanView
    const view: PlanView = PLAN_VIEWS.has(rawView) ? rawView : 'overview'
    return { section: 'plan', view }
  }

  if (head === 'studies') {
    const params = new URLSearchParams(rawQuery)
    const rawTab = params.get('tab')
    const tab = rawTab === 'plan' || rawTab === 'flashcards' ? rawTab : 'dashboard'
    const itemId = params.get('item') ? safeDecode(params.get('item')!) ?? undefined : undefined
    const view = params.get('view') as PlanView
    return {
      section: 'studies', tab, ...(itemId ? { itemId } : {}),
      ...(tab === 'plan' && PLAN_VIEWS.has(view) && view !== 'overview' ? { view } : {})
    }
  }

  if (head === 'plugins') {
    if (parts.length >= 2) {
      const slug = parts[1].toLowerCase()
      if (VALID_PLUGIN_SLUG.test(slug)) {
        const params = new URLSearchParams(rawQuery)
        const rawTab = params.get('tab')?.trim().toLowerCase()
        const tab = rawTab && VALID_PLUGIN_SLUG.test(rawTab) ? rawTab : undefined
        const q = params.get('q')?.trim() || undefined
        return {
          section: 'plugin',
          pluginId: slug,
          ...(tab ? { tab } : {}),
          ...(q ? { query: q } : {})
        }
      }
    }
    return { section: 'plugins' }
  }

  if (head === 'dashboard') return { section: 'dashboard' }
  if (head === 'chat') return { section: 'chat' }
  if (head === 'flashcards') return { section: 'flashcards' }
  if (head === 'graph') return { section: 'graph' }
  if (head === 'calendar') return { section: 'calendar' }
  if (head === 'finance') return { section: 'finance' }
  if (head === 'drive-vault') return { section: 'drive-vault' }
  if (head === 'gallery') return { section: 'gallery' }
  if (head === 'studio') return { section: 'studio' }

  return { section: 'library', pageId: null }
}

export function formatHash(route: AppRoute): string {
  switch (route.section) {
    case 'library':
      return route.pageId ? `#/library/${encodeURIComponent(route.pageId)}` : '#/library'
    case 'plan':
      if (route.itemId) return `#/plan/items/${encodeURIComponent(route.itemId)}`
      return route.view && route.view !== 'overview' ? `#/plan?view=${route.view}` : '#/plan'
    case 'studies': {
      const view = route.view && route.view !== 'overview' ? `&view=${route.view}` : ''
      if (route.itemId) return `#/studies?tab=plan&item=${encodeURIComponent(route.itemId)}${view}`
      if (route.tab === 'plan') return `#/studies?tab=plan${view}`
      return route.tab === 'flashcards'
        ? `#/studies?tab=${route.tab}`
        : '#/studies'
    }
    case 'dashboard':
      return '#/dashboard'
    case 'chat':
      return '#/chat'
    case 'flashcards':
      return '#/flashcards'
    case 'graph':
      return '#/graph'
    case 'plugins':
      return '#/plugins'
    case 'plugin': {
      const qs = new URLSearchParams()
      if (route.tab) qs.set('tab', route.tab)
      if (route.query) qs.set('q', route.query)
      const suffix = qs.toString()
      return suffix
        ? `#/plugins/${encodeURIComponent(route.pluginId)}?${suffix}`
        : `#/plugins/${encodeURIComponent(route.pluginId)}`
    }
    case 'calendar':
      return '#/calendar'
    case 'finance':
      return '#/finance'
    case 'drive-vault':
      return '#/drive-vault'
    case 'gallery':
      return '#/gallery'
    case 'studio':
      return '#/studio'
  }
}
