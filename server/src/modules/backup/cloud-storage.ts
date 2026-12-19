import { DATA_DIR } from '../../config.js'
import { AppError } from '../../http/errors.js'
import { safeOutboundFetch, validateOutboundUrlSync } from '../../http/outbound-policy.js'
import { db } from '../../persistence/connection.js'
import {
  isSealedSecretEnvelope,
  sealSecretPayload,
  unsealSecretPayload
} from '../../persistence/secret-store.js'
import { offlineVault } from '../../persistence/vault-crypto.js'
import { logWarn } from '../../diagnostics/logger.js'
import { exportBackupWithJson, importBackup } from './service.js'

export type CloudBackupProvider = 'supabase' | 'firebase'
export type CloudBackupAuthMode = 'email' | 'token'

export type CloudBackupPublicConfig = {
  projectUrl: string
  bucket: string
  prefix: string
  authMode: CloudBackupAuthMode
  email: string
}

type CloudBackupSecrets = {
  apiKey?: string
  password?: string
  accessToken?: string
}

export type CloudBackupProviderStatus = {
  provider: CloudBackupProvider
  configured: boolean
  config: CloudBackupPublicConfig
  hasApiKey: boolean
  hasPassword: boolean
  hasAccessToken: boolean
  lastTestedAt: string | null
  lastPushAt: string | null
  lastRestoreAt: string | null
  lastStatus: 'idle' | 'ok' | 'error'
  lastSummary: string
  updatedAt: string | null
}

export type CloudBackupVersion = {
  name: string
  path: string
  sizeBytes: number | null
  createdAt: string | null
}

export type CloudBackupUpdateInput = {
  projectUrl?: unknown
  bucket?: unknown
  prefix?: unknown
  authMode?: unknown
  email?: unknown
  apiKey?: unknown
  password?: unknown
  accessToken?: unknown
  clearSecrets?: unknown
}

export type CloudStorageRuntimeOptions = {
  fetchFn?: typeof fetch
}

type StoredRow = {
  user_id: string
  provider: CloudBackupProvider
  config_json: string
  secret_blob: string
  last_tested_at: string | null
  last_push_at: string | null
  last_restore_at: string | null
  last_status: string
  last_summary: string
  updated_at: string
}

const SECRET_PURPOSE = 'cloud-storage-backup'
const MAX_BACKUP_BYTES = 60 * 1024 * 1024
const DEFAULT_PREFIX = 'cathub-backups'
const PROVIDERS: readonly CloudBackupProvider[] = ['supabase', 'firebase']

const DEFAULT_CONFIG: CloudBackupPublicConfig = {
  projectUrl: '',
  bucket: '',
  prefix: DEFAULT_PREFIX,
  authMode: 'email',
  email: ''
}

export function assertCloudProvider(raw: string): CloudBackupProvider {
  if (raw === 'supabase' || raw === 'firebase') return raw
  throw new AppError('Provedor de nuvem inválido. Use supabase ou firebase.', 400)
}

function normalizeSupabaseProjectUrl(raw: string): string {
  const trimmed = raw.trim().replace(/\/+$/, '')
  if (!trimmed) throw new AppError('Informe a URL do projeto Supabase (https://...).', 400)
  const parsed = validateOutboundUrlSync(trimmed, { httpsOnly: true })
  if (parsed.search || parsed.hash) {
    throw new AppError('A URL do projeto Supabase não deve conter query string ou fragmento.', 400)
  }
  const cleanPath = parsed.pathname.replace(/\/+$/, '')
  if (cleanPath && cleanPath !== '') {
    throw new AppError('Informe apenas a URL base do projeto Supabase (ex.: https://<seu-projeto>.supabase.co).', 400)
  }
  return parsed.origin
}

