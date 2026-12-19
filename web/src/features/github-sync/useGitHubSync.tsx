import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import type { MutableRefObject, ReactNode } from 'react'
import { api, ApiError } from '../../api'
import type { Page } from '../../types'
import {
  cancelGitHubSync,
  disconnectGitHubSync,
  getGitHubSyncStatus,
  isGitHubSyncUnavailableError,
  normalizeGitHubSyncStatus,
  triggerGitHubSyncNow,
  updateGitHubSyncConfig
} from './api'
import { DEFAULT_GITHUB_SYNC_CONFIG, UNAVAILABLE_GITHUB_SYNC_STATUS } from './types'
import type { GitHubSyncConfig, GitHubSyncStatusPayload } from './types'

type ProviderProps = {
  userId: string | undefined
  saveState: 'saved' | 'saving' | 'error'
  flushAll: () => Promise<boolean>
  hasUnsaved: () => boolean
  clearCache: () => void
  refreshList: () => Promise<void>
  activeIdRef: MutableRefObject<string | null>
  onRefreshedActivePage: (page: Page) => void
  message: (str: string) => void
  onSyncedTick?: () => void
  children: ReactNode
}

export type GitHubSyncContextValue = {
  status: GitHubSyncStatusPayload
  loading: boolean
  actionBusy: boolean
  conflictsOpen: boolean
  openConflicts: () => void
  closeConflicts: () => void
  refreshStatus: (options?: { silent?: boolean }) => Promise<GitHubSyncStatusPayload>
  syncNow: (silent?: boolean) => Promise<boolean>
  cancelSync: () => Promise<void>
  updateConfig: (patch: Partial<GitHubSyncConfig>) => Promise<boolean>
  disconnect: (removeCredentials: boolean) => Promise<boolean>
  refreshLibraryAfterSync: () => Promise<void>
}

const GitHubSyncContext = createContext<GitHubSyncContextValue | null>(null)

const INITIAL_STATUS: GitHubSyncStatusPayload = {
  ...UNAVAILABLE_GITHUB_SYNC_STATUS,
  available: true,
  config: { ...DEFAULT_GITHUB_SYNC_CONFIG }
}

const SYNC_POLL_MS = 2000

