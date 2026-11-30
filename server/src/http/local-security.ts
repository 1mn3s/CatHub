import type { MiddlewareHandler } from 'hono'
import { getConnInfo } from '@hono/node-server/conninfo'
import { config } from '../config.js'
import type { AppEnv } from './types.js'

export function isLoopback(address: string | undefined) {
  return !!address && ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(address)
}

function localOrigin(value: string) {
  const url = new URL(value)
  if (
    url.origin !== value ||
    url.protocol !== 'http:' ||
    !['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)
  )
    throw Error('PERSONAL_LOCAL requires a literal loopback HTTP origin')
  return url
}

export function localPolicy(port: number, publicOrigin: string) {
  const origins = new Set(
    ['127.0.0.1', 'localhost', '[::1]'].map((host) => `http://${host}:${port}`)
  )
  if (publicOrigin) {
    const parsed = localOrigin(publicOrigin)
    origins.add(parsed.origin)
    if (parsed.port) {
      for (const host of ['127.0.0.1', 'localhost', '[::1]']) {
        origins.add(`http://${host}:${parsed.port}`)
      }
    }
  }
  const hosts = new Set([...origins].map((origin) => new URL(origin).host))
  return (input: {
    peer?: string
    url: string
    host?: string
    origin?: string
    method: string
    fetchSite?: string
    forwarded: boolean
  }) => {
    if (!isLoopback(input.peer) || input.forwarded || input.fetchSite === 'cross-site') return false
    const url = new URL(input.url)
    if (!hosts.has(url.host) || input.host !== url.host || url.protocol !== 'http:') return false
    if (input.origin && !origins.has(input.origin)) return false
    return ['GET', 'HEAD', 'OPTIONS'].includes(input.method) || !!input.origin
  }
}

// Config is validated during app construction, not on the first request.
export function localSecurity(): MiddlewareHandler<AppEnv> {
  const allowed = localPolicy(config.port, config.publicOrigin)
  return async (c, next) => {
    let peer: string | undefined
    try {
      peer = getConnInfo(c).remote.address
    } catch {
      /* Missing socket: fail closed. */
    }
    const isOAuthCallback =
      c.req.method === 'GET' && c.req.path === '/api/drive-vault/oauth/callback'
    if (
      !allowed({
        peer,
        url: c.req.url,
        host: c.req.header('host'),
        origin: c.req.header('origin'),
        method: c.req.method,
        fetchSite: isOAuthCallback ? undefined : c.req.header('sec-fetch-site'),
        forwarded: ['forwarded', 'x-forwarded-for', 'x-forwarded-host', 'x-forwarded-proto'].some(
          (header) => !!c.req.header(header)
        )
      })
    )
      return c.json(
        {
          error:
            'PERSONAL_LOCAL: acesso permitido somente neste dispositivo e origem local aprovada.'
        },
        403
      )
    c.header('Cross-Origin-Resource-Policy', 'same-origin')
    await next()
  }
}