function normalizeBucketName(raw: string, provider: CloudBackupProvider): string {
  const stripped = raw
    .trim()
    .replace(/^gs:\/\//i, '')
    .replace(/^\/+|\/+$/g, '')
  if (!stripped) {
    throw new AppError(
      provider === 'supabase'
        ? 'Informe o nome do bucket privado no Supabase Storage.'
        : 'Informe o bucket do Firebase Cloud Storage (ex.: seu-projeto.firebasestorage.app).',
      400
    )
  }
  if (!/^[a-zA-Z0-9._-]{1,128}$/.test(stripped) || stripped.includes('..')) {
    throw new AppError('Nome de bucket inválido. Use apenas letras, números, pontos, traços ou sublinhados.', 400)
  }
  return stripped
}

function normalizePrefix(raw: unknown): string {
  if (typeof raw !== 'string') return DEFAULT_PREFIX
  const cleaned = raw
    .trim()
    .replace(/\\/g, '/')
    .replace(/^\/+|\/+$/g, '')
    .replace(/\/{2,}/g, '/')
  if (!cleaned) return ''
  if (cleaned.length > 160) throw new AppError('Prefixo de pasta muito longo (máximo 160 caracteres).', 400)
  const segments = cleaned.split('/')
  if (segments.some((seg) => !seg || seg === '.' || seg === '..' || /[\r\n\0]/.test(seg))) {
    throw new AppError('Prefixo de pasta inválido.', 400)
  }
  return cleaned
}

function normalizeAuthMode(raw: unknown): CloudBackupAuthMode {
  return raw === 'token' ? 'token' : 'email'
}

function normalizeEmail(raw: unknown): string {
  return typeof raw === 'string' ? raw.trim().slice(0, 254) : ''
}

function normalizeSecretString(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined
  const trimmed = raw.trim()
  return trimmed ? trimmed : undefined
}

function encodeStoragePath(objectPath: string): string {
  return objectPath
    .split('/')
    .filter(Boolean)
    .map((segment) => encodeURIComponent(segment))
    .join('/')
}

function sealSecrets(secrets: CloudBackupSecrets): string {
  const clean: CloudBackupSecrets = {}
  if (secrets.apiKey) clean.apiKey = secrets.apiKey
  if (secrets.password) clean.password = secrets.password
  if (secrets.accessToken) clean.accessToken = secrets.accessToken
  if (!Object.keys(clean).length) return ''
  return JSON.stringify(sealSecretPayload(JSON.stringify(clean), DATA_DIR, SECRET_PURPOSE))
}

function unsealSecrets(blob: string): CloudBackupSecrets {
  if (!blob) return {}
  try {
    const parsed = JSON.parse(blob)
    if (!isSealedSecretEnvelope(parsed)) return {}
    const plain = unsealSecretPayload(parsed, DATA_DIR, SECRET_PURPOSE)
    const obj = JSON.parse(plain) as Record<string, unknown>
    return {
      apiKey: typeof obj.apiKey === 'string' ? obj.apiKey : undefined,
      password: typeof obj.password === 'string' ? obj.password : undefined,
      accessToken: typeof obj.accessToken === 'string' ? obj.accessToken : undefined
    }
  } catch (err) {
    logWarn('backup.cloud.unseal', 'Falha ao ler credenciais seladas do backup em nuvem', {
      error: err instanceof Error ? err.message : String(err)
    })
    return {}
  }
}

function parsePublicConfig(rawJson: string): CloudBackupPublicConfig {
  try {
    const parsed = JSON.parse(rawJson || '{}') as Partial<CloudBackupPublicConfig>
    return {
      projectUrl: typeof parsed.projectUrl === 'string' ? parsed.projectUrl : '',
      bucket: typeof parsed.bucket === 'string' ? parsed.bucket : '',
      prefix: typeof parsed.prefix === 'string' ? parsed.prefix : DEFAULT_PREFIX,
      authMode: parsed.authMode === 'token' ? 'token' : 'email',
      email: typeof parsed.email === 'string' ? parsed.email : ''
    }
  } catch {
    return { ...DEFAULT_CONFIG }
  }
}

function readStoredRow(userId: string, provider: CloudBackupProvider): StoredRow | null {
  const row = db
    .prepare('SELECT * FROM cloud_storage_backup_config WHERE user_id = ? AND provider = ?')
    .get(userId, provider) as StoredRow | undefined
  return row ?? null
}

function isProviderConfigured(
  provider: CloudBackupProvider,
  cfg: CloudBackupPublicConfig,
  secrets: CloudBackupSecrets
): boolean {
  if (!cfg.bucket) return false
  if (provider === 'supabase') {
    if (!cfg.projectUrl || !secrets.apiKey) return false
    if (cfg.authMode === 'email') return Boolean(cfg.email && secrets.password)
    return true
  }
  if (cfg.authMode === 'email') {
    return Boolean(secrets.apiKey && cfg.email && secrets.password)
  }
  return Boolean(secrets.accessToken)
}

function toProviderStatus(provider: CloudBackupProvider, row: StoredRow | null): CloudBackupProviderStatus {
  if (!row) {
    return {
      provider,
      configured: false,
      config: { ...DEFAULT_CONFIG },
      hasApiKey: false,
      hasPassword: false,
      hasAccessToken: false,
      lastTestedAt: null,
      lastPushAt: null,
      lastRestoreAt: null,
      lastStatus: 'idle',
      lastSummary: '',
      updatedAt: null
    }
  }
  const cfg = parsePublicConfig(row.config_json)
  const secrets = unsealSecrets(row.secret_blob)
  const status: 'idle' | 'ok' | 'error' =
    row.last_status === 'ok' || row.last_status === 'error' ? row.last_status : 'idle'
  return {
    provider,
    configured: isProviderConfigured(provider, cfg, secrets),
    config: cfg,
    hasApiKey: Boolean(secrets.apiKey),
    hasPassword: Boolean(secrets.password),
    hasAccessToken: Boolean(secrets.accessToken),
    lastTestedAt: row.last_tested_at,
    lastPushAt: row.last_push_at,
    lastRestoreAt: row.last_restore_at,
    lastStatus: status,
    lastSummary: row.last_summary || '',
    updatedAt: row.updated_at
  }
}

export function getCloudBackupStatus(userId: string) {
  const providers: Record<CloudBackupProvider, CloudBackupProviderStatus> = {
    supabase: toProviderStatus('supabase', readStoredRow(userId, 'supabase')),
    firebase: toProviderStatus('firebase', readStoredRow(userId, 'firebase'))
  }
  return {
    providers,
    localVaultEnabled: offlineVault.enabled
  }
}

function mergeConfigAndSecrets(
  provider: CloudBackupProvider,
  existingRow: StoredRow | null,
  input: CloudBackupUpdateInput,
  requireComplete: boolean
): { config: CloudBackupPublicConfig; secrets: CloudBackupSecrets } {
  const existingConfig = existingRow ? parsePublicConfig(existingRow.config_json) : { ...DEFAULT_CONFIG }
  const existingSecrets = existingRow && !input.clearSecrets ? unsealSecrets(existingRow.secret_blob) : {}

  const authMode = input.authMode !== undefined ? normalizeAuthMode(input.authMode) : existingConfig.authMode
  const rawProjectUrl =
    input.projectUrl !== undefined ? String(input.projectUrl ?? '') : existingConfig.projectUrl
  const rawBucket = input.bucket !== undefined ? String(input.bucket ?? '') : existingConfig.bucket
  const prefix = input.prefix !== undefined ? normalizePrefix(input.prefix) : existingConfig.prefix
  const email = input.email !== undefined ? normalizeEmail(input.email) : existingConfig.email

  const projectUrl =
    provider === 'supabase'
      ? rawProjectUrl.trim()
        ? normalizeSupabaseProjectUrl(rawProjectUrl)
        : requireComplete
          ? normalizeSupabaseProjectUrl('')
          : ''
      : ''

  const bucket = rawBucket.trim()
    ? normalizeBucketName(rawBucket, provider)
    : requireComplete
      ? normalizeBucketName('', provider)
      : ''

  const secrets: CloudBackupSecrets = {
    apiKey: normalizeSecretString(input.apiKey) ?? existingSecrets.apiKey,
    password: normalizeSecretString(input.password) ?? existingSecrets.password,
    accessToken: normalizeSecretString(input.accessToken) ?? existingSecrets.accessToken
  }

  const config: CloudBackupPublicConfig = {
    projectUrl,
    bucket,
    prefix,
    authMode,
    email
  }

  if (requireComplete) {
    if (provider === 'supabase') {
      if (!secrets.apiKey) {
        throw new AppError(
          authMode === 'email'
            ? 'Informe a Publishable/Anon Key do projeto Supabase.'
            : 'Informe a chave ou token de acesso do Supabase.',
          400
        )
      }
      if (authMode === 'email') {
        if (!config.email) throw new AppError('Informe o e-mail da conta no Supabase Auth.', 400)
        if (!secrets.password) throw new AppError('Informe a senha da conta no Supabase Auth.', 400)
      }
    } else {
      if (authMode === 'email') {
        if (!secrets.apiKey) throw new AppError('Informe a Web API Key do projeto Firebase.', 400)
        if (!config.email) throw new AppError('Informe o e-mail da conta no Firebase Auth.', 400)
        if (!secrets.password) throw new AppError('Informe a senha da conta no Firebase Auth.', 400)
      } else if (!secrets.accessToken) {
        throw new AppError('Informe o token de acesso do Firebase/Google Cloud Storage.', 400)
      }
    }
  }

  return { config, secrets }
}

export function saveCloudBackupConfig(
  userId: string,
  providerRaw: string,
  input: CloudBackupUpdateInput
): CloudBackupProviderStatus {
  const provider = assertCloudProvider(providerRaw)
  const existing = readStoredRow(userId, provider)
  const { config, secrets } = mergeConfigAndSecrets(provider, existing, input, true)
  const nowIso = new Date().toISOString()
  const sealed = sealSecrets(secrets)

  db.prepare(
    `INSERT INTO cloud_storage_backup_config(
      user_id, provider, config_json, secret_blob, last_tested_at, last_push_at, last_restore_at, last_status, last_summary, updated_at
    ) VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(user_id, provider) DO UPDATE SET
      config_json = excluded.config_json,
      secret_blob = excluded.secret_blob,
      updated_at = excluded.updated_at`
  ).run(
    userId,
    provider,
    JSON.stringify(config),
    sealed,
    existing?.last_tested_at ?? null,
    existing?.last_push_at ?? null,
    existing?.last_restore_at ?? null,
    existing?.last_status ?? 'idle',
    existing?.last_summary ?? '',
    nowIso
  )

  return toProviderStatus(provider, readStoredRow(userId, provider))
}

export function deleteCloudBackupConfig(userId: string, providerRaw: string): CloudBackupProviderStatus {
  const provider = assertCloudProvider(providerRaw)
  db.prepare('DELETE FROM cloud_storage_backup_config WHERE user_id = ? AND provider = ?').run(
    userId,
    provider
  )
  return toProviderStatus(provider, null)
}

function recordProviderActivity(
  userId: string,
  provider: CloudBackupProvider,
  patch: {
    lastTestedAt?: string
    lastPushAt?: string
    lastRestoreAt?: string
    lastStatus: 'ok' | 'error'
    lastSummary: string
  }
) {
  const existing = readStoredRow(userId, provider)
  if (!existing) return
  db.prepare(
    `UPDATE cloud_storage_backup_config
     SET last_tested_at = COALESCE(?, last_tested_at),
         last_push_at = COALESCE(?, last_push_at),
         last_restore_at = COALESCE(?, last_restore_at),
         last_status = ?,
         last_summary = ?,
         updated_at = ?
     WHERE user_id = ? AND provider = ?`
  ).run(
    patch.lastTestedAt ?? null,
    patch.lastPushAt ?? null,
    patch.lastRestoreAt ?? null,
    patch.lastStatus,
    patch.lastSummary,
    new Date().toISOString(),
    userId,
    provider
  )
}

function resolvePrefixWithUid(prefix: string, uid?: string): string {
  if (!prefix) return ''
  if (!prefix.includes('{uid}')) return prefix
  if (!uid) {
    throw new AppError(
      'O prefixo usa {uid}, que exige autenticação por e-mail e senha para identificar o usuário.',
      400
    )
  }
  return prefix.replace(/\{uid\}/g, uid)
}

function parseTimestampFromFilename(filename: string): string | null {
  const match = filename.match(/cathub-backup-(\d{4}-\d{2}-\d{2})T(\d{2})-(\d{2})-(\d{2})Z\.json$/)
  if (!match) return null
  return `${match[1]}T${match[2]}:${match[3]}:${match[4]}.000Z`
}

function buildBackupFilename(nowDate = new Date()): string {
  const stamp = nowDate.toISOString().replace(/\.\d{3}Z$/, 'Z').replace(/:/g, '-')
  return `cathub-backup-${stamp}.json`
}

function assertPathWithinPrefix(objectPath: string, resolvedPrefix: string): string {
  const normalized = objectPath.trim().replace(/^\/+|\/+$/g, '')
  if (!normalized || normalized.includes('..') || !normalized.endsWith('.json')) {
    throw new AppError('Caminho de arquivo de backup inválido.', 400)
  }
  if (resolvedPrefix && !normalized.startsWith(`${resolvedPrefix}/`)) {
    throw new AppError('O arquivo selecionado está fora da pasta de backups configurada.', 403)
  }
  return normalized
}

async function readErrorMessage(response: Response): Promise<string> {
  const text = await response.text().catch(() => '')
  if (!text) return `HTTP ${response.status}`
  try {
    const parsed = JSON.parse(text) as Record<string, unknown>
    const nested = parsed.error as Record<string, unknown> | string | undefined
    if (typeof nested === 'string') return nested
    if (nested && typeof nested === 'object' && typeof nested.message === 'string') return nested.message
    if (typeof parsed.message === 'string') return parsed.message
    if (typeof parsed.error_description === 'string') return parsed.error_description
    if (typeof parsed.msg === 'string') return parsed.msg
  } catch {
    // plain text
  }
  return text.slice(0, 220)
}

async function fetchCloud(
  url: string,
  init: RequestInit,
  opts?: CloudStorageRuntimeOptions,
  timeoutMs = 30_000
): Promise<Response> {
  const signal = init.signal ?? AbortSignal.timeout(timeoutMs)
  try {
    const { response } = await safeOutboundFetch(
      url,
      { ...init, signal },
      { httpsOnly: true, fetchFn: opts?.fetchFn }
    )
    return response
  } catch (err) {
    if (err instanceof AppError) throw err
    if (err instanceof Error && err.name === 'TimeoutError') {
      throw new AppError('Tempo limite esgotado ao conectar com o provedor de nuvem.', 502)
    }
    throw new AppError(
      `Falha de rede ao conectar com o provedor: ${err instanceof Error ? err.message : 'erro desconhecido'}`,
      502
    )
  }
}

// ---------------------------------------------------------------------------
// Supabase Storage client
// ---------------------------------------------------------------------------

type SupabaseAuthContext = {
  headers: Record<string, string>
  uid?: string
}

async function authenticateSupabase(
  cfg: CloudBackupPublicConfig,
  secrets: CloudBackupSecrets,
  opts?: CloudStorageRuntimeOptions
): Promise<SupabaseAuthContext> {
  const apiKey = secrets.apiKey || ''
  if (cfg.authMode === 'token') {
    return {
      headers: {
        apikey: apiKey,
        Authorization: `Bearer ${apiKey}`
      }
    }
  }
  const response = await fetchCloud(
    `${cfg.projectUrl}/auth/v1/token?grant_type=password`,
    {
      method: 'POST',
      headers: {
        apikey: apiKey,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        email: cfg.email,
        password: secrets.password || ''
      })
    },
    opts
  )
  if (!response.ok) {
    const detail = await readErrorMessage(response)
    if (response.status === 400 || response.status === 401) {
      throw new AppError(`Falha na autenticação do Supabase Auth: ${detail}`, 401)
    }
    throw new AppError(`Erro ao autenticar no Supabase (${response.status}): ${detail}`, 502)
  }
  const data = (await response.json().catch(() => null)) as {
    access_token?: string
    user?: { id?: string }
  } | null
  if (!data?.access_token) {
    throw new AppError('Resposta inválida do Supabase Auth (token ausente).', 502)
  }
  return {
    headers: {
      apikey: apiKey,
      Authorization: `Bearer ${data.access_token}`
    },
    uid: data.user?.id
  }
}

