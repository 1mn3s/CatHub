import { ENABLE_LEGACY_SYNC_PROVIDERS } from '../features/github-sync/flags'

export type PrefetchSectionId =
  | 'library'
  | 'studies'
  | 'curriculum'
  | 'dashboard'
  | 'chat'
  | 'flashcards'
  | 'graph'
  | 'plugins'
  | 'calendar'
  | 'finance'
  | 'drive-vault'
  | 'studio'
  | 'gallery'

const prefetched = new Set<string>()

function once(key: string, loader: () => Promise<unknown>) {
  if (prefetched.has(key)) return
  prefetched.add(key)
  void loader().catch(() => {
    prefetched.delete(key)
  })
}

export function prefetchSection(section: PrefetchSectionId) {
  switch (section) {
    case 'studies':
      once('studies', () => import('../features/studies/StudiesWorkspace'))
      once('dashboard', () => import('../features/dashboard/Dashboard'))
      return
    case 'dashboard':
      once('dashboard', () => import('../features/dashboard/Dashboard'))
      return
    case 'curriculum':
      once('curriculum', () => import('../features/curriculum/CurriculumWorkspace'))
      return
    case 'flashcards':
      once('flashcards', () => import('../features/flashcards/FlashcardsWorkspace'))
      return
    case 'chat':
      once('chat', () => import('../features/chat/ChatWorkspace'))
      return
    case 'graph':
      once('graph', () => import('../features/graph/KnowledgeGraph'))
      return
    case 'plugins':
      once('plugins', () => import('../features/plugins/PluginsWorkspace'))
      return
    case 'calendar':
      once('calendar', () => import('../features/calendar/CalendarWorkspace'))
      return
    case 'finance':
      once('finance', () => import('../features/finance/FinanceWorkspace'))
      return
    case 'drive-vault':
      if (!ENABLE_LEGACY_SYNC_PROVIDERS) return
      once('drive-vault', () => import('../features/drive-vault/DriveVaultWorkspace'))
      return
    case 'gallery':
      once('gallery', () => import('../features/gallery/GalleryWorkspace'))
      return
    case 'studio':
      once('studio', () => import('../features/library/studio/StudioWorkspace'))
      return
    case 'library':
    default:
      return
  }
}

export function prefetchStudiesTab(tab: 'dashboard' | 'plan' | 'flashcards') {
  if (tab === 'dashboard') prefetchSection('dashboard')
  else if (tab === 'plan') prefetchSection('curriculum')
  else if (tab === 'flashcards') prefetchSection('flashcards')
}
