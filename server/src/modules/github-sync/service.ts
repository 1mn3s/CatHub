import { randomUUID } from 'node:crypto'
import { existsSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { db } from '../../persistence/connection.js'
import { offlineVault } from '../../persistence/vault-crypto.js'
import { config as appConfig, DATA_DIR } from '../../config.js'
import { recordHash, type FolderRecord } from '../sync/folder-model.js'
import { getPage } from '../library/repository.js'
import { workspaceServiceFor } from '../local-workspace/routes.js'
import { stopFolderAutoSyncSchedule } from '../sync/folder-sync.js'
import { accountBinding, selectedProfile, prepareAccountProfile, activateAccountProfile, listProfiles, createProfile, selectProfile } from './accounts.js'
import { appSetup, readAppConfiguration, storeAppConfiguration, validateAppConfiguration } from './app-config.js'
import { SOURCE_REPOSITORY } from './source-repository.js'
import { GitHubAuth } from './auth.js'
import { GitHubClient, branchPath, repoPath, type Fetch } from './github-client.js'
import { allowedImage, extractAttachmentRefs, imageMime } from './attachment-policy.js'
import { digest, migratePrivateFiles, stableId, stableJson } from './storage.js'
import { entry, hasLocalDraft, issueDestination, saveNoteIssues, LocalLibrary, operation, policyFor, readConfig, settings, type LocalNote } from './repository.js'
import { GitHubTransport, validateManifest, validateRemoteOperation } from './transport.js'
import { checkWireBytes } from './note-processing.js'
import { diagnoseLibrary } from './diagnostics.js'
import { defaults, fail, safeId, SyncError, type NoteIssue, type ConfigRow, type Entry, type Manifest, type Policy, type SyncConfig } from './types.js'

type Runtime = { noteIssues: NoteIssue[]; syncedNotes: number; pendingNotes: number; state: string; error: string | null; progress: { phase: string; current: number; total: number } | null; pendingUploads: number; pendingDownloads: number; retryAt: number; failures: number }
type Conflict = { id: string; note_id: string; local_json: string; remote_json: string; remote_hash: string; resolution: 'local' | 'remote' | 'both' | null }
export function direction(local: string | undefined, remote: string | undefined, base: string | undefined) {
  if (local === remote) return 'equal'
  if (local === base) return 'download'
  if (remote === base) return 'upload'
  return 'conflict'
}
export class GitHubSyncService {
  readonly auth: GitHubAuth
  private runtime = new Map<string, Runtime>()
  private jobs = new Map<string, { controller: AbortController; promise: Promise<void> }>()
  private schedules = new Map<string, ReturnType<typeof setTimeout>>()
  private stopped = false
  constructor(private fetcher: Fetch = fetch) {
    this.auth = new GitHubAuth(fetcher, {
      prepare: async (origin, identity) => {
        this.clearSchedule(origin); await this.cancel(origin); this.clearSchedule(origin)
        const target = prepareAccountProfile(origin, identity), sourceApp = readAppConfiguration(origin)!, targetApp = readAppConfiguration(target)
        if (target !== origin) {
          if (!targetApp) storeAppConfiguration(target,sourceApp)
          else if (targetApp.clientId !== sourceApp.clientId || targetApp.appSlug !== sourceApp.appSlug) fail('APP_MISMATCH', 'Selecione o perfil da conta antes de autorizar a sua App.')
        }
        return target
      },
      activate: (origin, target, identity) => {
        readConfig(target)
        activateAccountProfile(origin, target, identity.accountId)
        this.runtime.delete(origin)
        this.schedule(target)
      },
      accepts: (userId, identity) => accountBinding(userId)?.account_id === identity.accountId
    })
    offlineVault.onLock(() => this.stop())
    offlineVault.onFileMigration(() => {
      this.stop()
      for (const row of db.prepare('SELECT user_id FROM github_sync_config').all() as { user_id: string }[]) migratePrivateFiles(row.user_id)
    })
  }
  setup(userId: string) { this.guard(); return appSetup(userId) }
  profiles(userId: string) { this.guard(); return {activeProfileId:selectedProfile(userId),profiles:listProfiles(userId)} }
  async changeProfile(userId: string, target?: string) {
    this.guard()
    this.auth.clientId(userId) // Reject profile changes while an App edit is pending.
    if (selectedProfile(userId) !== userId) fail('PROFILE_CHANGED', 'A conta ativa mudou.')
    this.auth.cancelUser(userId); this.clearSchedule(userId); await this.cancel(userId); this.clearSchedule(userId)
    const next = target || createProfile(userId)
    selectProfile(userId,next)
    this.runtime.delete(userId)
    // Keep offline profile switching offline; no automatic job is started here.
    return {ok:true,profileChanged:next !== userId,profileId:next,reloadRequired:next !== userId}
  }
  async configureApp(userId: string, input: Record<string,unknown> | null, reset = false) {
    this.guard()
    if (selectedProfile(userId) !== userId) fail('PROFILE_CHANGED', 'A conta ativa mudou.')
    const next = input ? validateAppConfiguration(input) : undefined, old = readAppConfiguration(userId)
    if (!reset && next && old?.clientId === next.clientId && old.appSlug === next.appSlug) return {ok:true,changed:false,setup:appSetup(userId),reauthorizationRequired:false}
    this.auth.beginAppChange(userId)
    try {
      this.clearSchedule(userId); await this.cancel(userId); this.clearSchedule(userId)
      await this.auth.disconnect(userId,true)
      db.transaction(() => {
        if (next) storeAppConfiguration(userId,next)
        else db.prepare('DELETE FROM github_sync_app_config WHERE user_id=?').run(userId)
        const row = readConfig(userId), cfg = settings(row)
        cfg.autoSync = false
        db.prepare("UPDATE github_sync_config SET provider='none',repository=NULL,branch=NULL,workspace_id=NULL,baseline_json='{}',confirmed_head=NULL,last_sync_at=NULL,repository_id=NULL,config_json=? WHERE user_id=?").run(JSON.stringify(cfg),userId)
      })()
      this.runtime.delete(userId)
      return {ok:true,changed:true,setup:appSetup(userId),reauthorizationRequired:true}
    } finally { this.auth.endAppChange(userId) }
  }
  async resetApp(userId: string) {
    const current = readAppConfiguration(userId)
    return this.configureApp(userId,current ? {clientId:current.clientId,appSlug:current.appSlug} : null,true)
  }
  async testConnection(userId: string, input: Record<string,unknown>) {
    this.guard()
    const repository = String(input.repository || ''), branch = String(input.branch || 'main')
    await this.selectedRepository(userId,repository)
    const repo = await this.client(userId,undefined,repository).privateRepository(repository)
    const preview = await this.preview(userId,repository,branch)
    return {ok:preview.compatible,repository:repo.full_name,repositoryId:String(repo.id),private:true,branch,
      permissions:{contents:'write',metadata:'read'},writeTestPerformed:false,preview}
  }
  private state(userId: string) {
    let value = this.runtime.get(userId)
    if (!value) {
      const row = readConfig(userId)
      const issues = (db.prepare('SELECT metadata_json FROM github_sync_exports WHERE user_id=? AND destination=? AND fingerprint=?').all(userId, issueDestination(row), 'issue-v1') as { metadata_json: string }[]).map(r => JSON.parse(r.metadata_json) as NoteIssue)
      const conflictIds = (db.prepare('SELECT note_id FROM github_sync_conflicts WHERE user_id=?').all(userId) as {note_id:string}[]).map(r => r.note_id)
      const pendingIds = new Set([...issues.map(i => i.id), ...conflictIds]), baseline = JSON.parse(row.baseline_json) as Record<string,string>
      const syncedNotes = (db.prepare('SELECT id FROM pages WHERE user_id=?').all(userId) as {id:string}[]).filter(r => baseline[r.id] && !pendingIds.has(r.id)).length
      value = { noteIssues: issues, syncedNotes, pendingNotes: pendingIds.size, state: conflictIds.length ? 'conflict' : issues.length ? 'partial' : 'idle', error: null, progress: null, pendingUploads: 0, pendingDownloads: 0, retryAt: 0, failures: 0 }; this.runtime.set(userId, value)
    }
    return value
  }
  private guard() {
    if (!appConfig.personalLocal) fail('LOCAL_ONLY', 'GitHub Sync está disponível somente no aplicativo local.', 403)
    if (offlineVault.locked) fail('LOCKED', 'Desbloqueie o cofre local.', 423)
  }
  private client(userId: string, signal?: AbortSignal, repository?: string) {
    const row = readConfig(userId)
    const appRevision = readAppConfiguration(userId)?.revision
    return new GitHubClient(async () => {
      if (readAppConfiguration(userId)?.revision !== appRevision) return fail('APP_CHANGED', 'A GitHub App mudou. Repita a operação.')
      if (selectedProfile(userId) !== userId) return fail('PROFILE_CHANGED', 'A conta ativa mudou. Reabra o aplicativo.')
      return this.auth.token(userId)
    }, this.fetcher, signal, repository || row.repository || undefined, accountBinding(userId)?.account_id, repository ? undefined : row.repository_id || undefined)
  }
  private async selectedRepository(userId: string, repository: string) {
    repoPath(repository)
    const {repositories} = await this.repositories(userId)
    if (!repositories.some(r => r.fullName.toLowerCase() === repository.toLowerCase())) fail('REPOSITORY_SCOPE', 'Instale a integração somente no repositório privado de notas da sua conta.', 403)
  }
  async status(userId: string) {
    this.guard()
    const row = readConfig(userId), runtime = this.state(userId), creds = await this.auth.load(userId)
    const conflicts = this.conflicts(userId).conflicts.length
    return { setup: appSetup(userId), available: Boolean(this.auth.clientId(userId)), authenticated: Boolean(creds && (creds.expiresAt > Date.now() || creds.refreshExpiresAt > Date.now())),
      connected: row.provider === 'github', username: creds?.username || null, repository: row.repository, branch: row.branch,
      state: row.provider !== 'github' ? 'disconnected' : runtime.state === 'idle' && conflicts ? 'conflict' : runtime.state,
      lastSyncAt: row.last_sync_at, pendingUploads: runtime.pendingUploads, pendingDownloads: runtime.pendingDownloads, conflicts,
      partial: runtime.pendingNotes > 0, noteIssues: runtime.noteIssues, syncedNotes: runtime.syncedNotes, pendingNotes: runtime.pendingNotes,
      progress: runtime.progress, error: runtime.error, config: settings(row) }
  }
  async diagnostics(userId: string) {
    this.guard()
    // FileWorkspace normally creates its directories on construction. A
    // diagnostic of a fresh profile must not initialize an absent workspace.
    const root = join(DATA_DIR, '.cathub', 'users', digest(userId))
    const metadata = existsSync(root) ? await workspaceServiceFor(userId).library() : {}
    return diagnoseLibrary(db, userId, metadata)
  }
  reprocess(userId: string, id: string) {
    this.guard()
    if (!safeId.test(id)) fail('INVALID_NOTE', 'Nota invalida.', 400)
    if (this.jobs.has(userId)) fail('BUSY', 'A sincronizacao ja esta em andamento.')
    db.prepare("DELETE FROM github_sync_exports WHERE user_id=? AND note_id=? AND fingerprint!='issue-v1'").run(userId, id)
    this.start(userId)
  }
  async repositories(userId: string) {
    this.guard(); const client = this.client(userId), repositories: { fullName: string; private: boolean; defaultBranch: string }[] = []
    // User installation repositories enforce the app's selected-repository scope.
    for (let page = 1; page <= 100; page++) {
      const result = await client.request<{ installations: { id: number; app_slug: string; account: {id: number}; repository_selection: string; permissions: {contents?:string;metadata?:string}; suspended_at?:string|null }[] }>(`/user/installations?per_page=100&page=${page}`)
      for (const installation of result.installations) {
        if (String(installation.account?.id) !== accountBinding(userId)?.account_id || installation.repository_selection !== 'selected' || installation.app_slug !== readAppConfiguration(userId)?.appSlug || installation.permissions?.contents !== 'write' || installation.permissions?.metadata !== 'read' || installation.suspended_at) continue
        for (let p = 1; p <= 100; p++) {
          const list = await client.request<{ repositories: { full_name: string; private: boolean; default_branch: string }[] }>(`/user/installations/${installation.id}/repositories?per_page=100&page=${p}`)
          for (const r of list.repositories) if (r.private && r.full_name.toLowerCase() !== SOURCE_REPOSITORY.toLowerCase() && r.full_name.split('/')[0].toLowerCase() === accountBinding(userId)?.login.toLowerCase()) repositories.push({ fullName: r.full_name, private: true, defaultBranch: r.default_branch })
          if (list.repositories.length < 100) break
        }
      }
      if (result.installations.length < 100) break
    }
    return { repositories: [...new Map(repositories.map(r => [r.fullName, r])).values()], canCreate: false }
  }
  createRepository(): never {
    return fail('MANUAL_REPOSITORY_REQUIRED', 'Crie um repositório privado vazio em https://github.com/new e autorize-o na instalação da GitHub App. Depois conecte owner/repository. A App não solicita Administration para criar repositórios.', 403)
  }
  async preview(userId: string, repository: string, branch: string) {
    this.guard(); await this.selectedRepository(userId, repository)
    const localNotes = (db.prepare('SELECT count(*) AS count FROM pages WHERE user_id=?').get(userId) as { count: number }).count
    let remote
    try { remote = await new GitHubTransport(this.client(userId, undefined, repository), repository, branch).read() }
    catch (e) {
      if (e instanceof SyncError && ['INCOMPATIBLE_REPOSITORY','INVALID_MANIFEST','INVALID_HIERARCHY'].includes(e.code)) return { empty: false, compatible: false, localNotes, remoteNotes: 0, conflicts: 0, warnings: [e.message] }
      throw e
    }
    const row = readConfig(userId)
    let conflicts = 0
    if (remote.manifest) {
      const library = new LocalLibrary(userId, remote.manifest.workspaceId, settings(row), `${repository}#${branch}`), meta = await library.metadata()
      for (const [id, e] of Object.entries(remote.manifest.notes)) {
        const local = library.record(id, meta)
        if (local && recordHash(local) !== e.hash) conflicts++
      }
    }
    return { empty: !remote.manifest, compatible: !row.workspace_id || !remote.manifest || row.workspace_id === remote.manifest.workspaceId,
      localNotes, remoteNotes: remote.manifest ? Object.values(remote.manifest.notes).filter(e => !e.deleted).length : 0,
      conflicts, warnings: ['Vídeos e anexos locais permanecem neste dispositivo.', 'Arquivos removidos do estado atual podem continuar no histórico Git.'] }
  }
  async connect(userId: string, input: Record<string, unknown>) {
    this.guard(); await this.cancel(userId)
    const appRevision = readAppConfiguration(userId)?.revision
    const repository = String(input.repository || ''), branch = String(input.branch || 'main'), mode = input.mode
    if (!['initialize','import','merge'].includes(String(mode))) fail('INVALID_MODE', 'Escolha initialize, import ou merge.', 400)
    await this.selectedRepository(userId, repository)
    const repositoryInfo = await this.client(userId, undefined, repository).privateRepository(repository)
    const transport = new GitHubTransport(this.client(userId, undefined, repository), repository, branch), remote = await transport.read()
    if (selectedProfile(userId) !== userId || readAppConfiguration(userId)?.revision !== appRevision) fail('APP_CHANGED', 'O perfil ou a GitHub App mudou. Repita a conexão.')
    const old = readConfig(userId)
    if (old.provider === 'github') fail('ALREADY_CONNECTED', 'Desconecte o destino atual antes de conectar outro.')
    if (mode === 'initialize' && remote.manifest) fail('REPOSITORY_NOT_EMPTY', 'Use importar ou mesclar para uma biblioteca existente.')
    if (mode !== 'initialize' && !remote.manifest) fail('EMPTY_REPOSITORY', 'Inicialize uma biblioteca no repositório vazio.')
    const localCount = (db.prepare('SELECT count(*) AS n FROM pages WHERE user_id=?').get(userId) as { n: number }).n
    if (mode === 'import' && localCount > 0) fail('LOCAL_NOT_EMPTY', 'Use mesclar para preservar as notas locais existentes.')
    const workspace = remote.manifest?.workspaceId || randomUUID()
    // A new connection always starts with an independent baseline, even when
    // reconnecting an old repository. No folder-sync configuration is touched.
    db.transaction(() => {
      db.prepare("UPDATE github_sync_config SET provider='github',repository=?,branch=?,workspace_id=?,baseline_json='{}',confirmed_head=NULL,last_sync_at=NULL,repository_id=? WHERE user_id=?").run(repository, branch, workspace, String(repositoryInfo.id), userId)
      db.prepare('DELETE FROM github_sync_conflicts WHERE user_id=?').run(userId)
    })()
    stopFolderAutoSyncSchedule(userId)
    this.runtime.delete(userId)
    this.schedule(userId)
  }
  configure(userId: string, input: Record<string, unknown>) {
    this.guard(); const row = readConfig(userId), next = settings(row)
    for (const key of ['autoSync','syncOnStartup','syncImages'] as const) if (key in input) { if (typeof input[key] !== 'boolean') fail('INVALID_CONFIG', 'Configuração booleana inválida.', 400); next[key] = input[key] as boolean }
    for (const [key, min, max] of [['intervalMinutes',1,1440],['maxImageMb',1,25],['maxAttachmentsTotalMb',1,1024]] as const) if (key in input) {
      const value = input[key]; if (typeof value !== 'number' || !Number.isInteger(value) || value < min || value > max) fail('INVALID_CONFIG', `Valor inválido para ${key}.`, 400)
      next[key] = value as number
    }
    if ('excludedFolderIds' in input) {
      if (!Array.isArray(input.excludedFolderIds) || input.excludedFolderIds.length > 20000 || input.excludedFolderIds.some(id => typeof id !== 'string' || !safeId.test(id))) fail('INVALID_CONFIG', 'Pastas excluídas inválidas.', 400)
      next.excludedFolderIds = [...new Set(input.excludedFolderIds as string[])]
    }
    if (this.jobs.has(userId)) fail('BUSY', 'Aguarde ou cancele a sincronização antes de mudar as políticas.')
    db.prepare('UPDATE github_sync_config SET config_json=? WHERE user_id=?').run(JSON.stringify(next), userId)
    this.schedule(userId)
  }
  setPolicy(userId: string, id: string, policy: unknown) {
    this.guard()
    if (!safeId.test(id) || !['inherit','include','local-only'].includes(String(policy))) fail('INVALID_POLICY', 'Política de anexo inválida.', 400)
    if (this.jobs.has(userId)) fail('BUSY', 'Cancele a sincronização antes de mudar as políticas.')
    db.prepare('INSERT INTO github_sync_policies(user_id,attachment_id,policy) VALUES(?,?,?) ON CONFLICT(user_id,attachment_id) DO UPDATE SET policy=excluded.policy').run(userId, id, policy)
  }
  conflicts(userId: string) {
    // Project metadata inside SQLite instead of loading every conflicting note.
    const rows = db.prepare(`SELECT id,
      coalesce(json_extract(local_json,'$.page.title'),json_extract(remote_json,'$.page.title'),note_id) AS title,
      json_extract(local_json,'$.page.updatedAt') AS localUpdatedAt,
      json_extract(remote_json,'$.page.updatedAt') AS remoteUpdatedAt
      FROM github_sync_conflicts WHERE user_id=?`).all(userId)
    return { conflicts: rows }
  }
  resolve(userId: string, id: string, resolution: unknown) {
    this.guard()
    if (!['local','remote','both'].includes(String(resolution))) fail('INVALID_RESOLUTION', 'Escolha local, remote ou both.', 400)
    if (this.jobs.has(userId)) fail('BUSY', 'Aguarde a sincronização terminar.')
    if (!db.prepare('UPDATE github_sync_conflicts SET resolution=? WHERE id=? AND user_id=?').run(resolution, id, userId).changes) fail('CONFLICT_NOT_FOUND', 'Conflito não encontrado.', 404)
    this.start(userId)
  }
  start(userId: string) {
    this.guard(); if (selectedProfile(userId) !== userId) fail('PROFILE_CHANGED', 'A conta ativa mudou.')
    const row = readConfig(userId)
    if (row.provider !== 'github' || !row.repository) fail('NOT_CONNECTED', 'Conecte um repositório privado primeiro.', 400)
    if (!this.auth.clientId(userId)) fail('APP_NOT_CONFIGURED', 'Configure sua GitHub App neste perfil.', 503)
    if (this.jobs.has(userId)) fail('BUSY', 'A sincronização já está em andamento.')
    this.stopped = false
    if (this.state(userId).retryAt > Date.now()) throw new SyncError('Aguarde o limite da API GitHub.', 'RATE_LIMIT', 429, this.state(userId).retryAt)
    this.clearSchedule(userId)
    const controller = new AbortController()
    // Attach the job before executing code which might synchronously throw.
    const promise = Promise.resolve().then(() => this.run(userId, controller.signal)).catch(error => {
      const state = this.state(userId)
      state.state = controller.signal.aborted ? 'idle' : error instanceof SyncError && error.code === 'OFFLINE' ? 'offline' : 'error'
      state.error = controller.signal.aborted ? null : error instanceof SyncError ? error.message : 'Não foi possível sincronizar. Seus dados locais foram preservados.'
      if (!controller.signal.aborted) state.failures = Math.min(6, state.failures + 1)
      if (error instanceof SyncError && error.code === 'RATE_LIMIT') state.retryAt = error.retryAt
    }).finally(() => { this.jobs.delete(userId); this.state(userId).progress = null; this.schedule(userId) })
    this.jobs.set(userId, { controller, promise }); this.state(userId).state = 'syncing'; this.state(userId).error = null
  }
  async wait(userId: string) { await this.jobs.get(userId)?.promise }
  async cancel(userId: string) { const job = this.jobs.get(userId); job?.controller.abort(); if (job) await job.promise }
  async disconnect(userId: string, removeCredentials: boolean) {
    this.guard(); this.clearSchedule(userId); this.auth.cancelUser(userId); await this.cancel(userId); this.clearSchedule(userId)
    db.prepare("UPDATE github_sync_config SET provider='none',repository=NULL,branch=NULL,workspace_id=NULL,baseline_json='{}',confirmed_head=NULL WHERE user_id=?").run(userId)
    db.prepare('DELETE FROM github_sync_conflicts WHERE user_id=?').run(userId)
    await this.auth.disconnect(userId, removeCredentials); this.runtime.delete(userId)
  }
  private async run(userId: string, signal: AbortSignal) {
    const epoch = offlineVault.epoch, row = readConfig(userId), state = this.state(userId)
    const check = () => { signal.throwIfAborted(); this.guard(); if (offlineVault.epoch !== epoch) fail('LOCKED', 'A sessão do cofre mudou.', 423) }
    const library = new LocalLibrary(userId, row.workspace_id!, settings(row), `${row.repository}#${row.branch}`), transport = new GitHubTransport(this.client(userId, signal), row.repository!, row.branch!, library.stage)
    // Recovery of metadata after SQLite committed but a process stopped before
    // updating the filesystem-backed icon/folder store.
    await this.recoverMetadata(library, row, check)
    for (let attempt = 0; attempt < 3; attempt++) {
      check(); state.progress = { phase: 'download', current: 0, total: 0 }
      try {
        const remote = await transport.read(); check()
        if (remote.manifest && remote.manifest.workspaceId !== row.workspace_id) fail('WORKSPACE_MISMATCH', 'Este repositório pertence a outra biblioteca.')
        const manifest: Manifest = remote.manifest ? structuredClone(remote.manifest) : { format: 'cathub-github-sync', schemaVersion: 1, workspaceId: row.workspace_id!, notes: {}, attachments: {}, localFiles: {} }
        const base = JSON.parse(row.baseline_json) as Record<string,string>, local = await library.scan(check, manifest.notes, (current,total) => { state.progress = { phase: 'scan', current, total } })
        state.noteIssues = [...local.issues.values()]; state.pendingNotes = local.issues.size; state.syncedNotes = 0
        saveNoteIssues(row, local.issues)
        const nextBase = { ...base }, incoming = new Map<string,string>(), expected = new Map<string,string>()
        const uploads = new Map<string, () => Buffer>(), resolved = new Set<string>(), unresolvedConflicts = new Set<string>()
        const conflictIds = new Set((db.prepare('SELECT note_id FROM github_sync_conflicts WHERE user_id=?').all(userId) as {note_id:string}[]).map(c=>c.note_id))
        const queue = new Set([...local.notes.keys(), ...Object.keys(manifest.notes), ...Object.keys(base)])
        state.pendingUploads = 0; state.pendingDownloads = 0
        const uploadRecord = async (id: string, record: FolderRecord, knownHash?: string) => {
          const op = operation(record, row, knownHash), e = entry(op), bytes = Buffer.from(JSON.stringify(op))
          checkWireBytes(bytes.length)
          const key = library.stage.write(`outgoing:${id}`, bytes)
          if (bytes.length >= 256 * 1024) {
            await new Promise<void>(resolve => setImmediate(resolve))
            check()
          }
          manifest.notes[id] = e; validateRemoteOperation(op, manifest, id)
          uploads.set(e.path, () => library.stage.read(key)); nextBase[id] = e.hash; state.pendingUploads++
        }
        let queuedCount = 0
        for (const id of queue) {
          if (++queuedCount % 32 === 0) await new Promise<void>(resolve => setImmediate(resolve))
          check()
          if (base[id] && !manifest.notes[id] && !local.excluded(id)) fail('REMOTE_HISTORY_MISSING', 'Uma nota confirmada desapareceu do manifesto remoto.')
          if (local.excluded(id) || local.issues.has(id)) continue
          const l = local.notes.get(id), r = manifest.notes[id]
          // A confirmed remote record disappearing is a malformed/truncated
          // history. Deletions must always be explicit tombstones.
          if (base[id] && !r) fail('REMOTE_HISTORY_MISSING', 'Uma nota confirmada desapareceu do manifesto remoto.')
          const planned = direction(l?.hash, r?.hash, base[id])
          const action = planned === 'upload' && !l && r ? 'download' : planned
          if (action === 'equal') { if (r) nextBase[id] = r.hash; if (conflictIds.has(id)) resolved.add(id); continue }
          const conflict = db.prepare('SELECT * FROM github_sync_conflicts WHERE user_id=? AND note_id=?').get(userId, id) as Conflict | undefined
          let choice = conflict?.resolution || null
          const localRecord = l ? library.stagedRecord(id,l) : undefined
          if (choice && (conflict!.remote_hash !== r?.hash || recordHash(JSON.parse(conflict!.local_json) || undefined) !== l?.hash)) choice = null
          if (action === 'conflict' && !choice) {
            const op = await transport.note(remote, id); check()
            db.prepare(`INSERT INTO github_sync_conflicts(id,user_id,note_id,local_json,remote_json,remote_hash) VALUES(?,?,?,?,?,?) ON CONFLICT(user_id,note_id) DO UPDATE SET local_json=excluded.local_json,remote_json=excluded.remote_json,remote_hash=excluded.remote_hash,resolution=NULL`).run(randomUUID(), userId, id, JSON.stringify(localRecord || null), JSON.stringify(op.record), r.hash)
            unresolvedConflicts.add(id)
            continue
          }
          if (action === 'upload' || choice === 'local') {
            if (localRecord) {
              await uploadRecord(id, localRecord, l?.hash)
              await new Promise<void>(resolve => setImmediate(resolve))
            }
          } else {
            const op = await transport.note(remote, id); check()
            if (choice === 'both' && localRecord?.kind === 'page') {
              const copy = structuredClone(localRecord), scope = `${row.workspace_id}:${id}:${l?.hash}:${r.hash}:both`
              let copyId = stableId(scope)
              copy.page.title += ' (cópia local)'
              for (let collision = 0; collision < 16; collision++) {
                copy.page.id = copyId
                const existing = manifest.notes[copyId]
                if (!existing || existing.hash === recordHash(copy)) break
                copyId = stableId(`${scope}:${existing.hash}:${collision}`)
              }
              copy.page.id = copyId
              if (manifest.notes[copyId] && manifest.notes[copyId].hash !== recordHash(copy)) fail('COPY_CONFLICT', 'Uma cópia de conflito foi editada remotamente. Resolva esse conflito antes de continuar.')
              await uploadRecord(copyId, copy)
              incoming.set(copyId, library.stage.write(`incoming:${copyId}`, Buffer.from(JSON.stringify(copy)))); expected.set(copyId, '')
            }
            incoming.set(id, library.stage.write(`incoming:${id}`, Buffer.from(JSON.stringify(op.record))))
            expected.set(id, l?.rawHash || ''); nextBase[id] = r.hash; state.pendingDownloads++
          }
          if (conflictIds.has(id) && (action !== 'conflict' || choice)) resolved.add(id)
        }
        // Attachment allowlist is rebuilt from referenced eligible images.
        // Videos are rejected from metadata before opening or reading them.
        const previousAttachments = manifest.attachments; manifest.attachments = {}
        const protectedRefs = new Set<string>()
        for (const [id, e] of Object.entries(manifest.notes)) if (local.issues.has(id) || local.excluded(id) || unresolvedConflicts.has(id)) {
          for (const ref of e.attachments) {
            const key = `${ref.kind}:${ref.id}`
            protectedRefs.add(key)
            if (previousAttachments[key]) manifest.attachments[key] = previousAttachments[key]
          }
        }
        manifest.localFiles ||= {}
        const neededRefs = new Map(local.refs), localImages = new Map<string,string>(), activeRefs = new Set<string>()
        for (const [noteId,e] of Object.entries(manifest.notes)) for (const ref of e.attachments) {
          const key = `${ref.kind}:${ref.id}`
          neededRefs.set(key, { ...ref, video: ref.video || neededRefs.get(key)?.video || false })
          if (!local.excluded(noteId) && !local.issues.has(noteId)) activeRefs.add(key)
        }
        for (const [key,ref] of local.refs) {
          const description = library.describe(ref)
          if (description) manifest.localFiles[key] = description
        }
        for (const key of Object.keys(manifest.localFiles)) if (!neededRefs.has(key)) delete manifest.localFiles[key]
        for (const key of incoming.values()) {
          const record = JSON.parse(library.stage.read(key).toString()) as FolderRecord
          if (record.kind === 'page') for (const [key, ref] of extractAttachmentRefs(record.page.content)) neededRefs.set(key, { ...ref, video: ref.video || neededRefs.get(key)?.video || false })
        }
        let total = 0
        const counted = new Set<string>(), downloadedHashes = new Map<string,string>()
        const reserve = (hash: string, size: number) => {
          if (counted.has(hash)) return true
          if (total + size > library.config.maxAttachmentsTotalMb * 1024 * 1024) return fail('ATTACHMENT_BUDGET', 'Recursos excedem o limite agregado da operacao. Ajuste as politicas e tente novamente.', 413)
          counted.add(hash); total += size; return true
        }
        for (const [key, ref] of local.refs) {
          check()
          const image = await library.attachment(ref)
          if (protectedRefs.has(key)) {
            if (image && previousAttachments[key] && image.meta.hash !== previousAttachments[key].hash) fail('ATTACHMENT_CONFLICT', 'Um anexo compartilhado com uma nota pendente mudou. Preserve os arquivos e resolva a pendencia.')
            continue
          }
          if (image) {
            if (!reserve(image.meta.hash, image.meta.size)) continue
            manifest.attachments[key] = image.meta
            localImages.set(key, image.meta.hash)
            if (!remote.files.has(image.meta.path)) uploads.set(image.meta.path, () => {
              const bytes = image.load()
              if (bytes.length !== image.meta.size || digest(bytes) !== image.meta.hash || imageMime(bytes) !== image.meta.mime) return fail('LOCAL_ATTACHMENT_CHANGED', 'Uma imagem mudou durante a sincronização. Tente novamente.')
              return bytes
            })
          } else if (previousAttachments[key] && (!ref.video || policyFor(userId, ref.id) === 'include') && allowedImage(previousAttachments[key], policyFor(userId, ref.id), library.config)) {
            const a = previousAttachments[key]; if (!reserve(a.hash, a.size)) continue
            manifest.attachments[key] = a
          }
        }
        // Include references from newly received notes as well.
        const downloaded = new Map<string,string>()
        for (const [key, a] of Object.entries(previousAttachments)) {
          check()
          if (protectedRefs.has(key)) continue
          const ref = neededRefs.get(key), policy = policyFor(userId, a.id)
          if (!ref || (ref.video && policy !== 'include') || !allowedImage(a, policy, library.config)) continue
          if (!manifest.attachments[key]) {
            if (!reserve(a.hash, a.size)) continue
            manifest.attachments[key] = a
          }
          if (localImages.has(key)) {
            if (localImages.get(key) !== a.hash) fail('ATTACHMENT_CONFLICT', 'Um identificador de anexo possui conteúdos diferentes. Preserve os arquivos e reassocie a referência.')
            continue
          }
          // Excluded remote folders retain their remote assets but do not
          // trigger a local download.
          if (!activeRefs.has(key)) continue
          const cached = downloadedHashes.get(a.hash)
          if (cached) { downloaded.set(key, cached); continue }
          const bytes = await transport.file(remote, a.path, Math.min(25, library.config.maxImageMb) * 1024 * 1024)
          if (bytes.length !== a.size || digest(bytes) !== a.hash || imageMime(bytes) !== a.mime) fail('INVALID_IMAGE', 'Conteúdo, hash ou tamanho da imagem remota inválido.')
          const staged = library.stage.write(`image:${a.hash}`, bytes)
          downloadedHashes.set(a.hash, staged); downloaded.set(key, staged)
        }
        validateManifest(manifest)
        // Validate references, hash and content for every changed remote note
        // before publishing or applying any local changes.
        check()
        if (expected.size) {
          const prePublishMeta = await library.metadata()
          for (const [id, hash] of expected) {
            if (hasLocalDraft(userId, id) || recordHash(library.record(id, prePublishMeta)) !== hash) {
              fail('LOCAL_CHANGED', 'Uma nota mudou durante a transferência. Tente novamente.')
            }
          }
        }
        const head = await transport.publish(remote, manifest, uploads, (current,total) => { check(); state.progress = { phase: 'upload', current, total } })
        check()
        // Local edits during networking must never be overwritten.
        const latestMeta = await library.metadata()
        for (const [id, hash] of expected) if (hasLocalDraft(userId, id) || recordHash(library.record(id, latestMeta)) !== hash) fail('LOCAL_CHANGED', 'Uma nota mudou durante a transferência. Tente novamente.')
        for (const [key, staged] of downloaded) { check(); await library.importImage(manifest.attachments[key], library.stage.read(staged)) }
        if (incoming.size || resolved.size || head !== row.confirmed_head || stableJson(nextBase) !== stableJson(base)) {
          const versions = Object.fromEntries([...incoming.keys()].map(id => [id, (getPage(id,userId)?.version || 0) + 1]))
          const journal = library.stage.write('application-journal', Buffer.from(JSON.stringify({ head, records: [...incoming], versions, metadataBefore: latestMeta })))
          await library.apply(incoming, expected, check, () => {
            db.prepare('UPDATE github_sync_config SET baseline_json=?,confirmed_head=?,last_sync_at=? WHERE user_id=?').run(JSON.stringify(nextBase), head, new Date().toISOString(), userId)
            for (const id of resolved) db.prepare('DELETE FROM github_sync_conflicts WHERE user_id=? AND note_id=?').run(userId,id)
          })
          library.stage.remove(journal)
        }
        const pendingIds = new Set([...local.issues.keys(), ...(db.prepare('SELECT note_id FROM github_sync_conflicts WHERE user_id=?').all(userId) as {note_id:string}[]).map(r => r.note_id)])
        state.pendingNotes = pendingIds.size
        state.syncedNotes = Object.entries(manifest.notes).filter(([id,e]) => !e.deleted && nextBase[id] === e.hash && !pendingIds.has(id) && !local.excluded(id)).length
        state.state = this.conflicts(userId).conflicts.length ? 'conflict' : state.pendingNotes ? 'partial' : 'idle'; state.error = null; state.pendingUploads = 0; state.pendingDownloads = 0; state.failures = 0
        // Retain the bounded per-note export so unchanged SQLite versions can
        // reuse their hashes without parsing or rewriting their document bodies.
        return
      } catch (error) {
        if (error instanceof SyncError && error.code === 'REMOTE_CHANGED' && attempt < 2) continue
        throw error
      }
    }
  }
  private async recoverMetadata(library: LocalLibrary, row: ConfigRow, check: () => void) {
    const key = digest('application-journal')
    if (!existsSync(join(library.stage.root, key))) return
    const journal = JSON.parse(library.stage.read(key).toString()) as { head: string; records: [string,string][]; versions: Record<string,number>; metadataBefore: Record<string,unknown> }
    if (journal.head === row.confirmed_head) {
      const metadata = await library.metadata()
      for (const [id, file] of journal.records) {
        check(); const record = JSON.parse(library.stage.read(file).toString()) as FolderRecord
        const current = getPage(id, library.userId)
        if (record.kind === 'page' && record.meta && current && current.updated_at === record.page.updatedAt && current.version === journal.versions[id] && JSON.stringify(metadata[id]) === JSON.stringify(journal.metadataBefore[id])) await workspaceServiceFor(library.userId).library({ id, ...record.meta })
      }
    }
    library.stage.remove(key)
  }
  schedule(userId: string, startup = false) {
    this.clearSchedule(userId)
    if (offlineVault.locked || !appConfig.personalLocal || selectedProfile(userId) !== userId) return
    if (startup) this.stopped = false
    if (this.stopped) return
    const row = readConfig(userId), cfg = settings(row)
    if (row.provider !== 'github' || !cfg.autoSync || this.jobs.has(userId)) return
    const interval = cfg.intervalMinutes * 60000
    const delay = Math.max(startup && cfg.syncOnStartup ? 1000 : Math.max(interval, Math.min(3600000, interval * 2 ** this.state(userId).failures)), this.state(userId).retryAt - Date.now())
    const timer = setTimeout(() => {
      this.schedules.delete(userId)
      try { this.start(userId) } catch { this.schedule(userId) }
    }, delay)
    timer.unref(); this.schedules.set(userId, timer)
  }
  private clearSchedule(userId: string) { const timer = this.schedules.get(userId); if (timer) clearTimeout(timer); this.schedules.delete(userId) }
  stop() {
    this.stopped = true
    for (const id of this.schedules.keys()) this.clearSchedule(id)
    for (const job of this.jobs.values()) job.controller.abort()
    this.auth.lock()
  }
  activeTimers() { return this.schedules.size }
}
export const githubSync = new GitHubSyncService()
