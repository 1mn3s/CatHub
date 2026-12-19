import { api, ApiError } from '../../api'
import {
  DEFAULT_GITHUB_SYNC_CONFIG,
  MAX_IMAGE_MB_CAP,
  UNAVAILABLE_GITHUB_SYNC_STATUS
} from './types'
import type {
  GitHubAttachmentPolicyValue,
  GitHubAuthStartResponse,
  GitHubAuthStatusResponse,
  GitHubConflictItem,
  GitHubConflictResolution,
  GitHubConnectMode,
  GitHubPreviewResponse,
  GitHubRepositoriesResponse,
  GitHubRepository,
  GitHubSyncConfig,
  GitHubSyncStatusPayload
} from './types'

export function isGitHubSyncUnavailableError(error: unknown): boolean {
  if (error instanceof ApiError) {
    if ([404, 501, 503].includes(error.status)) return true
    const code = typeof error.data?.code === 'string' ? error.data.code : ''
    if (code === 'GITHUB_SYNC_UNAVAILABLE' || code === 'UNAVAILABLE' || code === 'NOT_CONFIGURED') {
      return true
    }
  }
  return false
}

export function normalizeGitHubSyncStatus(
  raw: Partial<GitHubSyncStatusPayload> | null | undefined
): GitHubSyncStatusPayload {
  if (!raw || typeof raw !== 'object') {
    return { ...UNAVAILABLE_GITHUB_SYNC_STATUS, config: { ...DEFAULT_GITHUB_SYNC_CONFIG } }
  }
  const rawCfg = (raw.config && typeof raw.config === 'object' ? raw.config : {}) as Partial<GitHubSyncConfig>
  const maxImageRaw = Number(rawCfg.maxImageMb)
  const intervalRaw = Number(rawCfg.intervalMinutes)
  return {
    available: raw.available !== false,
    authenticated: Boolean(raw.authenticated),
    connected: Boolean(raw.connected),
    username: typeof raw.username === 'string' && raw.username ? raw.username : null,
    repository: typeof raw.repository === 'string' && raw.repository ? raw.repository : null,
    branch: typeof raw.branch === 'string' && raw.branch ? raw.branch : null,
    state: raw.state ?? (raw.connected ? 'idle' : 'disconnected'),
    lastSyncAt: typeof raw.lastSyncAt === 'string' && raw.lastSyncAt ? raw.lastSyncAt : null,
    pendingUploads: Math.max(0, Number(raw.pendingUploads) || 0),
    pendingDownloads: Math.max(0, Number(raw.pendingDownloads) || 0),
    conflicts: Math.max(0, Number(raw.conflicts) || 0),
    progress:
      raw.progress &&
      typeof raw.progress === 'object' &&
      typeof raw.progress.phase === 'string' &&
      Number.isFinite(raw.progress.current) &&
      Number.isFinite(raw.progress.total)
        ? {
            phase: raw.progress.phase,
            current: Math.max(0, raw.progress.current),
            total: Math.max(0, raw.progress.total)
          }
        : null,
    error: typeof raw.error === 'string' && raw.error ? raw.error : null,
    config: {
      autoSync: Boolean(rawCfg.autoSync),
      intervalMinutes:
        Number.isFinite(intervalRaw) && intervalRaw >= 1
          ? Math.min(60, Math.round(intervalRaw))
          : DEFAULT_GITHUB_SYNC_CONFIG.intervalMinutes,
      syncOnStartup:
        typeof rawCfg.syncOnStartup === 'boolean'
          ? rawCfg.syncOnStartup
          : DEFAULT_GITHUB_SYNC_CONFIG.syncOnStartup,
      syncImages:
        typeof rawCfg.syncImages === 'boolean'
          ? rawCfg.syncImages
          : DEFAULT_GITHUB_SYNC_CONFIG.syncImages,
      maxImageMb:
        Number.isFinite(maxImageRaw) && maxImageRaw >= 1
          ? Math.min(MAX_IMAGE_MB_CAP, Math.round(maxImageRaw))
          : DEFAULT_GITHUB_SYNC_CONFIG.maxImageMb,
      excludedFolderIds: Array.isArray(rawCfg.excludedFolderIds)
        ? rawCfg.excludedFolderIds.filter((id): id is string => typeof id === 'string' && id.length > 0)
        : []
    }
  }
}

export async function getGitHubSyncStatus(
  signal?: AbortSignal
): Promise<GitHubSyncStatusPayload> {
  try {
    const res = await api<GitHubSyncStatusPayload>('/github-sync/status', { signal })
    return normalizeGitHubSyncStatus(res)
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') throw err
    if (err instanceof ApiError && err.status === 423) {
      return {
        ...UNAVAILABLE_GITHUB_SYNC_STATUS,
        available: true,
        state: 'locked',
        error: err.message
      }
    }
    if (isGitHubSyncUnavailableError(err)) {
      return {
        ...UNAVAILABLE_GITHUB_SYNC_STATUS,
        available: false,
        error: err instanceof Error ? err.message : null
      }
    }
    throw err
  }
}

export function startGitHubAuth(): Promise<GitHubAuthStartResponse> {
  return api<GitHubAuthStartResponse>('/github-sync/auth/start', { method: 'POST' })
}

