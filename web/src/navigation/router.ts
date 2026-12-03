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
  | { section: 'calendar' }
  | { section: 'finance' }
  | { section: 'drive-vault' }
  | { section: 'studio' }

const VALID_ID = /^[a-zA-Z0-9_-]{1,100}$/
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

  if (head === 'dashboard') return { section: 'dashboard' }
  if (head === 'chat') return { section: 'chat' }
  if (head === 'flashcards') return { section: 'flashcards' }
  if (head === 'graph') return { section: 'graph' }
  if (head === 'plugins') return { section: 'plugins' }
  if (head === 'calendar') return { section: 'calendar' }
  if (head === 'finance') return { section: 'finance' }
  if (head === 'drive-vault') return { section: 'drive-vault' }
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
    case 'calendar':
      return '#/calendar'
    case 'finance':
      return '#/finance'
    case 'drive-vault':
      return '#/drive-vault'
    case 'studio':
      return '#/studio'
  }
}
