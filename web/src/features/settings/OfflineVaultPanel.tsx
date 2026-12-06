import { useEffect, useState } from 'react'
import { LockKeyhole, ShieldCheck } from 'lucide-react'
import { api } from '../../api'
import { prepareBrowserEncryption } from '../security/OfflineVaultGate'
import { flushPrivateText } from '../security/browserVault'

export function OfflineVaultPanel({ onPrepare }: { onPrepare: () => Promise<boolean> }) {
  const [status, setStatus] = useState<{ enabled: boolean; canConfigure: boolean } | null>(null)
  const [password, setPassword] = useState('')
  const [confirmation, setConfirmation] = useState('')
  const [recoveryKey, setRecoveryKey] = useState('')
  const [currentSecret, setCurrentSecret] = useState('')
  const [useRecovery, setUseRecovery] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => { void api<{ enabled: boolean; canConfigure: boolean }>('/local-vault/status').then(setStatus).catch(e => setError(e.message)) }, [])
  return <section className="usm-card">
    <div className="usm-row-between">
      <h4><ShieldCheck size={16} /> Cofre criptografado offline</h4>
      {status && (
        <span className={`hub-badge ${status.enabled ? 'ok' : ''}`}>
          {status.enabled ? 'Dados criptografados · Cofre aberto' : 'Dados sem criptografia'}
        </span>
      )}
    </div>
    <p>Protege o banco de notas, o histórico, a busca, os arquivos de texto internos e os novos backups com AES-256-GCM. Funciona sem internet. A galeria continua com arquivos comuns para uso externo.</p>
    <p className="usm-hint">Se você já usa o sincronizador, ative este cofre com a mesma senha. Nos demais dispositivos, use essa mesma senha mestra antes de receber as notas protegidas.</p>
    <p className="usm-hint">Cópias e exportações antigas em texto legível continuam nos locais onde você as guardou. A proteção do disco pelo Windows complementa o cofre para arquivos apagados, memória virtual e hibernação.</p>
    {status?.enabled ? <>
      <p><ShieldCheck size={16} /> Cofre ativo e desbloqueado nesta sessão.</p>
      <p className="usm-hint">Use o bloqueio ao sair. Fechar apenas a aba não encerra o servidor local nem bloqueia o cofre.</p>
      <button type="button" className="btn" disabled={busy} onClick={async () => {
        setBusy(true); setError('')
        try {
          if (!(await onPrepare())) return
          await flushPrivateText()
          await api('/local-vault/lock', { method: 'POST', body: '{}' })
          localStorage.setItem('cathub.vault.lock.signal', String(Date.now()))
          window.location.reload()
        } catch (e) { setError(e instanceof Error ? e.message : 'Falha ao bloquear.') }
        finally { setBusy(false) }
      }}><LockKeyhole size={16} /> Bloquear cofre agora</button>
      <details><summary>Alterar senha mestra</summary><form className="auth-form vault-password-form" onSubmit={async e => {
        e.preventDefault(); setError('')
        if (password !== confirmation) { setError('A confirmação da senha não confere.'); return }
        setBusy(true)
        try {
          if (!(await onPrepare())) return
          const result = await api<{ recoveryKey: string }>('/local-vault/password', { method: 'POST', body: JSON.stringify({ secret: currentSecret, recovery: useRecovery, password }) })
          setRecoveryKey(result.recoveryKey); setPassword(''); setConfirmation(''); setCurrentSecret('')
        } catch (e) { setError(e instanceof Error ? e.message : 'Falha ao alterar senha.') }
        finally { setBusy(false) }
      }}>
        <label>{useRecovery ? 'Chave de recuperação atual' : 'Senha mestra atual'}<input type="password" autoComplete="current-password" required value={currentSecret} onChange={e => setCurrentSecret(e.target.value)} /></label>
        <label><input type="checkbox" checked={useRecovery} onChange={e => setUseRecovery(e.target.checked)} /> Usar chave de recuperação</label>
        <label>Nova senha mestra<input type="password" autoComplete="new-password" required minLength={12} maxLength={512} value={password} onChange={e => setPassword(e.target.value)} /></label>
        <label>Confirmar nova senha<input type="password" autoComplete="new-password" required minLength={12} value={confirmation} onChange={e => setConfirmation(e.target.value)} /></label>
        <p>A alteração gera uma nova chave de recuperação. Backups antigos continuam usando a senha/chave da época em que foram criados.</p>
        <button className="btn" disabled={busy}>Salvar nova senha mestra</button>
      </form></details>
    </> : status?.canConfigure ? <form className="auth-form vault-password-form" onSubmit={async e => {
      e.preventDefault(); setError('')
      if (password !== confirmation) { setError('A confirmação da senha não confere.'); return }
      setBusy(true)
      try {
        if (!(await onPrepare())) return
        const result = await api<{ recoveryKey: string }>('/local-vault/enable', { method: 'POST', body: JSON.stringify({ password }) })
        localStorage.setItem('cathub.vault.configure.signal', String(Date.now()))
        setRecoveryKey(result.recoveryKey); setPassword(''); setConfirmation(''); setStatus({ enabled: true, canConfigure: true })
        await prepareBrowserEncryption()
      } catch (e) { setError(e instanceof Error ? e.message : 'Não foi possível ativar o cofre.') }
      finally { setBusy(false) }
    }}>
      <label>Senha mestra<input type="password" autoComplete="new-password" minLength={12} maxLength={512} required value={password} onChange={e => setPassword(e.target.value)} /></label>
      <label>Confirmar senha mestra<input type="password" autoComplete="new-password" minLength={12} required value={confirmation} onChange={e => setConfirmation(e.target.value)} /></label>
      <p className="usm-hint">Guarde a chave de recuperação exibida após ativar. Sem a senha e sem a chave, as notas não podem ser recuperadas.</p>
      <button className="btn primary" disabled={busy}>{busy ? 'Criptografando…' : 'Ativar cofre offline'}</button>
    </form> : status && <p>Disponível no modo de acesso local deste computador.</p>}
    {recoveryKey && <div role="status">
      <h4>Guarde sua chave de recuperação</h4>
      <p>Esta chave desbloqueia o cofre sem internet. Guarde uma cópia fora da pasta do projeto.</p>
      <textarea aria-label="Chave de recuperação offline" readOnly value={recoveryKey} rows={3} style={{ width: '100%', overflowWrap: 'anywhere' }} />
      <button type="button" className="btn" onClick={() => {
        const url = URL.createObjectURL(new Blob([`CatHub — chave de recuperação offline\n${recoveryKey}\nGuarde fora da pasta do projeto.\n`], { type: 'text/plain' }))
        const link = document.createElement('a'); link.href = url; link.download = 'cathub-chave-recuperacao.txt'; link.click(); setTimeout(() => URL.revokeObjectURL(url), 1000)
      }}>Baixar chave de recuperação</button>
      <button type="button" className="btn" onClick={() => setRecoveryKey('')}>Chave guardada, ocultar</button>
    </div>}
    {error && <p role="alert">{error}</p>}
  </section>
}
