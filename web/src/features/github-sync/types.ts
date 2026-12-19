export type GitHubSyncState =
  | 'disconnected'
  | 'idle'
  | 'syncing'
  | 'offline'
  | 'conflict'
  | 'error'
  | 'locked'

export type GitHubSyncProgress = {
  phase: string
  current: number
  total: number
}

export type GitHubSyncConfig = {
  autoSync: boolean
  intervalMinutes: number
  syncOnStartup: boolean
  syncImages: boolean
  maxImageMb: number
  excludedFolderIds: string[]
}

export type GitHubSyncStatusPayload = {
  available: boolean
  authenticated: boolean
  connected: boolean
  username: string | null
  repository: string | null
  branch: string | null
  state: GitHubSyncState
  lastSyncAt: string | null
  pendingUploads: number
  pendingDownloads: number
  conflicts: number
  progress: GitHubSyncProgress | null
  error: string | null
  config: GitHubSyncConfig
}

export type GitHubAuthStartResponse = {
  sessionId: string
  userCode: string
  verificationUri: string
  expiresIn: number
  interval: number
}

export type GitHubAuthStatusState = 'pending' | 'authorized' | 'expired' | 'denied' | 'error'

export type GitHubAuthStatusResponse = {
  state: GitHubAuthStatusState
  error?: string | null
}

export type GitHubRepository = {
  fullName: string
  private: boolean
  defaultBranch: string
}

export type GitHubRepositoriesResponse = {
  repositories: GitHubRepository[]
  canCreate: boolean
}

export type GitHubPreviewResponse = {
  empty: boolean
  compatible: boolean
  localNotes: number
  remoteNotes: number
  conflicts: number
  warnings: string[]
}

export type GitHubConnectMode = 'initialize' | 'import' | 'merge'

export type GitHubConflictItem = {
  id: string
  title: string
  localUpdatedAt: string | null
  remoteUpdatedAt: string | null
}

export type GitHubConflictResolution = 'local' | 'remote' | 'both'

export type GitHubAttachmentPolicyValue = 'inherit' | 'include' | 'local-only'

export const ALLOWED_SYNC_INTERVALS = [1, 5, 15, 30, 60] as const
export const DEFAULT_IMAGE_MAX_MB = 10
export const MAX_IMAGE_MB_CAP = 25

export const DEFAULT_GITHUB_SYNC_CONFIG: GitHubSyncConfig = {
  autoSync: false,
  intervalMinutes: 5,
  syncOnStartup: true,
  syncImages: true,
  maxImageMb: DEFAULT_IMAGE_MAX_MB,
  excludedFolderIds: []
}

export const UNAVAILABLE_GITHUB_SYNC_STATUS: GitHubSyncStatusPayload = {
  available: false,
  authenticated: false,
  connected: false,
  username: null,
  repository: null,
  branch: null,
  state: 'disconnected',
  lastSyncAt: null,
  pendingUploads: 0,
  pendingDownloads: 0,
  conflicts: 0,
  progress: null,
  error: null,
  config: { ...DEFAULT_GITHUB_SYNC_CONFIG }
}
