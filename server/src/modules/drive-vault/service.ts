import { randomBytes } from 'node:crypto'
import { db } from '../../persistence/connection.js'
import { AppError } from '../../http/errors.js'
import { readResponseTextWithLimit } from '../../http/stream-limits.js'
import { sealClientPassword, unsealClientPassword } from '../sync/crypto.js'
import { createEncryptedVault, decryptAndRestoreVault } from './vault.js'

const DRIVE_SCOPE = 'https://www.googleapis.com/auth/drive.file'
const OAUTH_AUTHORIZE_URL = 'https://accounts.google.com/o/oauth2/v2/auth'
const OAUTH_TOKEN_URL = 'https://oauth2.googleapis.com/token'
const DRIVE_API_BASE = 'https://www.googleapis.com/drive/v3'
const DRIVE_UPLOAD_BASE = 'https://www.googleapis.com/upload/drive/v3'
const SEAL_CTX = 'google-drive-vault'

type ConfigRow = {
  user_id: string
  client_id: string
  client_secret_sealed: string
  refresh_token_sealed: string
  access_token_sealed: string
  access_token_expires_at: number
  account_email: string
  folder_id: string
  folder_name: string
  last_backup_at: string | null
  last_backup_file_id: string | null
  last_error: string | null
  updated_at: string
}

export type DriveVaultFile = {
  id: string
  name: string
  size: number
  modifiedTime: string
}

type PendingOAuth = {
  userId: string
  redirectUri: string
  returnOrigin: string
  expiresAt: number
}

const pendingOAuthStates = new Map<string, PendingOAuth>()

function getConfigRow(userId: string): ConfigRow | undefined {
  return db
    .prepare('SELECT * FROM drive_vault_configs WHERE user_id = ?')
    .get(userId) as ConfigRow | undefined
}

export function getDriveVaultStatus(userId: string, apiOrigin: string) {
  const row = getConfigRow(userId)
  const redirectUri = `${apiOrigin.replace(/\/$/, '')}/api/drive-vault/oauth/callback`
  const hasClientSecret = Boolean(row?.client_secret_sealed)
  const configured = Boolean(row?.client_id && hasClientSecret)
  const connected = Boolean(row?.refresh_token_sealed || row?.access_token_sealed)
  return {
    configured,
    connected,
    clientId: row?.client_id ?? '',
    hasClientSecret,
    accountEmail: row?.account_email ?? '',
    folderName: row?.folder_name || 'CatHub Vault',
    folderId: row?.folder_id ?? '',
    lastBackupAt: row?.last_backup_at ?? null,
    lastBackupFileId: row?.last_backup_file_id ?? null,
    lastError: row?.last_error ?? null,
    scope: DRIVE_SCOPE,
    redirectUri
  }
}

export function saveDriveVaultConfig(userId: string, rawBody: unknown, apiOrigin: string) {
  const body = rawBody && typeof rawBody === 'object' ? (rawBody as Record<string, unknown>) : {}
  const existing = getConfigRow(userId)

  const clientId =
    typeof body.clientId === 'string' ? body.clientId.trim() : existing?.client_id ?? ''
  const rawSecret = typeof body.clientSecret === 'string' ? body.clientSecret.trim() : ''
  const clientSecretSealed = rawSecret
    ? sealClientPassword(rawSecret, userId, SEAL_CTX)
    : existing?.client_secret_sealed ?? ''
  const folderName =
    typeof body.folderName === 'string' && body.folderName.trim()
      ? body.folderName.trim().slice(0, 60)
      : existing?.folder_name || 'CatHub Vault'

  const now = new Date().toISOString()
  db.prepare(
    `INSERT INTO drive_vault_configs
      (user_id, client_id, client_secret_sealed, folder_name, updated_at)
     VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(user_id) DO UPDATE SET
       client_id = excluded.client_id,
       client_secret_sealed = excluded.client_secret_sealed,
       folder_name = excluded.folder_name,
       folder_id = CASE WHEN drive_vault_configs.folder_name != excluded.folder_name THEN '' ELSE drive_vault_configs.folder_id END,
       updated_at = excluded.updated_at`
  ).run(userId, clientId, clientSecretSealed, folderName, now)

  return getDriveVaultStatus(userId, apiOrigin)
}

