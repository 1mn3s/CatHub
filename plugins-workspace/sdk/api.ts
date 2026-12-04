export async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const bridge = (window as unknown as { CatHub: { runtimeRequest(path: string, method: string, body?: string): Promise<T> } }).CatHub
  return bridge.runtimeRequest(path, init?.method || 'GET', typeof init?.body === 'string' ? init.body : undefined)
}
