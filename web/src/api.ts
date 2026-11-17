export type { NoteDoc, User, PageMeta, Page, Stats } from './types'

export async function api<T>(path: string, options: RequestInit = {}): Promise<T> {
  const headers = new Headers(options.headers)
  if (options.body && !(options.body instanceof FormData) && !headers.has('content-type'))
    headers.set('content-type', 'application/json')
  const response = await fetch(`/api${path}`, { ...options, headers, credentials: 'same-origin' })
  if (!response.ok) {
    const data = await response.json().catch(() => ({ error: 'Falha de conexão' }))
    throw new Error(typeof data.error === 'string' ? data.error : `Erro ${response.status}`)
  }
  return response.json() as Promise<T>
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
