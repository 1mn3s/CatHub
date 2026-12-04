import { resolve, sep } from 'node:path'
import { isIP } from 'node:net'
import { AppError } from '../../http/errors.js'

const TRUSTED_RESOURCE_HOSTS = new Set([
  'download.kiwix.org',
  'www.gutenberg.org',
  'documents.devdocs.io',
  'huggingface.co',
  'cdn-lfs.huggingface.co',
  'cdn-lfs-us-1.huggingface.co',
  'alphacephei.com',
  'raw.githubusercontent.com',
  'github.com',
  'objects.githubusercontent.com',
  'download.geonames.org',
  'docs.opencv.org'
])

export function isPrivateOrMetadataHost(hostname: string): boolean {
  const lower = hostname.toLowerCase().replace(/^\[|\]$/g, '')
  if (lower === 'metadata.google.internal' || lower === '169.254.169.254' || lower === '0.0.0.0') {
    return true
  }
  const ipVersion = isIP(lower)
  if (ipVersion === 4) {
    const parts = lower.split('.').map(Number)
    if (parts[0] === 169 && parts[1] === 254) return true
    if (parts[0] === 0) return true
  }
  return false
}

export function validateResourceDownloadUrl(rawUrl: string): URL {
  let parsed: URL
  try {
    parsed = new URL(rawUrl)
  } catch {
    throw new AppError('URL de recurso inválida', 400)
  }
  if (parsed.protocol !== 'https:') {
    throw new AppError('Apenas downloads via HTTPS são permitidos para recursos externos', 400)
  }
  if (isPrivateOrMetadataHost(parsed.hostname)) {
    throw new AppError('Host de destino bloqueado por política de segurança', 403)
  }
  if (!TRUSTED_RESOURCE_HOSTS.has(parsed.hostname.toLowerCase())) {
    throw new AppError(`Origem não autorizada no catálogo de recursos: ${parsed.hostname}`, 403)
  }
  return parsed
}

export function sanitizeFileName(raw: string): string {
  const cleaned = raw
    .replace(/[/\\?%*:|"<>]/g, '_')
    .replace(/\.\.+/g, '.')
    .trim()
  if (!cleaned || cleaned === '.' || cleaned === '..') {
    throw new AppError('Nome de arquivo inválido', 400)
  }
  return cleaned.slice(0, 140)
}

export function safeResolveInside(baseDir: string, ...segments: string[]): string {
  const root = resolve(baseDir)
  const target = resolve(root, ...segments)
  const rootPrefix = root.endsWith(sep) ? root : root + sep
  if (target !== root && !target.startsWith(rootPrefix)) {
    throw new AppError('Acesso fora do diretório de recursos bloqueado (path traversal)', 400)
  }
  return target
}

export function validateCustomStorageDir(rawDir: string): string {
  const trimmed = rawDir.trim()
  if (!trimmed || trimmed.includes('\0') || trimmed.includes('..')) {
    throw new AppError('Diretório de armazenamento inválido', 400)
  }
  const resolved = resolve(trimmed)
  const candidates = [
    trimmed.replace(/\\/g, '/').toLowerCase(),
    resolved.replace(/\\/g, '/').toLowerCase()
  ]
  const blockedPrefixes = [
    'c:/windows',
    'c:/program files',
    '/etc',
    '/usr',
    '/bin',
    '/sbin',
    '/boot',
    '/sys',
    '/proc'
  ]
  if (
    candidates.some((candidate) =>
      blockedPrefixes.some((p) => candidate === p || candidate.startsWith(`${p}/`))
    )
  ) {
    throw new AppError('Diretório de sistema não permitido para armazenamento de recursos', 400)
  }
  return resolved
}
