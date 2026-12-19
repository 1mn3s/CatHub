import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import test from 'node:test'
import { ApiError } from '../../api'
import {
  extractAttachmentIdFromSrc,
  isGitHubSyncUnavailableError,
  isLocalOnlyMediaUrl,
  normalizeGitHubSyncStatus
} from './api'
import { ENABLE_LEGACY_SYNC_PROVIDERS } from './flags'
import { getAvailableConnectModes } from './GitHubRepositoryPicker'
import { describeGitHubSyncState, formatSyncProgress } from './GitHubSyncStatus'
import { formatLocalFileSize, inferMediaDisplayName } from './GitHubUnavailableMedia'
import { DEFAULT_GITHUB_SYNC_CONFIG, MAX_IMAGE_MB_CAP } from './types'
import type { GitHubSyncStatusPayload } from './types'

function makeStatus(overrides: Partial<GitHubSyncStatusPayload> = {}): GitHubSyncStatusPayload {
  return {
    available: true,
    authenticated: true,
    connected: true,
    username: 'lucas',
    repository: 'lucas/CatHub-Vault',
    branch: 'main',
    state: 'idle',
    lastSyncAt: '2026-12-19T14:30:00.000Z',
    pendingUploads: 0,
    pendingDownloads: 0,
    conflicts: 0,
    progress: null,
    error: null,
    config: { ...DEFAULT_GITHUB_SYNC_CONFIG },
    ...overrides
  }
}

test('normalizeGitHubSyncStatus clamps limits and preserves defaults', () => {
  const normalized = normalizeGitHubSyncStatus({
    available: true,
    authenticated: true,
    connected: true,
    username: 'octocat',
    repository: 'octocat/CatHub-Vault',
    pendingUploads: -3,
    pendingDownloads: 4,
    conflicts: -1,
    config: {
      autoSync: true,
      intervalMinutes: 120,
      syncOnStartup: false,
      syncImages: true,
      maxImageMb: 99,
      excludedFolderIds: ['folder-1', '', 'folder-2']
    }
  })

  assert.equal(normalized.pendingUploads, 0)
  assert.equal(normalized.pendingDownloads, 4)
  assert.equal(normalized.conflicts, 0)
  assert.equal(normalized.config.intervalMinutes, 60)
  assert.equal(normalized.config.maxImageMb, MAX_IMAGE_MB_CAP)
  assert.deepEqual(normalized.config.excludedFolderIds, ['folder-1', 'folder-2'])
})

test('describeGitHubSyncState covers all 8 required states and unavailable mode', () => {
  assert.equal(
    describeGitHubSyncState(makeStatus({ available: false })).compactLabel,
    'Indisponível'
  )
  assert.equal(
    describeGitHubSyncState(makeStatus({ connected: false, state: 'disconnected' })).label,
    'Desconectado'
  )
  assert.equal(describeGitHubSyncState(makeStatus({ state: 'idle' })).label, 'Sincronizado')
  assert.match(
    describeGitHubSyncState(makeStatus({ state: 'idle', pendingUploads: 2, pendingDownloads: 1 }))
      .label,
    /Alterações pendentes \(3\)/
  )
  assert.equal(
    describeGitHubSyncState(
      makeStatus({
        state: 'syncing',
        progress: { phase: 'upload', current: 3, total: 10 }
      })
    ).label,
    'Sincronizando · Enviando (3/10)'
  )
  assert.equal(describeGitHubSyncState(makeStatus({ state: 'offline' })).label, 'Offline')
  assert.equal(
    describeGitHubSyncState(makeStatus({ state: 'conflict', conflicts: 2 })).label,
    'Conflitos (2)'
  )
  assert.equal(
    describeGitHubSyncState(makeStatus({ state: 'error', error: 'Falha na rede' })).label,
    'Erro na sincronização'
  )
  assert.equal(describeGitHubSyncState(makeStatus({ state: 'locked' })).label, 'Cofre bloqueado')
  assert.equal(formatSyncProgress({ phase: 'download', current: 2, total: 5 }), 'Baixando (2/5)')
})