export function pollGitHubAuthStatus(
  sessionId: string,
  signal?: AbortSignal
): Promise<GitHubAuthStatusResponse> {
  return api<GitHubAuthStatusResponse>(
    `/github-sync/auth/status?sessionId=${encodeURIComponent(sessionId)}`,
    { signal, cache: 'no-store' }
  )
}

export function cancelGitHubAuth(sessionId: string): Promise<{ ok: boolean }> {
  return api<{ ok: boolean }>('/github-sync/auth/cancel', {
    method: 'POST',
    body: JSON.stringify({ sessionId })
  })
}

export async function listGitHubRepositories(
  signal?: AbortSignal
): Promise<GitHubRepositoriesResponse> {
  const res = await api<GitHubRepositoriesResponse>('/github-sync/repositories', { signal })
  return {
    repositories: (Array.isArray(res.repositories) ? res.repositories : []).filter(
      (repo) => repo && repo.private === true && typeof repo.fullName === 'string'
    ),
    canCreate: Boolean(res.canCreate)
  }
}

export function createGitHubRepository(name: string): Promise<GitHubRepository | { repository: GitHubRepository }> {
  return api<GitHubRepository | { repository: GitHubRepository }>('/github-sync/repositories', {
    method: 'POST',
    body: JSON.stringify({ name })
  })
}

export function previewGitHubRepository(
  repository: string,
  branch: string,
  signal?: AbortSignal
): Promise<GitHubPreviewResponse> {
  return api<GitHubPreviewResponse>('/github-sync/preview', {
    method: 'POST',
    signal,
    body: JSON.stringify({ repository, branch })
  })
}

export function connectGitHubRepository(
  repository: string,
  branch: string,
  mode: GitHubConnectMode
): Promise<{ ok: boolean }> {
  return api<{ ok: boolean }>('/github-sync/connect', {
    method: 'POST',
    body: JSON.stringify({ repository, branch, mode })
  })
}

export function updateGitHubSyncConfig(
  patch: Partial<GitHubSyncConfig>
): Promise<{ ok?: boolean; config?: GitHubSyncConfig }> {
  return api<{ ok?: boolean; config?: GitHubSyncConfig }>('/github-sync/config', {
    method: 'PUT',
    body: JSON.stringify(patch)
  })
}

export function triggerGitHubSyncNow(): Promise<{ ok?: boolean; status?: GitHubSyncStatusPayload }> {
  return api<{ ok?: boolean; status?: GitHubSyncStatusPayload }>('/github-sync/now', {
    method: 'POST'
  })
}

export function cancelGitHubSync(): Promise<{ ok: boolean }> {
  return api<{ ok: boolean }>('/github-sync/cancel', { method: 'POST' })
}

export function listGitHubConflicts(
  signal?: AbortSignal
): Promise<{ conflicts: GitHubConflictItem[] }> {
  return api<{ conflicts: GitHubConflictItem[] }>('/github-sync/conflicts', { signal })
}

export function resolveGitHubConflict(
  id: string,
  resolution: GitHubConflictResolution
): Promise<{ ok: boolean }> {
  return api<{ ok: boolean }>(`/github-sync/conflicts/${encodeURIComponent(id)}/resolve`, {
    method: 'POST',
    body: JSON.stringify({ resolution })
  })
}

export function getAttachmentSyncPolicy(
  attachmentId: string,
  signal?: AbortSignal
): Promise<{ policy: GitHubAttachmentPolicyValue }> {
  return api<{ policy: GitHubAttachmentPolicyValue }>(
    `/github-sync/attachments/${encodeURIComponent(attachmentId)}/policy`,
    { signal }
  )
}

export function setAttachmentSyncPolicy(
  attachmentId: string,
  policy: GitHubAttachmentPolicyValue
): Promise<{ ok?: boolean; policy?: GitHubAttachmentPolicyValue }> {
  return api<{ ok?: boolean; policy?: GitHubAttachmentPolicyValue }>(
    `/github-sync/attachments/${encodeURIComponent(attachmentId)}/policy`,
    {
      method: 'PUT',
      body: JSON.stringify({ policy })
    }
  )
}

export function disconnectGitHubSync(removeCredentials: boolean): Promise<{ ok: boolean }> {
  return api<{ ok: boolean }>('/github-sync/disconnect', {
    method: 'POST',
    body: JSON.stringify({ removeCredentials })
  })
}

const UPLOAD_ID_RE = /^\/api\/uploads\/([a-z0-9_-]{4,100})(?:\?.*)?$/i
const ASSET_ID_RE = /^\/api\/workspace\/assets\/([a-z0-9_-]{4,100})(?:\?.*)?$/i

export function extractAttachmentIdFromSrc(src: string | null | undefined): string | null {
  if (typeof src !== 'string') return null
  const trimmed = src.trim()
  const upload = UPLOAD_ID_RE.exec(trimmed)
  if (upload) return upload[1]
  const asset = ASSET_ID_RE.exec(trimmed)
  if (asset) return asset[1]
  return null
}

export function isLocalOnlyMediaUrl(src: string | null | undefined): boolean {
  if (typeof src !== 'string') return false
  return UPLOAD_ID_RE.test(src.trim()) || ASSET_ID_RE.test(src.trim())
}
