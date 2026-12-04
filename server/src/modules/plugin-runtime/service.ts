import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { promises as dns } from 'node:dns'
import { createConnection, isIP } from 'node:net'
import { networkInterfaces, platform, arch, release } from 'node:os'
import { AppError } from '../../http/errors.js'
import { getPlugin } from '../plugins/service.js'
import { isPrivateOrMetadataHost } from '../resources/security.js'

const execFileAsync = promisify(execFile)

async function probeBinary(cmd: string, args: string[]): Promise<{ available: boolean; version: string | null }> {
  try {
    const { stdout, stderr } = await execFileAsync(cmd, args, {
      timeout: 2500,
      windowsHide: true,
      maxBuffer: 128 * 1024
    })
    const firstLine = (stdout || stderr || '').split(/\r?\n/).find((l) => l.trim())?.trim() ?? null
    return { available: true, version: firstLine ? firstLine.slice(0, 140) : 'detected' }
  } catch {
    return { available: false, version: null }
  }
}

export async function getRuntimeCapabilities() {
  const [ffmpeg, python, git, whisper, piper] = await Promise.all([
    probeBinary('ffmpeg', ['-version']),
    probeBinary(platform() === 'win32' ? 'python' : 'python3', ['--version']),
    probeBinary('git', ['--version']),
    probeBinary('whisper-cli', ['--help']),
    probeBinary('piper', ['--help'])
  ])

  let sympyAvailable = false
  if (python.available) {
    const sympyCheck = await probeBinary(platform() === 'win32' ? 'python' : 'python3', [
      '-c',
      'import sympy; print(sympy.__version__)'
    ])
    sympyAvailable = sympyCheck.available
  }

  return {
    os: {
      platform: platform(),
      arch: arch(),
      release: release(),
      nodeVersion: process.version
    },
    binaries: {
      ffmpeg,
      python,
      sympy: { available: sympyAvailable, version: null },
      git,
      whisper,
      piper
    }
  }
}

const ALLOWED_PROXY_METHODS = new Set(['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD'])
const BLOCKED_REQUEST_HEADERS = new Set(['host', 'cookie', 'connection', 'content-length'])

export async function executeSafeProxy(
  rawBody: unknown,
  options?: { allowLocalhost?: boolean; fetchFn?: typeof fetch }
) {
  const body = rawBody && typeof rawBody === 'object' ? (rawBody as Record<string, unknown>) : {}
  const rawUrl = typeof body.url === 'string' ? body.url.trim() : ''
  const method = typeof body.method === 'string' ? body.method.toUpperCase() : 'GET'
  if (!ALLOWED_PROXY_METHODS.has(method)) {
    throw new AppError(`Método HTTP não suportado: ${method}`, 400)
  }

  let parsed: URL
  try {
    parsed = new URL(rawUrl)
  } catch {
    throw new AppError('URL inválida', 400)
  }
  if (!['http:', 'https:'].includes(parsed.protocol)) {
    throw new AppError('Apenas protocolos http e https são permitidos', 400)
  }
  const host = parsed.hostname.toLowerCase()
  if (isPrivateOrMetadataHost(host)) {
    throw new AppError('Endereço bloqueado pela política anti-SSRF', 403)
  }
  const isLocal = host === 'localhost' || host === '127.0.0.1' || host === '::1'
  if (isLocal && !options?.allowLocalhost) {
    throw new AppError('Requisições para localhost desabilitadas nas configurações', 403)
  }

  const reqHeaders = new Headers()
  reqHeaders.set('user-agent', 'CatHub-PluginRuntime/1.3 (+https://github.com/cathub)')
  if (body.headers && typeof body.headers === 'object' && !Array.isArray(body.headers)) {
    for (const [k, v] of Object.entries(body.headers as Record<string, unknown>)) {
      if (typeof v !== 'string') continue
      if (BLOCKED_REQUEST_HEADERS.has(k.toLowerCase())) continue
      reqHeaders.set(k, v.slice(0, 1024))
    }
  }

  const reqBody =
    method !== 'GET' && method !== 'HEAD' && typeof body.body === 'string'
      ? body.body.slice(0, 512 * 1024)
      : undefined

  const startedAt = Date.now()
  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(), 15_000)
  try {
    const fetchImpl = options?.fetchFn ?? fetch
    const res = await fetchImpl(parsed.toString(), {
      method,
      headers: reqHeaders,
      body: reqBody,
      signal: controller.signal,
      redirect: 'follow'
    })
    const arrayBuf = await res.arrayBuffer()
    if (arrayBuf.byteLength > 3 * 1024 * 1024) {
      throw new AppError('Resposta excede o limite seguro de 3 MB', 413)
    }
    const text = new TextDecoder('utf-8', { fatal: false }).decode(arrayBuf)
    const responseHeaders: Record<string, string> = {}
    res.headers.forEach((val, key) => {
      if (key.toLowerCase() !== 'set-cookie') responseHeaders[key] = val
    })
    return {
      ok: res.ok,
      status: res.status,
      statusText: res.statusText,
      durationMs: Date.now() - startedAt,
      sizeBytes: arrayBuf.byteLength,
      contentType: res.headers.get('content-type') || '',
      headers: responseHeaders,
      body: text
    }
  } catch (err) {
    if (err instanceof AppError) throw err
    throw new AppError(
      err instanceof Error && err.name === 'AbortError'
        ? 'Tempo limite excedido (15s) ao consultar o servidor remoto'
        : `Falha ao conectar: ${err instanceof Error ? err.message : String(err)}`,
      502
    )
  } finally {
    clearTimeout(timeout)
  }
}

