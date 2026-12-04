import { api } from '../../sdk/api'

export type DnsResult = {
  hostname: string
  type: string
  durationMs: number
  records: unknown
}

export type TcpResult = {
  host: string
  port: number
  reachable: boolean
  latencyMs: number
  error: string | null
}

export type LocalIface = {
  name: string
  address: string
  family: string
  internal: boolean
  mac: string
  cidr: string | null
}

export function lookupDns(hostname: string, type: string) {
  return api<DnsResult>('/plugin-runtime/network/dns', {
    method: 'POST',
    body: JSON.stringify({ hostname, type })
  })
}

export function checkTcpPort(host: string, port: number, timeoutMs = 4000) {
  return api<TcpResult>('/plugin-runtime/network/tcp', {
    method: 'POST',
    body: JSON.stringify({ host, port, timeoutMs })
  })
}

export function fetchLocalInterfaces() {
  return api<{ interfaces: LocalIface[] }>('/plugin-runtime/network/interfaces')
}
