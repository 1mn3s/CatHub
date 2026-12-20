import { fetchWithProfile } from '../../api'
import { api, uploadImage } from '../../api'
import { textToNoteDoc } from '../../features/library/fileImport'
import type {
  CatHubPluginHost,
  ProxyResponse,
  ResourceStorageInfo,
  ResourceView,
  RuntimeCapabilities
} from './types'

let cachedCapabilities: RuntimeCapabilities | null = null
let capabilitiesTime = 0

export async function fetchResourcesApi(pluginId?: string): Promise<{
  resources: ResourceView[]
  storage: ResourceStorageInfo
}> {
  const qs = pluginId ? `?pluginId=${encodeURIComponent(pluginId)}` : ''
  return api<{ resources: ResourceView[]; storage: ResourceStorageInfo }>(`/resources${qs}`)
}

export async function startDownloadResourceApi(resourceId: string) {
  return api(`/resources/${encodeURIComponent(resourceId)}/download`, { method: 'POST' })
}

export async function pauseDownloadResourceApi(resourceId: string) {
  return api(`/resources/${encodeURIComponent(resourceId)}/pause`, { method: 'POST' })
}

export async function cancelDownloadResourceApi(resourceId: string) {
  return api(`/resources/${encodeURIComponent(resourceId)}/cancel`, { method: 'POST' })
}

export async function deleteResourceApi(resourceId: string) {
  return api(`/resources/${encodeURIComponent(resourceId)}`, { method: 'DELETE' })
}

export async function updateResourceSettingsApi(body: {
  storageDir?: string | null
  maxDiskMb?: number
}) {
  return api<{ settings: { storageDir: string; isCustomDir: boolean; maxDiskMb: number } }>(
    '/resources/settings',
    { method: 'PATCH', body: JSON.stringify(body) }
  )
}

export async function importManualResourceApi(params: {
  pluginId: string
  resourceId?: string
  name?: string
  license?: string
  file: File
}) {
  const form = new FormData()
  form.append('pluginId', params.pluginId)
  if (params.resourceId) form.append('resourceId', params.resourceId)
  if (params.name) form.append('name', params.name)
  if (params.license) form.append('license', params.license)
  form.append('file', params.file)
  return api<{ resource: { id: string; fileName: string; sizeBytes: number; sha256: string } }>(
    '/resources/import',
    { method: 'POST', body: form }
  )
}

export function createPluginHost(params: {
  theme: 'light' | 'dark'
  initialQuery: string
  onNotify: (msg: string, tone?: 'info' | 'ok' | 'error') => void
  onNoteCreated?: (pageId: string) => void
  onOpenNote: (pageId: string) => void
  onOpenPlugin: (pluginId: string, query?: string, tab?: string) => void
  onOpenResourceManager: () => void
}): CatHubPluginHost {
  return {
    theme: params.theme,
    initialQuery: params.initialQuery,
    notify: params.onNotify,
    async createNote(title: string, markdown: string) {
      const content = textToNoteDoc(markdown, true)
      const res = await api<{ page: { id: string; title: string } }>('/pages', {
        method: 'POST',
        body: JSON.stringify({ title: title.trim() || 'Nota de Plugin', content })
      })
      params.onNoteCreated?.(res.page.id)
      params.onNotify(`Nota "${res.page.title}" salva na Biblioteca!`, 'ok')
      return res.page
    },
    async createFlashcard(front: string, back: string, deck = 'Plugins') {
      const res = await api<{ card: { id: string } }>('/flashcards', {
        method: 'POST',
        body: JSON.stringify({ front, back, deck, cardType: 'basic' })
      })
      params.onNotify(`Flashcard adicionado ao baralho "${deck}"!`, 'ok')
      return res.card
    },
    async indexKnowledgeForAI({ title, extractedText, description, kind = 'book' }) {
      const res = await api<{ document: { id: string } }>('/knowledge/documents', {
        method: 'POST',
        body: JSON.stringify({
          kind,
          title,
          description: description || 'Importado via ecossistema de plugins do CatHub',
          extractedText,
          textOrigin: 'pdf-text'
        })
      })
      params.onNotify(`"${title}" indexado para a IA local!`, 'ok')
      return res.document
    },
    async uploadAttachment(file: File) {
      const url = await uploadImage(file)
      params.onNotify('Anexo enviado para o CatHub!', 'ok')
      return url
    },
    async proxyFetch(req) {
      return api<ProxyResponse>('/plugin-runtime/proxy', {
        method: 'POST',
        body: JSON.stringify(req)
      })
    },
    async getCapabilities() {
      if (cachedCapabilities && Date.now() - capabilitiesTime < 30000) return cachedCapabilities
      cachedCapabilities = await api<RuntimeCapabilities>('/plugin-runtime/capabilities')
      capabilitiesTime = Date.now()
      return cachedCapabilities
    },
    openPlugin: params.onOpenPlugin,
    openNote: params.onOpenNote,
    openResourceManager: params.onOpenResourceManager,
    async loadInstalledResourceText(resourceId: string) {
      const res = await fetchWithProfile(`/api/resources/${encodeURIComponent(resourceId)}/file`, {
        credentials: 'same-origin'
      })
      if (!res.ok) throw new Error('Recurso local não disponível ou grande demais para leitura direta')
      const reader = res.body?.getReader()
      if (!reader) return ''
      const chunks: Uint8Array[] = []
      let size = 0
      try {
        while (true) {
          const { value, done } = await reader.read()
          if (done) break
          size += value.length
          if (size > 16 * 1024 * 1024) { await reader.cancel(); throw Error('Recurso acima de 16 MB; use o leitor específico desta base de dados.') }
          chunks.push(value)
        }
      } finally { reader.releaseLock() }
      return new Blob(chunks.map(chunk => new Uint8Array(chunk))).text()
    }
  }
}

export { formatBytesShort } from './format'