const VALID_HOSTNAME = /^[a-zA-Z0-9.-]{1,253}$/
const ALLOWED_DNS_TYPES = new Set(['A', 'AAAA', 'MX', 'TXT', 'NS', 'CNAME'])

export async function runDnsLookup(rawBody: unknown) {
  const body = rawBody && typeof rawBody === 'object' ? (rawBody as Record<string, unknown>) : {}
  const hostname = typeof body.hostname === 'string' ? body.hostname.trim() : ''
  const recordType = typeof body.type === 'string' ? body.type.toUpperCase() : 'A'
  if (!hostname || !VALID_HOSTNAME.test(hostname)) {
    throw new AppError('Hostname inválido para consulta DNS', 400)
  }
  if (!ALLOWED_DNS_TYPES.has(recordType)) {
    throw new AppError('Tipo de registro DNS não suportado', 400)
  }
  const startedAt = Date.now()
  try {
    const records = await dns.resolve(hostname, recordType as 'A' | 'AAAA' | 'MX' | 'TXT' | 'NS' | 'CNAME')
    return {
      hostname,
      type: recordType,
      durationMs: Date.now() - startedAt,
      records
    }
  } catch (err) {
    throw new AppError(
      `Consulta DNS (${recordType}) falhou para ${hostname}: ${err instanceof Error ? err.message : String(err)}`,
      400
    )
  }
}

export async function runTcpCheck(rawBody: unknown) {
  const body = rawBody && typeof rawBody === 'object' ? (rawBody as Record<string, unknown>) : {}
  const host = typeof body.host === 'string' ? body.host.trim() : ''
  const port = Number(body.port)
  const timeoutMs = Math.max(500, Math.min(8000, Number(body.timeoutMs) || 3500))
  if (!host || (!VALID_HOSTNAME.test(host) && !isIP(host))) {
    throw new AppError('Host inválido', 400)
  }
  if (isPrivateOrMetadataHost(host)) {
    throw new AppError('Host bloqueado por política de segurança', 403)
  }
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new AppError('Porta TCP deve estar entre 1 e 65535', 400)
  }
  const startedAt = Date.now()
  return new Promise<{ host: string; port: number; reachable: boolean; latencyMs: number; error: string | null }>(
    (resolve) => {
      const socket = createConnection({ host, port })
      let settled = false
      const done = (reachable: boolean, error: string | null) => {
        if (settled) return
        settled = true
        socket.destroy()
        resolve({ host, port, reachable, latencyMs: Date.now() - startedAt, error })
      }
      socket.setTimeout(timeoutMs)
      socket.once('connect', () => done(true, null))
      socket.once('timeout', () => done(false, `Timeout após ${timeoutMs}ms`))
      socket.once('error', (err) => done(false, err.message))
    }
  )
}

export function listLocalNetworkInterfaces() {
  const raw = networkInterfaces()
  const result: Array<{
    name: string
    address: string
    family: string
    internal: boolean
    mac: string
    cidr: string | null
  }> = []
  for (const [name, list] of Object.entries(raw)) {
    if (!list) continue
    for (const iface of list) {
      result.push({
        name,
        address: iface.address,
        family: String(iface.family),
        internal: iface.internal,
        mac: iface.mac,
        cidr: iface.cidr
      })
    }
  }
  return result
}

const SAFE_LOCAL_COMMANDS: Record<string, { bin: string; args: string[]; description: string }> = {
  'node -v': { bin: process.execPath, args: ['-v'], description: 'Versão do Node.js' },
  'git --version': { bin: 'git', args: ['--version'], description: 'Versão do Git' },
  'git status -s': { bin: 'git', args: ['status', '-s'], description: 'Status curto do repositório Git' },
  'git log -n 5 --oneline': { bin: 'git', args: ['log', '-n', '5', '--oneline'], description: 'Últimos 5 commits' },
  'python --version': { bin: platform() === 'win32' ? 'python' : 'python3', args: ['--version'], description: 'Versão do Python' },
  'ffmpeg -version': { bin: 'ffmpeg', args: ['-version'], description: 'Versão do FFmpeg' }
}

export function getAllowedLocalTerminalCommands() {
  return Object.entries(SAFE_LOCAL_COMMANDS).map(([command, info]) => ({
    command,
    description: info.description
  }))
}

export async function runRestrictedLocalTerminalCommand(userId: string, rawBody: unknown) {
  const plugin = getPlugin(userId, 'catterminal')
  if (plugin.config.enableLocalHostCommands !== true) {
    throw new AppError(
      'Execução local está desativada por segurança. Ative "Habilitar comandos locais seguros (Desktop)" nas configurações do CatTerminal.',
      403
    )
  }
  const body = rawBody && typeof rawBody === 'object' ? (rawBody as Record<string, unknown>) : {}
  const command = typeof body.command === 'string' ? body.command.trim() : ''
  const spec = SAFE_LOCAL_COMMANDS[command]
  if (!spec) {
    throw new AppError(
      `Comando fora da allowlist segura. Permitidos: ${Object.keys(SAFE_LOCAL_COMMANDS).join(', ')}`,
      403
    )
  }
  try {
    const { stdout, stderr } = await execFileAsync(spec.bin, spec.args, {
      timeout: 5000,
      windowsHide: true,
      maxBuffer: 256 * 1024
    })
    return {
      command,
      exitCode: 0,
      stdout: stdout.slice(0, 32_000),
      stderr: stderr.slice(0, 8_000)
    }
  } catch (err) {
    const e = err as { code?: number; stdout?: string; stderr?: string; message?: string }
    return {
      command,
      exitCode: typeof e.code === 'number' ? e.code : 1,
      stdout: (e.stdout || '').slice(0, 32_000),
      stderr: (e.stderr || e.message || 'Falha ao executar comando').slice(0, 8_000)
    }
  }
}