async function supabaseListVersions(
  cfg: CloudBackupPublicConfig,
  secrets: CloudBackupSecrets,
  opts?: CloudStorageRuntimeOptions,
  limit = 50
): Promise<{ versions: CloudBackupVersion[]; resolvedPrefix: string }> {
  const auth = await authenticateSupabase(cfg, secrets, opts)
  const resolvedPrefix = resolvePrefixWithUid(cfg.prefix, auth.uid)
  const response = await fetchCloud(
    `${cfg.projectUrl}/storage/v1/object/list/${encodeURIComponent(cfg.bucket)}`,
    {
      method: 'POST',
      headers: {
        ...auth.headers,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        prefix: resolvedPrefix,
        limit,
        offset: 0,
        sortBy: { column: 'created_at', order: 'desc' }
      })
    },
    opts
  )
  if (!response.ok) {
    const detail = await readErrorMessage(response)
    if (response.status === 404 || /bucket not found/i.test(detail)) {
      throw new AppError(`Bucket "${cfg.bucket}" não encontrado no Supabase Storage.`, 404)
    }
    if (response.status === 401 || response.status === 403) {
      throw new AppError(
        `Acesso negado ao bucket "${cfg.bucket}" no Supabase Storage. Verifique a política RLS. (${detail})`,
        403
      )
    }
    throw new AppError(`Erro ao listar backups no Supabase (${response.status}): ${detail}`, 502)
  }
  const items = (await response.json().catch(() => [])) as Array<{
    name?: string
    id?: string | null
    created_at?: string | null
    updated_at?: string | null
    metadata?: { size?: number } | null
  }>
  const versions: CloudBackupVersion[] = []
  for (const item of Array.isArray(items) ? items : []) {
    if (!item?.name || !item.name.endsWith('.json')) continue
    if (item.id === null && item.metadata === null) continue
    const path = resolvedPrefix ? `${resolvedPrefix}/${item.name}` : item.name
    versions.push({
      name: item.name,
      path,
      sizeBytes: typeof item.metadata?.size === 'number' ? item.metadata.size : null,
      createdAt: item.created_at || item.updated_at || parseTimestampFromFilename(item.name)
    })
  }
  versions.sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''))
  return { versions, resolvedPrefix }
}

