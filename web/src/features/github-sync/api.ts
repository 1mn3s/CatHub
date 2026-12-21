import { api, ApiError } from '../../api'
import {
  DEFAULT_GITHUB_APP_SETUP,
  DEFAULT_GITHUB_SYNC_CONFIG,
  GITHUB_CREATE_APP_URL,
  GITHUB_CREATE_REPO_URL,
  GITHUB_MANAGE_APPS_URL,
  MAX_IMAGE_MB_CAP,
  UNAVAILABLE_GITHUB_SYNC_STATUS
} from './types'
import type {
  GitHubAppConfigMutationResponse,
  GitHubAppSetup,
  GitHubAttachmentPolicyValue,
  GitHubAuthStartResponse,
  GitHubAuthStatusResponse,
  GitHubConflictItem,
  GitHubConflictResolution,
  GitHubConnectMode,
  GitHubPreviewResponse,
  GitHubProfileChangeResponse,
  GitHubProfilesResponse,
  GitHubRepositoriesResponse,
  GitHubRepository,
  GitHubSyncConfig,
  GitHubStorageDiagnostics,
  GitHubSyncStatusPayload,
  GitHubTestConnectionResponse
} from './types'

export function isGitHubSyncUnavailableError(error: unknown): boolean {
  if (error instanceof ApiError) {
    if ([404, 501, 503].includes(error.status)) return true
    const code = typeof error.data?.code === 'string' ? error.data.code : ''
    if (
      code === 'GITHUB_SYNC_UNAVAILABLE' ||
      code === 'UNAVAILABLE' ||
      code === 'NOT_CONFIGURED' ||
      code === 'LOCAL_ONLY'
    ) {
      return true
    }
  }
  return false
}

export function normalizeGitHubAppSetup(
  raw: Partial<GitHubAppSetup> | null | undefined
): GitHubAppSetup {
  if (!raw || typeof raw !== 'object') {
    return { ...DEFAULT_GITHUB_APP_SETUP }
  }
  return {
    mode: 'byoa',
    configured: Boolean(raw.configured),
    clientId: typeof raw.clientId === 'string' ? raw.clientId : '',
    appSlug: typeof raw.appSlug === 'string' ? raw.appSlug : '',
    updatedAt: typeof raw.updatedAt === 'string' && raw.updatedAt ? raw.updatedAt : null,
    createAppUrl:
      typeof raw.createAppUrl === 'string' && raw.createAppUrl
        ? raw.createAppUrl
        : GITHUB_CREATE_APP_URL,
    manageAppsUrl:
      typeof raw.manageAppsUrl === 'string' && raw.manageAppsUrl
        ? raw.manageAppsUrl
        : GITHUB_MANAGE_APPS_URL,
    createRepositoryUrl:
      typeof raw.createRepositoryUrl === 'string' && raw.createRepositoryUrl
        ? raw.createRepositoryUrl
        : GITHUB_CREATE_REPO_URL,
    installationUrl:
      typeof raw.installationUrl === 'string' && raw.installationUrl ? raw.installationUrl : null,
    requirements: raw.requirements,
    steps: Array.isArray(raw.steps) ? raw.steps : undefined
  }
}

