import { digest } from './storage.js'
import { fail, type Policy, type SyncConfig } from './types.js'

const extensions: Record<string, string[]> = { 'image/png': ['png'], 'image/jpeg': ['jpg', 'jpeg'], 'image/gif': ['gif'], 'image/webp': ['webp'] }
export function imageMime(bytes: Buffer): string | null {
  if (bytes.length < 12) return null
  if (bytes.subarray(0, 8).equals(Buffer.from([137,80,78,71,13,10,26,10]))) return 'image/png'
  if (bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255) return 'image/jpeg'
  if (/^GIF8[79]a/.test(bytes.toString('ascii',0,6))) return 'image/gif'
  if (bytes.toString('ascii',0,4) === 'RIFF' && bytes.toString('ascii',8,12) === 'WEBP') return 'image/webp'
  return null
}
export function allowedImage(info: { name: string; mime: string; size: number }, policy: Policy, config: SyncConfig, header?: Buffer) {
  if (/\.(mp4|mov|mkv|webm|avi|m4v|mpeg|mpg|ogv)(?:$|[?#])/i.test(info.name) || info.mime.startsWith('video/')) return false
  const ext = info.name.split('.').pop()?.toLowerCase() || ''
  if (!(extensions[info.mime]?.includes(ext)) || info.size > Math.min(25, config.maxImageMb) * 1024 * 1024 || info.size < 12) return false
  if (policy === 'local-only' || (policy !== 'include' && !config.syncImages)) return false
  return !header || imageMime(header) === info.mime
}
// An excluded payload becomes a stable portable placeholder. The source note is
// never rewritten. Explicit policy uses the placeholder's stable identifier.
export type InlineImage = (id: string, mime: string, bytes: Buffer) => string
export function sanitize(value: unknown, config: SyncConfig, policy: (id: string) => Policy, videoContext = false, depth = 0, inline?: InlineImage): unknown {
  if (depth > 100) return fail('INVALID_CONTENT', 'Conteúdo excede o limite de profundidade.')
  if (typeof value === 'string') {
    const placeholder = (raw: string) => `cathub-local:${digest(raw)}`
    if (/\b(?:gh[pousr]_|github_pat_)[a-z0-9_]{12,}|-----BEGIN [A-Z ]*PRIVATE KEY-----/i.test(value)) return placeholder(value)
    // Reject embedded local paths even in plugin JSON and Markdown links.
    if (/(?:file:\/\/|(?:^|[\s"'(])(?:[a-z]:[\\/]|\\\\)|(?:^|[\s"'(])\/(?:Users|home|tmp|var|mnt|Volumes|etc|usr|opt|root|media)\/)/i.test(value)) return placeholder(value)
    let result = value.replace(/data:([^;,\s]*)(?:;[^,\s]*)?,([a-z0-9+/=%\r\n-]+)/gi, (raw, mime: string, payload: string) => {
      const hash = digest(raw), id = `${hash.slice(0,8)}-${hash.slice(8,12)}-4${hash.slice(13,16)}-a${hash.slice(17,20)}-${hash.slice(20,32)}`
      const p = policy(id) === 'inherit' ? policy(hash) : policy(id)
      if ((videoContext && p !== 'include') || p === 'local-only' || (!config.syncImages && p !== 'include') || !extensions[mime.toLowerCase()] || payload.length > Math.ceil(config.maxImageMb * 1024 * 1024 * 4/3) + 16) return placeholder(raw)
      const bytes = Buffer.from(payload.replace(/\s/g, ''), 'base64')
      if (imageMime(bytes) !== mime.toLowerCase() || bytes.length > config.maxImageMb * 1024 * 1024) return placeholder(raw)
      return inline ? inline(id, mime.toLowerCase(), bytes) : raw
    })
    // Bare base64 in plugin payloads is never implicitly exported, including
    // short signatures, URL-safe base64 and JSON-stringified nested payloads.
    if (/^[a-z0-9+/_=-]{32,}$/i.test(result) && !/^[a-f0-9]{32,64}$/i.test(result)) {
      const header = Buffer.from(result.slice(0,128), 'base64')
      if (result.length > 256 || (videoContext && !/^[a-f0-9-]{36}$/i.test(result)) || imageMime(header) || header.toString('ascii',4,8) === 'ftyp' || header.subarray(0,4).equals(Buffer.from([0x1a,0x45,0xdf,0xa3]))) result = placeholder(result)
    }
    if (/^[\s]*[\[{]/.test(result)) {
      let parsed: unknown
      try { parsed = JSON.parse(result) } catch { /* ordinary text */ }
      if (parsed && typeof parsed === 'object') return JSON.stringify(sanitize(parsed, config, policy, videoContext, depth + 1, inline))
    }
    return result
  }
  if (Array.isArray(value)) return value.map(v => sanitize(v, config, policy, videoContext, depth + 1, inline))
  if (value && typeof value === 'object') {
    const obj = value as Record<string, unknown>
    if (obj.type === 'Buffer' && Array.isArray(obj.data)) return `cathub-local:${digest(JSON.stringify(obj))}`
    const video = videoContext || /video/i.test(String(obj.type || obj.mime || obj.kind || '')) || /\.(mp4|mov|mkv|webm|avi)$/i.test(String(obj.name || ''))
    return Object.fromEntries(Object.entries(obj).map(([key, v]) => {
      if (/^(?:__proto__|constructor|prototype)$/.test(key)) return fail('INVALID_CONTENT', 'Campo inválido no documento.')
      if (/^(?:password|access_token|refresh_token|client_secret|privateKey|authorization|apiKey|env|localPath|absolutePath|folderLock)$/i.test(key)) return [key, null]
      if (/^(?:bytes|buffer|binary|base64)$/i.test(key) && Array.isArray(v)) return [key, `cathub-local:${digest(JSON.stringify(v))}`]
      return [key, sanitize(v, config, policy, video || /thumbnail|poster|preview/i.test(key), depth + 1, inline)]
    }))
  }
  return value
}
export function extractAttachmentRefs(value: unknown) {
  const refs = new Map<string, { id: string; kind: 'upload' | 'asset'; video: boolean }>()
  const walk = (v: unknown, video = false, depth = 0) => {
    if (depth > 100) return fail('INVALID_CONTENT', 'Referências excedem o limite de profundidade.')
    if (typeof v === 'string') {
      if (/^\s*[\[{]/.test(v)) {
        let parsed: unknown
        try { parsed = JSON.parse(v) } catch { /* Markdown or ordinary text */ }
        if (parsed && typeof parsed === 'object') { walk(parsed, video, depth + 1); return }
      }
      for (const m of v.matchAll(/\/api\/(uploads|workspace\/assets)\/([a-z0-9_-]{4,100})/gi)) {
        const key = `${m[1] === 'uploads' ? 'upload' : 'asset'}:${m[2]}`
        refs.set(key, { id: m[2], kind: m[1] === 'uploads' ? 'upload' : 'asset', video: video || refs.get(key)?.video || false })
      }
    } else if (Array.isArray(v)) v.forEach(x => walk(x, video, depth + 1))
    else if (v && typeof v === 'object') {
      const obj = v as Record<string, unknown>
      video ||= /video/i.test(String(obj.type || obj.mime || obj.kind || ''))
      for (const [key, x] of Object.entries(obj)) walk(x, video || /thumbnail|poster|preview/i.test(key), depth + 1)
    }
  }
  walk(value)
  return refs
}
