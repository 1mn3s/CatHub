import { ApiError } from '../../api'

const CLIENT_ID_RE = /^(?:Iv1\.[A-Za-z0-9]{8,80}|Iv23li[A-Za-z0-9]{8,80})$/
const APP_SLUG_RE = /^[a-z0-9](?:[a-z0-9-]{0,98}[a-z0-9])?$/
const GITHUB_USERNAME_RE = /^[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,37}[a-zA-Z0-9])?$/
const SECRET_PREFIX_RE = /^(?:ghp_|gho_|ghu_|ghs_|ghr_|github_pat_)/i

export type SlugExtractionResult = {
  slug: string
  extractedFromUrl: boolean
  valid: boolean
  error?: string
}

export type ClientIdValidationResult = {
  clientId: string
  valid: boolean
  error?: string
}

/**
 * Extracts and validates a GitHub App slug from either a direct slug or a
 * GitHub App URL (e.g. https://github.com/apps/my-app or
 * https://github.com/settings/apps/my-app).
 */
export function extractGitHubAppSlug(rawInput: string): SlugExtractionResult {
  const trimmed = rawInput.trim()
  if (!trimmed) {
    return { slug: '', extractedFromUrl: false, valid: false }
  }

  let candidate = trimmed
  let extractedFromUrl = false

  const looksLikeUrl =
    /^https?:\/\//i.test(trimmed) ||
    /^(?:www\.)?github\.com\//i.test(trimmed) ||
    trimmed.includes('/')

  if (looksLikeUrl) {
    const normalizedUrl = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`
    try {
      const parsed = new URL(normalizedUrl)
      const host = parsed.hostname.toLowerCase()
      if (host !== 'github.com' && host !== 'www.github.com') {
        return {
          slug: '',
          extractedFromUrl: false,
          valid: false,
          error: 'Informe um slug válido ou uma URL do GitHub (github.com/apps/... ou github.com/settings/apps/...).'
        }
      }
      const segments = parsed.pathname.split('/').filter(Boolean)
      let rawSlug: string | undefined
      if (segments[0] === 'apps' && segments[1] && segments[1] !== 'new') {
        rawSlug = segments[1]
      } else if (
        segments[0] === 'settings' &&
        segments[1] === 'apps' &&
        segments[2] &&
        segments[2] !== 'new'
      ) {
        rawSlug = segments[2]
      } else if (
        segments[0] === 'organizations' &&
        segments[2] === 'settings' &&
        segments[3] === 'apps' &&
        segments[4] &&
        segments[4] !== 'new'
      ) {
        rawSlug = segments[4]
      }

      if (!rawSlug) {
        return {
          slug: '',
          extractedFromUrl: false,
          valid: false,
          error: 'Não foi possível identificar o slug nesta URL. Cole a URL da página do seu GitHub App ou digite o slug.'
        }
      }
      candidate = decodeURIComponent(rawSlug).toLowerCase()
      extractedFromUrl = true
    } catch {
      return {
        slug: '',
        extractedFromUrl: false,
        valid: false,
        error: 'URL inválida. Digite apenas o slug em letras minúsculas, números e hífens.'
      }
    }
  } else {
    candidate = trimmed.toLowerCase()
  }

  if (!APP_SLUG_RE.test(candidate)) {
    return {
      slug: candidate,
      extractedFromUrl,
      valid: false,
      error: 'Use apenas letras minúsculas, números e hífens (sem espaços ou barras).'
    }
  }

  return {
    slug: candidate,
    extractedFromUrl,
    valid: true
  }
}

/**
 * Validates the public GitHub App Client ID format locally before sending to backend.
 * Rejects numeric App IDs, personal access tokens, URLs, and arbitrary secrets.
 */
export function validateClientIdInput(rawInput: string): ClientIdValidationResult {
  const clientId = rawInput.trim()
  if (!clientId) {
    return { clientId: '', valid: false }
  }
  if (SECRET_PREFIX_RE.test(clientId)) {
    return {
      clientId,
      valid: false,
      error: 'Não cole Personal Access Tokens nem segredos aqui. Informe apenas o Client ID público (Iv1. ou Iv23li).'
    }
  }
  if (/^\d+$/.test(clientId)) {
    return {
      clientId,
      valid: false,
      error: 'Este valor parece ser o App ID numérico. Copie o campo Client ID (começa com Iv23li ou Iv1.).'
    }
  }
  if (/^https?:\/\//i.test(clientId) || clientId.includes('/')) {
    return {
      clientId,
      valid: false,
      error: 'Informe o Client ID do GitHub App, não uma URL.'
    }
  }
  if (!CLIENT_ID_RE.test(clientId)) {
    return {
      clientId,
      valid: false,
      error: 'Formato inválido. O Client ID do GitHub App começa com Iv23li ou Iv1.'
    }
  }
  return { clientId, valid: true }
}

export function buildSuggestedAppName(githubUsername?: string | null): string {
  const clean = (githubUsername || '').trim().replace(/^@+/, '')
  if (clean && GITHUB_USERNAME_RE.test(clean)) {
    return `CatHub Sync - ${clean}`
  }
  return 'CatHub Sync - {github_username}'
}

export function buildInstallationUrl(appSlug: string | null | undefined): string | null {
  if (!appSlug) return null
  const clean = appSlug.trim().toLowerCase()
  if (!APP_SLUG_RE.test(clean)) return null
  return `https://github.com/apps/${encodeURIComponent(clean)}/installations/new`
}

export function splitRepositoryFullName(fullName: string): { owner: string; name: string } {
  const parts = fullName.split('/')
  if (parts.length >= 2) {
    return { owner: parts[0], name: parts.slice(1).join('/') }
  }
  return { owner: '', name: fullName }
}

export function extractErrorCode(error: unknown): string | null {
  if (error instanceof ApiError && typeof error.data?.code === 'string') {
    return error.data.code
  }
  return null
}

const AUTH_ERROR_CODES = new Set([
  'AUTH_REQUIRED',
  'TOKEN_EXPIRED',
  'AUTH_ERROR',
  'APP_MISMATCH',
  'APP_OWNER_MISMATCH',
  'APP_PERMISSIONS',
  'DEVICE_FLOW_DISABLED',
  'INVALID_CLIENT_ID',
  'UNVERIFIED_EMAIL'
])

export function isAuthError(code?: string | null, message?: string | null): boolean {
  if (code && AUTH_ERROR_CODES.has(code)) return true
  if (!message) return false
  return /autoriz|credencia|token|autentic|permiss|client id|device flow/i.test(message)
}

export function maskClientId(clientId: string | null | undefined): string {
  if (!clientId) return '—'
  if (clientId.length <= 12) return clientId
  return `${clientId.slice(0, 8)}…${clientId.slice(-4)}`
}

export function formatCountdown(seconds: number): string {
  const clamped = Math.max(0, Math.floor(seconds))
  const m = Math.floor(clamped / 60)
  const s = clamped % 60
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
}

export function formatSyncDate(iso: string | null | undefined): string {
  if (!iso) return 'Nunca sincronizado'
  try {
    return new Intl.DateTimeFormat('pt-BR', {
      day: '2-digit',
      month: '2-digit',
      hour: '2-digit',
      minute: '2-digit'
    }).format(new Date(iso))
  } catch {
    return iso
  }
}