async function supabaseUploadBackup(
  cfg: CloudBackupPublicConfig,
  secrets: CloudBackupSecrets,
  jsonBody: string,
  filename: string,
  opts?: CloudStorageRuntimeOptions
): Promise<CloudBackupVersion> {
  const auth = await authenticateSupabase(cfg, secrets, opts)
  const resolvedPrefix = resolvePrefixWithUid(cfg.prefix, auth.uid)
  const objectPath = resolvedPrefix ? `${resolvedPrefix}/${filename}` : filename
  const response = await fetchCloud(
    `${cfg.projectUrl}/storage/v1/object/${encodeURIComponent(cfg.bucket)}/${encodeStoragePath(objectPath)}`,
    {
      method: 'POST',
      headers: {
        ...auth.headers,
        'Content-Type': 'application/json; charset=utf-8',
        'x-upsert': 'false'
      },
      body: jsonBody
    },
    opts,
    60_000
  )
  if (!response.ok) {
    const detail = await readErrorMessage(response)
    if (response.status === 401 || response.status === 403) {
      throw new AppError(
        `Sem permissão para gravar em "${cfg.bucket}/${objectPath}" no Supabase Storage. Verifique a política RLS de INSERT. (${detail})`,
        403
      )
    }
    throw new AppError(`Falha ao enviar backup para o Supabase (${response.status}): ${detail}`, 502)
  }
  return {
    name: filename,
    path: objectPath,
    sizeBytes: Buffer.byteLength(jsonBody, 'utf8'),
    createdAt: new Date().toISOString()
  }
}

