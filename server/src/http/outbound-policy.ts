import { lookup as dnsLookup } from 'node:dns/promises'
import { isIP } from 'node:net'
import { AppError } from './errors.js'

export type HostClassification = 'metadata' | 'loopback' | 'private' | 'public'

export type OutboundPolicyOptions = {
  allowLocalhost?: boolean
  allowPrivateNetwork?: boolean
  httpsOnly?: boolean
  allowedProtocols?: string[]
  maxRedirects?: number
  resolveDns?: boolean
  lookupFn?: (hostname: string) => Promise<Array<{ address: string }>>
  fetchFn?: typeof fetch
}

const METADATA_HOSTS = new Set([
  'metadata.google.internal',
  'metadata.goog',
  'instance-data',
  'instance-data.ec2.internal'
])

const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308])

/**
 * Normalizes a URL hostname by stripping IPv6 brackets, zone IDs, and trailing dots.
 */
export function normalizeHostname(rawHost: string): string {
  return rawHost
    .trim()
    .toLowerCase()
    .replace(/^\[|\]$/g, '')
    .replace(/%.*$/, '')
    .replace(/\.+$/, '')
}

function parseIpv4MappedFromIpv6(ip: string): string | null {
  // Dotted form: ::ffff:127.0.0.1
  const dotted = ip.match(/^::ffff:(\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3})$/i)
  if (dotted && isIP(dotted[1]) === 4) return dotted[1]
  // Hex form: ::ffff:7f00:1 or 0:0:0:0:0:ffff:7f00:0001
  const hex = ip.match(/^(?:::ffff:|(?:0+:){5}ffff:)([0-9a-f]{1,4}):([0-9a-f]{1,4})$/i)
  if (hex) {
    const hi = parseInt(hex[1], 16)
    const lo = parseInt(hex[2], 16)
    return `${(hi >> 8) & 0xff}.${hi & 0xff}.${(lo >> 8) & 0xff}.${lo & 0xff}`
  }
  return null
}

function classifyIpv4(ip: string): HostClassification {
  const parts = ip.split('.').map(Number)
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
    return 'metadata'
  }
  const [a, b] = parts
  // 0.0.0.0/8 ("this network") & 169.254.0.0/16 (link-local / cloud metadata)
  if (a === 0 || (a === 169 && b === 254)) return 'metadata'
  // 127.0.0.0/8 (loopback)
  if (a === 127) return 'loopback'
  // RFC1918 private + RFC6598 CGNAT (100.64.0.0/10)
  if (a === 10) return 'private'
  if (a === 172 && b >= 16 && b <= 31) return 'private'
  if (a === 192 && b === 168) return 'private'
  if (a === 100 && b >= 64 && b <= 127) return 'private'
  return 'public'
}

function isExpandedIpv6Loopback(ip: string): boolean {
  // Matches ::1, 0:0:0:0:0:0:0:1, 0000:...:0001, etc.
  const normalized = ip.replace(/(^|:)0+(?=[0-9a-f])/g, '$1')
  return normalized === '::1' || normalized === '0:0:0:0:0:0:0:1'
}

function isExpandedIpv6Unspecified(ip: string): boolean {
  const normalized = ip.replace(/(^|:)0+(?=[0-9a-f])/g, '$1')
  return normalized === '::' || normalized === '0:0:0:0:0:0:0:0'
}

export function classifyIpAddress(rawIp: string): HostClassification {
  const ip = normalizeHostname(rawIp)
  const ver = isIP(ip)
  if (ver === 4) return classifyIpv4(ip)
  if (ver === 6) {
    const mappedV4 = parseIpv4MappedFromIpv6(ip)
    if (mappedV4) return classifyIpv4(mappedV4)
    if (isExpandedIpv6Unspecified(ip)) return 'metadata'
    if (isExpandedIpv6Loopback(ip)) return 'loopback'
    // Link-local fe80::/10 (fe80..febf)
    if (/^fe[89ab][0-9a-f]:/i.test(ip) || /^fe[89ab][0-9a-f]$/i.test(ip)) return 'metadata'
    // Unique local fc00::/7 (fc00..fdff)
    if (/^f[cd][0-9a-f]{2}:/i.test(ip)) return 'private'
    return 'public'
  }
  return 'public'
}

export function classifyHost(rawHost: string): HostClassification {
  const host = normalizeHostname(rawHost)
  if (!host) return 'metadata'
  if (METADATA_HOSTS.has(host)) return 'metadata'
  if (isIP(host)) return classifyIpAddress(host)
  if (host === 'localhost' || host.endsWith('.localhost')) return 'loopback'
  if (host.endsWith('.local') || host.endsWith('.internal')) return 'private'
  return 'public'
}

