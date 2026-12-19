import { useCallback, useEffect, useState } from 'react'
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Cloud,
  CloudDownload,
  CloudUpload,
  Copy,
  ExternalLink,
  Eye,
  EyeOff,
  HardDrive,
  LoaderCircle,
  Lock,
  Plug,
  RefreshCw,
  ShieldCheck,
  Trash2,
  Unplug
} from 'lucide-react'
import { api, ApiError } from '../../api'

type CloudProvider = 'supabase' | 'firebase'
type CloudAuthMode = 'email' | 'token'

type CloudPublicConfig = {
  projectUrl: string
  bucket: string
  prefix: string
  authMode: CloudAuthMode
  email: string
}

type CloudProviderStatus = {
  provider: CloudProvider
  configured: boolean
  config: CloudPublicConfig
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

type CloudBackupStatusPayload = {
  providers: Record<CloudProvider, CloudProviderStatus>
  localVaultEnabled: boolean
}

type CloudBackupVersion = {
  name: string
  path: string
  sizeBytes: number | null
  createdAt: string | null
}

type ProviderMeta = {
  id: CloudProvider
  name: string
  tagline: string
  consoleUrl: string
  docsUrl: string
  bucketPlaceholder: string
  rulesTitle: string
  rulesSnippet: string
  steps: string[]
}

const PROVIDER_META: Record<CloudProvider, ProviderMeta> = {
  supabase: {
    id: 'supabase',
    name: 'Supabase',
    tagline: 'Conecte um bucket privado do Supabase Storage para enviar e restaurar backups versionados.',
    consoleUrl: 'https://supabase.com/dashboard',
    docsUrl: 'https://supabase.com/docs/guides/storage/security/access-control',
    bucketPlaceholder: 'cathub-backups',
    rulesTitle: 'Política RLS recomendada (SQL no Supabase)',
    rulesSnippet: `create policy "cathub_owner_all"
on storage.objects for all to authenticated
using (
  bucket_id = 'cathub-backups'
  and (storage.foldername(name))[1] = auth.uid()::text
)
with check (
  bucket_id = 'cathub-backups'
  and (storage.foldername(name))[1] = auth.uid()::text
);`,
    steps: [
      'Crie um bucket privado (ex.: cathub-backups) em Storage no painel do Supabase.',
      'Crie um usuário em Authentication → Users (e-mail e senha) e aplique a política RLS abaixo.',
      'Copie a Project URL e a Publishable/Anon Key em Project Settings → API.',
      'Se usar a política por usuário, informe {uid} no campo Prefixo (ex.: {uid}/cathub-backups).'
    ]
  },
  firebase: {
    id: 'firebase',
    name: 'Firebase',
    tagline: 'Conecte o Cloud Storage do seu projeto Firebase para enviar e restaurar backups versionados.',
    consoleUrl: 'https://console.firebase.google.com/',
    docsUrl: 'https://firebase.google.com/docs/storage/security',
    bucketPlaceholder: 'seu-projeto.firebasestorage.app',
    rulesTitle: 'Security Rules recomendadas (Firebase Storage)',
    rulesSnippet: `rules_version = '2';
service firebase.storage {
  match /b/{bucket}/o {
    match /cathub-backups/{userId}/{allPaths=**} {
      allow read, write: if request.auth != null
        && request.auth.uid == userId;
    }
  }
}`,
    steps: [
      'Ative o Cloud Storage e o Authentication (provedor E-mail/Senha) no console do Firebase.',
      'Crie sua conta de usuário em Authentication → Users e aplique as Security Rules abaixo.',
      'Copie a Web API Key em Configurações do projeto e o nome do bucket em Storage.',
      'Se usar as regras por usuário, informe cathub-backups/{uid} no campo Prefixo.'
    ]
  }
}

function formatDate(iso: string | null) {
  if (!iso) return '—'
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return iso
  return new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short' }).format(date)
}

function formatSize(bytes: number | null) {
  if (bytes === null || bytes < 0) return ''
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`
}

export function CloudSyncGuidePanel({
  onOpenBackup,
  onSynced
}: {
  onOpenBackup: () => void
  onSynced?: (summary: string) => void
}) {
  const [selected, setSelected] = useState<CloudProvider>('supabase')
  const [statusMap, setStatusMap] = useState<Record<CloudProvider, CloudProviderStatus> | null>(null)
  const [localVaultEnabled, setLocalVaultEnabled] = useState(false)
  const [loading, setLoading] = useState(true)

  // Form state for active provider
  const [projectUrl, setProjectUrl] = useState('')
  const [bucket, setBucket] = useState('')
  const [prefix, setPrefix] = useState('cathub-backups')
  const [authMode, setAuthMode] = useState<CloudAuthMode>('email')
  const [email, setEmail] = useState('')
  const [apiKey, setApiKey] = useState('')
  const [password, setPassword] = useState('')
  const [accessToken, setAccessToken] = useState('')
  const [showSecrets, setShowSecrets] = useState(false)

  // Versions & actions state
  const [versionsByProvider, setVersionsByProvider] = useState<
    Partial<Record<CloudProvider, CloudBackupVersion[]>>
  >({})
  const [busy, setBusy] = useState<
    null | 'save' | 'test' | 'push' | 'list' | 'restore' | 'delete' | 'disconnect'
  >(null)
  const [feedback, setFeedback] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null)
  const [copiedRules, setCopiedRules] = useState(false)

  // Restore vault password prompt (when restoring a vault-encrypted backup with a different password)
  const [restorePromptPath, setRestorePromptPath] = useState<string | null>(null)
  const [restoreVaultPassword, setRestoreVaultPassword] = useState('')

  const hydrateForm = useCallback((providerStatus: CloudProviderStatus | undefined) => {
    setProjectUrl(providerStatus?.config.projectUrl || '')
    setBucket(providerStatus?.config.bucket || '')
    setPrefix(providerStatus?.config.prefix ?? 'cathub-backups')
    setAuthMode(providerStatus?.config.authMode || 'email')
    setEmail(providerStatus?.config.email || '')
    setApiKey('')
    setPassword('')
    setAccessToken('')
    setShowSecrets(false)
    setRestorePromptPath(null)
    setRestoreVaultPassword('')
  }, [])

  const loadStatus = useCallback(async (preferred?: CloudProvider) => {
    try {
      const data = await api<CloudBackupStatusPayload>('/backup/cloud')
      setStatusMap(data.providers)
      setLocalVaultEnabled(Boolean(data.localVaultEnabled))
      const target =
        preferred ||
        (data.providers.supabase.configured
          ? 'supabase'
          : data.providers.firebase.configured
            ? 'firebase'
            : 'supabase')
      setSelected(target)
      hydrateForm(data.providers[target])
    } catch (err) {
      setFeedback({
        kind: 'err',
        text: err instanceof Error ? err.message : 'Não foi possível carregar as conexões em nuvem.'
      })
    } finally {
      setLoading(false)
    }
  }, [hydrateForm])

  useEffect(() => {
    void loadStatus()
  }, [loadStatus])

  const activeStatus = statusMap?.[selected]
  const meta = PROVIDER_META[selected]
  const versions = versionsByProvider[selected] || []

  const selectProvider = (provider: CloudProvider) => {
    setSelected(provider)
    setFeedback(null)
    setCopiedRules(false)
    hydrateForm(statusMap?.[provider])
  }

  const buildPayload = () => ({
    projectUrl: selected === 'supabase' ? projectUrl.trim() : '',
    bucket: bucket.trim(),
    prefix: prefix.trim(),
    authMode,
    email: email.trim(),
    ...(apiKey.trim() ? { apiKey: apiKey.trim() } : {}),
    ...(password.trim() ? { password: password.trim() } : {}),
    ...(accessToken.trim() ? { accessToken: accessToken.trim() } : {})
  })

  const updateProviderStatus = (providerStatus: CloudProviderStatus) => {
    setStatusMap((prev) =>
      prev
        ? { ...prev, [providerStatus.provider]: providerStatus }
        : ({
            supabase: providerStatus.provider === 'supabase' ? providerStatus : ({} as CloudProviderStatus),
            firebase: providerStatus.provider === 'firebase' ? providerStatus : ({} as CloudProviderStatus)
          } as Record<CloudProvider, CloudProviderStatus>)
    )
  }

  const handleSave = async () => {
    setBusy('save')
    setFeedback(null)
    try {
      const res = await api<{ provider: CloudProviderStatus }>(`/backup/cloud/${selected}`, {
        method: 'PUT',
        body: JSON.stringify(buildPayload())
      })
      updateProviderStatus(res.provider)
      setApiKey('')
      setPassword('')
      setAccessToken('')
      setFeedback({
        kind: 'ok',
        text: `Configuração do ${meta.name} salva com credenciais protegidas localmente.`
      })
    } catch (err) {
      setFeedback({
        kind: 'err',
        text: err instanceof Error ? err.message : 'Erro ao salvar configuração.'
      })
    } finally {
      setBusy(null)
    }
  }

  const handleTest = async () => {
    setBusy('test')
    setFeedback(null)
    try {
      const res = await api<{
        ok: boolean
        summary: string
        versions: CloudBackupVersion[]
        status: CloudProviderStatus
      }>(`/backup/cloud/${selected}/test`, {
        method: 'POST',
        body: JSON.stringify(buildPayload())
      })
      updateProviderStatus(res.status)
      setVersionsByProvider((prev) => ({ ...prev, [selected]: res.versions }))
      setFeedback({ kind: 'ok', text: res.summary })
    } catch (err) {
      setFeedback({
        kind: 'err',
        text: err instanceof Error ? err.message : 'Falha ao testar conexão.'
      })
    } finally {
      setBusy(null)
    }
  }

  const handleListVersions = async () => {
    setBusy('list')
    setFeedback(null)
    try {
      const res = await api<{ versions: CloudBackupVersion[] }>(`/backup/cloud/${selected}/versions`)
      setVersionsByProvider((prev) => ({ ...prev, [selected]: res.versions }))
      setFeedback({
        kind: 'ok',
        text: `${res.versions.length} backup(s) encontrado(s) no ${meta.name}.`
      })
    } catch (err) {
      setFeedback({
        kind: 'err',
        text: err instanceof Error ? err.message : 'Não foi possível listar backups.'
      })
    } finally {
      setBusy(null)
    }
  }

  const handlePush = async () => {
    setBusy('push')
    setFeedback(null)
    try {
      const res = await api<{
        ok: boolean
        summary: string
        versions: CloudBackupVersion[]
        status: CloudProviderStatus
      }>(`/backup/cloud/${selected}/push`, {
        method: 'POST'
      })
      updateProviderStatus(res.status)
      setVersionsByProvider((prev) => ({ ...prev, [selected]: res.versions }))
      setFeedback({ kind: 'ok', text: res.summary })
    } catch (err) {
      setFeedback({
        kind: 'err',
        text: err instanceof Error ? err.message : 'Falha ao enviar backup.'
      })
    } finally {
      setBusy(null)
    }
  }

  const handleRestore = async (path: string, vaultPassword?: string) => {
    if (!vaultPassword) {
      const confirmed = window.confirm(
        `Restaurar o backup "${path.split('/').pop() || path}"? Isso substituirá as notas e dados atuais desta biblioteca. Faça uma cópia local antes se necessário.`
      )
      if (!confirmed) return
    }
    setBusy('restore')
    setFeedback(null)
    try {
      const res = await api<{
        ok: boolean
        summary: string
        status: CloudProviderStatus
      }>(`/backup/cloud/${selected}/restore`, {
        method: 'POST',
        body: JSON.stringify({
          path,
          ...(vaultPassword ? { password: vaultPassword } : {})
        })
      })
      updateProviderStatus(res.status)
      setRestorePromptPath(null)
      setRestoreVaultPassword('')
      setFeedback({ kind: 'ok', text: res.summary })
      onSynced?.(res.summary)
    } catch (err) {
      if (err instanceof ApiError && err.data?.needsVaultPassword) {
        setRestorePromptPath(path)
        setFeedback({
          kind: 'err',
          text: `${err.message} Informe a senha do cofre ou chave de recuperação abaixo para concluir a restauração.`
        })
      } else {
        setFeedback({
          kind: 'err',
          text: err instanceof Error ? err.message : 'Falha ao restaurar backup.'
        })
      }
    } finally {
      setBusy(null)
    }
  }

  const handleDeleteVersion = async (path: string) => {
    const fileName = path.split('/').pop() || path
    if (!window.confirm(`Excluir o backup remoto "${fileName}" do ${meta.name}?`)) return
    setBusy('delete')
    setFeedback(null)
    try {
      const res = await api<{ ok: boolean; versions: CloudBackupVersion[] }>(
        `/backup/cloud/${selected}/versions`,
        {
          method: 'DELETE',
          body: JSON.stringify({ path })
        }
      )
      setVersionsByProvider((prev) => ({ ...prev, [selected]: res.versions }))
      setFeedback({ kind: 'ok', text: `Backup ${fileName} removido da nuvem.` })
    } catch (err) {
      setFeedback({
        kind: 'err',
        text: err instanceof Error ? err.message : 'Não foi possível excluir o backup remoto.'
      })
    } finally {
      setBusy(null)
    }
  }

  const handleDisconnect = async () => {
    if (!window.confirm(`Desconectar ${meta.name} deste computador e remover as credenciais salvas? Os arquivos na nuvem não serão apagados.`)) {
      return
    }
    setBusy('disconnect')
    setFeedback(null)
    try {
      const res = await api<{ provider: CloudProviderStatus }>(`/backup/cloud/${selected}`, {
        method: 'DELETE'
      })
      updateProviderStatus(res.provider)
      hydrateForm(res.provider)
      setVersionsByProvider((prev) => ({ ...prev, [selected]: [] }))
      setFeedback({ kind: 'ok', text: `${meta.name} desconectado deste computador.` })
    } catch (err) {
      setFeedback({
        kind: 'err',
        text: err instanceof Error ? err.message : 'Erro ao desconectar.'
      })
    } finally {
      setBusy(null)
    }
  }

  const copyRules = async () => {
    try {
      await navigator.clipboard.writeText(meta.rulesSnippet)
      setCopiedRules(true)
      window.setTimeout(() => setCopiedRules(false), 2000)
    } catch {
      setFeedback({ kind: 'err', text: 'Não foi possível copiar para a área de transferência.' })
    }
  }

  return (
    <section className="usm-card usm-cloud-guide" aria-labelledby="cloud-sync-guide-title">
      <div className="usm-cloud-head">
        <h4 id="cloud-sync-guide-title">
          <Cloud size={17} aria-hidden="true" /> Sua nuvem: Supabase ou Firebase
        </h4>
        {localVaultEnabled && (
          <span className="usm-cloud-pill ok" title="Backups enviados são criptografados pelo cofre local">
            <Lock size={12} aria-hidden="true" /> Cofre ativo
          </span>
        )}
      </div>
      <p className="usm-hint">
        Conecte seu próprio projeto Supabase Storage ou Firebase Cloud Storage para enviar, listar e
        restaurar backups versionados diretamente do CatHub. As credenciais são seladas no armazenamento
        seguro local e nunca ficam em texto aberto.
      </p>

      <div className="usm-cloud-tabs" role="tablist" aria-label="Provedor de nuvem">
        {(['supabase', 'firebase'] as const).map((id) => {
          const item = PROVIDER_META[id]
          const configured = Boolean(statusMap?.[id]?.configured)
          return (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={selected === id}
              className={`usm-cloud-tab ${selected === id ? 'active' : ''}`}
              onClick={() => selectProvider(id)}
            >
              <span>{item.name}</span>
              <span className={`usm-cloud-pill ${configured ? 'ok' : ''}`}>
                {configured ? 'Conectado' : 'Não configurado'}
              </span>
            </button>
          )
        })}
      </div>

      {loading ? (
        <p className="usm-hint">Carregando configuração…</p>
      ) : (
        <div className="usm-cloud-body">
          <p className="usm-hint">{meta.tagline}</p>

          <div className="usm-cloud-form">
            {selected === 'supabase' && (
              <label className="usm-cloud-field usm-cloud-span2">
                <span>Project URL</span>
                <input
                  type="url"
                  value={projectUrl}
                  onChange={(e) => setProjectUrl(e.target.value)}
                  placeholder="https://<seu-projeto>.supabase.co"
                  autoComplete="off"
                />
              </label>
            )}

            <label className="usm-cloud-field">
              <span>Bucket privado</span>
              <input
                type="text"
                value={bucket}
                onChange={(e) => setBucket(e.target.value)}
                placeholder={meta.bucketPlaceholder}
                autoComplete="off"
              />
            </label>

            <label className="usm-cloud-field">
              <span>Prefixo / pasta no bucket</span>
              <input
                type="text"
                value={prefix}
                onChange={(e) => setPrefix(e.target.value)}
                placeholder={selected === 'supabase' ? '{uid}/cathub-backups' : 'cathub-backups/{uid}'}
                autoComplete="off"
              />
            </label>

            <label className="usm-cloud-field usm-cloud-span2">
              <span>Modo de autenticação</span>
              <select
                value={authMode}
                onChange={(e) => setAuthMode(e.target.value as CloudAuthMode)}
              >
                <option value="email">
                  E-mail e senha ({selected === 'supabase' ? 'Supabase Auth + RLS' : 'Firebase Auth + Rules'}) — Recomendado
                </option>
                <option value="token">
                  {selected === 'supabase' ? 'Chave / Token direto (API Key)' : 'Token OAuth2 / Bearer direto'}
                </option>
              </select>
            </label>

            {(selected === 'supabase' || authMode === 'email') && (
              <label className="usm-cloud-field usm-cloud-span2">
                <span>
                  {selected === 'supabase'
                    ? authMode === 'email'
                      ? 'Publishable / Anon Key'
                      : 'Chave / Token de acesso'
                    : 'Web API Key do Firebase'}
                  {activeStatus?.hasApiKey && (
                    <em className="usm-cloud-saved"> (salva — deixe em branco para manter)</em>
                  )}
                </span>
                <div className="usm-cloud-secret">
                  <input
                    type={showSecrets ? 'text' : 'password'}
                    value={apiKey}
                    onChange={(e) => setApiKey(e.target.value)}
                    placeholder={activeStatus?.hasApiKey ? '••••••••••••••••' : 'Cole a chave aqui'}
                    autoComplete="off"
                  />
                  <button
                    type="button"
                    className="btn"
                    onClick={() => setShowSecrets((v) => !v)}
                    aria-label={showSecrets ? 'Ocultar segredos' : 'Mostrar segredos'}
                  >
                    {showSecrets ? <EyeOff size={15} /> : <Eye size={15} />}
                  </button>
                </div>
              </label>
            )}

            {selected === 'firebase' && authMode === 'token' && (
              <label className="usm-cloud-field usm-cloud-span2">
                <span>
                  Token OAuth2 / Bearer
                  {activeStatus?.hasAccessToken && (
                    <em className="usm-cloud-saved"> (salvo — deixe em branco para manter)</em>
                  )}
                </span>
                <div className="usm-cloud-secret">
                  <input
                    type={showSecrets ? 'text' : 'password'}
                    value={accessToken}
                    onChange={(e) => setAccessToken(e.target.value)}
                    placeholder={activeStatus?.hasAccessToken ? '••••••••••••••••' : 'Cole o token aqui'}
                    autoComplete="off"
                  />
                  <button
                    type="button"
                    className="btn"
                    onClick={() => setShowSecrets((v) => !v)}
                    aria-label={showSecrets ? 'Ocultar segredos' : 'Mostrar segredos'}
                  >
                    {showSecrets ? <EyeOff size={15} /> : <Eye size={15} />}
                  </button>
                </div>
              </label>
            )}

            {authMode === 'email' && (
              <>
                <label className="usm-cloud-field">
                  <span>E-mail da conta ({meta.name} Auth)</span>
                  <input
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="voce@exemplo.com"
                    autoComplete="username"
                  />
                </label>

                <label className="usm-cloud-field">
                  <span>
                    Senha da conta
                    {activeStatus?.hasPassword && (
                      <em className="usm-cloud-saved"> (salva)</em>
                    )}
                  </span>
                  <input
                    type={showSecrets ? 'text' : 'password'}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder={activeStatus?.hasPassword ? '••••••••' : 'Senha no provedor'}
                    autoComplete="current-password"
                  />
                </label>
              </>
            )}
          </div>

          <div className="usm-cloud-actions">
            <button
              type="button"
              className="btn btn-primary"
              disabled={busy !== null}
              onClick={() => void handleSave()}
            >
              {busy === 'save' ? <LoaderCircle size={15} className="spin" /> : <ShieldCheck size={15} />}
              Salvar conexão
            </button>
            <button
              type="button"
              className="btn"
              disabled={busy !== null}
              onClick={() => void handleTest()}
            >
              {busy === 'test' ? <LoaderCircle size={15} className="spin" /> : <Plug size={15} />}
              Testar conexão
            </button>
            {activeStatus?.configured && (
              <>
                <button
                  type="button"
                  className="btn"
                  disabled={busy !== null}
                  onClick={() => void handlePush()}
                >
                  {busy === 'push' ? <LoaderCircle size={15} className="spin" /> : <CloudUpload size={15} />}
                  Enviar backup agora
                </button>
                <button
                  type="button"
                  className="btn"
                  disabled={busy !== null}
                  onClick={() => void handleListVersions()}
                >
                  {busy === 'list' ? <LoaderCircle size={15} className="spin" /> : <RefreshCw size={15} />}
                  Listar backups
                </button>
                <button
                  type="button"
                  className="btn"
                  disabled={busy !== null}
                  onClick={() => void handleDisconnect()}
                >
                  <Unplug size={15} /> Desconectar
                </button>
              </>
            )}
          </div>

          {activeStatus?.configured && (
            <div className="usm-cloud-status-bar">
              <span>Último envio: <strong>{formatDate(activeStatus.lastPushAt)}</strong></span>
              <span>Última restauração: <strong>{formatDate(activeStatus.lastRestoreAt)}</strong></span>
              {activeStatus.lastSummary && (
                <span className="usm-cloud-summary">{activeStatus.lastSummary}</span>
              )}
            </div>
          )}

          {feedback && (
            <div
              className={`usm-cloud-feedback ${feedback.kind}`}
              role={feedback.kind === 'err' ? 'alert' : 'status'}
            >
              {feedback.kind === 'ok' ? (
                <CheckCircle2 size={15} aria-hidden="true" />
              ) : (
                <AlertTriangle size={15} aria-hidden="true" />
              )}
              <span>{feedback.text}</span>
            </div>
          )}

          {restorePromptPath && (
            <div className="usm-cloud-guide-notice">
              <strong>Senha do cofre para restaurar</strong>
              <p>
                Este backup está criptografado. Informe a senha mestra do cofre (ou chave de recuperação de
                64 caracteres) usada ao gerar o arquivo:
              </p>
              <div className="usm-cloud-secret" style={{ marginTop: 8 }}>
                <input
                  type="password"
                  value={restoreVaultPassword}
                  onChange={(e) => setRestoreVaultPassword(e.target.value)}
                  placeholder="Senha mestra ou chave de recuperação"
                />
                <button
                  type="button"
                  className="btn btn-primary"
                  disabled={busy !== null || !restoreVaultPassword.trim()}
                  onClick={() => void handleRestore(restorePromptPath, restoreVaultPassword.trim())}
                >
                  Descriptografar e restaurar
                </button>
                <button
                  type="button"
                  className="btn"
                  onClick={() => {
                    setRestorePromptPath(null)
                    setRestoreVaultPassword('')
                  }}
                >
                  Cancelar
                </button>
              </div>
            </div>
          )}

          {versions.length > 0 && (
            <div className="usm-cloud-versions">
              <div className="usm-cloud-versions-head">
                <strong>Backups remotos ({versions.length})</strong>
              </div>
              <ul>
                {versions.map((v) => (
                  <li key={v.path}>
                    <div className="usm-cloud-version-meta">
                      <strong>{v.name}</strong>
                      <span>
                        {formatDate(v.createdAt)}
                        {v.sizeBytes !== null ? ` · ${formatSize(v.sizeBytes)}` : ''}
                      </span>
                    </div>
                    <div className="usm-cloud-version-actions">
                      <button
                        type="button"
                        className="btn"
                        disabled={busy !== null}
                        onClick={() => void handleRestore(v.path)}
                      >
                        <CloudDownload size={14} /> Restaurar
                      </button>
                      <button
                        type="button"
                        className="btn"
                        disabled={busy !== null}
                        onClick={() => void handleDeleteVersion(v.path)}
                        aria-label={`Excluir ${v.name}`}
                        title="Excluir da nuvem"
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          )}

          <details className="usm-cloud-guide-provider">
            <summary>Guia de configuração e regras de segurança ({meta.name})</summary>
            <ol>
              {meta.steps.map((step) => (
                <li key={step}>{step}</li>
              ))}
            </ol>
            <div className="usm-cloud-snippet-head">
              <strong>{meta.rulesTitle}</strong>
              <button type="button" className="btn" onClick={() => void copyRules()}>
                {copiedRules ? <Check size={14} /> : <Copy size={14} />}
                {copiedRules ? 'Copiado' : 'Copiar'}
              </button>
            </div>
            <pre className="usm-cloud-snippet"><code>{meta.rulesSnippet}</code></pre>
            <div className="usm-cloud-guide-links">
              <a href={meta.consoleUrl} target="_blank" rel="noopener noreferrer">
                Abrir {meta.name} <ExternalLink size={14} aria-hidden="true" />
              </a>
              <a href={meta.docsUrl} target="_blank" rel="noopener noreferrer">
                Documentação de acesso privado <ExternalLink size={14} aria-hidden="true" />
              </a>
            </div>
          </details>

          <p className="usm-hint">
            O backup JSON inclui notas, pastas, flashcards, currículo, tarefas e configurações, mas não
            inclui anexos pesados de /workspace/assets. Para sincronização contínua automática com anexos,
            use a sincronização por pasta acima.
          </p>

          <button type="button" className="btn" onClick={onOpenBackup}>
            <HardDrive size={15} aria-hidden="true" /> Ir para Dados &amp; Backup
          </button>
        </div>
      )}
    </section>
  )
}