export function buildOAuthStartUrl(
  userId: string,
  apiOrigin: string,
  returnOrigin: string
): { url: string; redirectUri: string } {
  const row = getConfigRow(userId)
  if (!row?.client_id || !row?.client_secret_sealed) {
    throw new AppError(
      'Configure primeiro o Client ID e o Client Secret do Google OAuth antes de conectar.',
      400
    )
  }

  const nowMs = Date.now()
  for (const [k, rec] of pendingOAuthStates) {
    if (rec.expiresAt <= nowMs) pendingOAuthStates.delete(k)
  }

  const state = randomBytes(24).toString('base64url')
  const redirectUri = `${apiOrigin.replace(/\/$/, '')}/api/drive-vault/oauth/callback`
  pendingOAuthStates.set(state, {
    userId,
    redirectUri,
    returnOrigin: returnOrigin.replace(/\/$/, ''),
    expiresAt: nowMs + 10 * 60_000
  })

  const params = new URLSearchParams({
    client_id: row.client_id,
    redirect_uri: redirectUri,
    response_type: 'code',
    scope: DRIVE_SCOPE,
    access_type: 'offline',
    prompt: 'consent',
    include_granted_scopes: 'true',
    state
  })

  return { url: `${OAUTH_AUTHORIZE_URL}?${params.toString()}`, redirectUri }
}

export async function handleOAuthCallback(
  code: string,
  state: string,
  fetcher: typeof fetch = fetch
): Promise<{ returnUrl: string }> {
  const pending = pendingOAuthStates.get(state)
  if (!pending || pending.expiresAt <= Date.now()) {
    pendingOAuthStates.delete(state)
    throw new AppError('Sessão de autorização expirada ou inválida. Tente conectar novamente.', 400)
  }
  pendingOAuthStates.delete(state)

  const row = getConfigRow(pending.userId)
  if (!row?.client_id || !row?.client_secret_sealed) {
    throw new AppError('Configuração OAuth do Google Drive não encontrada.', 400)
  }

  const clientSecret = unsealClientPassword(row.client_secret_sealed, pending.userId, SEAL_CTX)
  const tokenRes = await fetcher(OAUTH_TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      code,
      client_id: row.client_id,
      client_secret: clientSecret,
      redirect_uri: pending.redirectUri,
      grant_type: 'authorization_code'
    }).toString()
  })

  const tokenData = (await tokenRes.json().catch(() => ({}))) as {
    access_token?: string
    refresh_token?: string
    expires_in?: number
    error_description?: string
    error?: string
  }

  if (!tokenRes.ok || !tokenData.access_token) {
    const errMsg = tokenData.error_description || tokenData.error || 'Falha ao trocar código OAuth.'
    db.prepare('UPDATE drive_vault_configs SET last_error = ?, updated_at = ? WHERE user_id = ?').run(
      errMsg,
      new Date().toISOString(),
      pending.userId
    )
    throw new AppError(errMsg, 400)
  }

  let accountEmail = row.account_email || ''
  try {
    const aboutRes = await fetcher(`${DRIVE_API_BASE}/about?fields=user(emailAddress)`, {
      headers: { Authorization: `Bearer ${tokenData.access_token}` }
    })
    if (aboutRes.ok) {
      const about = (await aboutRes.json()) as { user?: { emailAddress?: string } }
      if (about.user?.emailAddress) accountEmail = about.user.emailAddress
    }
  } catch {
    // Email lookup is optional display metadata
  }

  const expiresAt = Date.now() + Math.max(60, Number(tokenData.expires_in || 3600) - 60) * 1000
  const sealedAccess = sealClientPassword(tokenData.access_token, pending.userId, SEAL_CTX)
  const sealedRefresh = tokenData.refresh_token
    ? sealClientPassword(tokenData.refresh_token, pending.userId, SEAL_CTX)
    : row.refresh_token_sealed

  db.prepare(
    `UPDATE drive_vault_configs
     SET access_token_sealed = ?, refresh_token_sealed = ?, access_token_expires_at = ?,
         account_email = ?, last_error = NULL, updated_at = ?
     WHERE user_id = ?`
  ).run(sealedAccess, sealedRefresh, expiresAt, accountEmail, new Date().toISOString(), pending.userId)

  return { returnUrl: `${pending.returnOrigin}/#/drive-vault` }
}

export function disconnectDrive(userId: string, apiOrigin: string) {
  db.prepare(
    `UPDATE drive_vault_configs
     SET refresh_token_sealed = '', access_token_sealed = '', access_token_expires_at = 0,
         account_email = '', folder_id = '', last_error = NULL, updated_at = ?
     WHERE user_id = ?`
  ).run(new Date().toISOString(), userId)
  return getDriveVaultStatus(userId, apiOrigin)
}

