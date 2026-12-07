import { useCallback, useEffect, useState } from 'react'
import { api } from '../../api'
import type { Page } from '../../types'
import { useFolderAutoSync } from './useFolderAutoSync'

export type SyncMeta = {
  role: 'off' | 'client' | 'server'
  autoSyncMinutes: number
}

type Options = {
  userId: string | undefined
  saveState: 'saved' | 'saving' | 'error'
  flushAll: () => Promise<boolean>
  clearCache: () => void
  refreshList: () => Promise<void>
  activeIdRef: React.MutableRefObject<string | null>
  onRefreshedActivePage: (page: Page) => void
  message: (str: string) => void
}

export function useQuickSync({
  userId,
  saveState,
  flushAll,
  clearCache,
  refreshList,
  activeIdRef,
  onRefreshedActivePage,
  message
}: Options) {
  useFolderAutoSync({
    userId,
    saveState,
    flushAll,
    clearCache,
    refreshList,
    activeIdRef,
    onRefreshedActivePage
  })
  const [syncMeta, setSyncMeta] = useState<SyncMeta>({ role: 'off', autoSyncMinutes: 0 })
  const [syncBusy, setSyncBusy] = useState(false)

  useEffect(() => {
    if (!userId) return
    let alive = true
    void api<SyncMeta>('/sync/status')
      .then((res) => {
        if (alive) setSyncMeta({ role: res.role, autoSyncMinutes: res.autoSyncMinutes || 0 })
      })
      .catch(() => {})
    const onChanged = (e: Event) => {
      const detail = (e as CustomEvent<SyncMeta>).detail
      if (detail) setSyncMeta({ role: detail.role, autoSyncMinutes: detail.autoSyncMinutes || 0 })
    }
    window.addEventListener('cathub:sync-config-changed', onChanged)
    return () => {
      alive = false
      window.removeEventListener('cathub:sync-config-changed', onChanged)
    }
  }, [userId])

  const triggerQuickSync = useCallback(
    async (silent = false) => {
      if (syncBusy) return
      setSyncBusy(true)
      try {
        const flushed = await flushAll()
        if (!flushed) {
          if (!silent) {
            message('Sincronização interrompida: não foi possível salvar alterações pendentes.')
          }
          return
        }
        const res = await api<{ ok: boolean; summary: string }>('/sync/now', { method: 'POST' })
        clearCache()
        await refreshList()
        if (activeIdRef.current) {
          const refreshed = await api<{ page: Page }>(`/pages/${activeIdRef.current}`).catch(
            () => null
          )
          if (refreshed?.page && activeIdRef.current === refreshed.page.id) {
            onRefreshedActivePage(refreshed.page)
          }
        }
        if (!silent) message(`Sincronizado: ${res.summary}`)
      } catch (err) {
        if (!silent) message(err instanceof Error ? err.message : 'Falha ao sincronizar notas.')
      } finally {
        setSyncBusy(false)
      }
    },
    [syncBusy, flushAll, clearCache, refreshList, activeIdRef, onRefreshedActivePage, message]
  )

  useEffect(() => {
    if (!userId || syncMeta.role !== 'client' || syncMeta.autoSyncMinutes <= 0) return
    const ms = syncMeta.autoSyncMinutes * 60_000
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible' && saveState !== 'saving') {
        void triggerQuickSync(true)
      }
    }, ms)
    return () => window.clearInterval(timer)
  }, [userId, syncMeta.role, syncMeta.autoSyncMinutes, saveState, triggerQuickSync])

  return { syncMeta, syncBusy, triggerQuickSync }
}
