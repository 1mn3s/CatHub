export type SavedApiRequest = {
  id: string
  name: string
  method: string
  url: string
  headersText: string
  bodyText: string
}

export function parseHeadersText(raw: string): Record<string, string> {
  const out: Record<string, string> = {}
  for (const line of raw.split(/\r?\n/)) {
    const idx = line.indexOf(':')
    if (idx <= 0) continue
    const k = line.slice(0, idx).trim()
    const v = line.slice(idx + 1).trim()
    if (k) out[k] = v
  }
  return out
}

export function formatResponseBody(body: string, contentType: string): string {
  if (contentType.includes('json') || body.trim().startsWith('{') || body.trim().startsWith('[')) {
    try {
      return JSON.stringify(JSON.parse(body), null, 2)
    } catch {}
  }
  return body
}

export function buildCurlSnippet(method: string, url: string, headers: Record<string, string>, body?: string): string {
  const parts = [`curl -X ${method} "${url}"`]
  for (const [k, v] of Object.entries(headers)) {
    parts.push(`-H "${k}: ${v}"`)
  }
  if (body && method !== 'GET' && method !== 'HEAD') {
    parts.push(`-d '${body.replace(/'/g, "'\\''")}'`)
  }
  return parts.join(' \\\n  ')
}
