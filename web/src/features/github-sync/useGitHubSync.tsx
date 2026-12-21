import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import type { MutableRefObject, ReactNode } from 'react'
import { api, ApiError } from '../../api'
import type { Page } from '../../types'
import { githubSyncAdapter } from './adapter'
import { isGitHubSyncUnavailableError, normalizeGitHubSyncStatus } from './api'
import { extractErrorCode } from './helpers'
import {
  DEFAULT_GITHUB_APP_SETUP,
  DEFAULT_GITHUB_SYNC_CONFIG,
  UNAVAILABLE_GITHUB_SYNC_STATUS
} from './types'
import type {
  GitHubAppConfigMutationResponse,
  GitHubSyncCapabilities,
  GitHubSyncConfig,
  GitHubSyncStatusPayload,
  GitHubTestConnectionResponse
} from './types'

type ProviderProps = {
  userId: string | undefined
  saveState: 'saved' | 'saving' | 'error'
  flushAll: () => Promise<boolean>
  hasUnsaved: (id?: string) => boolean
  clearCache: () => void
  refreshList: () => Promise<void>
  activeIdRef: MutableRefObject<string | null>
  onRefreshedActivePage: (page: Page) => void
  message: (str: string) => void
  onSyncedTick?: (alreadyRefreshedId?: string | null) => void
  children: ReactNode
}

export type GitHubSyncContextValue = {
  status: GitHubSyncStatusPayload
  capabilities: GitHubSyncCapabilities
  paused: boolean
  loading: boolean
  actionBusy: boolean
  conflictsOpen: boolean
  openConflicts: () => void
  closeConflicts: () => void
  refreshStatus: (options?: { silent?: boolean }) => Promise<GitHubSyncStatusPayload>
  syncNow: (silent?: boolean) => Promise<boolean>
  cancelSync: () => Promise<void>
  pauseSync: () => Promise<boolean>
  resumeSync: () => Promise<boolean>
  testConnection: (repository?: string, branch?: string) => Promise<GitHubTestConnectionResponse>
  saveAppConfig: (input: {
    clientId: string
    appSlug: string
  }) => Promise<GitHubAppConfigMutationResponse>
  resetAppConfig: () => Promise<GitHubAppConfigMutationResponse>
  deleteAppConfig: () => Promise<GitHubAppConfigMutationResponse>
  updateConfig: (patch: Partial<GitHubSyncConfig>) => Promise<boolean>
  disconnect: (removeCredentials: boolean) => Promise<boolean>
  refreshLibraryAfterSync: () => Promise<void>
}

const GitHubSyncContext = createContext<GitHubSyncContextValue | null>(null)