export function GitHubSyncProvider({
  userId,
  saveState,
  flushAll,
  hasUnsaved,
  clearCache,
  refreshList,
  activeIdRef,
  onRefreshedActivePage,
  message,
  onSyncedTick,
  children
}: ProviderProps) {
  const [status, setStatus] = useState<GitHubSyncStatusPayload>(INITIAL_STATUS)
  const [loading, setLoading] = useState(false)
  const [actionBusy, setActionBusy] = useState(false)
  const [conflictsOpen, setConflictsOpen] = useState(false)

  const statusRef = useRef(status)
  statusRef.current = status
  const saveStateRef = useRef(saveState)
  saveStateRef.current = saveState
  const busyRef = useRef(false)
  const startupSyncedUserRef = useRef<string | null>(null)
  const prevStateRef = useRef<GitHubSyncStatusPayload['state']>(INITIAL_STATUS.state)

  const refreshLibraryAfterSync = useCallback(async () => {
    clearCache()
    await refreshList()
    if (activeIdRef.current && !hasUnsaved()) {
      const targetId = activeIdRef.current
      const refreshed = await api<{ page: Page }>(`/pages/${encodeURIComponent(targetId)}`).catch(
        () => null
      )
      if (refreshed?.page && activeIdRef.current === refreshed.page.id && !hasUnsaved()) {
        onRefreshedActivePage(refreshed.page)
      }
    }
    onSyncedTick?.()
  }, [clearCache, refreshList, activeIdRef, hasUnsaved, onRefreshedActivePage, onSyncedTick])

  const refreshStatus = useCallback(
    async (options?: { silent?: boolean }): Promise<GitHubSyncStatusPayload> => {
      if (!userId) {
        setStatus(INITIAL_STATUS)
        return INITIAL_STATUS
      }
      if (!options?.silent) setLoading(true)
      try {
        const next = await getGitHubSyncStatus()
        const resolved: GitHubSyncStatusPayload =
          !navigator.onLine && next.available && next.connected && next.state !== 'locked'
            ? { ...next, state: 'offline' }
            : next
        setStatus(resolved)
        return resolved
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') {
          return statusRef.current
        }
        if (isGitHubSyncUnavailableError(err)) {
          const unavailable: GitHubSyncStatusPayload = {
            ...UNAVAILABLE_GITHUB_SYNC_STATUS,
            available: false,
            error: err instanceof Error ? err.message : null
          }
          setStatus(unavailable)
          return unavailable
        }
        const errMsg = err instanceof Error ? err.message : 'Não foi possível consultar o status da sincronização.'
        const fallback: GitHubSyncStatusPayload = {
          ...statusRef.current,
          state: navigator.onLine ? 'error' : 'offline',
          error: errMsg
        }
        setStatus(fallback)
        return fallback
      } finally {
        if (!options?.silent) setLoading(false)
      }
    },
    [userId]
  )

  const syncNow = useCallback(
    async (silent = false): Promise<boolean> => {
      const current = statusRef.current
      if (!userId || !current.available || !current.connected) return false
      if (busyRef.current || current.state === 'syncing') return false
      if (current.state === 'locked') {
        if (!silent) message('Desbloqueie o cofre antes de sincronizar.')
        return false
      }
      if (!navigator.onLine) {
        setStatus((prev) => ({ ...prev, state: 'offline' }))
        if (!silent) message('Sem conexão com a internet. Suas notas continuam salvas localmente.')
        return false
      }

      busyRef.current = true
      setActionBusy(true)
      try {
        const flushed = await flushAll()
        if (!flushed) {
          if (!silent) {
            message('Sincronização interrompida: não foi possível salvar alterações pendentes.')
          }
          return false
        }

        const res = await triggerGitHubSyncNow()
        const confirmed = res?.status
          ? normalizeGitHubSyncStatus(res.status)
          : await refreshStatus({ silent: true })

        setStatus(confirmed)

        if (confirmed.state === 'syncing') {
          return true
        }
        if (confirmed.state === 'locked') {
          if (!silent) message('Desbloqueie o cofre antes de sincronizar.')
          return false
        }
        if (confirmed.state === 'error') {
          if (!silent) message(confirmed.error || 'Falha ao sincronizar com o GitHub.')
          return false
        }

        await refreshLibraryAfterSync()

        if (!silent) {
          if (confirmed.state === 'conflict' || confirmed.conflicts > 0) {
            message('Sincronização concluída com conflitos para revisar.')
          } else if (confirmed.state === 'idle') {
            message('Sincronização com o GitHub concluída.')
          }
        }
        return true
      } catch (err) {
        if (err instanceof ApiError && err.status === 423) {
          setStatus((prev) => ({ ...prev, state: 'locked', error: err.message }))
          if (!silent) message('Cofre bloqueado. Desbloqueie para sincronizar.')
          return false
        }
        const errMsg = err instanceof Error ? err.message : 'Falha ao sincronizar com o GitHub.'
        if (!silent) message(errMsg)
        void refreshStatus({ silent: true })
        return false
      } finally {
        busyRef.current = false
        setActionBusy(false)
      }
    },
    [userId, flushAll, message, refreshStatus, refreshLibraryAfterSync]
  )

  const cancelSync = useCallback(async () => {
    if (!userId) return
    setActionBusy(true)
    try {
      await cancelGitHubSync()
      await refreshStatus({ silent: true })
      message('Sincronização cancelada.')
    } catch (err) {
      message(err instanceof Error ? err.message : 'Não foi possível cancelar a sincronização.')
    } finally {
      setActionBusy(false)
    }
  }, [userId, refreshStatus, message])

  const updateConfig = useCallback(
    async (patch: Partial<GitHubSyncConfig>): Promise<boolean> => {
      if (!userId) return false
      setActionBusy(true)
      try {
        const res = await updateGitHubSyncConfig(patch)
        if (res?.config) {
          setStatus((prev) =>
            normalizeGitHubSyncStatus({ ...prev, config: { ...prev.config, ...res.config } })
          )
        } else {
          await refreshStatus({ silent: true })
        }
        return true
      } catch (err) {
        message(err instanceof Error ? err.message : 'Não foi possível salvar as preferências.')
        return false
      } finally {
        setActionBusy(false)
      }
    },
    [userId, refreshStatus, message]
  )

  const disconnect = useCallback(
    async (removeCredentials: boolean): Promise<boolean> => {
      if (!userId) return false
      setActionBusy(true)
      try {
        await disconnectGitHubSync(removeCredentials)
        await refreshStatus({ silent: true })
        message('Sincronização com o GitHub desconectada.')
        return true
      } catch (err) {
        message(err instanceof Error ? err.message : 'Não foi possível desconectar do GitHub.')
        return false
      } finally {
        setActionBusy(false)
      }
    },
    [userId, refreshStatus, message]
  )

  // Initial load per authenticated user
  useEffect(() => {
    if (!userId) {
      startupSyncedUserRef.current = null
      setStatus(INITIAL_STATUS)
      return
    }
    void refreshStatus()
  }, [userId, refreshStatus])

  // Sync on startup once per user session when configured
  useEffect(() => {
    if (!userId) return
    if (startupSyncedUserRef.current === userId) return
    if (!status.available || !status.connected) return
    startupSyncedUserRef.current = userId
    if (
      status.config.syncOnStartup &&
      status.state !== 'syncing' &&
      status.state !== 'locked' &&
      status.state !== 'offline' &&
      navigator.onLine
    ) {
      void syncNow(true)
    }
  }, [
    userId,
    status.available,
    status.connected,
    status.config.syncOnStartup,
    status.state,
    syncNow
  ])

  // Poll status ONLY while actively syncing, then refresh library when done
  useEffect(() => {
    const prev = prevStateRef.current
    prevStateRef.current = status.state
    if (prev === 'syncing' && status.state !== 'syncing') {
      if (status.state === 'idle' || status.state === 'conflict') {
        void refreshLibraryAfterSync()
      }
    }
    if (!userId || status.state !== 'syncing') return
    let active = true
    let timerId: number | null = null

    const poll = async () => {
      if (!active) return
      const next = await refreshStatus({ silent: true })
      if (!active) return
      if (next.state === 'syncing') {
        timerId = window.setTimeout(poll, SYNC_POLL_MS)
      }
    }

    timerId = window.setTimeout(poll, SYNC_POLL_MS)
    return () => {
      active = false
      if (timerId !== null) window.clearTimeout(timerId)
    }
  }, [userId, status.state, refreshStatus, refreshLibraryAfterSync])

  // Single auto-sync interval when enabled and connected
  useEffect(() => {
    if (!userId || !status.available || !status.connected || !status.config.autoSync) return
    const intervalMinutes = Math.max(1, Math.min(60, status.config.intervalMinutes || 5))
    const timer = window.setInterval(() => {
      const cur = statusRef.current
      if (
        document.visibilityState === 'visible' &&
        navigator.onLine &&
        saveStateRef.current !== 'saving' &&
        cur.available &&
        cur.connected &&
        cur.state !== 'syncing' &&
        cur.state !== 'locked'
      ) {
        void syncNow(true)
      }
    }, intervalMinutes * 60_000)
    return () => window.clearInterval(timer)
  }, [userId, status.available, status.connected, status.config.autoSync, status.config.intervalMinutes, syncNow])

  // Network online/offline + vault locked listeners
  useEffect(() => {
    if (!userId) return
    const onOffline = () => {
      setStatus((prev) =>
        prev.available && prev.connected && prev.state !== 'locked'
          ? { ...prev, state: 'offline' }
          : prev
      )
    }
    const onOnline = () => {
      void refreshStatus({ silent: true })
    }
    const onVaultLocked = () => {
      setStatus((prev) => (prev.available ? { ...prev, state: 'locked' } : prev))
    }
    window.addEventListener('offline', onOffline)
    window.addEventListener('online', onOnline)
    window.addEventListener('cathub:vault-locked', onVaultLocked)
    return () => {
      window.removeEventListener('offline', onOffline)
      window.removeEventListener('online', onOnline)
      window.removeEventListener('cathub:vault-locked', onVaultLocked)
    }
  }, [userId, refreshStatus])

  const openConflicts = useCallback(() => setConflictsOpen(true), [])
  const closeConflicts = useCallback(() => setConflictsOpen(false), [])

  const value = useMemo<GitHubSyncContextValue>(
    () => ({
      status,
      loading,
      actionBusy,
      conflictsOpen,
      openConflicts,
      closeConflicts,
      refreshStatus,
      syncNow,
      cancelSync,
      updateConfig,
      disconnect,
      refreshLibraryAfterSync
    }),
    [
      status,
      loading,
      actionBusy,
      conflictsOpen,
      openConflicts,
      closeConflicts,
      refreshStatus,
      syncNow,
      cancelSync,
      updateConfig,
      disconnect,
      refreshLibraryAfterSync
    ]
  )

  return <GitHubSyncContext.Provider value={value}>{children}</GitHubSyncContext.Provider>
}

export function useGitHubSync(): GitHubSyncContextValue {
  const ctx = useContext(GitHubSyncContext)
  if (!ctx) {
    throw new Error('useGitHubSync must be used within GitHubSyncProvider')
  }
  return ctx
}

export function useOptionalGitHubSync(): GitHubSyncContextValue | null {
  return useContext(GitHubSyncContext)
}
