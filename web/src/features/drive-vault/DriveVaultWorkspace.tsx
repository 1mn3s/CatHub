import { fetchWithProfile } from '../../api'
import { ResponsiveActions } from '../../components/ActionMenu'
import { useCallback, useEffect, useRef, useState } from 'react'
import {
  Check,
  CheckCircle2,
  Cloud,
  Copy,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  FolderLock,
  HelpCircle,
  KeyRound,
  Moon,
  RefreshCw,
  RotateCcw,
  Settings2,
  ShieldCheck,
  Sun,
  Trash2,
  Unlink,
  Upload
} from 'lucide-react'
import { api } from '../../api'
import { HeaderNav } from '../../components/AppSidebar'
import { SidebarTools } from '../../components/SidebarTools'
import { Logo } from '../../components/Logo'
import { formatBytes } from '../library/docMetrics'

type DriveStatus = {
  configured: boolean
  connected: boolean
  clientId: string
  hasClientSecret: boolean
  accountEmail: string
  folderName: string
  folderId: string
  lastBackupAt: string | null
  lastBackupFileId: string | null
  lastError: string | null
  scope: string
  redirectUri: string
}

type DriveFile = {
  id: string
  name: string
  size: number
  modifiedTime: string
}

type Props = {
  theme: 'light' | 'dark'
  onTheme: () => void
  onSettings: () => void
  onLibrary: () => void
  onCurriculum: () => void
  onDashboard: () => void
  onChat: () => void
  onFlashcards: () => void
  onGraph: () => void
  onPlugins: () => void
  onCalendar: () => void
  onFinance: () => void
  onRestored?: () => void
}

function formatDateBr(iso: string | null): string {
  if (!iso) return 'Nunca'
  try {
    return new Intl.DateTimeFormat('pt-BR', {
      dateStyle: 'short',
      timeStyle: 'short'
    }).format(new Date(iso))
  } catch {
    return iso
  }
}