async function getValidAccessToken(userId: string, fetcher: typeof fetch = fetch): Promise<{
  token: string
  row: ConfigRow
}> {
  const row = getConfigRow(userId)
  if (!row || (!row.access_token_sealed && !row.refresh_token_sealed)) {
    throw new AppError('Conecte sua conta do Google Drive antes de sincronizar o cofre.', 400)
  }

  const currentAccess = unsealClientPassword(row.access_token_sealed, userId, SEAL_CTX)
  if (currentAccess && row.access_token_expires_at > Date.now() + 30_000) {
    return { token: currentAccess, row }
  }

  const refreshToken = unsealClientPassword(row.refresh_token_sealed, userId, SEAL_CTX)
  const clientSecret = unsealClientPassword(row.client_secret_sealed, userId, SEAL_CTX)
  if (!refreshToken || !row.client_id || !clientSecret) {
    throw new AppError('Sessão do Google Drive expirada. Reconecte sua conta.', 401)
  }

  const res = await fetcher(OAUTH_TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: row.client_id,
      client_secret: clientSecret,
      refresh_token: refreshToken,
      grant_type: 'refresh_token'
    }).toString()
  })
  const data = (await res.json().catch(() => ({}))) as {
    access_token?: string
    expires_in?: number
    error_description?: string
  }
  if (!res.ok || !data.access_token) {
    throw new AppError(
      data.error_description || 'Não foi possível renovar o acesso ao Google Drive. Reconecte.',
      401
    )
  }

  const expiresAt = Date.now() + Math.max(60, Number(data.expires_in || 3600) - 60) * 1000
  const sealedAccess = sealClientPassword(data.access_token, userId, SEAL_CTX)
  db.prepare(
    'UPDATE drive_vault_configs SET access_token_sealed = ?, access_token_expires_at = ?, updated_at = ? WHERE user_id = ?'
  ).run(sealedAccess, expiresAt, new Date().toISOString(), userId)

  return { token: data.access_token, row: getConfigRow(userId)! }
}

async function ensureVaultFolder(
  userId: string,
  token: string,
  row: ConfigRow,
  fetcher: typeof fetch = fetch
): Promise<string> {
  if (row.folder_id) {
    const check = await fetcher(
      `${DRIVE_API_BASE}/files/${encodeURIComponent(row.folder_id)}?fields=id,trashed`,
      { headers: { Authorization: `Bearer ${token}` } }
    )
    if (check.ok) {
      const meta = (await check.json()) as { id?: string; trashed?: boolean }
      if (meta.id && !meta.trashed) return meta.id
    }
  }

  const folderName = (row.folder_name || 'CatHub Vault').replace(/'/g, "\\'")
  const searchParams = new URLSearchParams({
    q: `name='${folderName}' and mimeType='application/vnd.google-apps.folder' and trashed=false`,
    fields: 'files(id,name)',
    pageSize: '1'
  })
  const searchRes = await fetcher(`${DRIVE_API_BASE}/files?${searchParams.toString()}`, {
    headers: { Authorization: `Bearer ${token}` }
  })
  if (searchRes.ok) {
    const searchData = (await searchRes.json()) as { files?: Array<{ id: string }> }
    if (searchData.files?.[0]?.id) {
      const foundId = searchData.files[0].id
      db.prepare('UPDATE drive_vault_configs SET folder_id = ?, updated_at = ? WHERE user_id = ?').run(
        foundId,
        new Date().toISOString(),
        userId
      )
      return foundId
    }
  }

  const createRes = await fetcher(`${DRIVE_API_BASE}/files?fields=id`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      name: row.folder_name || 'CatHub Vault',
      mimeType: 'application/vnd.google-apps.folder'
    })
  })
  if (!createRes.ok) {
    throw new AppError('Não foi possível criar a pasta do cofre no Google Drive.', 502)
  }
  const created = (await createRes.json()) as { id: string }
  db.prepare('UPDATE drive_vault_configs SET folder_id = ?, updated_at = ? WHERE user_id = ?').run(
    created.id,
    new Date().toISOString(),
    userId
  )
  return created.id
}

