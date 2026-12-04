export type CatHubPluginInit = {
  plugin: {
    id: string
    name: string
    version: string
    permissions: string[]
  }
  config: Record<string, unknown>
  theme: 'light' | 'dark'
  cssVars?: Record<string, string>
  initialQuery: string
  initialTab?: string
}

export interface CatHubBridgeAPI {
  ready(): Promise<CatHubPluginInit>
  getInit(): CatHubPluginInit | null
  onThemeChange(cb: (theme: 'light' | 'dark', cssVars: Record<string, string>) => void): () => void
  notify(text: string, tone?: 'info' | 'ok' | 'error'): Promise<void>
  createNote(title: string, markdown: string): Promise<{ id: string; title: string }>
  listNotes(query?: string): Promise<Array<{ id: string; title: string; preview?: string }>>
  readNote(id: string): Promise<{ id: string; title: string; markdown: string }>
  createFlashcard(front: string, back: string, deck?: string): Promise<{ id: string }>
  indexKnowledgeForAI(params: {
    title: string
    extractedText: string
    description?: string
    kind?: 'book' | 'pdf' | 'image'
  }): Promise<{ id: string }>
  proxyFetch(params: {
    url: string
    method?: string
    headers?: Record<string, string>
    body?: string
  }): Promise<{
    ok: boolean
    status: number
    statusText: string
    durationMs: number
    sizeBytes: number
    contentType: string
    headers: Record<string, string>
    body: string
  }>
  getCapabilities(): Promise<{
    os: { platform: string; arch: string; release: string; nodeVersion: string }
    binaries: Record<string, { available: boolean; version: string | null }>
  }>
  networkDns(hostname: string, type?: string): Promise<{ hostname: string; type: string; durationMs: number; records: unknown }>
  networkTcp(host: string, port: number, timeoutMs?: number): Promise<{ host: string; port: number; reachable: boolean; latencyMs: number; error: string | null }>
  networkInterfaces(): Promise<{ interfaces: Array<{ name: string; address: string; family: string; internal: boolean; mac: string; cidr: string | null }> }>
  terminalAllowed(): Promise<{ commands: Array<{ command: string; description: string }> }>
  terminalExec(command: string): Promise<{ command: string; exitCode: number; stdout: string; stderr: string }>
  saveConfig(patch: Record<string, unknown>): Promise<void>
  openPlugin(pluginId: string, query?: string, tab?: string): Promise<void>
  startAudioRecording(): Promise<void>
  stopAudioRecording(): Promise<Blob>
  recognizeImage(
    file: File,
    lang?: 'por' | 'eng' | 'por+eng',
    onProgress?: (percent: number, status: string) => void
  ): Promise<string>
  reportHeight(): void
}

declare global {
  interface Window {
    CatHub: CatHubBridgeAPI
  }
}
