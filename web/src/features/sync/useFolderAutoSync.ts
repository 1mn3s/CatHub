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
  lastStatus?: string
  lastSyncAt?: string | null
  pendingChanges?: number
}
type SyncResponse = {
  pushed?: number
  pulled?: number
  conflicts?: number
  deferred?: number
  status: Status
}
// Mounted with the workspace, so closing Settings does not stop automatic sync.
export function useFolderAutoSync(options: Options) {
  const latest = useRef(options)
  useEffect(() => {
    latest.current = options
  })
  useEffect(() => {
    if (!options.userId) return
    let disposed = false,
      busy = false,
      failures = 0,
      nextAttempt = 0
    let status: Status | null = null
    const reload = async () => {
      try {
        const value = await api<Status>('/folder-sync/status')
        if (!disposed) status = value
      } catch {
        /* A locked library must not interrupt local editing. */
      }
    }
    const tick = async () => {
      if (
        disposed ||
        busy ||
        !status?.connected ||
        !status.autoSyncEnabled ||
        (typeof document !== 'undefined' && document.visibilityState === 'hidden') ||
        Date.now() < nextAttempt
      )
        return
      const current = latest.current
      if (current.saveState !== 'saved') return
      busy = true
      try {
        if (!(await current.flushAll()) || disposed) return
        const prev = status
        const result = await api<SyncResponse>('/folder-sync/now', {
          method: 'POST',
          body: '{}'
        })
        if (disposed) return
        status = result.status
        failures = 0
        const pulled = result.pulled ?? 0
        const pushed = result.pushed ?? 0
        const statusChanged =
          prev?.lastStatus !== result.status.lastStatus ||
          prev?.lastSyncAt !== result.status.lastSyncAt ||
          prev?.pendingChanges !== result.status.pendingChanges ||
          prev?.autoSyncEnabled !== result.status.autoSyncEnabled
        if (pulled > 0) {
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
            )
              current.onRefreshedActivePage(refreshed.page)
          }
        }
        if (pulled > 0 || pushed > 0 || statusChanged) {
          window.dispatchEvent(new Event('cathub:folder-synced'))
        }
      } catch {
        failures++
        nextAttempt = Date.now() + Math.min(300_000, 30_000 * 2 ** Math.min(failures - 1, 4))
        if (!disposed) window.dispatchEvent(new Event('cathub:folder-synced'))
      } finally {
        busy = false
      }
    }
    const changed = () => {
      nextAttempt = 0
      void reload().then(tick)
    }
    const onVisibility = () => {
      if (document.visibilityState === 'visible') void tick()
    }
    void reload().then(tick)
    const timer = window.setInterval(() => {
      void tick()
    }, 30_000)
    window.addEventListener('cathub:sync-config-changed', changed)
    window.addEventListener('online', changed)
    document.addEventListener('visibilitychange', onVisibility)
    return () => {
      disposed = true
      window.clearInterval(timer)
      window.removeEventListener('cathub:sync-config-changed', changed)
      window.removeEventListener('online', changed)
      document.removeEventListener('visibilitychange', onVisibility)
    }
  }, [options.userId])
}