function checkClassificationAllowed(
  classification: HostClassification,
  options: OutboundPolicyOptions
) {
  if (classification === 'metadata') {
    throw new AppError('Endereço bloqueado pela política anti-SSRF', 403)
  }
  if (classification === 'loopback' && !options.allowLocalhost) {
    throw new AppError('Requisições para localhost desabilitadas nas configurações', 403)
  }
  if (classification === 'private' && !options.allowPrivateNetwork) {
    throw new AppError('Endereço de rede privada bloqueado pela política anti-SSRF', 403)
  }
}

export function validateOutboundUrlSync(rawUrl: string, options: OutboundPolicyOptions = {}): URL {
  let parsed: URL
  try {
    parsed = new URL(rawUrl.trim())
  } catch {
    throw new AppError('URL inválida', 400)
  }
  const allowedProtocols = options.httpsOnly
    ? ['https:']
    : (options.allowedProtocols ?? ['http:', 'https:'])
  if (!allowedProtocols.includes(parsed.protocol)) {
    throw new AppError(
      options.httpsOnly
        ? 'Apenas requisições via HTTPS são permitidas'
        : 'Apenas protocolos http e https são permitidos',
      400
    )
  }
  if (parsed.username || parsed.password) {
    throw new AppError('Credenciais embutidas na URL não são permitidas', 400)
  }
  const classification = classifyHost(parsed.hostname)
  checkClassificationAllowed(classification, options)
  return parsed
}

export async function assertOutboundUrlAllowed(
  rawUrl: string,
  options: OutboundPolicyOptions = {}
): Promise<URL> {
  const parsed = validateOutboundUrlSync(rawUrl, options)
  const host = normalizeHostname(parsed.hostname)
  const shouldResolveDns =
    options.resolveDns !== undefined
      ? options.resolveDns
      : Boolean(options.lookupFn || !options.fetchFn)

  if (shouldResolveDns && !isIP(host)) {
    const resolver =
      options.lookupFn ??
      ((h: string) => dnsLookup(h, { all: true }))
    let records: Array<{ address: string }>
    try {
      records = await resolver(host)
    } catch {
      throw new AppError(`Não foi possível resolver o endereço: ${host}`, 502)
    }
    if (!records.length) {
      throw new AppError(`Nenhum endereço IP retornado para: ${host}`, 502)
    }
    for (const rec of records) {
      checkClassificationAllowed(classifyIpAddress(rec.address), options)
    }
  }
  return parsed
}

/**
 * Executes an outbound HTTP request while enforcing the unified anti-SSRF policy
 * on the initial URL AND every redirect hop (with DNS resolution check).
 */
export async function safeOutboundFetch(
  rawUrl: string,
  init: RequestInit = {},
  options: OutboundPolicyOptions = {}
): Promise<{ response: Response; finalUrl: string }> {
  const fetchImpl = options.fetchFn ?? fetch
  const maxRedirects = options.maxRedirects ?? 5
  let currentUrl = (await assertOutboundUrlAllowed(rawUrl, options)).toString()
  let currentMethod = (init.method || 'GET').toUpperCase()
  let currentBody = init.body
  const currentHeaders = new Headers(init.headers)

  for (let hop = 0; hop <= maxRedirects; hop++) {
    const response = await fetchImpl(currentUrl, {
      ...init,
      method: currentMethod,
      headers: currentHeaders,
      body: currentBody,
      redirect: 'manual'
    })

    if (!REDIRECT_STATUSES.has(response.status)) {
      return { response, finalUrl: currentUrl }
    }

    const location = response.headers.get('location')
    if (!location) {
      return { response, finalUrl: currentUrl }
    }
    if (hop === maxRedirects) {
      throw new AppError(`Muitos redirecionamentos (máximo ${maxRedirects})`, 502)
    }

    let nextUrl: URL
    try {
      nextUrl = new URL(location, currentUrl)
    } catch {
      throw new AppError('Redirecionamento com URL inválida', 502)
    }

    const prevOrigin = new URL(currentUrl).origin
    await assertOutboundUrlAllowed(nextUrl.toString(), options)

    if (nextUrl.origin !== prevOrigin) {
      currentHeaders.delete('authorization')
      currentHeaders.delete('cookie')
    }
    if (
      response.status === 303 ||
      ((response.status === 301 || response.status === 302) && currentMethod === 'POST')
    ) {
      currentMethod = 'GET'
      currentBody = undefined
    }
    currentUrl = nextUrl.toString()
  }

  throw new AppError(`Muitos redirecionamentos (máximo ${maxRedirects})`, 502)
}
