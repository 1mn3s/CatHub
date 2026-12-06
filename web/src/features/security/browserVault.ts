type Envelope = { encrypted: 'cathub-browser-v1'; iv: string; data: string }
let enabled = false
let key: CryptoKey | null = null
const values = new Map<string, string>()
let pending = Promise.resolve()
const toBase64 = (bytes: Uint8Array) => {
  let text = ''
  for (let i = 0; i < bytes.length; i += 8192) text += String.fromCharCode(...bytes.subarray(i, i + 8192))
  return btoa(text)
}
const fromBase64 = (text: string) => Uint8Array.from(atob(text), c => c.charCodeAt(0))
export async function protectBrowserValue(value: unknown): Promise<unknown> {
  if (!enabled) return value
  if (!key) throw new Error('Desbloqueie o cofre antes de guardar rascunhos.')
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const bytes = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, new TextEncoder().encode(JSON.stringify(value)))
  return { encrypted: 'cathub-browser-v1', iv: toBase64(iv), data: toBase64(new Uint8Array(bytes)) } satisfies Envelope
}
export async function revealBrowserValue<T>(value: unknown): Promise<T> {
  const item = value as Envelope
  if (item?.encrypted !== 'cathub-browser-v1') return value as T
  if (!key) throw new Error('Desbloqueie o cofre para recuperar os rascunhos.')
  const bytes = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: fromBase64(item.iv) }, key, fromBase64(item.data))
  return JSON.parse(new TextDecoder().decode(bytes)) as T
}
function sensitive(name: string) {
  return name === 'cathub.scratchpad.v1' || name.startsWith('cathub.studio.draft.v1.') || name === 'cathub.pending-editor-insert'
}
export async function initializeBrowserVault(active: boolean, encodedKey?: string) {
  enabled = active
  key = active && encodedKey ? await crypto.subtle.importKey('raw', fromBase64(encodedKey), 'AES-GCM', false, ['encrypt', 'decrypt']) : null
  values.clear()
  if (!active) return
  for (const storage of [localStorage, sessionStorage]) {
    for (const name of Object.keys(storage).filter(sensitive)) {
      const raw = storage.getItem(name)
      if (raw === null) continue
      let value = raw
      try { const parsed = JSON.parse(raw); if (parsed?.encrypted === 'cathub-browser-v1') value = await revealBrowserValue<string>(parsed) } catch (e) {
        if (raw.includes('cathub-browser-v1')) throw e
      }
      values.set(name, value)
      storage.setItem(name, JSON.stringify(await protectBrowserValue(value)))
    }
  }
}
export function readPrivateText(name: string, storage: Storage = localStorage) {
  return enabled ? values.get(name) ?? null : storage.getItem(name)
}
export function writePrivateText(name: string, text: string, storage: Storage = localStorage) {
  if (!enabled) { storage.setItem(name, text); return Promise.resolve() }
  values.set(name, text)
  pending = pending.catch(() => {}).then(async () => storage.setItem(name, JSON.stringify(await protectBrowserValue(text))))
  return pending
}
export function removePrivateText(name: string, storage: Storage = localStorage) { values.delete(name); storage.removeItem(name) }
export async function flushPrivateText() { await pending }
export function forgetBrowserVault() { key = null; values.clear(); enabled = true }