async function supabaseDownloadBackup(
  cfg: CloudBackupPublicConfig,
  secrets: CloudBackupSecrets,
  rawPath: string,
  opts?: CloudStorageRuntimeOptions
): Promise<string> {
  const auth = await authenticateSupabase(cfg, secrets, opts)
  const resolvedPrefix = resolvePrefixWithUid(cfg.prefix, auth.uid)
  const objectPath = assertPathWithinPrefix(rawPath, resolvedPrefix)
  const response = await fetchCloud(
    `${cfg.projectUrl}/storage/v1/object/${encodeURIComponent(cfg.bucket)}/${encodeStoragePath(objectPath)}`,
    {
      method: 'GET',
      headers: auth.headers
    },
    opts,
    60_000
  )
  if (!response.ok) {
    const detail = await readErrorMessage(response)
    if (response.status === 404) {
      throw new AppError('Backup não encontrado no Supabase Storage.', 404)
    }
    if (response.status === 401 || response.status === 403) {
      throw new AppError(`Sem permissão para baixar o backup no Supabase Storage. (${detail})`, 403)
    }
    throw new AppError(`Falha ao baixar backup do Supabase (${response.status}): ${detail}`, 502)
  }
  return await response.text()
}

async function supabaseDeleteBackup(
  cfg: CloudBackupPublicConfig,
  secrets: CloudBackupSecrets,
  rawPath: string,
  opts?: CloudStorageRuntimeOptions
): Promise<void> {
  const auth = await authenticateSupabase(cfg, secrets, opts)
  const resolvedPrefix = resolvePrefixWithUid(cfg.prefix, auth.uid)
  const objectPath = assertPathWithinPrefix(rawPath, resolvedPrefix)
  const response = await fetchCloud(
    `${cfg.projectUrl}/storage/v1/object/${encodeURIComponent(cfg.bucket)}/${encodeStoragePath(objectPath)}`,
    {
      method: 'DELETE',
      headers: auth.headers
    },
    opts
  )
  if (!response.ok) {
    const detail = await readErrorMessage(response)
    if (response.status === 401 || response.status === 403) {
      throw new AppError(`Sem permissão para excluir o backup no Supabase Storage. (${detail})`, 403)
    }
    throw new AppError(`Falha ao excluir backup no Supabase (${response.status}): ${detail}`, 502)
  }
}

