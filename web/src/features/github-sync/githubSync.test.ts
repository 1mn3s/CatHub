import assert from 'node:assert/strict'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import test from 'node:test'
import { ApiError } from '../../api'
import { githubSyncAdapter } from './adapter'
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
import {
  buildInstallationUrl,
  buildSuggestedAppName,
  extractGitHubAppSlug,
  validateClientIdInput
} from './helpers'
import { DEFAULT_GITHUB_SYNC_CONFIG, MAX_IMAGE_MB_CAP } from './types'
import type { GitHubSyncStatusPayload } from './types'

function makeStatus(overrides: Partial<GitHubSyncStatusPayload> = {}): GitHubSyncStatusPayload {
  return {
    available: true,
    authenticated: true,
    connected: true,
    username: 'octocat',
    repository: 'octocat/cathub-vault',
    branch: 'main',
    state: 'idle',
    paused: false,
    lastSyncAt: '2026-12-19T14:30:00.000Z',
    pendingUploads: 0,
    pendingDownloads: 0,
    conflicts: 0,
    progress: null,
    error: null,
    errorCode: null,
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
    repository: 'octocat/cathub-vault',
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

test('describeGitHubSyncState covers all 9 required global states plus locked vault', () => {
  // 1. Local (disconnected or not configured yet)
  const local = describeGitHubSyncState(makeStatus({ connected: false, state: 'disconnected' }))
  assert.equal(local.label, 'Local')
  assert.equal(local.tone, 'local')

  // 2. Sincronizado
  const synced = describeGitHubSyncState(makeStatus({ state: 'idle' }))
  assert.equal(synced.label, 'Sincronizado')
  assert.equal(synced.tone, 'synced')

  // 3. Sincronizando
  const syncing = describeGitHubSyncState(
    makeStatus({
      state: 'syncing',
      progress: { phase: 'upload', current: 3, total: 10 }
    })
  )
  assert.equal(syncing.label, 'Sincronizando · Enviando (3/10)')
  assert.equal(syncing.tone, 'syncing')

  // 4. Alterações pendentes
  const pending = describeGitHubSyncState(
    makeStatus({ state: 'idle', pendingUploads: 2, pendingDownloads: 1 })
  )
  assert.match(pending.label, /Alterações pendentes \(3\)/)
  assert.equal(pending.tone, 'pending')

  // 5. Offline
  const offline = describeGitHubSyncState(makeStatus({ state: 'offline' }))
  assert.equal(offline.label, 'Offline')
  assert.equal(offline.tone, 'offline')

  // 6. Pausado
  const paused = describeGitHubSyncState(makeStatus({ state: 'idle', paused: true }))
  assert.equal(paused.label, 'Pausado')
  assert.equal(paused.tone, 'paused')

  // 7. Conflito
  const conflict = describeGitHubSyncState(makeStatus({ state: 'conflict', conflicts: 2 }))
  assert.equal(conflict.label, 'Conflito (2)')
  assert.equal(conflict.tone, 'conflict')

  // 8. Erro de autenticação
  const authErr = describeGitHubSyncState(
    makeStatus({ state: 'error', authenticated: false, errorCode: 'TOKEN_EXPIRED' })
  )
  assert.equal(authErr.label, 'Erro de autenticação')
  assert.equal(authErr.tone, 'auth-error')

  // 9. Erro de sincronização
  const syncErr = describeGitHubSyncState(
    makeStatus({ state: 'error', error: 'Falha temporária de rede' })
  )
  assert.equal(syncErr.label, 'Erro de sincronização')
  assert.equal(syncErr.tone, 'sync-error')

  // 10. Cofre bloqueado
  const locked = describeGitHubSyncState(makeStatus({ state: 'locked' }))
  assert.equal(locked.label, 'Cofre bloqueado')
  assert.equal(locked.tone, 'locked')

  assert.equal(formatSyncProgress({ phase: 'download', current: 2, total: 5 }), 'Baixando (2/5)')
})

test('partial status preserves pending contracts and never presents completion', () => {
  const status=normalizeGitHubSyncStatus({connected:true,authenticated:true,state:'partial',partial:true,pendingNotes:1,syncedNotes:33,noteIssues:[{id:'large-note',state:'TOO_LARGE',code:'NOTE_TOO_LARGE',message:'Limite de tamanho'}]})
  assert.equal(status.syncedNotes,33)
  assert.equal(status.noteIssues?.[0].code,'NOTE_TOO_LARGE')
  assert.equal(describeGitHubSyncState(status).tone,'pending')
  assert.match(describeGitHubSyncState(status).label,/parcial/)
})

test('extractGitHubAppSlug parses direct slugs and GitHub App URLs cleanly', () => {
  assert.deepEqual(extractGitHubAppSlug('cathub-sync-demo'), {
    slug: 'cathub-sync-demo',
    extractedFromUrl: false,
    valid: true
  })

  assert.deepEqual(extractGitHubAppSlug('https://github.com/apps/cathub-sync-demo'), {
    slug: 'cathub-sync-demo',
    extractedFromUrl: true,
    valid: true
  })

  assert.deepEqual(
    extractGitHubAppSlug('https://github.com/apps/cathub-sync-demo/installations/new'),
    {
      slug: 'cathub-sync-demo',
      extractedFromUrl: true,
      valid: true
    }
  )

  assert.deepEqual(
    extractGitHubAppSlug('https://github.com/settings/apps/CatHub-Sync-User/permissions'),
    {
      slug: 'cathub-sync-user',
      extractedFromUrl: true,
      valid: true
    }
  )

  assert.deepEqual(extractGitHubAppSlug('github.com/apps/my-vault-app'), {
    slug: 'my-vault-app',
    extractedFromUrl: true,
    valid: true
  })

  assert.equal(extractGitHubAppSlug('https://example.com/apps/foo').valid, false)
  assert.equal(extractGitHubAppSlug('https://github.com/settings/apps/new').valid, false)
  assert.equal(extractGitHubAppSlug('invalid slug with spaces').valid, false)
})

test('validateClientIdInput accepts GitHub App Client IDs and rejects secrets/App IDs', () => {
  assert.equal(validateClientIdInput('Iv23liExample12345678').valid, true)
  assert.equal(validateClientIdInput('Iv1.1234567890abcdef').valid, true)

  const numeric = validateClientIdInput('123456')
  assert.equal(numeric.valid, false)
  assert.match(numeric.error || '', /App ID numérico/)

  const pat = validateClientIdInput('ghp_1234567890abcdef')
  assert.equal(pat.valid, false)
  assert.match(pat.error || '', /Personal Access Tokens/)

  const finePat = validateClientIdInput('github_pat_1234567890')
  assert.equal(finePat.valid, false)

  assert.equal(validateClientIdInput('https://github.com/apps/test').valid, false)
})

test('suggested app name and installation URL helpers enforce safe format', () => {
  assert.equal(buildSuggestedAppName(''), 'CatHub Sync - {github_username}')
  assert.equal(buildSuggestedAppName('@demo-user'), 'CatHub Sync - demo-user')
  assert.equal(
    buildInstallationUrl('cathub-sync-user'),
    'https://github.com/apps/cathub-sync-user/installations/new'
  )
  assert.equal(buildInstallationUrl('../bad'), null)
})

test('adapter declares pending capabilities honestly without fabricating history', async () => {
  assert.equal(githubSyncAdapter.capabilities.byoaAppConfig, true)
  assert.equal(githubSyncAdapter.capabilities.testConnection, true)
  assert.equal(githubSyncAdapter.capabilities.syncHistory, false)
  const history = await githubSyncAdapter.getSyncHistory()
  assert.deepEqual(history, { supported: false, entries: [] })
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
    ['merge']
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

test('github-sync frontend never stores credentials in web storage or calls api.github.com directly', () => {
  const dir = resolve(process.cwd(), 'web/src/features/github-sync')
  const walk = (base: string): string[] =>
    readdirSync(base, { withFileTypes: true }).flatMap((entry) => {
      const full = resolve(base, entry.name)
      if (entry.isDirectory()) return walk(full)
      if (entry.name.endsWith('.test.ts') || !entry.name.match(/\.tsx?$/)) return []
      return [full]
    })

  for (const file of walk(dir)) {
    const content = readFileSync(file, 'utf8')
    assert.equal(content.includes('localStorage'), false, `${file} must not use localStorage`)
    assert.equal(content.includes('sessionStorage'), false, `${file} must not use sessionStorage`)
    assert.equal(content.includes('api.github.com'), false, `${file} must not call api.github.com directly`)
    assert.equal(content.includes('console.log'), false, `${file} must not log to console`)
  }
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

test('useGitHubSync delegates periodic/startup scheduling to backend and checks hasUnsaved before silent sync', () => {
  const hook = readFileSync(resolve(process.cwd(), 'web/src/features/github-sync/useGitHubSync.tsx'), 'utf8')
  // Frontend must not run redundant startup or periodic syncNow(true) schedulers alongside backend githubSync.schedule
  assert.doesNotMatch(hook, /void\s+syncNow\(\s*true\s*\)/)
  // Silent sync guard must check hasUnsaved() in addition to primary saveState
  assert.match(hook, /if\s*\(\s*silent\s*&&\s*\(saveStateRef\.current\s*===\s*'saving'\s*\|\|\s*hasUnsaved\(\)\)\s*\)\s*return\s+false/)
  // Open-note refresh must check per-note unsaved state and pass alreadyRefreshedId to avoid double fetch
  assert.match(hook, /!hasUnsaved\(targetId\)/)
  assert.match(hook, /onSyncedTick\?\.\(refreshedPrimaryId\)/)
})