export function normalizeGitHubSyncStatus(
  raw: Partial<GitHubSyncStatusPayload> | null | undefined
): GitHubSyncStatusPayload {
  if (!raw || typeof raw !== 'object') {
    return {
      ...UNAVAILABLE_GITHUB_SYNC_STATUS,
      setup: { ...DEFAULT_GITHUB_APP_SETUP },
      config: { ...DEFAULT_GITHUB_SYNC_CONFIG }
    }
  }
  const rawCfg = (raw.config && typeof raw.config === 'object' ? raw.config : {}) as Partial<GitHubSyncConfig>
  const maxImageRaw = Number(rawCfg.maxImageMb)
  const intervalRaw = Number(rawCfg.intervalMinutes)
  return {
    setup: raw.setup ? normalizeGitHubAppSetup(raw.setup) : undefined,
    available: raw.available !== false,
    authenticated: Boolean(raw.authenticated),
    connected: Boolean(raw.connected),
    username: typeof raw.username === 'string' && raw.username ? raw.username : null,
    avatarUrl: typeof raw.avatarUrl === 'string' && raw.avatarUrl ? raw.avatarUrl : null,
    repository: typeof raw.repository === 'string' && raw.repository ? raw.repository : null,
    branch: typeof raw.branch === 'string' && raw.branch ? raw.branch : null,
    state: raw.state ?? (raw.connected ? 'idle' : 'disconnected'),
    paused: Boolean(raw.paused),
    lastSyncAt: typeof raw.lastSyncAt === 'string' && raw.lastSyncAt ? raw.lastSyncAt : null,
    pendingUploads: Math.max(0, Number(raw.pendingUploads) || 0),
    pendingDownloads: Math.max(0, Number(raw.pendingDownloads) || 0),
    partial: Boolean(raw.partial),
    syncedNotes: Math.max(0, Number(raw.syncedNotes) || 0),
    pendingNotes: Math.max(0, Number(raw.pendingNotes) || 0),
    noteIssues: Array.isArray(raw.noteIssues) ? raw.noteIssues : [],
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
    errorCode: typeof raw.errorCode === 'string' && raw.errorCode ? raw.errorCode : null,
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
      maxAttachmentsTotalMb:
        typeof rawCfg.maxAttachmentsTotalMb === 'number' && Number.isFinite(rawCfg.maxAttachmentsTotalMb)
          ? rawCfg.maxAttachmentsTotalMb
          : undefined,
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
        error: err.message,
        errorCode: 'LOCKED'
      }
    }
    if (isGitHubSyncUnavailableError(err)) {
      return {
        ...UNAVAILABLE_GITHUB_SYNC_STATUS,
        setup: undefined,
        available: false,
        error: err instanceof Error ? err.message : null,
        errorCode: err instanceof ApiError && typeof err.data?.code === 'string' ? err.data.code : 'UNAVAILABLE'
      }
    }
    throw err
  }
}

export function getGitHubStorageDiagnostics(signal?: AbortSignal) {
  return api<GitHubStorageDiagnostics>('/github-sync/diagnostics', { signal })
}
export function reprocessGitHubNote(id: string) {
  return api<{ok: true}>(`/github-sync/notes/${encodeURIComponent(id)}/reprocess`, { method: 'POST' })
}

export async function getGitHubAppSetup(signal?: AbortSignal): Promise<GitHubAppSetup> {
  const res = await api<GitHubAppSetup>('/github-sync/app', { signal })
  return normalizeGitHubAppSetup(res)
}

export async function saveGitHubAppConfig(input: {
  clientId: string
  appSlug: string
}): Promise<GitHubAppConfigMutationResponse> {
  const res = await api<GitHubAppConfigMutationResponse>('/github-sync/app', {
    method: 'PUT',
    body: JSON.stringify({ clientId: input.clientId, appSlug: input.appSlug })
  })
  return {
    ...res,
    setup: normalizeGitHubAppSetup(res.setup)
  }
}

export async function resetGitHubAppConfig(): Promise<GitHubAppConfigMutationResponse> {
  const res = await api<GitHubAppConfigMutationResponse>('/github-sync/app/reset', {
    method: 'POST'
  })
  return {
    ...res,
    setup: normalizeGitHubAppSetup(res.setup)
  }
}

export async function deleteGitHubAppConfig(): Promise<GitHubAppConfigMutationResponse> {
  const res = await api<GitHubAppConfigMutationResponse>('/github-sync/app', {
    method: 'DELETE'
  })
  return {
    ...res,
    setup: normalizeGitHubAppSetup(res.setup)
  }
}

export function listGitHubProfiles(signal?: AbortSignal): Promise<GitHubProfilesResponse> {
  return api<GitHubProfilesResponse>('/github-sync/profiles', { signal })
}

export function createGitHubProfile(): Promise<GitHubProfileChangeResponse> {
  return api<GitHubProfileChangeResponse>('/github-sync/profiles', { method: 'POST' })
}

export function selectGitHubProfile(profileId: string): Promise<GitHubProfileChangeResponse> {
  return api<GitHubProfileChangeResponse>('/github-sync/profiles/select', {
    method: 'POST',
    body: JSON.stringify({ profileId })
  })
}

export function testGitHubConnection(
  repository: string,
  branch = 'main',
  signal?: AbortSignal
): Promise<GitHubTestConnectionResponse> {
  return api<GitHubTestConnectionResponse>('/github-sync/test-connection', {
    method: 'POST',
    signal,
    body: JSON.stringify({ repository, branch })
  })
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
  const rawList = Array.isArray(res.repositories) ? res.repositories : []
  return {
    repositories: rawList.filter((repo) => repo && typeof repo.fullName === 'string'),
    canCreate: Boolean(res.canCreate)
  }
}

export function createGitHubRepository(
  name: string
): Promise<GitHubRepository | { repository: GitHubRepository }> {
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
