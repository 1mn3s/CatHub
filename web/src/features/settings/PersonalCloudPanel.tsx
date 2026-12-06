import { useCallback, useEffect, useState } from 'react'
import { Cloud, CloudOff, LockKeyhole, RefreshCw, ShieldCheck } from 'lucide-react'
import { api } from '../../api'

type PersonalCloudStatus = {
  connected: boolean; projectUrl: string; email: string; localVaultEnabled: boolean; busy: boolean
  pendingChanges: number; lastSyncAt: string | null; lastStatus: string; lastSummary: string
}
function syncDate(value: string | null) {
  if (!value) return 'Ainda não sincronizado'
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? 'Data indisponível' : new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short' }).format(date)
}

export function PersonalCloudPanel({ onSynced, onPrepare, onOpenSecurity }: {
  onSynced?: (summary: string) => void
  onPrepare?: () => Promise<boolean>
  onOpenSecurity?: () => void
}) {
  const [status, setStatus] = useState<PersonalCloudStatus | null>(null)
  const [projectUrl, setProjectUrl] = useState('')
  const [publishableKey, setPublishableKey] = useState('')
  const [email, setEmail] = useState('')
  const [accountPassword, setAccountPassword] = useState('')
  const [masterPassword, setMasterPassword] = useState('')
  const [editing, setEditing] = useState(false)
  const [busy, setBusy] = useState<'connect' | 'sync' | 'disconnect' | null>(null)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')

  const load = useCallback(async () => {
    const next = await api<PersonalCloudStatus>('/personal-cloud/status')
    setStatus(next)
    setProjectUrl(next.projectUrl)
    setEmail(next.email)
  }, [])
  useEffect(() => { void load().catch(e => setError(e instanceof Error ? e.message : 'Falha ao carregar sua nuvem.')) }, [load])

  const clearPasswords = () => { setAccountPassword(''); setMasterPassword('') }
  const sync = async () => {
    setBusy('sync'); setError(''); setMessage('')
    try {
      if (onPrepare && !(await onPrepare())) { setError('Conclua o salvamento das notas antes de sincronizar.'); return }
      const result = await api<{ summary: string; status: PersonalCloudStatus }>('/personal-cloud/now', { method: 'POST', body: '{}' })
      setStatus(result.status); setMessage(result.summary); onSynced?.(result.summary)
      window.dispatchEvent(new CustomEvent('cathub:sync-config-changed'))
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Falha ao sincronizar.')
      await load().catch(() => {})
    } finally { setBusy(null) }
  }

  return <section className="usm-card personal-cloud-card" aria-labelledby="personal-cloud-title">
    <div className="usm-row-between">
      <h4 id="personal-cloud-title"><Cloud size={17} /> Minha nuvem</h4>
      <span className={`hub-badge ${status?.connected ? 'ok' : ''}`}>{status?.connected ? 'Conta conectada' : 'Somente neste dispositivo'}</span>
    </div>
    <p>Seu espaço pessoal no Supabase. As notas são criptografadas no computador antes do envio e continuam disponíveis sem internet.</p>
    {!status && !error && <p role="status">Carregando sua conexão…</p>}
    {status && !status.localVaultEnabled && (
      <div className="usm-hint" style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
        <span><LockKeyhole size={15} style={{ verticalAlign: 'middle', marginRight: 4 }} /> Primeiro ative o <strong>cofre offline</strong> na aba Segurança e guarde sua chave de recuperação.</span>
        {onOpenSecurity && (
          <button type="button" className="btn secondary sm" onClick={onOpenSecurity}>
            Abrir aba Segurança
          </button>
        )}
      </div>
    )}
    {status?.connected && <>
      <div className="personal-cloud-status">
        <p><ShieldCheck size={16} /> <strong>{status.email}</strong></p>
        <p className="usm-hint personal-cloud-project">{status.projectUrl}</p>
        <dl>
          <div><dt>Última sincronização</dt><dd>{syncDate(status.lastSyncAt)}</dd></div>
          <div><dt>Alterações locais pendentes</dt><dd>{status.pendingChanges}</dd></div>
        </dl>
      </div>
      {status.lastSummary && !message && <p role="status">{status.lastSummary}</p>}
      <div className="theme-choices">
        <button type="button" className="btn primary" disabled={!!busy || status.busy} onClick={() => void sync()}>
          <RefreshCw size={15} className={busy === 'sync' ? 'spin' : ''} /> {busy === 'sync' ? 'Sincronizando…' : 'Sincronizar agora'}
        </button>
        <button type="button" className="btn secondary" disabled={!!busy} onClick={() => { clearPasswords(); setEditing(!editing) }}>
          {editing ? 'Fechar conexão' : 'Reconectar conta'}
        </button>
      </div>
    </>}
    {status?.localVaultEnabled && (!status.connected || editing) && <form className="auth-form personal-cloud-form" onSubmit={async event => {
      event.preventDefault(); setBusy('connect'); setError(''); setMessage('')
      try {
        const next = await api<PersonalCloudStatus>('/personal-cloud/connect', { method: 'POST', body: JSON.stringify({ projectUrl, publishableKey, email, accountPassword, masterPassword }) })
        setStatus(next); setEditing(false); setPublishableKey('')
        setMessage('Conta verificada. Use Sincronizar agora para transferir suas notas.')
        window.dispatchEvent(new CustomEvent('cathub:sync-config-changed'))
      } catch (e) { setError(e instanceof Error ? e.message : 'Falha ao conectar sua conta.') }
      finally { clearPasswords(); setBusy(null) }
    }}>
      <details className="usm-hint" style={{ marginBottom: 8 }}>
        <summary style={{ cursor: 'pointer', fontWeight: 600 }}>Como preparar seu projeto Supabase</summary>
        <ol style={{ margin: '6px 0 0', paddingLeft: 18, lineHeight: 1.55 }}>
          <li>Aplique a migração SQL <code>supabase/migrations/202612060001_personal_cloud.sql</code> no seu projeto.</li>
          <li>Crie uma conta em Authentication → Users (com senha diferente da senha mestra do cofre) e autorize apenas o UUID dela em <code>cathub_private.cloud_owners</code>.</li>
          <li>Copie a URL <code>https://….supabase.co</code> e a chave pública (publishable/anon) em Project Settings → API.</li>
        </ol>
      </details>
      <p className="usm-hint">Use a conta pessoal autorizada no projeto. Ela é separada do login usado para administrar o painel do Supabase pelo GitHub.</p>
      <fieldset disabled={!!busy}>
        <label>URL do projeto<input type="url" placeholder="https://seu-projeto.supabase.co" required value={projectUrl} onChange={e => setProjectUrl(e.target.value)} autoComplete="off" /></label>
        <label>Chave pública do projeto<input type="text" placeholder="sb_publishable_… ou anon" required maxLength={4096} value={publishableKey} onChange={e => setPublishableKey(e.target.value)} autoComplete="off" spellCheck={false} /></label>
        <label>E-mail da conta pessoal<input type="email" required value={email} onChange={e => setEmail(e.target.value)} autoComplete="username" /></label>
        <label>Senha de acesso à nuvem<input type="password" required maxLength={1024} value={accountPassword} onChange={e => setAccountPassword(e.target.value)} autoComplete="current-password" /></label>
        <label>Senha mestra do cofre<input type="password" required minLength={12} maxLength={512} value={masterPassword} onChange={e => setMasterPassword(e.target.value)} autoComplete="off" /></label>
        <p className="usm-hint">A senha mestra fica neste dispositivo. Use a mesma senha do cofre nos seus computadores e uma senha diferente para entrar na nuvem.</p>
        <button className="btn primary">{busy === 'connect' ? 'Verificando conta…' : 'Conectar minha nuvem'}</button>
      </fieldset>
    </form>}
    <p className="usm-hint">Sincroniza textos, pastas e links das notas. Imagens e arquivos da galeria ficam neste dispositivo. A sincronização é manual e também replica exclusões; mantenha suas cópias em Dados &amp; Backup.</p>
    {status?.connected && <details className="personal-cloud-disconnect">
      <summary>Desconectar este dispositivo</summary>
      <p className="usm-hint">Remove a conexão salva aqui. Suas notas locais e a cópia na nuvem permanecem guardadas.</p>
      <button type="button" className="btn secondary" disabled={!!busy} onClick={async () => {
        setBusy('disconnect'); setError(''); setMessage('')
        try {
          setStatus(await api<PersonalCloudStatus>('/personal-cloud/disconnect', { method: 'POST', body: '{}' }))
          clearPasswords(); setPublishableKey(''); setEditing(false); setMessage('Este dispositivo foi desconectado.')
          window.dispatchEvent(new CustomEvent('cathub:sync-config-changed'))
        } catch (e) { setError(e instanceof Error ? e.message : 'Falha ao desconectar.') }
        finally { setBusy(null) }
      }}><CloudOff size={15} /> Desconectar deste dispositivo</button>
    </details>}
    {error && <p role="alert" className="personal-cloud-error">{error}</p>}
    {message && <p role="status">{message}</p>}
  </section>
}
