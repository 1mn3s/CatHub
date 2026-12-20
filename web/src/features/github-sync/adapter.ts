import {
  cancelGitHubAuth,
  cancelGitHubSync,
  connectGitHubRepository,
  createGitHubProfile,
  deleteGitHubAppConfig,
  disconnectGitHubSync,
  getAttachmentSyncPolicy,
  getGitHubAppSetup,
  getGitHubSyncStatus,
  listGitHubConflicts,
  listGitHubProfiles,
  listGitHubRepositories,
  pollGitHubAuthStatus,
  previewGitHubRepository,
  resetGitHubAppConfig,
  resolveGitHubConflict,
  saveGitHubAppConfig,
  selectGitHubProfile,
  setAttachmentSyncPolicy,
  startGitHubAuth,
  testGitHubConnection,
  triggerGitHubSyncNow,
  updateGitHubSyncConfig
} from './api'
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
  GitHubSyncCapabilities,
  GitHubSyncConfig,
  GitHubSyncHistoryEntry,
  GitHubSyncStatusPayload,
  GitHubTestConnectionResponse
} from './types'

/**
 * Frontend adapter isolating every backend contract for GitHub Sync BYOA.
 *
 * Integrated backend endpoints:
 * - GET    /api/github-sync/status
 * - GET    /api/github-sync/app
 * - PUT    /api/github-sync/app
 * - POST   /api/github-sync/app/reset
 * - DELETE /api/github-sync/app
 * - GET    /api/github-sync/profiles
 * - POST   /api/github-sync/profiles
 * - POST   /api/github-sync/profiles/select
 * - POST   /api/github-sync/test-connection
 * - POST   /api/github-sync/auth/start
 * - GET    /api/github-sync/auth/status?sessionId=...
 * - POST   /api/github-sync/auth/cancel
 * - GET    /api/github-sync/repositories
 * - POST   /api/github-sync/preview
 * - POST   /api/github-sync/connect
 * - PUT    /api/github-sync/config
 * - POST   /api/github-sync/now
 * - POST   /api/github-sync/cancel
 * - GET    /api/github-sync/conflicts
 * - POST   /api/github-sync/conflicts/:id/resolve
 * - GET    /api/github-sync/attachments/:id/policy
 * - PUT    /api/github-sync/attachments/:id/policy
 * - POST   /api/github-sync/disconnect
 *
 * Pending/optional backend contracts (clearly flagged in `capabilities` and never faked):
 * - GET    /api/github-sync/history   -> { entries: GitHubSyncHistoryEntry[] }
 * - POST   /api/github-sync/pause     -> { ok: boolean, paused: boolean }
 * - POST   /api/github-sync/resume    -> { ok: boolean, paused: boolean }
 * - Optional `avatarUrl` on GET /api/github-sync/status
 * - Optional `permissions` / `state` metadata per repo on GET /api/github-sync/repositories
 */
export interface GitHubSyncAdapter {
  readonly capabilities: GitHubSyncCapabilities
  getStatus(signal?: AbortSignal): Promise<GitHubSyncStatusPayload>
  getAppSetup(signal?: AbortSignal): Promise<GitHubAppSetup>
  saveAppConfig(input: { clientId: string; appSlug: string }): Promise<GitHubAppConfigMutationResponse>
  resetAppConfig(): Promise<GitHubAppConfigMutationResponse>
  deleteAppConfig(): Promise<GitHubAppConfigMutationResponse>
  listProfiles(signal?: AbortSignal): Promise<GitHubProfilesResponse>
  createProfile(): Promise<GitHubProfileChangeResponse>
  selectProfile(profileId: string): Promise<GitHubProfileChangeResponse>
  testConnection(
    repository: string,
    branch?: string,
    signal?: AbortSignal
  ): Promise<GitHubTestConnectionResponse>
  startAuth(): Promise<GitHubAuthStartResponse>
  pollAuthStatus(sessionId: string, signal?: AbortSignal): Promise<GitHubAuthStatusResponse>
  cancelAuth(sessionId: string): Promise<{ ok: boolean }>
  listRepositories(signal?: AbortSignal): Promise<GitHubRepositoriesResponse>
  previewRepository(
    repository: string,
    branch: string,
    signal?: AbortSignal
  ): Promise<GitHubPreviewResponse>
  connectRepository(
    repository: string,
    branch: string,
    mode: GitHubConnectMode
  ): Promise<{ ok: boolean }>
  updateConfig(patch: Partial<GitHubSyncConfig>): Promise<{ ok?: boolean; config?: GitHubSyncConfig }>
  syncNow(): Promise<{ ok?: boolean; status?: GitHubSyncStatusPayload }>
  cancelSync(): Promise<{ ok: boolean }>
  listConflicts(signal?: AbortSignal): Promise<{ conflicts: GitHubConflictItem[] }>
  resolveConflict(id: string, resolution: GitHubConflictResolution): Promise<{ ok: boolean }>
  disconnect(removeCredentials: boolean): Promise<{ ok: boolean }>
  getAttachmentPolicy(
    attachmentId: string,
    signal?: AbortSignal
  ): Promise<{ policy: GitHubAttachmentPolicyValue }>
  setAttachmentPolicy(
    attachmentId: string,
    policy: GitHubAttachmentPolicyValue
  ): Promise<{ ok?: boolean; policy?: GitHubAttachmentPolicyValue }>
  /**
   * Returns `{ supported: false, entries: [] }` until GET /api/github-sync/history exists.
   * Never fabricates history entries in production.
   */
  getSyncHistory(
    signal?: AbortSignal
  ): Promise<{ supported: boolean; entries: GitHubSyncHistoryEntry[] }>
}

export const DEFAULT_GITHUB_SYNC_CAPABILITIES: GitHubSyncCapabilities = {
  byoaAppConfig: true,
  profiles: true,
  testConnection: true,
  deviceFlow: true,
  conflicts: true,
  syncHistory: false,
  dedicatedPause: false,
  avatarFromBackend: false
}

export const githubSyncAdapter: GitHubSyncAdapter = {
  capabilities: DEFAULT_GITHUB_SYNC_CAPABILITIES,
  getStatus: getGitHubSyncStatus,
  getAppSetup: getGitHubAppSetup,
  saveAppConfig: saveGitHubAppConfig,
  resetAppConfig: resetGitHubAppConfig,
  deleteAppConfig: deleteGitHubAppConfig,
  listProfiles: listGitHubProfiles,
  createProfile: createGitHubProfile,
  selectProfile: selectGitHubProfile,
  testConnection: testGitHubConnection,
  startAuth: startGitHubAuth,
  pollAuthStatus: pollGitHubAuthStatus,
  cancelAuth: cancelGitHubAuth,
  listRepositories: listGitHubRepositories,
  previewRepository: previewGitHubRepository,
  connectRepository: connectGitHubRepository,
  updateConfig: updateGitHubSyncConfig,
  syncNow: triggerGitHubSyncNow,
  cancelSync: cancelGitHubSync,
  listConflicts: listGitHubConflicts,
  resolveConflict: resolveGitHubConflict,
  disconnect: disconnectGitHubSync,
  getAttachmentPolicy: getAttachmentSyncPolicy,
  setAttachmentPolicy: setAttachmentSyncPolicy,
  async getSyncHistory() {
    return { supported: false, entries: [] }
  }
}
