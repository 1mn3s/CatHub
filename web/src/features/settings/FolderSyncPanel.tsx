import { useCallback, useEffect, useState } from 'react'
import { FolderOpen, RefreshCw, Unplug } from 'lucide-react'
import { api, ApiError } from '../../api'

type Status = {
  connected: boolean
  targetDir: string
  autoSyncEnabled: boolean
  busy: boolean
  pendingChanges: number
  lastSyncAt: string | null
  lastStatus: string
  lastSummary: string
  localVaultEnabled: boolean
  suggestions?: Array<{ label: string; path: string }>
}
function syncDate(value: string | null) {
  if (!value) return 'Aguardando primeira sincronização'
  const date = new Date(value)
  return Number.isNaN(date.getTime())
    ? 'Data indisponível'
    : new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short' }).format(date)
}
export function FolderSyncPanel({
  onSynced,
  onPrepare
}: {
  onSynced?: (summary: string) => void
  onPrepare?: () => Promise<boolean>
}) {
  const [status, setStatus] = useState<Status | null>(null),
    [path, setPath] = useState('')
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [message, setMessage] = useState('')
  const [needsPassword, setNeedsPassword] = useState(false),
    [password, setPassword] = useState('')
  const load = useCallback(async () => {
    setStatus(await api<Status>('/folder-sync/status'))
  }, [])
  useEffect(() => {
    let alive = true
    const refresh = () => {
      void api<Status>('/folder-sync/status')
        .then((value) => {
          if (alive) {
            setStatus(value)
            setMessage('')
            if (value.lastStatus === 'ok') setError('')
            if (value.lastStatus === 'password-required') setNeedsPassword(true)
          }
        })
        .catch((e) => {
          if (alive)
            setError(e instanceof Error ? e.message : 'Não foi possível consultar a pasta.')
        })
    }
    refresh()
    window.addEventListener('cathub:folder-synced', refresh)
    return () => {
      alive = false
      window.removeEventListener('cathub:folder-synced', refresh)
    }
  }, [])
  async function run(action: () => Promise<void>) {
    setBusy(true)
    setError('')
    setMessage('')
    try {
      await action()
    } catch (e) {
      if (e instanceof ApiError && e.data?.folderPasswordRequired) setNeedsPassword(true)
      setError(e instanceof Error ? e.message : 'Não foi possível concluir. Tente novamente.')
    } finally {
      setBusy(false)
    }
  }
  async function sync() {
    if (onPrepare && !(await onPrepare()))
      throw new Error('Salve suas edições antes de sincronizar.')
    const result = await api<{ summary: string; status: Status }>('/folder-sync/now', {
      method: 'POST',
      body: JSON.stringify(password ? { password } : {})
    })
    setStatus(result.status)
    setMessage(result.summary)
    setPassword('')
    setNeedsPassword(false)
    onSynced?.(result.summary)
  }
  return (
    <section className="usm-card folder-sync-card" aria-labelledby="folder-sync-title">
      <div className="usm-row-between">
        <h4 id="folder-sync-title">
          <FolderOpen size={17} /> Sincronizar por pasta
        </h4>
        <span className={`hub-badge ${status?.connected ? 'ok' : ''}`}>
          {status?.connected ? 'Pasta conectada' : 'Somente neste computador'}
        </span>
      </div>
      <p>
        Escolha uma pasta sincronizada pelo Google Drive, OneDrive ou Syncthing neste computador.
      </p>
      <p className="usm-hint">
        Com Drive/OneDrive, os arquivos usam a sua própria conta em nuvem. Com Syncthing, dispensa
        conta de armazenamento em nuvem, mas precisa dos dispositivos conectados ao mesmo tempo para
        transferir.
      </p>
      {!status && !error && <p role="status">Carregando sua conexão…</p>}
      {status && !status.connected && (
        <>
          <ol className="usm-hint">
            <li>Escolha uma pasta sincronizada no Drive, OneDrive ou Syncthing.</li>
            <li>No outro computador, escolha essa mesma pasta sincronizada.</li>
            <li>Ative a sincronização automática nos dois.</li>
          </ol>
          <button
            className="btn primary"
            disabled={busy}
            onClick={() =>
              void run(async () => {
                const result = await api<{ path: string }>('/folder-sync/pick', {
                  method: 'POST',
                  body: '{}'
                })
                if (result.path) setPath(result.path)
              })
            }
          >
            <FolderOpen size={16} /> Escolher pasta
          </button>
          {!!status.suggestions?.length && (
            <div className="theme-choices" aria-label="Pastas encontradas">
              {status.suggestions.map((s) => (
                <button
                  key={s.path}
                  type="button"
                  className="btn secondary"
                  disabled={busy}
                  onClick={() => setPath(s.path)}
                >
                  {s.label}
                </button>
              ))}
            </div>
          )}
          <form
            className="auth-form"
            onSubmit={(event) => {
              event.preventDefault()
              void run(async () => {
                setStatus(
                  await api<Status>('/folder-sync/config', {
                    method: 'PUT',
                    body: JSON.stringify({ targetDir: path })
                  })
                )
                setMessage('Pasta conectada. Ative a sincronização automática para começar.')
                window.dispatchEvent(new Event('cathub:sync-config-changed'))
              })
            }}
          >
            <fieldset disabled={busy}>
              <label>
                Pasta do Drive, OneDrive ou Syncthing
                <input
                  type="text"
                  required
                  value={path}
                  onChange={(e) => setPath(e.target.value)}
                  placeholder="Escolha a pasta ou cole seu caminho completo"
                  autoComplete="off"
                />
              </label>
              <p className="usm-hint">
                Uma subpasta chamada CatHub Notas guarda as versões. Se ela já existe, selecione
                essa subpasta ou a pasta que a contém. No Drive/OneDrive, mantenha os arquivos
                disponíveis offline; no Syncthing, compartilhe a pasta entre seus dispositivos.
              </p>
              <button className="btn primary" disabled={!path.trim()}>
                Conectar esta pasta
              </button>
            </fieldset>
          </form>
        </>
      )}
      {status?.connected && (
        <>
          <p style={{ overflowWrap: 'anywhere' }}>
            <strong>{status.targetDir}</strong>
          </p>
          <dl>
            <div>
              <dt>Última sincronização</dt>
              <dd>{syncDate(status.lastSyncAt)}</dd>
            </div>
            <div>
              <dt>Alterações locais pendentes</dt>
              <dd>{status.pendingChanges}</dd>
            </div>
          </dl>
          <button
            className={`btn ${status.autoSyncEnabled ? 'secondary' : 'primary'}`}
            disabled={busy || status.busy}
            onClick={() =>
              void run(async () => {
                if (!status.autoSyncEnabled && onPrepare && !(await onPrepare()))
                  throw new Error('Salve suas edições antes de ativar a sincronização.')
                setStatus(
                  await api<Status>('/folder-sync/config', {
                    method: 'PUT',
                    body: JSON.stringify({ enabled: !status.autoSyncEnabled })
                  })
                )
                window.dispatchEvent(new Event('cathub:sync-config-changed'))
              })
            }
          >
            {status.autoSyncEnabled
              ? 'Pausar sincronização automática'
              : 'Ativar sincronização automática'}
          </button>
          {status.autoSyncEnabled && (
            <p className="usm-hint">
              O CatHub verifica a pasta periodicamente enquanto está aberto e desbloqueado. O
              Drive/OneDrive envia quando houver internet; o Syncthing transfere quando os
              dispositivos estiverem conectados ao mesmo tempo.
            </p>
          )}
          {needsPassword && (
            <label>
              Senha mestra do cofre usada no outro computador
              <input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                autoComplete="off"
              />
              <span className="usm-hint">
                Necessária apenas para uma pasta protegida pelo cofre. Ela permanece em memória
                durante esta sessão.
              </span>
            </label>
          )}
          <button
            className="btn secondary"
            disabled={busy || status.busy}
            onClick={() => void run(sync)}
          >
            <RefreshCw size={15} className={busy ? 'spin' : ''} /> Sincronizar agora
          </button>
          {status.lastSummary && !message && (
            <p
              role={
                status.lastStatus === 'error' || status.lastStatus === 'password-required'
                  ? 'alert'
                  : 'status'
              }
            >
              {status.lastSummary}
            </p>
          )}
          <details>
            <summary>Desconectar esta pasta</summary>
            <p>
              Interrompe a troca neste computador. Suas notas locais e os arquivos da pasta são
              preservados.
            </p>
            <button
              className="btn secondary"
              disabled={busy || status.busy}
              onClick={() =>
                void run(async () => {
                  await api('/folder-sync/disconnect', { method: 'POST', body: '{}' })
                  await load()
                  setPassword('')
                  setNeedsPassword(false)
                  window.dispatchEvent(new Event('cathub:sync-config-changed'))
                })
              }
            >
              <Unplug size={15} /> Desconectar pasta
            </button>
          </details>
        </>
      )}
      <p className="usm-hint">
        {status?.localVaultEnabled
          ? 'Com o cofre ativo, os arquivos desta pasta são criptografados. Use a mesma senha mestra nos outros computadores.'
          : 'Os arquivos desta pasta contêm o texto das notas e podem ser lidos por quem tem acesso a ela. Use uma pasta privada ou compartilhada apenas entre seus dispositivos.'}
      </p>
      <p className="usm-hint">
        Sincroniza notas, pastas e links. A galeria e os anexos não são copiados. Exclusões também
        são sincronizadas; mantenha cópias independentes em Dados &amp; Backup.
      </p>
      {error && <p role="alert">{error}</p>}
      {message && <p role="status">{message}</p>}
    </section>
  )
}