// ---------------------------------------------------------------------------
// Firebase Cloud Storage client
// ---------------------------------------------------------------------------

type FirebaseAuthContext = {
  headers: Record<string, string>
  uid?: string
}

async function authenticateFirebase(
  cfg: CloudBackupPublicConfig,
  secrets: CloudBackupSecrets,
  opts?: CloudStorageRuntimeOptions
): Promise<FirebaseAuthContext> {
  if (cfg.authMode === 'token') {
    return {
      headers: {
        Authorization: `Bearer ${secrets.accessToken || ''}`
      }
    }
  }
  const apiKey = secrets.apiKey || ''
  const response = await fetchCloud(
    `https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=${encodeURIComponent(apiKey)}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: cfg.email,
        password: secrets.password || '',
        returnSecureToken: true
      })
    },
    opts
  )
  if (!response.ok) {
    const detail = await readErrorMessage(response)
    if (response.status === 400 || response.status === 401) {
      throw new AppError(`Falha na autenticação do Firebase Auth: ${detail}`, 401)
    }
    throw new AppError(`Erro ao autenticar no Firebase (${response.status}): ${detail}`, 502)
  }
  const data = (await response.json().catch(() => null)) as {
    idToken?: string
    localId?: string
  } | null
  if (!data?.idToken) {
    throw new AppError('Resposta inválida do Firebase Auth (idToken ausente).', 502)
  }
  return {
    headers: {
      Authorization: `Firebase ${data.idToken}`
    },
    uid: data.localId
  }
}

async function firebaseListVersions(
  cfg: CloudBackupPublicConfig,
  secrets: CloudBackupSecrets,
  opts?: CloudStorageRuntimeOptions,
  limit = 50
): Promise<{ versions: CloudBackupVersion[]; resolvedPrefix: string }> {
  const auth = await authenticateFirebase(cfg, secrets, opts)
  const resolvedPrefix = resolvePrefixWithUid(cfg.prefix, auth.uid)
  const queryPrefix = resolvedPrefix ? `${resolvedPrefix}/` : ''
  const url = `https://firebasestorage.googleapis.com/v0/b/${encodeURIComponent(cfg.bucket)}/o?prefix=${encodeURIComponent(queryPrefix)}&maxResults=${limit}`
  const response = await fetchCloud(
    url,
    {
      method: 'GET',
      headers: auth.headers
    },
    opts
  )
  if (!response.ok) {
    const detail = await readErrorMessage(response)
    if (response.status === 404) {
      throw new AppError(`Bucket "${cfg.bucket}" não encontrado no Firebase Cloud Storage.`, 404)
    }
    if (response.status === 401 || response.status === 403) {
      throw new AppError(
        `Acesso negado ao Firebase Cloud Storage. Verifique as Security Rules do bucket "${cfg.bucket}". (${detail})`,
        403
      )
    }
    throw new AppError(`Erro ao listar backups no Firebase (${response.status}): ${detail}`, 502)
  }
  const data = (await response.json().catch(() => ({}))) as {
    items?: Array<{
      name?: string
      size?: string | number
      timeCreated?: string
      updated?: string
    }>
  }
  const versions: CloudBackupVersion[] = []
  for (const item of Array.isArray(data.items) ? data.items : []) {
    if (!item?.name || !item.name.endsWith('.json')) continue
    const name = item.name.split('/').pop() || item.name
    const parsedSize =
      typeof item.size === 'number'
        ? item.size
        : typeof item.size === 'string' && /^\d+$/.test(item.size)
          ? Number(item.size)
          : null
    versions.push({
      name,
      path: item.name,
      sizeBytes: parsedSize,
      createdAt: item.timeCreated || item.updated || parseTimestampFromFilename(name)
    })
  }
  versions.sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''))
  return { versions, resolvedPrefix }
}

async function firebaseUploadBackup(
  cfg: CloudBackupPublicConfig,
  secrets: CloudBackupSecrets,
  jsonBody: string,
  filename: string,
  opts?: CloudStorageRuntimeOptions
): Promise<CloudBackupVersion> {
  const auth = await authenticateFirebase(cfg, secrets, opts)
  const resolvedPrefix = resolvePrefixWithUid(cfg.prefix, auth.uid)
  const objectPath = resolvedPrefix ? `${resolvedPrefix}/${filename}` : filename
  const url = `https://firebasestorage.googleapis.com/v0/b/${encodeURIComponent(cfg.bucket)}/o?uploadType=media&name=${encodeURIComponent(objectPath)}`
  const response = await fetchCloud(
    url,
    {
      method: 'POST',
      headers: {
        ...auth.headers,
        'Content-Type': 'application/json; charset=utf-8'
      },
      body: jsonBody
    },
    opts,
    60_000
  )
  if (!response.ok) {
    const detail = await readErrorMessage(response)
    if (response.status === 401 || response.status === 403) {
      throw new AppError(
        `Sem permissão para gravar em "${cfg.bucket}/${objectPath}" no Firebase Storage. Verifique as Security Rules. (${detail})`,
        403
      )
    }
    throw new AppError(`Falha ao enviar backup para o Firebase (${response.status}): ${detail}`, 502)
  }
  return {
    name: filename,
    path: objectPath,
    sizeBytes: Buffer.byteLength(jsonBody, 'utf8'),
    createdAt: new Date().toISOString()
  }
}

