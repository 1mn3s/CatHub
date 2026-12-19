import { randomUUID } from 'node:crypto'
import { spawn } from 'node:child_process'
import { existsSync, readFileSync, unlinkSync, lstatSync } from 'node:fs'
import { join } from 'node:path'
import { offlineVault } from '../../persistence/vault-crypto.js'
import { boundedBytes, GitHubClient, type Fetch } from './github-client.js'
import { privateRoot, privateWrite } from './storage.js'
import { fail, SyncError } from './types.js'
import { readNativeCredentials, removeNativeCredentials, writeNativeCredentials } from './credential-store.js'

type Credentials = { access_token: string; refresh_token?: string; expiresAt: number; refreshExpiresAt: number; username: string; clientId: string }
type Session = { userId: string; deviceCode: string; expiresAt: number; nextPoll: number; interval: number; state: string; polling: boolean; controller: AbortController }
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
  constructor(private fetcher: Fetch = fetch) {}
  clientId() { return process.env.CATHUB_GITHUB_CLIENT_ID?.trim() || '' }
  private async oauth(path: string, body: Record<string, string>, signal?: AbortSignal) {
    if (!this.clientId()) return fail('APP_NOT_CONFIGURED', 'Configure CATHUB_GITHUB_CLIENT_ID para autorizar a GitHub App.', 503)
    let response: Response
    try { response = await this.fetcher(`https://github.com/login/${path}`, { method: 'POST', redirect: 'error', signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(30000)]) : AbortSignal.timeout(30000),
      headers: { Accept: 'application/json', 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ client_id: this.clientId(), ...body }) }) }
    catch { signal?.throwIfAborted(); return fail('OFFLINE', 'Não foi possível conectar ao GitHub.', 503) }
    if (!response.ok) { await response.body?.cancel(); return fail('AUTH_ERROR', 'GitHub recusou a autorização.', 502) }
    try { return JSON.parse((await boundedBytes(response, 64000)).toString()) } catch { return fail('AUTH_ERROR', 'Resposta de autorização inválida.', 502) }
  }
  async start(userId: string) {
    this.cancelUser(userId)
    // Bound abandoned sessions without a background polling timer.
    for (const [id, s] of this.sessions) if (s.expiresAt < Date.now()) { s.controller.abort(); this.sessions.delete(id) }
    if (this.sessions.size >= 100) return fail('AUTH_BUSY', 'Há muitas autorizações pendentes.', 429)
    const controller = new AbortController(), generation = this.generation, userGeneration = this.userGenerations.get(userId)
    this.pendingStarts.set(userId,controller)
    let data
    try { data = await this.oauth('device/code', {}, controller.signal) }
    finally { if (this.pendingStarts.get(userId) === controller) this.pendingStarts.delete(userId) }
    controller.signal.throwIfAborted()
    if (generation !== this.generation || userGeneration !== this.userGenerations.get(userId) || offlineVault.locked) return fail('CANCELLED', 'Autorização cancelada.')
    if (typeof data.device_code !== 'string' || typeof data.user_code !== 'string' || data.verification_uri !== 'https://github.com/login/device' || !Number.isFinite(data.expires_in) || data.expires_in <= 0 || !Number.isFinite(data.interval) || data.interval <= 0) return fail('AUTH_ERROR', 'Resposta de autorização inválida.', 502)
    const sessionId = randomUUID(), interval = Math.max(5, data.interval)
    this.sessions.set(sessionId, { userId, deviceCode: data.device_code, expiresAt: Date.now() + Math.min(1800, data.expires_in) * 1000,
      nextPoll: Date.now() + interval * 1000, interval, state: 'pending', polling: false, controller: new AbortController() })
    return { sessionId, userCode: data.user_code, verificationUri: data.verification_uri, expiresIn: data.expires_in, interval }
  }
  async status(userId: string, id: string) {
    const s = this.sessions.get(id)
    if (!s || s.userId !== userId) return { state: 'expired' }
    if (s.state !== 'pending') return { state: s.state }
    if (s.expiresAt <= Date.now()) { s.deviceCode = ''; return { state: s.state = 'expired' } }
    if (s.polling || Date.now() < s.nextPoll) return { state: 'pending' }
    s.polling = true; s.nextPoll = Date.now() + s.interval * 1000
    try {
      const data = await this.oauth('oauth/access_token', { device_code: s.deviceCode, grant_type: 'urn:ietf:params:oauth:grant-type:device_code' }, s.controller.signal)
      if (data.error === 'slow_down') { s.interval += 5; s.nextPoll = Date.now() + s.interval * 1000 }
      else if (data.error === 'expired_token') s.state = 'expired'
      else if (data.error === 'access_denied') s.state = 'denied'
      else if (data.error && data.error !== 'authorization_pending') s.state = 'error'
      else if (data.access_token) {
        const epoch = offlineVault.epoch
        const client = new GitHubClient(async () => data.access_token, this.fetcher, s.controller.signal)
        const user = await client.request<{ login: string }>('/user')
        if (Date.now() >= s.expiresAt) { s.state = 'expired'; s.deviceCode = ''; return { state: 'expired' } }
        s.controller.signal.throwIfAborted(); offlineVault.assertUnlocked()
        if (epoch !== offlineVault.epoch) return fail('LOCKED', 'A sessão do cofre mudou.', 423)
        await this.save(userId, this.parseCredentials(data, user.login), () => !s.controller.signal.aborted && epoch === offlineVault.epoch)
        s.controller.signal.throwIfAborted()
        s.state = 'authorized'; s.deviceCode = ''
      }
      if (s.state !== 'pending') s.deviceCode = ''
      return { state: s.state }
    } catch (error) { if (s.controller.signal.aborted) return { state: 'denied' }; if (error instanceof SyncError && error.code === 'OFFLINE') throw error; s.deviceCode = ''; return { state: s.state = 'error' } }
    finally { s.polling = false }
  }
  private parseCredentials(data: any, username: string): Credentials {
    if (typeof data.access_token !== 'string' || data.access_token.length > 4096 || typeof username !== 'string') return fail('AUTH_ERROR', 'Credenciais inválidas.', 401)
    if (data.expires_in !== undefined && (!Number.isFinite(data.expires_in) || data.expires_in <= 0)) return fail('AUTH_ERROR', 'Expiração de credenciais inválida.', 401)
    if (data.refresh_token_expires_in !== undefined && (!Number.isFinite(data.refresh_token_expires_in) || data.refresh_token_expires_in <= 0)) return fail('AUTH_ERROR', 'Expiração de credenciais inválida.', 401)
    return { access_token: data.access_token, refresh_token: typeof data.refresh_token === 'string' ? data.refresh_token : undefined,
      expiresAt: data.expires_in ? Date.now() + Number(data.expires_in) * 1000 : Number.MAX_SAFE_INTEGER,
      refreshExpiresAt: data.refresh_token_expires_in ? Date.now() + Number(data.refresh_token_expires_in) * 1000 : 0, username, clientId: this.clientId() }
  }
  private validStored(value: Credentials) {
    return value && typeof value.access_token === 'string' && value.access_token.length > 0 && value.access_token.length <= 4096 &&
      typeof value.username === 'string' && value.username.length <= 100 && Number.isFinite(value.expiresAt) && Number.isFinite(value.refreshExpiresAt) &&
      (!value.refresh_token || (typeof value.refresh_token === 'string' && value.refresh_token.length <= 4096)) && value.clientId === this.clientId()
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
    const existing = this.credentials.get(userId)
    if (existing && this.validStored(existing)) return existing
    this.credentials.delete(userId)
    if (existsSync(join(privateRoot(userId), 'credentials-disabled'))) return undefined
    if (process.platform === 'win32' && process.env.CATHUB_GITHUB_SESSION_ONLY !== '1') {
      const path = join(privateRoot(userId), 'credentials.dpapi'), epoch = offlineVault.epoch, generation = this.generation, userGeneration = this.userGenerations.get(userId)
      if (existsSync(path) && !lstatSync(path).isSymbolicLink() && lstatSync(path).size < 64000) {
        try { const value = JSON.parse(await dpapi(readFileSync(path, 'utf8'), true)) as Credentials
          offlineVault.assertUnlocked()
          if (epoch !== offlineVault.epoch || generation !== this.generation || userGeneration !== this.userGenerations.get(userId)) return undefined
          if (!this.validStored(value)) return undefined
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
          if (!this.validStored(value)) return undefined
          this.credentials.set(userId, value); return value
        }
      } catch { /* Ask for authorization again. */ }
    }
    return undefined
  }
  async token(userId: string) {
    if (!this.clientId()) return fail('APP_NOT_CONFIGURED', 'Configure CATHUB_GITHUB_CLIENT_ID.', 503)
    const value = await this.load(userId)
    if (!value) return fail('AUTH_REQUIRED', 'Autorize sua conta GitHub.', 401)
    if (value.expiresAt > Date.now() + 60000) return value.access_token
    if (!value.refresh_token || value.refreshExpiresAt < Date.now()) return fail('TOKEN_EXPIRED', 'Autorize sua conta GitHub novamente.', 401)
    let refreshing = this.refreshes.get(userId)
    if (!refreshing) {
      const controller = new AbortController()
      this.refreshControllers.set(userId,controller)
      refreshing = (async () => {
        const data = await this.oauth('oauth/access_token', { grant_type: 'refresh_token', refresh_token: value.refresh_token! }, controller.signal)
        if (!data.access_token) return fail('TOKEN_EXPIRED', 'Autorize sua conta GitHub novamente.', 401)
        if (this.credentials.get(userId) !== value || offlineVault.locked) return fail('CANCELLED', 'Autorização cancelada.')
        const next = this.parseCredentials(data, value.username); await this.save(userId, next, () => this.credentials.get(userId) === value); return next.access_token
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
