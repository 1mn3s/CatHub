export type { NoteDoc, User, PageMeta, Page, Stats } from './types'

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
    if (options.body && !(options.body instanceof FormData) && !headers.has('content-type'))
      headers.set('content-type', 'application/json')
    let response: Response
    try {
      response = await fetch(`/api${path}`, { ...options, headers, credentials: 'same-origin' })
    } catch {
      throw new Error('Sem conexão com o servidor local. Suas edições continuam seguras nesta aba.')
    }
    if (!response.ok) {
      const data = await response.json().catch(() => ({ error: 'Falha de conexão' }))
      throw new Error(typeof data.error === 'string' ? data.error : `Erro ${response.status}`)
    }
    return (await response.json()) as T
  })()

  if (canCoalesce) {
    inflightGets.set(path, run)
    run.finally(() => inflightGets.delete(path)).catch(() => {})
  }
  return run
}

export async function uploadImage(file: File): Promise<string> {
  if (file.size > 5 * 1024 * 1024) throw new Error('A imagem deve ter até 5 MB')
  const body = new FormData()
  body.append('file', file)
  const res = await api<{ url: string }>('/uploads', { method: 'POST', body })
  return res.url
}

export async function download(path: string, fileName: string) {
  const res = await fetch(`/api${path}`, { credentials: 'same-origin' })
  if (!res.ok) {
    const d = await res.json().catch(() => ({ error: 'Falha no download' }))
    throw new Error(d.error)
  }
  const blob = await res.blob(),
    url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = fileName
  document.body.appendChild(a)
  a.click()
  a.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 1500)
}
