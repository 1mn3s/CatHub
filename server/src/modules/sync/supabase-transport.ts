import { AppError } from '../../http/errors.js'

export type CloudCiphertext = { v: 1; iv: string; tag: string; data: string }
export type CloudRemoteItem = { id: string; ciphertext: CloudCiphertext }
export type CloudSession = { refresh_token: string; access_token: string; user: { id: string; email?: string } }
export type CloudHead = { revision: number; keyring: unknown }
export type CloudFetch = typeof fetch

export function validateCloudProject(raw: unknown): string {
  try {
    const url = new URL(String(raw || '').trim())
    if (url.protocol !== 'https:' || !/^[a-z0-9-]+\.supabase\.co$/.test(url.hostname) ||
      url.port || url.username || url.password || url.search || url.hash || !['', '/'].includes(url.pathname)) throw Error()
    return url.origin
  } catch { throw new AppError('Informe a URL HTTPS do projeto, como https://seu-projeto.supabase.co.', 400) }
}

export function validatePublishableKey(raw: unknown): string {
  const key = typeof raw === 'string' ? raw.trim() : ''
  if (key.length > 4096) throw new AppError('Chave pública inválida.', 400)
  if (/^sb_publishable_[a-zA-Z0-9_-]{10,}$/.test(key)) return key
  try {
    if (key.split('.').length === 3 && JSON.parse(Buffer.from(key.split('.')[1], 'base64url').toString()).role === 'anon') return key
  } catch { /* reject privileged or malformed keys */ }
  throw new AppError('Use a chave publishable ou anon. Chaves secret e service_role não são aceitas.', 400)
}

export class SupabaseTransport {
  constructor(private url: string, private key: string, private fetchFn: CloudFetch = fetch) {}

  private async request<T>(path: string, body: unknown, token?: string): Promise<T> {
    let response: Response
    try {
      response = await this.fetchFn(this.url + path, {
        method: 'POST', redirect: 'error', signal: AbortSignal.timeout(30_000),
        headers: { apikey: this.key, 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
        body: JSON.stringify(body)
      })
    } catch { throw new AppError('Sem conexão com sua nuvem. Suas notas continuam disponíveis neste dispositivo.', 400) }
    const reader = response.body?.getReader()
    const chunks: Uint8Array[] = []
    let size = 0
    if (reader) {
      try {
        while (true) {
          const part = await reader.read()
          if (part.done) break
          size += part.value.byteLength
          if (size > 40 * 1024 * 1024) { await reader.cancel(); throw new AppError('A resposta da nuvem ultrapassou o limite seguro. Nenhuma nota foi removida.', 413) }
          chunks.push(part.value)
        }
      } catch (error) {
        if (error instanceof AppError) throw error
        throw new AppError('A conexão com a nuvem foi interrompida. Tente novamente.', 400)
      } finally { reader.releaseLock() }
    }
    let data: Record<string, unknown>
    try { data = JSON.parse(Buffer.concat(chunks).toString('utf8')) }
    catch { throw new AppError('Resposta inválida da nuvem.', 400) }
    if (!response.ok) {
      if (response.status === 401) throw new AppError('Acesso à nuvem expirado ou credenciais incorretas. Reconecte sua conta.', 401)
      if (data.code === '40001' || response.status === 409) throw new AppError('Outro dispositivo sincronizou durante esta operação. Sincronize novamente; suas alterações foram preservadas.', 409)
      if (data.code === '42501' || response.status === 403) throw new AppError('Esta conta não está autorizada na área pessoal deste projeto Supabase.', 403)
      if (response.status === 404 || String(data.code || '').startsWith('PGRST')) throw new AppError('Configure a migração da nuvem pessoal neste projeto Supabase antes de conectar.', 400)
      throw new AppError('A nuvem recusou a operação. Confira a conta, a chave pública e a configuração do projeto.', 400)
    }
    return data as T
  }

  private validSession(session: CloudSession): CloudSession {
    if (!session?.access_token || !session.refresh_token || !/^[a-f0-9-]{36}$/i.test(session.user?.id || ''))
      throw new AppError('A nuvem não retornou uma sessão válida.', 401)
    return session
  }
  async signIn(email: string, password: string) {
    return this.validSession(await this.request<CloudSession>('/auth/v1/token?grant_type=password', { email, password }))
  }
  async refresh(refreshToken: string) {
    return this.validSession(await this.request<CloudSession>('/auth/v1/token?grant_type=refresh_token', { refresh_token: refreshToken }))
  }
  open(token: string) { return this.request<CloudHead>('/rest/v1/rpc/cathub_cloud_open', {}, token) }
  initialize(token: string, keyring: unknown) { return this.request<CloudHead>('/rest/v1/rpc/cathub_cloud_initialize', { p_keyring: keyring }, token) }
  pull(token: string, revision: number, after: string) {
    return this.request<{ items: CloudRemoteItem[]; more: boolean }>('/rest/v1/rpc/cathub_cloud_pull', { p_revision: revision, p_after: after }, token)
  }
  push(token: string, revision: number, items: CloudRemoteItem[]) {
    return this.request<{ revision: number }>('/rest/v1/rpc/cathub_cloud_push', { p_revision: revision, p_items: items }, token)
  }
}