async function firebaseDownloadBackup(
  cfg: CloudBackupPublicConfig,
  secrets: CloudBackupSecrets,
  rawPath: string,
  opts?: CloudStorageRuntimeOptions
): Promise<string> {
  const auth = await authenticateFirebase(cfg, secrets, opts)
  const resolvedPrefix = resolvePrefixWithUid(cfg.prefix, auth.uid)
  const objectPath = assertPathWithinPrefix(rawPath, resolvedPrefix)
  const url = `https://firebasestorage.googleapis.com/v0/b/${encodeURIComponent(cfg.bucket)}/o/${encodeURIComponent(objectPath)}?alt=media`
  const response = await fetchCloud(
    url,
    {
      method: 'GET',
      headers: auth.headers
    },
    opts,
    60_000
  )
  if (!response.ok) {
    const detail = await readErrorMessage(response)
    if (response.status === 404) {
      throw new AppError('Backup não encontrado no Firebase Cloud Storage.', 404)
    }
    if (response.status === 401 || response.status === 403) {
      throw new AppError(`Sem permissão para baixar o backup no Firebase Storage. (${detail})`, 403)
    }
    throw new AppError(`Falha ao baixar backup do Firebase (${response.status}): ${detail}`, 502)
  }
  return await response.text()
}

async function firebaseDeleteBackup(
  cfg: CloudBackupPublicConfig,
  secrets: CloudBackupSecrets,
  rawPath: string,
  opts?: CloudStorageRuntimeOptions
): Promise<void> {
  const auth = await authenticateFirebase(cfg, secrets, opts)
  const resolvedPrefix = resolvePrefixWithUid(cfg.prefix, auth.uid)
  const objectPath = assertPathWithinPrefix(rawPath, resolvedPrefix)
  const url = `https://firebasestorage.googleapis.com/v0/b/${encodeURIComponent(cfg.bucket)}/o/${encodeURIComponent(objectPath)}`
  const response = await fetchCloud(
    url,
    {
      method: 'DELETE',
      headers: auth.headers
    },
    opts
  )
  if (!response.ok) {
    const detail = await readErrorMessage(response)
    if (response.status === 401 || response.status === 403) {
      throw new AppError(`Sem permissão para excluir o backup no Firebase Storage. (${detail})`, 403)
    }
    throw new AppError(`Falha ao excluir backup no Firebase (${response.status}): ${detail}`, 502)
  }
}

// ---------------------------------------------------------------------------
// Public service operations
// ---------------------------------------------------------------------------

function loadConfiguredProvider(userId: string, provider: CloudBackupProvider) {
  const row = readStoredRow(userId, provider)
  if (!row) {
    throw new AppError(
      `Configure e salve a conexão com ${provider === 'supabase' ? 'Supabase' : 'Firebase'} primeiro.`,
      400
    )
  }
  const { config, secrets } = mergeConfigAndSecrets(provider, row, {}, true)
  return { config, secrets }
}