test('isGitHubSyncUnavailableError detects unavailable HTTP statuses and codes', () => {
  assert.equal(isGitHubSyncUnavailableError(new ApiError('Not found', 404)), true)
  assert.equal(isGitHubSyncUnavailableError(new ApiError('Not implemented', 501)), true)
  assert.equal(isGitHubSyncUnavailableError(new ApiError('Unavailable', 503)), true)
  assert.equal(
    isGitHubSyncUnavailableError(
      new ApiError('Disabled', 400, { code: 'GITHUB_SYNC_UNAVAILABLE' })
    ),
    true
  )
  assert.equal(isGitHubSyncUnavailableError(new ApiError('Bad request', 400)), false)
  assert.equal(isGitHubSyncUnavailableError(new Error('Generic error')), false)
})

test('getAvailableConnectModes enables only compatible modes', () => {
  assert.deepEqual(
    getAvailableConnectModes({
      empty: true,
      compatible: true,
      localNotes: 5,
      remoteNotes: 0,
      conflicts: 0,
      warnings: []
    }),
    ['initialize']
  )
  assert.deepEqual(
    getAvailableConnectModes({
      empty: false,
      compatible: true,
      localNotes: 0,
      remoteNotes: 12,
      conflicts: 0,
      warnings: []
    }),
    ['import']
  )
  assert.deepEqual(
    getAvailableConnectModes({
      empty: false,
      compatible: true,
      localNotes: 8,
      remoteNotes: 12,
      conflicts: 1,
      warnings: []
    }),
    ['merge', 'import']
  )
  assert.deepEqual(
    getAvailableConnectModes({
      empty: false,
      compatible: false,
      localNotes: 8,
      remoteNotes: 12,
      conflicts: 0,
      warnings: ['Formato incompatível']
    }),
    []
  )
})

test('attachment helpers extract local IDs and format unavailable file sizes', () => {
  assert.equal(extractAttachmentIdFromSrc('/api/uploads/img_12345'), 'img_12345')
  assert.equal(
    extractAttachmentIdFromSrc('/api/workspace/assets/asset-99?inline=1'),
    'asset-99'
  )
  assert.equal(extractAttachmentIdFromSrc('https://example.com/pic.png'), null)
  assert.equal(isLocalOnlyMediaUrl('/api/workspace/assets/vid-1?inline=1'), true)
  assert.equal(isLocalOnlyMediaUrl('https://example.com/video.mp4'), false)

  assert.equal(formatLocalFileSize(Math.round(2.03 * 1024 * 1024 * 1024)), '2,03 GB')
  assert.equal(
    inferMediaDisplayName('Aula de Wireshark.mp4', '/api/workspace/assets/abc', 'video'),
    'Aula de Wireshark.mp4'
  )
})

test('active frontend removes legacy sync calls while preserving legacy files behind feature flag', () => {
  assert.equal(ENABLE_LEGACY_SYNC_PROVIDERS, false)

  const srcRoot = resolve(process.cwd(), 'web/src')
  const activeFiles = [
    resolve(srcRoot, 'App.tsx'),
    resolve(srcRoot, 'components/DataStatusBar.tsx'),
    resolve(srcRoot, 'components/CommandPalette.tsx'),
    resolve(srcRoot, 'features/settings/UnifiedSettingsModal.tsx')
  ]

  const forbiddenInActive = [
    '/sync/status',
    '/sync/now',
    '/folder-sync/status',
    'useQuickSync',
    'SyncSettingsPanel',
    'FolderSyncPanel'
  ]

  for (const filePath of activeFiles) {
    const content = readFileSync(filePath, 'utf8')
    for (const token of forbiddenInActive) {
      assert.equal(
        content.includes(token),
        false,
        `Active file ${filePath} must not reference legacy token "${token}"`
      )
    }
  }

  // Legacy files remain preserved on disk (not deleted)
  assert.equal(existsSync(resolve(srcRoot, 'features/sync/useQuickSync.ts')), true)
  assert.equal(existsSync(resolve(srcRoot, 'features/settings/SyncSettingsPanel.tsx')), true)
  assert.equal(existsSync(resolve(srcRoot, 'features/settings/FolderSyncPanel.tsx')), true)
  assert.equal(
    existsSync(resolve(srcRoot, 'features/settings/FolderSyncConflictsDialog.tsx')),
    true
  )
  assert.equal(existsSync(resolve(srcRoot, 'features/drive-vault/DriveVaultWorkspace.tsx')), true)
})
