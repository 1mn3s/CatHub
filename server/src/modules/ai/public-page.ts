import { lookup } from 'node:dns/promises'
import { isIP } from 'node:net'
import { request as httpRequest } from 'node:http'
import { request as httpsRequest } from 'node:https'
import { createBrotliDecompress, createGunzip, createInflate } from 'node:zlib'
import type { Readable } from 'node:stream'
import { APP_VERSION } from '../../version.js'

export function isPublicAddress(address: string) {
  const host = address.toLowerCase().replace(/^\[|\]$/g, '')
  if (isIP(host) === 4) {
    const [a, b, c] = host.split('.').map(Number)
    return !(a === 0 || a === 10 || a === 127 || a >= 224 || (a === 100 && b >= 64 && b <= 127) ||
      (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && (b === 168 || b === 0)) ||
      (a === 198 && (b === 18 || b === 19 || (b === 51 && c === 100))) || (a === 203 && b === 0 && c === 113))
  }
  if (isIP(host) === 6) {
    const first = parseInt(host.split(':')[0], 16)
    return first >= 0x2000 && first <= 0x3fff && !host.startsWith('2001:db8:') && !host.startsWith('2001:0:')
  }
  return false
}

export function isSafePublicUrl(raw: string) {
  try {
    const url = new URL(raw), host = url.hostname.replace(/^\[|\]$/g, '').toLowerCase()
    return ['http:', 'https:'].includes(url.protocol) && !url.username && !url.password &&
      !['localhost', 'local', 'internal'].some(suffix => host === suffix || host.endsWith('.' + suffix)) &&
      (isIP(host) ? isPublicAddress(host) : host.includes('.'))
  } catch { return false }
}

/** DNS is resolved and checked before connecting; pin the connection to that address. */
async function pinnedGet(url: URL, signal: AbortSignal): Promise<Response> {
  const host = url.hostname.replace(/^\[|\]$/g, '')
  let stopLookup: (() => void) | undefined
  const aborted = new Promise<never>((_resolve, reject) => {
    stopLookup = () => reject(signal.reason || new Error('Leitura cancelada'))
    signal.addEventListener('abort', stopLookup, { once: true })
  })
  let addresses: Array<{ address: string; family: number }>
  try {
    signal.throwIfAborted()
    addresses = isIP(host) ? [{ address: host, family: isIP(host) }] : await Promise.race([lookup(host, { all: true, verbatim: true }), aborted])
  } finally { if (stopLookup) signal.removeEventListener('abort', stopLookup) }
  signal.throwIfAborted()
  if (!addresses.length || addresses.some(item => !isPublicAddress(item.address))) throw new Error('Destino não público')
  const pinned = addresses.find(item => item.family === 4) || addresses[0]
  return new Promise((resolve, reject) => {
    let settled = false
    const finish = (response: Response) => { if (!settled) { settled = true; resolve(response) } }
    const fail = (err: unknown) => { if (!settled) { settled = true; reject(err) } }
    const request = (url.protocol === 'https:' ? httpsRequest : httpRequest)(url, {
      signal, family: pinned.family,
      headers: {
        accept: 'text/html,text/plain;q=0.9',
        'accept-encoding': 'gzip, deflate, br, identity',
        'accept-language': 'pt-BR,pt;q=0.9,en;q=0.7',
        'user-agent': `CatHub/${APP_VERSION} (Local Research)`
      },
      lookup: (_hostname, _options, callback) => callback(null, pinned.address, pinned.family)
    }, response => {
      response.on('error', fail)
      const headers = new Headers()
      for (const [key, value] of Object.entries(response.headers)) if (value !== undefined) headers.set(key, Array.isArray(value) ? value.join(', ') : value)
      if ([301, 302, 303, 307, 308].includes(response.statusCode || 0)) {
        response.resume(); finish(new Response(null, { status: response.statusCode, headers })); return
      }
      const type = headers.get('content-type') || ''
      const encoding = (headers.get('content-encoding') || 'identity').split(',')[0].trim().toLowerCase()
      if (!/text\/(?:html|plain)/i.test(type)) { response.destroy(); finish(new Response(null, { status: 415 })); return }
      let stream: Readable = response
      if (encoding === 'gzip' || encoding === 'x-gzip') {
        const gunzip = createGunzip()
        response.pipe(gunzip)
        stream = gunzip
      } else if (encoding === 'deflate') {
        const inflate = createInflate()
        response.pipe(inflate)
        stream = inflate
      } else if (encoding === 'br') {
        const brotli = createBrotliDecompress()
        response.pipe(brotli)
        stream = brotli
      } else if (encoding !== 'identity' && encoding !== '') {
        response.destroy(); finish(new Response(null, { status: 415 })); return
      }
      headers.delete('content-encoding')
      headers.delete('content-length')
      stream.on('error', fail)
      let length = 0
      const chunks: Buffer[] = []
      stream.on('data', (chunk: Buffer) => {
        const available = Math.max(0, 600_000 - length)
        if (available > 0) {
          chunks.push(chunk.subarray(0, available))
          length += Math.min(chunk.length, available)
        }
        if (chunk.length > available || length >= 600_000) {
          finish(new Response(Buffer.concat(chunks), { status: response.statusCode, headers }))
          response.destroy()
          if (stream !== response) stream.destroy()
        }
      })
      stream.on('end', () => finish(new Response(Buffer.concat(chunks), { status: response.statusCode, headers })))
    })
    request.on('error', fail); request.end()
  })
}

export async function fetchPublicPage(raw: string, signal: AbortSignal, fetchFn?: typeof fetch): Promise<Response | null> {
  let url = raw
  for (let redirects = 0; redirects <= 4; redirects++) {
    signal.throwIfAborted()
    if (!isSafePublicUrl(url)) return null
    const response = fetchFn
      ? await fetchFn(url, { signal, redirect: 'manual', credentials: 'omit', headers: { accept: 'text/html,text/plain;q=0.9' } })
      : await pinnedGet(new URL(url), signal)
    if ([301, 302, 303, 307, 308].includes(response.status)) {
      const location = response.headers.get('location'); await response.body?.cancel()
      if (!location) return null
      url = new URL(location, url).toString()
      continue
    }
    return response
  }
  return null
}