export async function pushEncryptedVaultToDrive(
  userId: string,
  passphrase: unknown,
  fetcher: typeof fetch = fetch
) {
  const { token, row } = await getValidAccessToken(userId, fetcher)
  const vaultBuilt = createEncryptedVault(userId, passphrase)
  const folderId = await ensureVaultFolder(userId, token, row, fetcher)

  const boundary = `cathub-vault-${randomBytes(10).toString('hex')}`
  const metadata = JSON.stringify({
    name: vaultBuilt.filename,
    parents: [folderId],
    mimeType: 'application/octet-stream'
  })

  const multipartBody = [
    `--${boundary}`,
    'Content-Type: application/json; charset=UTF-8',
    '',
    metadata,
    `--${boundary}`,
    'Content-Type: application/octet-stream',
    '',
    vaultBuilt.vaultJson,
    `--${boundary}--`
  ].join('\r\n')

  const uploadRes = await fetcher(
    `${DRIVE_UPLOAD_BASE}/files?uploadType=multipart&fields=id,name,size,modifiedTime`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': `multipart/related; boundary=${boundary}`
      },
      body: multipartBody
    }
  )

  if (!uploadRes.ok) {
    const errText = await uploadRes.text().catch(() => '')
    const msg = `Erro ao enviar cofre ao Google Drive (HTTP ${uploadRes.status}).`
    db.prepare('UPDATE drive_vault_configs SET last_error = ?, updated_at = ? WHERE user_id = ?').run(
      msg,
      new Date().toISOString(),
      userId
    )
    throw new AppError(errText ? `${msg}` : msg, 502)
  }

  const uploaded = (await uploadRes.json()) as {
    id: string
    name: string
    size?: string
    modifiedTime?: string
  }
  const now = new Date().toISOString()
  db.prepare(
    `UPDATE drive_vault_configs
     SET last_backup_at = ?, last_backup_file_id = ?, last_error = NULL, updated_at = ?
     WHERE user_id = ?`
  ).run(now, uploaded.id, now, userId)

  return {
    file: {
      id: uploaded.id,
      name: uploaded.name,
      size: Number(uploaded.size || vaultBuilt.sizeBytes),
      modifiedTime: uploaded.modifiedTime || now
    },
    stats: vaultBuilt.stats
  }
}

export async function listDriveVaultFiles(
  userId: string,
  fetcher: typeof fetch = fetch
): Promise<DriveVaultFile[]> {
  const { token, row } = await getValidAccessToken(userId, fetcher)
  const folderId = await ensureVaultFolder(userId, token, row, fetcher)

  const params = new URLSearchParams({
    q: `'${folderId}' in parents and trashed=false`,
    fields: 'files(id,name,size,modifiedTime)',
    orderBy: 'modifiedTime desc',
    pageSize: '25'
  })
  const res = await fetcher(`${DRIVE_API_BASE}/files?${params.toString()}`, {
    headers: { Authorization: `Bearer ${token}` }
  })
  if (!res.ok) {
    throw new AppError(`Erro ao listar arquivos no Google Drive (HTTP ${res.status}).`, 502)
  }
  const data = (await res.json()) as {
    files?: Array<{ id: string; name: string; size?: string; modifiedTime?: string }>
  }
  return (data.files ?? []).map((f) => ({
    id: f.id,
    name: f.name,
    size: Number(f.size || 0),
    modifiedTime: f.modifiedTime || ''
  }))
}

export async function restoreFromDriveFile(
  userId: string,
  fileId: string,
  passphrase: unknown,
  fetcher: typeof fetch = fetch
) {
  const { token } = await getValidAccessToken(userId, fetcher)
  const res = await fetcher(
    `${DRIVE_API_BASE}/files/${encodeURIComponent(fileId)}?alt=media`,
    { headers: { Authorization: `Bearer ${token}` } }
  )
  if (!res.ok) {
    throw new AppError(`Não foi possível baixar o cofre do Google Drive (HTTP ${res.status}).`, 502)
  }
  const rawVault = await readResponseTextWithLimit(
    res,
    65 * 1024 * 1024,
    'Arquivo do cofre excede o limite seguro de 65 MB.'
  )
  return decryptAndRestoreVault(userId, rawVault, passphrase)
}

export async function deleteDriveFile(
  userId: string,
  fileId: string,
  fetcher: typeof fetch = fetch
) {
  const { token } = await getValidAccessToken(userId, fetcher)
  const res = await fetcher(`${DRIVE_API_BASE}/files/${encodeURIComponent(fileId)}`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${token}` }
  })
  if (!res.ok && res.status !== 204) {
    throw new AppError(`Não foi possível remover o arquivo do Google Drive (HTTP ${res.status}).`, 502)
  }
  return { ok: true }
}
