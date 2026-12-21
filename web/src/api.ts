export type { NoteDoc, User, PageMeta, Page, Stats } from './types'
import { reportClientLog } from './diagnostics/clientLogger'

export class ApiError extends Error {
  readonly status: number
  readonly data?: Record<string, unknown>
  constructor(message: string, status: number, data?: Record<string, unknown>) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.data = data
  }
}

let localProfile: string | null = null
let rootProfile: string | null = null
export function hasLocalProfile() { return localProfile !== null }
export function browserDraftScope() { return localProfile && localProfile !== rootProfile ? localProfile : '' }
export function fetchWithProfile(input: RequestInfo | URL, options: RequestInit = {}) {
  const path = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
  if (!localProfile || !path.startsWith('/api/')) return fetch(input, options)
  const headers = new Headers(options.headers)
  headers.set('X-CatHub-Profile', localProfile)
  return fetch(input, {...options, headers})
}

const inflightGets = new Map<string, Promise<unknown>>()

export async function api<T>(path: string, options: RequestInit = {}): Promise<T> {
  const method = (options.method || 'GET').toUpperCase()
  const canCoalesce = method === 'GET' && !options.signal && !options.body
  if (canCoalesce) {
    const existing = inflightGets.get(path)
    if (existing) return existing as Promise<T>
  }

  const run = (async () => {
    const headers = new Headers(options.headers)
    if (localProfile) headers.set('X-CatHub-Profile', localProfile)
    if (options.body && !(options.body instanceof FormData) && !headers.has('content-type'))
      headers.set('content-type', 'application/json')
    let response: Response
    try {
      response = await fetch(`/api${path}`, { ...options, headers, credentials: 'same-origin' })
    } catch (err) {
      if (!path.startsWith('/diagnostics/') && !(err instanceof DOMException && err.name === 'AbortError')) {
        reportClientLog({
          level: 'ERROR',
          scope: 'api.network',
          message: `Falha de rede em ${method} /api${path}: ${err instanceof Error ? err.message : String(err)}`
        })
      }
      throw new Error('Sem conexão com o servidor local. Suas edições continuam seguras nesta aba.')
    }
    const responseProfile = response.headers.get('X-CatHub-Profile')
    if (!localProfile && responseProfile) {
      localProfile = responseProfile
      rootProfile = response.headers.get('X-CatHub-Root-Profile')
    }
    if (!response.ok) {
      const data = await response.json().catch(() => ({ error: 'Falha de conexão' }))
      if (data.vaultLocked) window.dispatchEvent(new Event('cathub:vault-locked'))
      const msg = typeof data.error === 'string' ? data.error : `Erro ${response.status}`
      if (!path.startsWith('/diagnostics/') && !(response.status === 401 && path === '/auth/me')) {
        reportClientLog({
          level: response.status >= 500 ? 'ERROR' : 'WARN',
          scope: 'api.http',
          message: `${method} /api${path} -> HTTP ${response.status}: ${msg}`
        })
      }
      throw new ApiError(msg, response.status, data && typeof data === 'object' ? data : undefined)
    }
    return (await response.json()) as T
  })()

  if (canCoalesce) {
    inflightGets.set(path, run)
    run.finally(() => inflightGets.delete(path)).catch(() => {})
  }
  return run
}

export async function uploadImage(file: File, signal?: AbortSignal): Promise<string> {
  if (file.size > 5 * 1024 * 1024) throw new Error('A imagem deve ter até 5 MB')
  const body = new FormData()
  body.append('file', file)
  const res = await api<{ url: string }>('/uploads', { method: 'POST', body, signal })
  return res.url
}

export function triggerNativeDownload(path: string, fileName: string) {
  const a = document.createElement('a')
  a.href = `/api${path}`
  a.download = fileName
  a.rel = 'noopener'
  document.body.appendChild(a)
  a.click()
  a.remove()
}

export async function download(
  path: string,
  fileName: string,
  options?: {
    method?: 'GET' | 'POST'
    body?: unknown
    signal?: AbortSignal
    estimatedBytes?: number
    onProgress?: (progress: { loaded: number; total: number }) => void
  }
) {
  // For very large GET downloads (>256 MB), stream straight to disk via the browser's
  // native download manager so multi-GB videos and gallery ZIPs never exhaust JS heap RAM.
  if (
    (!options?.method || options.method === 'GET') &&
    options?.estimatedBytes &&
    options.estimatedBytes > 256 * 1024 * 1024
  ) {
    triggerNativeDownload(path, fileName)
    return
  }

  const method = options?.method || 'GET'
  const res = await fetchWithProfile(`/api${path}`, {
    method,
    credentials: 'same-origin',
    signal: options?.signal,
    ...(options?.body !== undefined
      ? {
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(options.body)
        }
      : {})
  })
  if (!res.ok) {
    const d = await res.json().catch(() => ({ error: 'Falha no download' }))
    throw new Error(d.error)
  }
  const totalHeader =
    Number(res.headers.get('content-length') || 0) ||
    Number(res.headers.get('x-gallery-total-bytes') || 0)
  let blob: Blob
  if (res.body && options?.onProgress) {
    const reader = res.body.getReader()
    const chunks: BlobPart[] = []
    let loaded = 0
    options.onProgress({ loaded: 0, total: totalHeader })
    try {
      while (true) {
        const { done, value } = await reader.read()
        if (done) break
        if (value) {
          chunks.push(value)
          loaded += value.byteLength
          options.onProgress({ loaded, total: totalHeader })
        }
      }
    } finally {
      reader.releaseLock()
    }
    blob = new Blob(chunks, { type: res.headers.get('content-type') || 'application/octet-stream' })
  } else {
    blob = await res.blob()
  }
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = fileName
  document.body.appendChild(a)
  a.click()
  a.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 5000)
}