export async function testCloudBackupConnection(
  userId: string,
  providerRaw: string,
  draftInput?: CloudBackupUpdateInput,
  opts?: CloudStorageRuntimeOptions
) {
  const provider = assertCloudProvider(providerRaw)
  const existing = readStoredRow(userId, provider)
  const { config, secrets } = mergeConfigAndSecrets(provider, existing, draftInput || {}, true)
  const nowIso = new Date().toISOString()

  try {
    const result =
      provider === 'supabase'
        ? await supabaseListVersions(config, secrets, opts, 20)
        : await firebaseListVersions(config, secrets, opts, 20)
    const summary = `Conexão validada em "${config.bucket}"${result.resolvedPrefix ? `/${result.resolvedPrefix}` : ''} (${result.versions.length} backup(s) encontrado(s)).`
    recordProviderActivity(userId, provider, {
      lastTestedAt: nowIso,
      lastStatus: 'ok',
      lastSummary: summary
    })
    return {
      ok: true,
      summary,
      resolvedPrefix: result.resolvedPrefix,
      versions: result.versions,
      status: toProviderStatus(provider, readStoredRow(userId, provider))
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Falha ao testar conexão.'
    recordProviderActivity(userId, provider, {
      lastTestedAt: nowIso,
      lastStatus: 'error',
      lastSummary: message
    })
    throw err
  }
}

export async function listCloudBackupVersions(
  userId: string,
  providerRaw: string,
  opts?: CloudStorageRuntimeOptions
) {
  const provider = assertCloudProvider(providerRaw)
  const { config, secrets } = loadConfiguredProvider(userId, provider)
  const result =
    provider === 'supabase'
      ? await supabaseListVersions(config, secrets, opts, 50)
      : await firebaseListVersions(config, secrets, opts, 50)
  return {
    provider,
    resolvedPrefix: result.resolvedPrefix,
    versions: result.versions
  }
}

export async function pushCloudBackup(
  userId: string,
  providerRaw: string,
  opts?: CloudStorageRuntimeOptions
) {
  const provider = assertCloudProvider(providerRaw)
  const { config, secrets } = loadConfiguredProvider(userId, provider)
  const nowIso = new Date().toISOString()

  try {
    const { payload } = exportBackupWithJson(userId)
    const jsonBody = JSON.stringify(offlineVault.exportValue(payload))
    const bytes = Buffer.byteLength(jsonBody, 'utf8')
    if (bytes > MAX_BACKUP_BYTES) {
      throw new AppError('Backup excede o limite de 60 MB.', 413)
    }
    const filename = buildBackupFilename()
    const uploaded =
      provider === 'supabase'
        ? await supabaseUploadBackup(config, secrets, jsonBody, filename, opts)
        : await firebaseUploadBackup(config, secrets, jsonBody, filename, opts)
    const encryptedLabel = offlineVault.enabled ? ' (criptografado pelo cofre)' : ''
    const summary = `Backup ${uploaded.name} enviado${encryptedLabel}.`
    recordProviderActivity(userId, provider, {
      lastPushAt: nowIso,
      lastStatus: 'ok',
      lastSummary: summary
    })
    const listed =
      provider === 'supabase'
        ? await supabaseListVersions(config, secrets, opts, 50).catch(() => ({
            versions: [uploaded],
            resolvedPrefix: config.prefix
          }))
        : await firebaseListVersions(config, secrets, opts, 50).catch(() => ({
            versions: [uploaded],
            resolvedPrefix: config.prefix
          }))
    return {
      ok: true,
      uploaded,
      encrypted: offlineVault.enabled,
      summary,
      versions: listed.versions,
      status: toProviderStatus(provider, readStoredRow(userId, provider))
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Falha ao enviar backup.'
    recordProviderActivity(userId, provider, {
      lastStatus: 'error',
      lastSummary: message
    })
    throw err
  }
}

export async function restoreCloudBackup(
  userId: string,
  providerRaw: string,
  params: { path?: unknown; password?: string; recovery?: boolean },
  opts?: CloudStorageRuntimeOptions
) {
  const provider = assertCloudProvider(providerRaw)
  const rawPath = typeof params.path === 'string' ? params.path.trim() : ''
  if (!rawPath) throw new AppError('Selecione um arquivo de backup para restaurar.', 400)
  const { config, secrets } = loadConfiguredProvider(userId, provider)
  const nowIso = new Date().toISOString()

  try {
    const text =
      provider === 'supabase'
        ? await supabaseDownloadBackup(config, secrets, rawPath, opts)
        : await firebaseDownloadBackup(config, secrets, rawPath, opts)
    if (Buffer.byteLength(text, 'utf8') > MAX_BACKUP_BYTES) {
      throw new AppError('O backup remoto excede o limite de 60 MB.', 413)
    }
    let parsed: unknown
    try {
      parsed = JSON.parse(text)
    } catch {
      throw new AppError('O arquivo baixado não é um JSON válido.', 400)
    }

    let decoded: unknown
    try {
      decoded = offlineVault.importValue(parsed, params.password, params.recovery)
    } catch (error) {
      if (params.recovery === undefined && params.password && /^[a-f0-9]{64}$/i.test(params.password)) {
        decoded = offlineVault.importValue(parsed, params.password, true)
      } else {
        const msg = error instanceof Error ? error.message : 'Falha ao descriptografar backup.'
        if (/cofre|senha|descriptograf|recupera/i.test(msg)) {
          throw new AppError(msg, 400, { needsVaultPassword: true })
        }
        throw error
      }
    }
    if (decoded && typeof decoded === 'object' && 'text' in decoded && typeof decoded.text === 'string') {
      decoded = JSON.parse(decoded.text)
    }

    const result = importBackup(userId, decoded)
    const fileName = rawPath.split('/').pop() || rawPath
    const summary = `Backup ${fileName} restaurado com sucesso.`
    recordProviderActivity(userId, provider, {
      lastRestoreAt: nowIso,
      lastStatus: 'ok',
      lastSummary: summary
    })
    return {
      ok: true,
      summary,
      result,
      status: toProviderStatus(provider, readStoredRow(userId, provider))
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Falha ao restaurar backup.'
    recordProviderActivity(userId, provider, {
      lastStatus: 'error',
      lastSummary: message
    })
    throw err
  }
}

export async function deleteCloudBackupVersion(
  userId: string,
  providerRaw: string,
  rawPath: unknown,
  opts?: CloudStorageRuntimeOptions
) {
  const provider = assertCloudProvider(providerRaw)
  const path = typeof rawPath === 'string' ? rawPath.trim() : ''
  if (!path) throw new AppError('Informe o caminho do backup a excluir.', 400)
  const { config, secrets } = loadConfiguredProvider(userId, provider)
  if (provider === 'supabase') {
    await supabaseDeleteBackup(config, secrets, path, opts)
  } else {
    await firebaseDeleteBackup(config, secrets, path, opts)
  }
  const listed =
    provider === 'supabase'
      ? await supabaseListVersions(config, secrets, opts, 50)
      : await firebaseListVersions(config, secrets, opts, 50)
  return {
    ok: true,
    versions: listed.versions
  }
}

export const CLOUD_BACKUP_PROVIDERS = PROVIDERS
