import { useEffect, useRef } from 'react'
import { api } from '../../api'
import type { Page } from '../../types'

type Options = {
  userId: string | undefined
  saveState: 'saved' | 'saving' | 'error'
  flushAll: () => Promise<boolean>
  clearCache: () => void
  refreshList: () => Promise<void>
  activeIdRef: React.MutableRefObject<string | null>
  onRefreshedActivePage: (page: Page) => void
}

type Status = {
  connected: boolean
  autoSyncEnabled: boolean
  backendAutoSyncActive?: boolean
  syncRevision?: number
  lastStatus?: string
  lastSyncAt?: string | null
  pendingChanges?: number
}

// The backend owns periodic automatic folder synchronization (even when the window
// is hidden or minimized). This hook observes backend status/revisions, flushes
// local editor drafts on focus/config changes, and refreshes the open workspace
// whenever the backend completes a sync with new data.
export function useFolderAutoSync(options: Options) {
  const latest = useRef(options)
  useEffect(() => {
    latest.current = options
  })

  useEffect(() => {
    if (!options.userId) return
    let disposed = false
    let polling = false
    let status: Status | null = null
    let lastSeenRevision: number | null = null

    const refreshWorkspace = async () => {
      const current = latest.current
      current.clearCache()
      await current.refreshList()
      const id = current.activeIdRef.current
      if (id && latest.current.saveState === 'saved') {
        const refreshed = await api<{ page: Page }>(`/pages/${id}`).catch(() => null)
        if (
          !disposed &&
          refreshed?.page &&
          latest.current.saveState === 'saved' &&
          current.activeIdRef.current === id
        ) {
          current.onRefreshedActivePage(refreshed.page)
        }
      }
    }

    const pollStatus = async (flushDrafts = false) => {
      if (disposed || polling) return
      polling = true
      try {
        if (flushDrafts && latest.current.saveState === 'saved') {
          await latest.current.flushAll().catch(() => false)
          if (disposed) return
        }
        const prev = status
        const value = await api<Status>('/folder-sync/status')
        if (disposed) return
        status = value
        const rev = value.syncRevision ?? 0
        if (lastSeenRevision !== null && rev > lastSeenRevision) {
          lastSeenRevision = rev
          await refreshWorkspace()
          window.dispatchEvent(new Event('cathub:folder-synced'))
        } else {
          lastSeenRevision = rev
          const statusChanged =
            prev !== null &&
            (prev.lastStatus !== value.lastStatus ||
              prev.lastSyncAt !== value.lastSyncAt ||
              prev.pendingChanges !== value.pendingChanges ||
              prev.autoSyncEnabled !== value.autoSyncEnabled)
          if (statusChanged) {
            window.dispatchEvent(new Event('cathub:folder-synced'))
          }
        }
      } catch {
        /* A locked library must not interrupt local editing. */
      } finally {
        polling = false
      }
    }

    const onConfigChanged = () => {
      void pollStatus(true)
    }
    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        void pollStatus(false)
      }
    }

    void pollStatus(false)
    const timer = window.setInterval(() => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return
      if (!status?.connected) return
      void pollStatus(false)
    }, 15_000)
    window.addEventListener('cathub:sync-config-changed', onConfigChanged)
    window.addEventListener('online', onConfigChanged)
    document.addEventListener('visibilitychange', onVisibility)
    return () => {
      disposed = true
      window.clearInterval(timer)
      window.removeEventListener('cathub:sync-config-changed', onConfigChanged)
      window.removeEventListener('online', onConfigChanged)
      document.removeEventListener('visibilitychange', onVisibility)
    }
  }, [options.userId])
}
