import { randomUUID } from 'node:crypto'
import { spawn } from 'node:child_process'
import { existsSync, readFileSync, unlinkSync, lstatSync } from 'node:fs'
import { join } from 'node:path'
import { offlineVault } from '../../persistence/vault-crypto.js'
import { boundedBytes, GitHubClient, type Fetch } from './github-client.js'
import { privateRoot, privateWrite } from './storage.js'
import { fail, SyncError } from './types.js'
import { readNativeCredentials, removeNativeCredentials, writeNativeCredentials } from './credential-store.js'
import { readAppConfiguration, type AppConfiguration } from './app-config.js'
import type { GitHubIdentity } from './accounts.js'

type Credentials = GitHubIdentity & { access_token: string; refresh_token?: string; expiresAt: number; refreshExpiresAt: number; clientId: string; appSlug: string; appRevision: string }
type Session = { userId: string; deviceCode: string; expiresAt: number; nextPoll: number; interval: number; state: string; polling: boolean; controller: AbortController; profileChanged?: boolean; configuration: AppConfiguration; error?: string; code?: string }
type AccountHooks = {
  prepare: (origin: string, identity: GitHubIdentity) => Promise<string>
  activate: (origin: string, target: string, identity: GitHubIdentity) => void
  accepts: (userId: string, identity: GitHubIdentity) => boolean
}
// DPAPI binds encrypted credentials to the current Windows OS account. Secrets
// travel through stdin, never process arguments. Other OSes fall back to memory.
async function dpapi(value: string, decrypt: boolean): Promise<string> {
  const script = `Add-Type -AssemblyName System.Security; $v=[Console]::In.ReadToEnd(); $b=${decrypt ? '[Convert]::FromBase64String($v)' : '[Text.Encoding]::UTF8.GetBytes($v)'}; $o=[Security.Cryptography.ProtectedData]::${decrypt ? 'Unprotect' : 'Protect'}($b,$null,[Security.Cryptography.DataProtectionScope]::CurrentUser); [Console]::Out.Write(${decrypt ? '[Text.Encoding]::UTF8.GetString($o)' : '[Convert]::ToBase64String($o)'})`
  return new Promise((resolve, reject) => {
    const child = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] })
    let output = ''; const timer = setTimeout(() => { child.kill(); reject(new Error('Credential store unavailable')) }, 10000)
    child.stdout.on('data', chunk => { output += chunk; if (output.length > 64000) child.kill() })
    child.stderr.resume()
    child.on('error', () => { clearTimeout(timer); reject(new Error('Credential store unavailable')) })
    child.on('close', code => { clearTimeout(timer); code === 0 ? resolve(output) : reject(new Error('Credential store unavailable')) })
    child.stdin.on('error', () => {})
    child.stdin.end(value)
  })
}
export class GitHubAuth {
  private credentials = new Map<string, Credentials>()
  private sessions = new Map<string, Session>()
  private refreshes = new Map<string, Promise<string>>()
  private refreshControllers = new Map<string,AbortController>()
  private pendingStarts = new Map<string,AbortController>()
  private generation = 0
  private userGenerations = new Map<string,number>()
  constructor(private fetcher: Fetch = fetch, private accounts?: AccountHooks) {}
  private changingApps = new Set<string>()
  beginAppChange(userId: string) {
    if (this.changingApps.has(userId)) fail('BUSY', 'Aguarde a troca da GitHub App.')
    this.changingApps.add(userId)
    this.cancelUser(userId)
  }
  endAppChange(userId: string) { this.changingApps.delete(userId) }
  private configuration(userId: string) {
    if (this.changingApps.has(userId)) fail('BUSY', 'Aguarde a troca da GitHub App.')
    return readAppConfiguration(userId)
  }
  clientId(userId: string) { return this.configuration(userId)?.clientId || '' }
  private oauthError(data: any) {
    const errors: Record<string,[string,string]> = {
      incorrect_client_credentials: ['INVALID_CLIENT_ID','O GitHub recusou o Client ID. Confira a configuração da sua App.'],
      device_flow_disabled: ['DEVICE_FLOW_DISABLED','Habilite Device Flow nas configurações da sua GitHub App.'],
      unverified_user_email: ['UNVERIFIED_EMAIL','Verifique seu e-mail principal no GitHub antes de autorizar.']
    }
    if (errors[data.error]) { const [code,message]=errors[data.error]; fail(code,message,400) }
  }
  private async oauth(userId: string, path: string, body: Record<string, string>, signal?: AbortSignal) {
    const clientId = this.clientId(userId)
    if (!clientId) return fail('APP_NOT_CONFIGURED', 'Configure o Client ID e o slug da sua GitHub App neste perfil.', 503)
    let response: Response
    try { response = await this.fetcher(`https://github.com/login/${path}`, { method: 'POST', redirect: 'error', signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(30000)]) : AbortSignal.timeout(30000),
      headers: { Accept: 'application/json', 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ client_id: clientId, ...body }) }) }
    catch { signal?.throwIfAborted(); return fail('OFFLINE', 'Não foi possível conectar ao GitHub.', 503) }
    if (!response.ok) {
      await response.body?.cancel()
      if (response.status >= 500) return fail('OFFLINE', 'GitHub indisponível. Tente novamente; seus dados locais foram preservados.', 503)
      return fail('AUTH_ERROR', 'GitHub recusou a autorização.', 502)
    }
    try { return JSON.parse((await boundedBytes(response, 64000)).toString()) } catch { return fail('AUTH_ERROR', 'Resposta de autorização inválida.', 502) }
  }
  async start(userId: string) {
    const configuration = this.configuration(userId)
    if (!configuration) return fail('APP_NOT_CONFIGURED', 'Configure o Client ID e o slug da sua GitHub App neste perfil.', 503)
    this.cancelUser(userId)
    // Bound abandoned sessions without a background polling timer.
    for (const [id, s] of this.sessions) if (s.expiresAt < Date.now()) { s.controller.abort(); this.sessions.delete(id) }
    if (this.sessions.size >= 100) return fail('AUTH_BUSY', 'Há muitas autorizações pendentes.', 429)
    const controller = new AbortController(), generation = this.generation, userGeneration = this.userGenerations.get(userId)
    this.pendingStarts.set(userId,controller)
    let data
    try { data = await this.oauth(userId, 'device/code', {scope:'offline_access'}, controller.signal) }
    finally { if (this.pendingStarts.get(userId) === controller) this.pendingStarts.delete(userId) }
    controller.signal.throwIfAborted()
    if (generation !== this.generation || userGeneration !== this.userGenerations.get(userId) || offlineVault.locked) return fail('CANCELLED', 'Autorização cancelada.')
    this.oauthError(data)
    if (readAppConfiguration(userId)?.revision !== configuration.revision) fail('APP_CHANGED', 'A GitHub App mudou. Inicie a autorização novamente.')
    if (typeof data.device_code !== 'string' || typeof data.user_code !== 'string' || data.verification_uri !== 'https://github.com/login/device' || !Number.isFinite(data.expires_in) || data.expires_in <= 0 || !Number.isFinite(data.interval) || data.interval <= 0) return fail('AUTH_ERROR', 'Resposta de autorização inválida.', 502)
    const sessionId = randomUUID(), interval = Math.max(5, data.interval)
    this.sessions.set(sessionId, { userId, deviceCode: data.device_code, expiresAt: Date.now() + Math.min(1800, data.expires_in) * 1000,
      nextPoll: Date.now() + interval * 1000, interval, state: 'pending', polling: false, controller: new AbortController(), configuration })
    return { sessionId, userCode: data.user_code, verificationUri: data.verification_uri, expiresIn: data.expires_in, interval }
  }
  async status(userId: string, id: string) {
    const s = this.sessions.get(id)
    if (!s || s.userId !== userId) return { state: 'expired' }
    if (readAppConfiguration(userId)?.revision !== s.configuration.revision) { this.cancel(userId,id); return { state:'expired',code:'APP_CHANGED' } }
    if (s.state !== 'pending') return { state: s.state, ...(s.error ? {error:s.error,code:s.code} : {}), ...(s.profileChanged ? {profileChanged:true} : {}) }
    if (s.expiresAt <= Date.now()) { s.deviceCode = ''; return { state: s.state = 'expired' } }
    if (s.polling || Date.now() < s.nextPoll) return { state: 'pending' }
    s.polling = true; s.nextPoll = Date.now() + s.interval * 1000
    try {
      const data = await this.oauth(userId, 'oauth/access_token', { device_code: s.deviceCode, grant_type: 'urn:ietf:params:oauth:grant-type:device_code' }, s.controller.signal)
      this.oauthError(data)
      if (data.error === 'slow_down') { s.interval += 5; s.nextPoll = Date.now() + s.interval * 1000 }
      else if (data.error === 'expired_token') s.state = 'expired'
      else if (data.error === 'access_denied') s.state = 'denied'
      else if (data.error && data.error !== 'authorization_pending') s.state = 'error'
      else if (data.access_token) {
        const epoch = offlineVault.epoch
        const client = new GitHubClient(async () => data.access_token, this.fetcher, s.controller.signal)
        const user = await client.request<{ id: number; login: string }>('/user')
        if (!Number.isSafeInteger(user.id) || user.id <= 0 || typeof user.login !== 'string') return fail('AUTH_ERROR', 'Identidade GitHub inválida.', 401)
        const app = await client.request<{slug:string;client_id:string;owner:{id:number};permissions:Record<string,string>;events:string[]}>(`/apps/${s.configuration.appSlug}`)
        if (app.slug !== s.configuration.appSlug || app.client_id !== s.configuration.clientId) return fail('APP_MISMATCH', 'O Client ID e o slug devem identificar a mesma GitHub App.', 400)
        if (app.owner?.id !== user.id) return fail('APP_OWNER_MISMATCH', 'Crie a GitHub App na própria conta que você está autorizando.', 403)
        if (app.permissions?.contents !== 'write' || app.permissions?.metadata !== 'read' || Object.keys(app.permissions).some(key=>!['contents','metadata'].includes(key)) || !Array.isArray(app.events) || app.events.length) return fail('APP_PERMISSIONS', 'Use somente Contents: read and write e Metadata: read-only, sem assinatura de eventos.', 403)
        if (Date.now() >= s.expiresAt) { s.state = 'expired'; s.deviceCode = ''; return { state: 'expired' } }
        s.controller.signal.throwIfAborted(); offlineVault.assertUnlocked()
        if (epoch !== offlineVault.epoch) return fail('LOCKED', 'A sessão do cofre mudou.', 423)
        const identity = {accountId:String(user.id),username:user.login}
        const target = this.accounts ? await this.accounts.prepare(userId,identity) : userId
        s.controller.signal.throwIfAborted()
        const targetApp = readAppConfiguration(target)
        if (!targetApp || targetApp.clientId !== s.configuration.clientId || targetApp.appSlug !== s.configuration.appSlug) return fail('APP_MISMATCH', 'Selecione o perfil correto e configure a GitHub App dessa conta.')
        await this.save(target, this.parseCredentials(data, identity, targetApp), () => !s.controller.signal.aborted && epoch === offlineVault.epoch && readAppConfiguration(userId)?.revision === s.configuration.revision && readAppConfiguration(target)?.revision === targetApp.revision)
        s.controller.signal.throwIfAborted()
        this.accounts?.activate(userId,target,identity)
        s.profileChanged = target !== userId
        s.state = 'authorized'; s.deviceCode = ''
      }
      if (s.state !== 'pending') s.deviceCode = ''
      return { state: s.state, ...(s.error ? {error:s.error,code:s.code} : {}), ...(s.profileChanged ? {profileChanged:true} : {}) }
    } catch (error) { if (s.controller.signal.aborted) return { state: 'denied' }; if (error instanceof SyncError && ['OFFLINE','ACCOUNT_MISMATCH','PROFILE_CHANGED'].includes(error.code)) throw error; s.deviceCode = ''; s.error = error instanceof SyncError ? error.message : 'Não foi possível autorizar. Tente novamente.'; s.code = error instanceof SyncError ? error.code : 'AUTH_ERROR'; return { state: s.state = 'error', error:s.error,code:s.code } }
    finally { s.polling = false }
  }
  private parseCredentials(data: any, identity: GitHubIdentity, app: AppConfiguration): Credentials {
    const {username,accountId} = identity
    if (typeof data.access_token !== 'string' || data.access_token.length > 4096 || typeof username !== 'string') return fail('AUTH_ERROR', 'Credenciais inválidas.', 401)
    if (data.expires_in !== undefined && (!Number.isFinite(data.expires_in) || data.expires_in <= 0)) return fail('AUTH_ERROR', 'Expiração de credenciais inválida.', 401)
    if (data.refresh_token_expires_in !== undefined && (!Number.isFinite(data.refresh_token_expires_in) || data.refresh_token_expires_in <= 0)) return fail('AUTH_ERROR', 'Expiração de credenciais inválida.', 401)
    return { access_token: data.access_token, refresh_token: typeof data.refresh_token === 'string' ? data.refresh_token : undefined,
      expiresAt: data.expires_in ? Date.now() + Number(data.expires_in) * 1000 : Number.MAX_SAFE_INTEGER,
      refreshExpiresAt: data.refresh_token_expires_in ? Date.now() + Number(data.refresh_token_expires_in) * 1000 : 0, username, accountId, clientId: app.clientId, appSlug: app.appSlug, appRevision: app.revision }
  }
  private validStored(value: Credentials, app: AppConfiguration | undefined) {
    return value && typeof value.access_token === 'string' && value.access_token.length > 0 && value.access_token.length <= 4096 &&
      typeof value.username === 'string' && value.username.length <= 100 && Number.isFinite(value.expiresAt) && Number.isFinite(value.refreshExpiresAt) &&
      typeof value.accountId === 'string' && /^[1-9][0-9]*$/.test(value.accountId) &&
      (!value.refresh_token || (typeof value.refresh_token === 'string' && value.refresh_token.length <= 4096)) && Boolean(app && value.clientId === app.clientId && value.appSlug === app.appSlug && value.appRevision === app.revision)
  }
  private validStoredFor(userId: string, value: Credentials) {
    return this.validStored(value,this.configuration(userId)) && (!this.accounts || this.accounts.accepts(userId,value))
  }
  private async save(userId: string, value: Credentials, valid: () => boolean = () => true) {
    const generation = this.generation, userGeneration = this.userGenerations.get(userId)
    let encrypted: string | null = null
    let nativeSaved = false
    if (process.platform === 'win32' && process.env.CATHUB_GITHUB_SESSION_ONLY !== '1') {
      try {
        encrypted = await dpapi(JSON.stringify(value), false)
      } catch { /* Safe session-only fallback, never plaintext persistence. */ }
    }
    if (process.platform !== 'win32' && process.env.CATHUB_GITHUB_SESSION_ONLY !== '1') {
      try { nativeSaved = await writeNativeCredentials(userId, JSON.stringify(value)) } catch { /* session fallback */ }
    }
    if (!valid() || this.generation !== generation || this.userGenerations.get(userId) !== userGeneration || offlineVault.locked) {
      if (nativeSaved) {
        privateWrite(join(privateRoot(userId), 'credentials-disabled'), Buffer.from('1'))
        await removeNativeCredentials(userId)
      }
      return fail('CANCELLED', 'Autorização cancelada.')
    }
    this.credentials.set(userId, value)
    const disabled = join(privateRoot(userId), 'credentials-disabled')
    if (encrypted) {
      try { privateWrite(join(privateRoot(userId), 'credentials.dpapi'), Buffer.from(encrypted)); nativeSaved = true }
      catch { /* Continue with memory-only credentials. */ }
    }
    if (nativeSaved && existsSync(disabled)) unlinkSync(disabled)
  }
  async load(userId: string) {
    offlineVault.assertUnlocked()
    if (!this.configuration(userId)) return undefined
    const existing = this.credentials.get(userId)
    if (existing && this.validStoredFor(userId,existing)) return existing
    this.credentials.delete(userId)
    if (existsSync(join(privateRoot(userId), 'credentials-disabled'))) return undefined
    if (process.platform === 'win32' && process.env.CATHUB_GITHUB_SESSION_ONLY !== '1') {
      const path = join(privateRoot(userId), 'credentials.dpapi'), epoch = offlineVault.epoch, generation = this.generation, userGeneration = this.userGenerations.get(userId)
      if (existsSync(path) && !lstatSync(path).isSymbolicLink() && lstatSync(path).size < 64000) {
        try { const value = JSON.parse(await dpapi(readFileSync(path, 'utf8'), true)) as Credentials
          offlineVault.assertUnlocked()
          if (epoch !== offlineVault.epoch || generation !== this.generation || userGeneration !== this.userGenerations.get(userId)) return undefined
          if (!this.validStoredFor(userId,value)) return undefined
          this.credentials.set(userId, value); return value
        } catch { /* Ask for authorization again. */ }
      }
    }
    if (process.platform !== 'win32' && process.env.CATHUB_GITHUB_SESSION_ONLY !== '1') {
      const epoch = offlineVault.epoch, generation = this.generation, userGeneration = this.userGenerations.get(userId)
      try {
        const raw = await readNativeCredentials(userId)
        if (raw && raw.length < 64000 && epoch === offlineVault.epoch && generation === this.generation && userGeneration === this.userGenerations.get(userId)) {
          offlineVault.assertUnlocked(); const value = JSON.parse(raw) as Credentials
          if (!this.validStoredFor(userId,value)) return undefined
          this.credentials.set(userId, value); return value
        }
      } catch { /* Ask for authorization again. */ }
    }
    return undefined
  }
  async token(userId: string) {
    const app = this.configuration(userId)
    if (!app) return fail('APP_NOT_CONFIGURED', 'Configure sua GitHub App neste perfil.', 503)
    const value = await this.load(userId)
    if (!value) return fail('AUTH_REQUIRED', 'Autorize sua conta GitHub.', 401)
    if (value.expiresAt > Date.now() + 60000) return value.access_token
    if (!value.refresh_token || value.refreshExpiresAt < Date.now()) return fail('TOKEN_EXPIRED', 'Autorize sua conta GitHub novamente.', 401)
    let refreshing = this.refreshes.get(userId)
    if (!refreshing) {
      const controller = new AbortController()
      this.refreshControllers.set(userId,controller)
      refreshing = (async () => {
        const data = await this.oauth(userId, 'oauth/access_token', { grant_type: 'refresh_token', refresh_token: value.refresh_token! }, controller.signal)
        if (!data.access_token) return fail('TOKEN_EXPIRED', 'Autorize sua conta GitHub novamente.', 401)
        if (this.credentials.get(userId) !== value || offlineVault.locked) return fail('CANCELLED', 'Autorização cancelada.')
        const next = this.parseCredentials(data, value, app); await this.save(userId, next, () => this.credentials.get(userId) === value); return next.access_token
      })().finally(() => { if (this.refreshControllers.get(userId) === controller) { this.refreshControllers.delete(userId); this.refreshes.delete(userId) } })
      this.refreshes.set(userId, refreshing)
    }
    return refreshing
  }
  cancel(userId: string, id: string) { const s = this.sessions.get(id); if (s?.userId === userId) { s.controller.abort(); this.sessions.delete(id) } }
  cancelUser(userId: string) { this.pendingStarts.get(userId)?.abort(); this.pendingStarts.delete(userId); for (const [id, s] of this.sessions) if (s.userId === userId) this.cancel(userId, id) }
  async disconnect(userId: string, remove: boolean) {
    this.userGenerations.set(userId, (this.userGenerations.get(userId) || 0) + 1)
    this.refreshControllers.get(userId)?.abort(); this.refreshControllers.delete(userId); this.refreshes.delete(userId)
    this.cancelUser(userId); this.credentials.delete(userId)
    if (remove) {
      // This marker prevents an unavailable OS store from silently restoring a
      // disconnected credential. A later successful authorization clears it.
      privateWrite(join(privateRoot(userId), 'credentials-disabled'), Buffer.from('1'))
      const path = join(privateRoot(userId), 'credentials.dpapi'); if (existsSync(path)) unlinkSync(path)
      if (process.env.CATHUB_GITHUB_SESSION_ONLY !== '1') await removeNativeCredentials(userId)
    }
  }
  lock() {
    this.generation++
    for (const s of this.sessions.values()) s.controller.abort()
    for (const controller of this.pendingStarts.values()) controller.abort()
    for (const controller of this.refreshControllers.values()) controller.abort()
    this.sessions.clear(); this.credentials.clear(); this.pendingStarts.clear(); this.refreshControllers.clear(); this.refreshes.clear()
  }
}
