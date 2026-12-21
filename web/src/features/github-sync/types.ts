export type GitHubSyncState =
  | 'disconnected'
  | 'idle'
  | 'syncing'
  | 'partial'
  | 'offline'
  | 'conflict'
  | 'error'
  | 'locked'

export type GitHubSyncUiTone =
  | 'local'
  | 'synced'
  | 'syncing'
  | 'pending'
  | 'offline'
  | 'paused'
  | 'conflict'
  | 'auth-error'
  | 'sync-error'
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
  maxAttachmentsTotalMb?: number
  excludedFolderIds: string[]
}

export type GitHubAppRequirements = {
  contents: string
  metadata: string
  webhooks: boolean
  deviceFlow: boolean
  expiringTokens: boolean
  installation: string
  repositorySelection: string
  privateRepository: boolean
}

export type GitHubAppSetup = {
  mode: 'byoa'
  configured: boolean
  clientId: string
  appSlug: string
  updatedAt: string | null
  createAppUrl: string
  manageAppsUrl: string
  createRepositoryUrl: string
  installationUrl: string | null
  requirements?: GitHubAppRequirements
  steps?: string[]
}

export type GitHubAppConfigMutationResponse = {
  ok: boolean
  changed: boolean
  setup: GitHubAppSetup
  reauthorizationRequired: boolean
}

export type GitHubProfileItem = {
  id: string
  username: string
  accountId: string | null
  login: string | null
}

export type GitHubProfilesResponse = {
  activeProfileId: string
  profiles: GitHubProfileItem[]
}

export type GitHubProfileChangeResponse = {
  ok: boolean
  profileChanged: boolean
  profileId: string
  reloadRequired: boolean
}

export type GitHubSyncStatusPayload = {
  setup?: GitHubAppSetup
  available: boolean
  authenticated: boolean
  connected: boolean
  username: string | null
  avatarUrl?: string | null
  repository: string | null
  branch: string | null
  state: GitHubSyncState
  paused?: boolean
  lastSyncAt: string | null
  pendingUploads: number
  pendingDownloads: number
  partial?: boolean
  syncedNotes?: number
  pendingNotes?: number
  noteIssues?: Array<{ id: string; state: 'TOO_LARGE' | 'FAILED' | 'PENDING'; code: string; message: string }>
  conflicts: number
  progress: GitHubSyncProgress | null
  error: string | null
  errorCode?: string | null
  config: GitHubSyncConfig
}

export type GitHubStorageDiagnostics = {
  readOnly: true
  totalNotes: number
  rawBytes: number
  notes: Array<{
    id: string; title: string; path: string[]; rawBytes: number; estimatedWireBytes: number | null
    embeddedImages: number; embeddedBytes: number; duplicateImages: number
    detectedDataUrls: number; embeddedEncodedBytes: number; unsupportedDataUrls: number
    attachments: number; localOnlyPlaceholders: number; locked: boolean
    state: 'SYNCED' | 'PENDING' | 'LOCAL_ONLY' | 'TOO_LARGE' | 'FAILED'
    code: string | null; message: string | null
  }>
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
  profileChanged?: boolean
  error?: string | null
  code?: string | null
}

export type GitHubRepository = {
  fullName: string
  private: boolean
  defaultBranch: string
  permissions?: {
    contents?: string
    metadata?: string
  }
  state?: string | null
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

export type GitHubTestConnectionResponse = {
  ok: boolean
  repository: string
  repositoryId: string
  private: boolean
  branch: string
  permissions: {
    contents: string
    metadata: string
  }
  writeTestPerformed: boolean
  preview: GitHubPreviewResponse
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

/**
 * Planned backend contract for sync history (not yet exposed by server routes).
 * Isolated in adapter.ts until the backend endpoint is added.
 */
export type GitHubSyncHistoryEntry = {
  id: string
  at: string
  status: 'ok' | 'error' | 'conflict'
  summary: string
  uploaded?: number
  downloaded?: number
}

export type GitHubSyncCapabilities = {
  byoaAppConfig: boolean
  profiles: boolean
  testConnection: boolean
  deviceFlow: boolean
  conflicts: boolean
  syncHistory: boolean
  dedicatedPause: boolean
  avatarFromBackend: boolean
}

export const ALLOWED_SYNC_INTERVALS = [1, 5, 15, 30, 60] as const
export const DEFAULT_IMAGE_MAX_MB = 10
export const MAX_IMAGE_MB_CAP = 25

export const GITHUB_CREATE_APP_URL = 'https://github.com/settings/apps/new'
export const GITHUB_MANAGE_APPS_URL = 'https://github.com/settings/apps'
export const GITHUB_MANAGE_INSTALLATIONS_URL = 'https://github.com/settings/installations'
export const GITHUB_CREATE_REPO_URL = 'https://github.com/new'
export const CATHUB_HOMEPAGE_URL = 'https://cathub-downloads.vercel.app/'
export const CATHUB_SUGGESTED_DESCRIPTION =
  'Personal GitHub integration for CatHub. Private, local-first knowledge management and synchronization.'
export const CATHUB_SUGGESTED_REPO_NAME = 'cathub-vault'

export const DEFAULT_GITHUB_SYNC_CONFIG: GitHubSyncConfig = {
  autoSync: false,
  intervalMinutes: 5,
  syncOnStartup: true,
  syncImages: true,
  maxImageMb: DEFAULT_IMAGE_MAX_MB,
  excludedFolderIds: []
}

export const DEFAULT_GITHUB_APP_SETUP: GitHubAppSetup = {
  mode: 'byoa',
  configured: false,
  clientId: '',
  appSlug: '',
  updatedAt: null,
  createAppUrl: GITHUB_CREATE_APP_URL,
  manageAppsUrl: GITHUB_MANAGE_APPS_URL,
  createRepositoryUrl: GITHUB_CREATE_REPO_URL,
  installationUrl: null
}

export const UNAVAILABLE_GITHUB_SYNC_STATUS: GitHubSyncStatusPayload = {
  setup: { ...DEFAULT_GITHUB_APP_SETUP },
  available: false,
  authenticated: false,
  connected: false,
  username: null,
  avatarUrl: null,
  repository: null,
  branch: null,
  state: 'disconnected',
  paused: false,
  lastSyncAt: null,
  pendingUploads: 0,
  pendingDownloads: 0,
  conflicts: 0,
  progress: null,
  error: null,
  errorCode: null,
  config: { ...DEFAULT_GITHUB_SYNC_CONFIG }
}
