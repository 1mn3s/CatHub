import { gitSha, SyncError, fail } from './types.js'
import { SOURCE_REPOSITORY } from './source-repository.js'

export type Fetch = typeof fetch
// Never propagate a remote response body: it can contain credentials, paths or attacker text.
export class GitHubClient {
  private blockedUntil = 0
  constructor(private token: () => Promise<string>, private fetcher: Fetch = fetch, readonly signal?: AbortSignal, private repositoryScope?: string, private accountId?: string, private repositoryId?: string) {}
  async request<T>(path: string, method = 'GET', body?: unknown, limit = 40 * 1024 * 1024): Promise<T> {
    if (!path.startsWith('/') || path.includes('://')) fail('INVALID_PATH', 'Caminho GitHub inválido.', 400)
    if (path.startsWith('/repos/') && this.repositoryScope) {
      const allowed = repoPath(this.repositoryScope).toLowerCase(), actual = path.toLowerCase()
      if (actual !== allowed && !actual.startsWith(`${allowed}/`) && !actual.startsWith(`${allowed}?`)) fail('REPOSITORY_SCOPE', 'A operação está fora do repositório selecionado.', 403)
    }
    if (this.blockedUntil > Date.now()) throw new SyncError('Aguarde o limite da API GitHub.', 'RATE_LIMIT', 429, this.blockedUntil)
    this.signal?.throwIfAborted()
    const token = await this.token()
    let response: Response
    try {
      response = await this.fetcher(`https://api.github.com${path}`, {
        method, redirect: 'error', signal: this.signal ? AbortSignal.any([this.signal, AbortSignal.timeout(60_000)]) : AbortSignal.timeout(60_000),
        headers: { Accept: 'application/vnd.github+json', Authorization: `Bearer ${token}`, 'User-Agent': 'CatHub-GitHub-Sync',
          'X-GitHub-Api-Version': '2022-11-28', 'Content-Type': 'application/json' },
        ...(body === undefined ? {} : { body: JSON.stringify(body) })
      })
    } catch { this.signal?.throwIfAborted(); throw new SyncError('GitHub indisponível. Seus dados locais foram preservados.', 'OFFLINE', 503) }
    if (response.status === 429 || (response.status === 403 && (response.headers.get('x-ratelimit-remaining') === '0' || response.headers.has('retry-after')))) {
      const seconds = Number(response.headers.get('retry-after') || 60), reset = Number(response.headers.get('x-ratelimit-reset') || 0) * 1000
      this.blockedUntil = Math.min(Date.now() + 86400_000, Math.max(Date.now() + (Number.isFinite(seconds) ? Math.max(1, seconds) : 60) * 1000,
        Number.isFinite(reset) ? reset : 0))
      await response.body?.cancel()
      throw new SyncError('Limite da API GitHub atingido. Tente mais tarde.', 'RATE_LIMIT', 429, this.blockedUntil)
    }
    if (!response.ok) {
      await response.body?.cancel()
      const status = response.status
      if (status >= 500) throw new SyncError('GitHub indisponível. Seus dados locais foram preservados.', 'OFFLINE', 503)
      throw new SyncError(status === 401 ? 'Autorize sua conta GitHub novamente.' : 'GitHub recusou a operação.',
        status === 401 ? 'TOKEN_EXPIRED' : status === 404 ? 'NOT_FOUND' : status === 422 || status === 409 ? 'REMOTE_CHANGED' : 'GITHUB_ERROR', status === 401 ? 401 : status === 404 ? 404 : 409)
    }
    if (response.status === 204) return undefined as T
    const data = await boundedBytes(response, limit)
    try { return JSON.parse(data.toString('utf8')) as T } catch { return fail('INVALID_RESPONSE', 'Resposta GitHub inválida.') }
  }
  async privateRepository(repository: string) {
    const repo = await this.request<{ id: number; owner: {id:number;login:string}; full_name: string; private: boolean; default_branch: string; permissions?: { push?: boolean } }>(repoPath(repository))
    repoPath(repo.full_name)
    if (this.accountId && String(repo.owner?.id) !== this.accountId) fail('ACCOUNT_MISMATCH', 'O repositório deve pertencer ? conta autorizada.', 403)
    if (this.repositoryId && String(repo.id) !== this.repositoryId) fail('REPOSITORY_CHANGED', 'O repositório selecionado foi substituído. Conecte novamente.', 403)
    if (repo.private !== true) fail('PUBLIC_REPOSITORY', 'Somente repositórios privados são permitidos.', 403)
    if (repo.permissions?.push === false) fail('REPOSITORY_PERMISSION', 'A GitHub App precisa de Contents: read and write neste repositório.', 403)
    return repo
  }
  async blob(repository: string, sha: string, limit: number) {
    if (!gitSha.test(sha)) fail('INVALID_BLOB', 'Identificador de arquivo inválido.')
    const blob = await this.request<{ encoding: string; size: number; content: string }>(`${repoPath(repository)}/git/blobs/${sha}`, 'GET', undefined, Math.ceil(limit * 1.4) + 4096)
    if (blob.encoding !== 'base64' || !Number.isInteger(blob.size) || blob.size > limit || blob.size < 0 || typeof blob.content !== 'string') fail('INVALID_BLOB', 'Arquivo remoto inválido ou grande demais.')
    const bytes = Buffer.from(blob.content.replace(/\s/g, ''), 'base64')
    if (bytes.length !== blob.size || bytes.length > limit) fail('INVALID_BLOB', 'Tamanho remoto inválido.')
    return bytes
  }
}
export function repoPath(repository: string) {
  if (repository.toLowerCase().replace(/\.git$/,'') === SOURCE_REPOSITORY.toLowerCase()) fail('SOURCE_REPOSITORY_FORBIDDEN', 'O repositório de código do CatHub nunca pode armazenar suas notas.', 403)
  if (!/^[a-zA-Z0-9_.-]+\/[a-zA-Z0-9_.-]+$/.test(repository) || repository.split('/').some(p => p === '.' || p === '..')) fail('INVALID_REPOSITORY', 'Informe owner/repository.', 400)
  return `/repos/${repository}`
}
export function branchPath(branch: string) {
  if (!branch || branch.length > 200 || /[\s~^:?*\[\\]|\.\.|@\{|\/\/|^\/|\/$|\.$|\.lock(?:\/|$)/.test(branch)) fail('INVALID_BRANCH', 'Branch inválido.', 400)
  return branch.split('/').map(encodeURIComponent).join('/')
}
export async function boundedBytes(response: Response, limit: number) {
  if (Number(response.headers.get('content-length') || 0) > limit) { await response.body?.cancel(); return fail('LIMIT_EXCEEDED', 'Resposta remota acima do limite.', 413) }
  const chunks: Uint8Array[] = []; let size = 0
  const reader = response.body?.getReader()
  if (!reader) return Buffer.alloc(0)
  try { while (true) { const next = await reader.read(); if (next.done) break
    size += next.value.length
    if (size > limit) { await reader.cancel(); return fail('LIMIT_EXCEEDED', 'Resposta remota acima do limite.', 413) }
    chunks.push(next.value)
  } } finally { reader.releaseLock() }
  return Buffer.concat(chunks, size)
}
