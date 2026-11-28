import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { isIP } from 'node:net'
import { networkInterfaces } from 'node:os'
import { join } from 'node:path'
import { AppError } from './errors.js'

export type NetworkConfig = {
  tailscaleIp: string
}

export function isTailscaleIpv4(host: string): boolean {
  if (isIP(host) !== 4) return false
  const octets = host.split('.').map(Number)
  return octets[0] === 100 && octets[1] >= 64 && octets[1] <= 127
}

export function isTailscaleMagicDns(host: string): boolean {
  const lower = host.toLowerCase()
  return (
    lower.endsWith('.ts.net') &&
    lower.length <= 253 &&
    /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+$/.test(lower)
  )
}

/**
 * Normalizes a Tailscale IPv4 (100.64.0.0/10), MagicDNS (*.ts.net) host,
 * or full http(s) origin pointing to one of those.
 * Returns '' when empty; throws AppError(400) for unsafe/invalid hosts.
 */
export function normalizeTailscaleTarget(raw: string | undefined): string {
  const value = String(raw || '').trim().replace(/\/+$/, '')
  if (!value) return ''
  const hasScheme = /^https?:\/\//i.test(value)
  let url: URL
  try {
    url = new URL(hasScheme ? value : `http://${value}`)
  } catch {
    throw new AppError(
      'IP/endereço Tailscale inválido. Use um IP 100.x.y.z (ex.: 100.64.0.10) ou domínio *.ts.net.',
      400
    )
  }
  if (
    !['http:', 'https:'].includes(url.protocol) ||
    url.username ||
    url.password ||
    (url.pathname && url.pathname !== '/') ||
    url.search ||
    url.hash
  ) {
    throw new AppError(
      'Informe apenas o IP Tailscale (100.x.y.z) ou origem http(s) sem caminho ou credenciais.',
      400
    )
  }
  const host = url.hostname.toLowerCase()
  if (!isTailscaleIpv4(host) && !isTailscaleMagicDns(host)) {
    throw new AppError(
      'Endereço fora do Tailscale. Use um IP na faixa 100.64.0.0/10 (ex.: 100.x.y.z) ou host *.ts.net.',
      400
    )
  }
  if (hasScheme) return url.origin
  return url.port ? `${host}:${url.port}` : host
}

export function detectTailscaleIps(): string[] {
  const found = new Set<string>()
  try {
    const interfaces = networkInterfaces()
    for (const entries of Object.values(interfaces)) {
      if (!entries) continue
      for (const entry of entries) {
        if (!entry || entry.internal) continue
        const family = String(entry.family)
        if ((family === 'IPv4' || family === '4') && isTailscaleIpv4(entry.address)) {
          found.add(entry.address)
        }
      }
    }
  } catch {
    // Ignore OS interface inspection errors
  }
  return [...found]
}

export function tailscaleOriginsFromTarget(raw: string | undefined, defaultPort: number): string[] {
  const clean = String(raw || '').trim().replace(/\/+$/, '')
  if (!clean) return []
  try {
    const normalized = normalizeTailscaleTarget(clean)
    if (!normalized) return []
    if (/^https?:\/\//i.test(normalized)) {
      return [new URL(normalized).origin]
    }
    const parsed = new URL(`http://${normalized}`)
    const host = parsed.hostname
    const port = parsed.port || String(defaultPort)
    const origins = new Set<string>()
    origins.add(`http://${host}:${port}`)
    origins.add(`https://${host}:${port}`)
    if (!parsed.port) {
      origins.add(`https://${host}`)
      if (port === '80') origins.add(`http://${host}`)
    }
    return [...origins]
  } catch {
    return []
  }
}

export function tailscaleDisplayUrl(raw: string | undefined, defaultPort: number): string {
  const clean = String(raw || '').trim().replace(/\/+$/, '')
  if (!clean) return ''
  try {
    const normalized = normalizeTailscaleTarget(clean)
    if (!normalized) return ''
    if (/^https?:\/\//i.test(normalized)) return new URL(normalized).origin
    const parsed = new URL(`http://${normalized}`)
    if (parsed.port) return `http://${parsed.hostname}:${parsed.port}`
    if (isTailscaleMagicDns(parsed.hostname)) return `https://${parsed.hostname}`
    return `http://${parsed.hostname}:${defaultPort}`
  } catch {
    return ''
  }
}

function networkConfigPath(dataDir: string) {
  return join(dataDir, 'network-config.json')
}

export function readNetworkConfig(dataDir: string): NetworkConfig {
  const filePath = networkConfigPath(dataDir)
  if (!existsSync(filePath)) return { tailscaleIp: '' }
  try {
    const parsed = JSON.parse(readFileSync(filePath, 'utf8')) as { tailscaleIp?: unknown }
    const raw = typeof parsed?.tailscaleIp === 'string' ? parsed.tailscaleIp : ''
    return { tailscaleIp: raw ? normalizeTailscaleTarget(raw) : '' }
  } catch {
    return { tailscaleIp: '' }
  }
}

export function saveNetworkConfig(
  dataDir: string,
  input: { tailscaleIp?: string }
): NetworkConfig {
  const tailscaleIp = normalizeTailscaleTarget(input.tailscaleIp)
  const next: NetworkConfig = { tailscaleIp }
  mkdirSync(dataDir, { recursive: true })
  writeFileSync(networkConfigPath(dataDir), JSON.stringify(next, null, 2) + '\n', 'utf8')
  return next
}

export function collectTailscaleAllowedOrigins(
  dataDir: string,
  defaultPort: number,
  envTailscaleIp = ''
): string[] {
  const origins = new Set<string>()
  const saved = readNetworkConfig(dataDir).tailscaleIp
  for (const target of [envTailscaleIp, saved, ...detectTailscaleIps()]) {
    for (const origin of tailscaleOriginsFromTarget(target, defaultPort)) {
      origins.add(origin)
    }
  }
  return [...origins]
}