export function DriveVaultWorkspace({
  theme,
  onTheme,
  onSettings,
  onLibrary,
  onCurriculum,
  onDashboard,
  onChat,
  onFlashcards,
  onGraph,
  onPlugins,
  onCalendar,
  onFinance,
  onRestored
}: Props) {
  const [status, setStatus] = useState<DriveStatus | null>(null)
  const [files, setFiles] = useState<DriveFile[]>([])
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  // Zero-knowledge passphrase (never persisted to disk or sent to Google)
  const [passphrase, setPassphrase] = useState('')
  const [showPass, setShowPass] = useState(false)
  const importInputRef = useRef<HTMLInputElement>(null)

  // OAuth config form
  const [clientId, setClientId] = useState('')
  const [clientSecret, setClientSecret] = useState('')
  const [folderName, setFolderName] = useState('CatHub Vault')
  const [copiedUri, setCopiedUri] = useState(false)
  const [showOAuthHelp, setShowOAuthHelp] = useState(false)

  const loadFiles = useCallback(async () => {
    try {
      const res = await api<{ files: DriveFile[] }>('/drive-vault/files')
      setFiles(res.files || [])
    } catch {
      setFiles([])
    }
  }, [])

  const loadStatus = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const res = await api<DriveStatus>('/drive-vault/status')
      setStatus(res)
      setClientId(res.clientId)
      setFolderName(res.folderName || 'CatHub Vault')
      if (res.connected) {
        await loadFiles()
      } else {
        setFiles([])
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao consultar Cofre Google Drive.')
    } finally {
      setLoading(false)
    }
  }, [loadFiles])

  useEffect(() => {
    setLoading(false)
  }, [])

  const handleSaveConfig = async (e: React.FormEvent) => {
    e.preventDefault()
    setBusy(true)
    setError('')
    setNotice('')
    try {
      const res = await api<DriveStatus>('/drive-vault/config', {
        method: 'PUT',
        body: JSON.stringify({
          clientId: clientId.trim(),
          clientSecret: clientSecret.trim() || undefined,
          folderName: folderName.trim() || 'CatHub Vault'
        })
      })
      setStatus(res)
      setClientSecret('')
      setNotice('Configuração OAuth salva localmente.')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Falha ao salvar configuração.')
    } finally {
      setBusy(false)
    }
  }

  const handleConnectGoogle = async () => {
    setBusy(true)
    setError('')
    try {
      const res = await api<{ url: string }>('/drive-vault/oauth/start', { method: 'POST' })
      window.location.href = res.url
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Falha ao iniciar conexão com o Google.')
      setBusy(false)
    }
  }

  const handleDisconnect = async () => {
    setBusy(true)
    setError('')
    try {
      const res = await api<DriveStatus>('/drive-vault/disconnect', { method: 'POST' })
      setStatus(res)
      setFiles([])
      setNotice('Google Drive desconectado. Suas notas locais permanecem intactas.')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Falha ao desconectar.')
    } finally {
      setBusy(false)
    }
  }

  const handlePushDrive = async () => {
    if (passphrase.length < 6) {
      setError('Digite uma frase-secreta de pelo menos 6 caracteres para cifrar o cofre antes do envio.')
      return
    }
    setBusy(true)
    setError('')
    setNotice('')
    try {
      const res = await api<{ file: DriveFile; stats: { pages: number; uploads: number } }>(
        '/drive-vault/push',
        { method: 'POST', body: JSON.stringify({ passphrase }) }
      )
      setNotice(
        `Cofre criptografado enviado ao Google Drive (${res.file.name} · ${res.stats.pages} notas cifradas com AES-256-GCM).`
      )
      await loadStatus()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao enviar cofre ao Google Drive.')
    } finally {
      setBusy(false)
    }
  }

  const handleRestoreDriveFile = async (file: DriveFile) => {
    if (passphrase.length < 6) {
      setError('Digite a mesma frase-secreta usada na criptografia deste cofre.')
      return
    }
    setBusy(true)
    setError('')
    setNotice('')
    try {
      await api(`/drive-vault/restore/${encodeURIComponent(file.id)}`, {
        method: 'POST',
        body: JSON.stringify({ passphrase })
      })
      setNotice(`Cofre "${file.name}" descriptografado localmente e restaurado com sucesso!`)
      onRestored?.()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Falha ao descriptografar/restaurar cofre.')
    } finally {
      setBusy(false)
    }
  }

  const handleDeleteDriveFile = async (file: DriveFile) => {
    setBusy(true)
    setError('')
    try {
      await api(`/drive-vault/files/${encodeURIComponent(file.id)}`, { method: 'DELETE' })
      await loadFiles()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao excluir arquivo do Drive.')
    } finally {
      setBusy(false)
    }
  }

  const handleExportLocalVault = async () => {
    if (passphrase.length < 6) {
      setError('Digite uma frase-secreta de pelo menos 6 caracteres para gerar o cofre .cathub.enc.')
      return
    }
    setBusy(true)
    setError('')
    setNotice('')
    try {
      const res = await fetchWithProfile('/api/drive-vault/export-local', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ passphrase })
      })
      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as { error?: string }
        throw new Error(data.error || 'Falha ao gerar cofre criptografado.')
      }
      const filename =
        res.headers.get('x-cathub-vault-filename') || 'cathub-vault.cathub.enc'
      const blob = await res.blob()
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = filename
      a.click()
      URL.revokeObjectURL(url)
      setNotice(
        `Cofre "${filename}" baixado! Você pode salvá-lo na pasta do Google Drive — o conteúdo está 100% cifrado com AES-256-GCM.`
      )
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao exportar cofre.')
    } finally {
      setBusy(false)
    }
  }

  const handleImportLocalFile = async (file: File) => {
    if (passphrase.length < 6) {
      setError('Informe a frase-secreta do cofre antes de selecionar o arquivo .cathub.enc.')
      return
    }
    setBusy(true)
    setError('')
    setNotice('')
    try {
      const vaultContent = await file.text()
      await api('/drive-vault/import-local', {
        method: 'POST',
        body: JSON.stringify({ vaultContent, passphrase })
      })
      setNotice(`Cofre local "${file.name}" descriptografado e restaurado com sucesso!`)
      onRestored?.()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao restaurar arquivo criptografado.')
    } finally {
      setBusy(false)
      if (importInputRef.current) importInputRef.current.value = ''
    }
  }

  return (
    <div className="hub-shell">
      <header className="hub-topbar">
        <div className="hub-topbar-left">
          <Logo compact />
          <HeaderNav
            active="drive-vault"
            onLibrary={onLibrary}
            onCurriculum={onCurriculum}
            onDashboard={onDashboard}
            onChat={onChat}
            onFlashcards={onFlashcards}
            onGraph={onGraph}
            onPlugins={onPlugins}
            onCalendar={onCalendar}
            onFinance={onFinance}
            onDriveVault={() => {}}
          />
        </div>
        <ResponsiveActions className="hub-topbar-right">
          <SidebarTools />
          <button
            type="button"
            className="icon-btn header-icon-btn"
            aria-label="Alternar tema"
            onClick={onTheme}
          >
            {theme === 'dark' ? <Sun size={19} /> : <Moon size={19} />}
          </button>
          <button
            type="button"
            className="icon-btn header-icon-btn"
            aria-label="Configurações"
            onClick={onSettings}
          >
            <Settings2 size={19} />
          </button>
        </ResponsiveActions>
      </header>

      <main className="hub-body" id="main-content">
        <div className="hub-container">
          <section className="hub-hero">
            <div>
              <span className="hub-eyebrow">
                <FolderLock size={14} /> Plugin · Zero-Knowledge Backup
              </span>
              <h1>
                Cofre Google Drive
                <span className="hub-badge ok">
                  <ShieldCheck size={12} /> AES-256-GCM Local
                </span>
              </h1>
              <p>
                Armazene cópias das suas notas e estudos na sua pasta do Google Drive com{' '}
                <strong>criptografia ponta-a-ponta feita no seu computador</strong>. O Google
                armazena apenas um cofre cifrado (<code>.cathub.enc</code>) e nunca tem acesso ao
                conteúdo das suas notas locais.
              </p>
            </div>
          </section>

          {notice && (
            <div
              className="hub-card"
              role="status"
              style={{
                padding: '12px 16px',
                borderColor: 'rgba(16, 185, 129, 0.4)',
                background: 'rgba(16, 185, 129, 0.1)',
                color: '#10b981',
                display: 'flex',
                alignItems: 'center',
                gap: 8,
                fontSize: '0.88rem',
                fontWeight: 600
              }}
            >
              <CheckCircle2 size={16} />
              <span>{notice}</span>
            </div>
          )}

          {error && (
            <div className="hub-alert" role="alert">
              {error}
            </div>
          )}

          <section className="hub-card">
            <div className="hub-card-head">
              <h2>
                <KeyRound size={17} /> Chave de Criptografia Local (Zero-Knowledge)
              </h2>
              <span className="hub-badge accent">Nunca enviada ao Google</span>
            </div>
            <p className="plugin-desc" style={{ marginBottom: 14 }}>
              Esta frase-secreta deriva a chave <strong>AES-256-GCM (scrypt)</strong> localmente no
              momento de cifrar ou restaurar. Ela <strong>não fica salva na nuvem</strong> — sem
              ela, nem o Google nem terceiros conseguem abrir seus backups.
            </p>
            <div className="fin-filters">
              <div style={{ position: 'relative', flex: 1, minWidth: 240 }}>
                <input
                  className="fin-input"
                  style={{ width: '100%', paddingRight: 40 }}
                  type={showPass ? 'text' : 'password'}
                  placeholder="Digite sua frase-secreta do cofre (mín. 6 caracteres)"
                  value={passphrase}
                  onChange={(e) => setPassphrase(e.target.value)}
                />
                <button
                  type="button"
                  aria-label={showPass ? 'Ocultar frase-secreta' : 'Mostrar frase-secreta'}
                  onClick={() => setShowPass((v) => !v)}
                  style={{
                    position: 'absolute',
                    right: 8,
                    top: 7,
                    background: 'none',
                    border: 0,
                    color: 'var(--muted)',
                    cursor: 'pointer'
                  }}
                >
                  {showPass ? <EyeOff size={17} /> : <Eye size={17} />}
                </button>
              </div>

              <button
                type="button"
                className="hub-btn"
                disabled={busy || passphrase.length < 6}
                onClick={() => void handleExportLocalVault()}
              >
                <Download size={15} /> Baixar cofre (.cathub.enc)
              </button>

              <input
                ref={importInputRef}
                type="file"
                accept=".enc,.cathub.enc,application/octet-stream,application/json"
                hidden
                onChange={(e) => {
                  const f = e.target.files?.[0]
                  if (f) void handleImportLocalFile(f)
                }}
              />
              <button
                type="button"
                className="hub-btn"
                disabled={busy || passphrase.length < 6}
                onClick={() => importInputRef.current?.click()}
              >
                <Upload size={15} /> Restaurar arquivo .enc
              </button>

              {status?.connected && (
                <button
                  type="button"
                  className="hub-btn primary"
                  disabled={busy || passphrase.length < 6}
                  onClick={() => void handlePushDrive()}
                >
                  <Cloud size={15} /> Enviar cofre para o Google Drive
                </button>
              )}
            </div>
          </section>

          <p className="hub-alert" role="status">Integração com Google Drive temporariamente pausada. Use a sincronização de notas pelo celular. Seus backups locais continuam disponíveis.</p>
          <fieldset disabled style={{ border: 0, padding: 0, margin: 0, minWidth: 0 }}>
          <div className="fin-split">
            <section className="hub-card">
              <div className="hub-card-head">
                <h2>
                  <Cloud size={17} /> Integração direta com Google Drive
                </h2>
                <span className={`hub-badge ${status?.connected ? 'ok' : ''}`}>
                  {status?.connected ? `Conectado · ${status.accountEmail || 'Google'}` : 'Desconectado'}
                </span>
              </div>

              {loading && !status ? (
                <p className="plugin-desc">Carregando configuração…</p>
              ) : (
                <form className="hub-form" onSubmit={(e) => void handleSaveConfig(e)}>
                  <div className="hub-form-grid">
                    <label className="hub-field">
                      Google OAuth Client ID
                      <input
                        placeholder="xxxx.apps.googleusercontent.com"
                        value={clientId}
                        onChange={(e) => setClientId(e.target.value)}
                      />
                    </label>
                    <label className="hub-field">
                      Google OAuth Client Secret
                      <input
                        type="password"
                        placeholder={
                          status?.hasClientSecret ? '•••••••• (salvo — deixe vazio para manter)' : 'GOCSPX-...'
                        }
                        value={clientSecret}
                        onChange={(e) => setClientSecret(e.target.value)}
                      />
                    </label>
                  </div>

                  <div className="hub-form-grid">
                    <label className="hub-field">
                      Nome da pasta no Drive
                      <input
                        value={folderName}
                        onChange={(e) => setFolderName(e.target.value)}
                      />
                    </label>
                    <label className="hub-field">
                      Redirect URI autorizado (Google Cloud)
                      <div style={{ display: 'flex', gap: 6 }}>
                        <input readOnly value={status?.redirectUri || ''} />
                        <button
                          type="button"
                          className="hub-btn sm"
                          style={{ height: 38 }}
                          onClick={() => {
                            if (!status?.redirectUri) return
                            void navigator.clipboard?.writeText(status.redirectUri).then(() => {
                              setCopiedUri(true)
                              window.setTimeout(() => setCopiedUri(false), 1800)
                            })
                          }}
                        >
                          {copiedUri ? <Check size={14} /> : <Copy size={14} />}
                        </button>
                      </div>
                    </label>
                  </div>

                  <div
                    style={{
                      padding: 12,
                      borderRadius: 10,
                      background: 'var(--surface2)',
                      border: '1px solid var(--border)',
                      fontSize: '0.82rem'
                    }}
                  >
                    <button
                      type="button"
                      onClick={() => setShowOAuthHelp((v) => !v)}
                      style={{
                        background: 'none',
                        border: 0,
                        padding: 0,
                        color: 'var(--text)',
                        fontWeight: 650,
                        display: 'flex',
                        alignItems: 'center',
                        gap: 6,
                        cursor: 'pointer'
                      }}
                    >
                      <HelpCircle size={15} /> Como criar seu Client ID pessoal no Google Cloud (gratuito)
                    </button>
                    {showOAuthHelp && (
                      <ol style={{ margin: '8px 0 0', paddingLeft: 18, color: 'var(--muted)', lineHeight: 1.55 }}>
                        <li>
                          Acesse{' '}
                          <a
                            href="https://console.cloud.google.com/apis/credentials"
                            target="_blank"
                            rel="noopener noreferrer"
                            style={{ color: 'var(--accent)' }}
                          >
                            Google Cloud Console → Credenciais <ExternalLink size={11} />
                          </a>{' '}
                          e ative a <strong>Google Drive API</strong>.
                        </li>
                        <li>Crie uma credencial <strong>ID do cliente OAuth (Aplicativo da Web)</strong>.</li>
                        <li>Cole o <strong>Redirect URI</strong> acima em <em>URIs de redirecionamento autorizados</em>.</li>
                        <li>
                          O CatHub solicita apenas o escopo <code>drive.file</code> (só enxerga os arquivos
                          criptografados criados por ele mesmo).
                        </li>
                      </ol>
                    )}
                  </div>

                  <div className="hub-actions">
                    <button type="submit" className="hub-btn" disabled={busy}>
                      Salvar credenciais
                    </button>
                    {status?.configured && !status.connected && (
                      <button
                        type="button"
                        className="hub-btn primary"
                        disabled={busy}
                        onClick={() => void handleConnectGoogle()}
                      >
                        <Cloud size={15} /> Conectar conta Google
                      </button>
                    )}
                    {status?.connected && (
                      <button
                        type="button"
                        className="hub-btn danger-ghost"
                        disabled={busy}
                        onClick={() => void handleDisconnect()}
                      >
                        <Unlink size={14} /> Desconectar
                      </button>
                    )}
                  </div>
                </form>
              )}
            </section>

            <section className="hub-card">
              <div className="hub-card-head">
                <h2>Cofres salvos na pasta {status?.folderName || 'CatHub Vault'}</h2>
                {status?.connected && (
                  <button
                    type="button"
                    className="hub-btn sm"
                    disabled={busy}
                    onClick={() => void loadFiles()}
                  >
                    <RefreshCw size={14} /> Atualizar
                  </button>
                )}
              </div>

              {status?.lastBackupAt && (
                <p style={{ margin: '0 0 12px', fontSize: '0.82rem', color: 'var(--muted)' }}>
                  Último backup enviado: <strong>{formatDateBr(status.lastBackupAt)}</strong>
                </p>
              )}

              {!status?.connected ? (
                <div className="hub-empty">
                  <FolderLock size={30} />
                  <strong>Google Drive ainda não conectado</strong>
                  <span>
                    Você já pode usar o <strong>Cofre Portátil (.cathub.enc)</strong> acima agora
                    mesmo ou conectar sua conta Google ao lado para sincronização direta em 1 clique.
                  </span>
                </div>
              ) : files.length === 0 ? (
                <div className="hub-empty">
                  <Cloud size={28} />
                  <strong>Pasta do cofre vazia</strong>
                  <span>Digite sua frase-secreta acima e clique em "Enviar cofre para o Google Drive".</span>
                </div>
              ) : (
                <div className="fin-tx-list">
                  {files.map((file) => (
                    <div
                      key={file.id}
                      className="fin-tx-row"
                      style={{ gridTemplateColumns: 'minmax(0,1fr) auto' }}
                    >
                      <div style={{ minWidth: 0 }}>
                        <div style={{ fontWeight: 650, fontSize: '0.86rem', wordBreak: 'break-all' }}>
                          {file.name}
                        </div>
                        <div style={{ fontSize: '0.76rem', color: 'var(--muted)' }}>
                          {formatDateBr(file.modifiedTime)} · {formatBytes(file.size)}
                        </div>
                      </div>
                      <div className="hub-actions">
                        <button
                          type="button"
                          className="hub-btn sm"
                          disabled={busy || passphrase.length < 6}
                          title={
                            passphrase.length < 6
                              ? 'Informe a frase-secreta acima para restaurar'
                              : 'Descriptografar e restaurar'
                          }
                          onClick={() => void handleRestoreDriveFile(file)}
                        >
                          <RotateCcw size={13} /> Restaurar
                        </button>
                        <button
                          type="button"
                          className="hub-btn sm danger-ghost"
                          disabled={busy}
                          onClick={() => void handleDeleteDriveFile(file)}
                        >
                          <Trash2 size={13} />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>
          </fieldset>
        </div>
      </main>
    </div>
  )
}