const INITIAL_STATUS: GitHubSyncStatusPayload = {
  ...UNAVAILABLE_GITHUB_SYNC_STATUS,
  setup: { ...DEFAULT_GITHUB_APP_SETUP },
  available: false,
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
  const [sessionPaused, setSessionPaused] = useState(false)
  const [loading, setLoading] = useState(false)
  const [actionBusy, setActionBusy] = useState(false)
  const [conflictsOpen, setConflictsOpen] = useState(false)

  const statusRef = useRef(status)
  statusRef.current = status
  const pausedRef = useRef(sessionPaused)
  const resumeAutoSyncRef = useRef(false)
  const saveStateRef = useRef(saveState)
  saveStateRef.current = saveState
  const busyRef = useRef(false)
  const refreshingLibraryRef = useRef<Promise<void> | null>(null)
  const lastObservedSyncAtRef = useRef<string | null>(null)
  const prevStateRef = useRef<GitHubSyncStatusPayload['state']>(INITIAL_STATUS.state)

  const effectivePaused = Boolean(status.connected && (status.paused || sessionPaused))
  pausedRef.current = effectivePaused

  const refreshLibraryAfterSync = useCallback(async () => {
    if (refreshingLibraryRef.current) return refreshingLibraryRef.current
    const run = (async () => {
      clearCache()
      await refreshList()
      let refreshedPrimaryId: string | null = null
      const targetId = activeIdRef.current
      if (targetId && !hasUnsaved(targetId)) {
        const refreshed = await api<{ page: Page }>(`/pages/${encodeURIComponent(targetId)}`).catch(
          () => null
        )
        if (refreshed?.page && activeIdRef.current === refreshed.page.id && !hasUnsaved(targetId)) {
          onRefreshedActivePage(refreshed.page)
          refreshedPrimaryId = refreshed.page.id
        } else if (refreshed === null && activeIdRef.current === targetId) {
          // Avoid duplicate refetch if the open page was deleted remotely (404).
          refreshedPrimaryId = targetId
        }
      }
      onSyncedTick?.(refreshedPrimaryId)
    })()
    refreshingLibraryRef.current = run
    try {
      await run
    } finally {
      if (refreshingLibraryRef.current === run) refreshingLibraryRef.current = null
    }
  }, [clearCache, refreshList, activeIdRef, hasUnsaved, onRefreshedActivePage, onSyncedTick])

  const refreshStatus = useCallback(
    async (options?: { silent?: boolean }): Promise<GitHubSyncStatusPayload> => {
      if (!userId) {
        setStatus(INITIAL_STATUS)
        setSessionPaused(false)
        return INITIAL_STATUS
      }
      if (!options?.silent) setLoading(true)
      try {
        const next = await githubSyncAdapter.getStatus()
        const resolved: GitHubSyncStatusPayload =
          !navigator.onLine && next.available && next.connected && next.state !== 'locked'
            ? { ...next, state: 'offline' }
            : next
        if (!resolved.connected) {
          setSessionPaused(false)
          resumeAutoSyncRef.current = false
        }
        setStatus(resolved)
        return resolved
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') {
          return statusRef.current
        }
        if (isGitHubSyncUnavailableError(err)) {
          const unavailable: GitHubSyncStatusPayload = {
            ...UNAVAILABLE_GITHUB_SYNC_STATUS,
            setup: undefined,
            available: false,
            error: err instanceof Error ? err.message : null,
            errorCode: extractErrorCode(err) || 'UNAVAILABLE'
          }
          setStatus(unavailable)
          return unavailable
        }
        const errMsg =
          err instanceof Error
            ? err.message
            : 'Não foi possível consultar o status da sincronização.'
        const fallback: GitHubSyncStatusPayload = {
          ...statusRef.current,
          state: navigator.onLine ? 'error' : 'offline',
          error: errMsg,
          errorCode: extractErrorCode(err)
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
      if (pausedRef.current && silent) return false
      if (silent && (saveStateRef.current === 'saving' || hasUnsaved())) return false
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

      if (pausedRef.current && !silent) {
        setSessionPaused(false)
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

        const res = await githubSyncAdapter.syncNow()
        const confirmed = res?.status
          ? normalizeGitHubSyncStatus(res.status)
          : await refreshStatus({ silent: true })

        setStatus(confirmed)
        if (confirmed.lastSyncAt) lastObservedSyncAtRef.current = confirmed.lastSyncAt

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
          } else if (confirmed.state === 'partial') {
            message(`Sincronização parcial: ${confirmed.pendingNotes || 0} nota(s) pendente(s).`)
          } else if (confirmed.state === 'idle') {
            message('Sincronização com o GitHub concluída.')
          }
        }
        return true
      } catch (err) {
        if (err instanceof ApiError && err.status === 423) {
          setStatus((prev) => ({
            ...prev,
            state: 'locked',
            error: err.message,
            errorCode: 'LOCKED'
          }))
          if (!silent) message('Cofre bloqueado. Desbloqueie para sincronizar.')
          return false
        }
        const errMsg = err instanceof Error ? err.message : 'Falha ao sincronizar com o GitHub.'
        const errCode = extractErrorCode(err)
        if (errCode) {
          setStatus((prev) => ({ ...prev, errorCode: errCode, error: errMsg }))
        }
        if (!silent) message(errMsg)
        void refreshStatus({ silent: true })
        return false
      } finally {
        busyRef.current = false
        setActionBusy(false)
      }
    },
    [userId, flushAll, hasUnsaved, message, refreshStatus, refreshLibraryAfterSync]
  )

  const cancelSync = useCallback(async () => {
    if (!userId) return
    setActionBusy(true)
    try {
      await githubSyncAdapter.cancelSync()
      await refreshStatus({ silent: true })
      message('Sincronização cancelada.')
    } catch (err) {
      message(err instanceof Error ? err.message : 'Não foi possível cancelar a sincronização.')
    } finally {
      setActionBusy(false)
    }
  }, [userId, refreshStatus, message])

  const pauseSync = useCallback(async (): Promise<boolean> => {
    if (!userId || !statusRef.current.connected) return false
    setActionBusy(true)
    try {
      if (statusRef.current.state === 'syncing') {
        await githubSyncAdapter.cancelSync().catch(() => {})
      }
      if (statusRef.current.config.autoSync) {
        resumeAutoSyncRef.current = true
        await githubSyncAdapter.updateConfig({ autoSync: false })
      } else {
        resumeAutoSyncRef.current = false
      }
      setSessionPaused(true)
      await refreshStatus({ silent: true })
      message('Sincronização pausada. Suas alterações continuam salvas localmente.')
      return true
    } catch (err) {
      message(err instanceof Error ? err.message : 'Não foi possível pausar a sincronização.')
      return false
    } finally {
      setActionBusy(false)
    }
  }, [userId, refreshStatus, message])

  const resumeSync = useCallback(async (): Promise<boolean> => {
    if (!userId || !statusRef.current.connected) return false
    setActionBusy(true)
    try {
      setSessionPaused(false)
      if (resumeAutoSyncRef.current) {
        resumeAutoSyncRef.current = false
        await githubSyncAdapter.updateConfig({ autoSync: true }).catch(() => {})
      }
      await refreshStatus({ silent: true })
      message('Sincronização retomada.')
      return true
    } catch (err) {
      message(err instanceof Error ? err.message : 'Não foi possível retomar a sincronização.')
      return false
    } finally {
      setActionBusy(false)
    }
  }, [userId, refreshStatus, message])

  const testConnection = useCallback(
    async (repository?: string, branch?: string): Promise<GitHubTestConnectionResponse> => {
      const targetRepo = repository || statusRef.current.repository || ''
      const targetBranch = branch || statusRef.current.branch || 'main'
      return githubSyncAdapter.testConnection(targetRepo, targetBranch)
    },
    []
  )

  const saveAppConfig = useCallback(
    async (input: {
      clientId: string
      appSlug: string
    }): Promise<GitHubAppConfigMutationResponse> => {
      setActionBusy(true)
      try {
        const res = await githubSyncAdapter.saveAppConfig(input)
        await refreshStatus({ silent: true })
        return res
      } finally {
        setActionBusy(false)
      }
    },
    [refreshStatus]
  )

  const resetAppConfig = useCallback(async (): Promise<GitHubAppConfigMutationResponse> => {
    setActionBusy(true)
    try {
      const res = await githubSyncAdapter.resetAppConfig()
      setSessionPaused(false)
      await refreshStatus({ silent: true })
      message('Autorização do GitHub App redefinida. Suas notas locais permanecem intactas.')
      return res
    } finally {
      setActionBusy(false)
    }
  }, [refreshStatus, message])

  const deleteAppConfig = useCallback(async (): Promise<GitHubAppConfigMutationResponse> => {
    setActionBusy(true)
    try {
      const res = await githubSyncAdapter.deleteAppConfig()
      setSessionPaused(false)
      await refreshStatus({ silent: true })
      message('Configuração do GitHub App removida deste dispositivo. Seus dados locais foram preservados.')
      return res
    } finally {
      setActionBusy(false)
    }
  }, [refreshStatus, message])

  const updateConfig = useCallback(
    async (patch: Partial<GitHubSyncConfig>): Promise<boolean> => {
      if (!userId) return false
      setActionBusy(true)
      try {
        const res = await githubSyncAdapter.updateConfig(patch)
        if (patch.autoSync === true) {
          setSessionPaused(false)
          resumeAutoSyncRef.current = false
        }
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
        await githubSyncAdapter.disconnect(removeCredentials)
        setSessionPaused(false)
        resumeAutoSyncRef.current = false
        await refreshStatus({ silent: true })
        message('GitHub Sync desconectado. Suas notas locais continuam intactas neste dispositivo.')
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
      lastObservedSyncAtRef.current = null
      setSessionPaused(false)
      setStatus(INITIAL_STATUS)
      return
    }
    void refreshStatus().then((initial) => {
      lastObservedSyncAtRef.current = initial.lastSyncAt
    })
  }, [userId, refreshStatus])

  // Poll status while syncing, and refresh library once when a sync finishes
  // (including background auto-syncs owned by the backend scheduler).
  useEffect(() => {
    const prev = prevStateRef.current
    prevStateRef.current = status.state
    const prevSyncAt = lastObservedSyncAtRef.current
    const syncCompletedInBackground =
      Boolean(status.lastSyncAt) &&
      prevSyncAt !== null &&
      status.lastSyncAt !== prevSyncAt &&
      status.state !== 'syncing'
    if (status.lastSyncAt) lastObservedSyncAtRef.current = status.lastSyncAt

    if (
      (prev === 'syncing' && status.state !== 'syncing') ||
      syncCompletedInBackground
    ) {
      if (status.state === 'idle' || status.state === 'conflict' || status.state === 'partial') {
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
  }, [userId, status.state, status.lastSyncAt, refreshStatus, refreshLibraryAfterSync])

  // Passive status observation when backend auto-sync is enabled.
  // Backend owns the authoritative syncOnStartup and intervalMinutes timers so
  // frontend never triggers redundant overlapping sync jobs.
  useEffect(() => {
    if (!userId || !status.available || !status.connected || !status.config.autoSync || effectivePaused)
      return
    const intervalMinutes = Math.max(1, Math.min(60, status.config.intervalMinutes || 5))
    const observeMs = Math.min(60_000, Math.max(15_000, Math.floor((intervalMinutes * 60_000) / 2)))
    const onVisible = () => {
      if (document.visibilityState === 'visible' && navigator.onLine) {
        void refreshStatus({ silent: true })
      }
    }
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible' && navigator.onLine && statusRef.current.state !== 'syncing') {
        void refreshStatus({ silent: true })
      }
    }, observeMs)
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [
    userId,
    status.available,
    status.connected,
    status.config.autoSync,
    status.config.intervalMinutes,
    effectivePaused,
    refreshStatus
  ])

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
      setStatus((prev) => (prev.available ? { ...prev, state: 'locked', errorCode: 'LOCKED' } : prev))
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

  const effectiveStatus = useMemo<GitHubSyncStatusPayload>(
    () => (effectivePaused ? { ...status, paused: true } : status),
    [status, effectivePaused]
  )

  const value = useMemo<GitHubSyncContextValue>(
    () => ({
      status: effectiveStatus,
      capabilities: githubSyncAdapter.capabilities,
      paused: effectivePaused,
      loading,
      actionBusy,
      conflictsOpen,
      openConflicts,
      closeConflicts,
      refreshStatus,
      syncNow,
      cancelSync,
      pauseSync,
      resumeSync,
      testConnection,
      saveAppConfig,
      resetAppConfig,
      deleteAppConfig,
      updateConfig,
      disconnect,
      refreshLibraryAfterSync
    }),
    [
      effectiveStatus,
      effectivePaused,
      loading,
      actionBusy,
      conflictsOpen,
      openConflicts,
      closeConflicts,
      refreshStatus,
      syncNow,
      cancelSync,
      pauseSync,
      resumeSync,
      testConnection,
      saveAppConfig,
      resetAppConfig,
      deleteAppConfig,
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
