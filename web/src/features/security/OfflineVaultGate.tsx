import { useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { LockKeyhole } from 'lucide-react'
import { forgetBrowserVault, initializeBrowserVault } from './browserVault'
import { encryptExistingDrafts } from '../library/draftStore'
import './vault.css'

type Status = { enabled: boolean; locked: boolean }
export async function prepareBrowserEncryption() {
  const response = await fetch('/api/local-vault/browser-key', { credentials: 'same-origin' })
  if (!response.ok) throw new Error('Não foi possível desbloquear os rascunhos locais.')
  const { key } = await response.json()
  await initializeBrowserVault(true, key)
  await encryptExistingDrafts()
}
export function OfflineVaultGate({ children }: { children: ReactNode }) {
  const [ready, setReady] = useState(false)
  const [status, setStatus] = useState<Status | null>(null)
  const [secret, setSecret] = useState('')
  const [recovery, setRecovery] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const generation = useRef(0)
  const load = async () => {
    const version = ++generation.current
    setError('')
    try {
      const response = await fetch('/api/local-vault/status', { credentials: 'same-origin' })
      if (!response.ok) throw new Error('Não foi possível verificar o cofre no servidor local.')
      const next: Status = await response.json()
      if (version !== generation.current) return
      setStatus(next)
      if (next.locked) { forgetBrowserVault(); setReady(false); return }
      if (next.enabled) await prepareBrowserEncryption()
      else await initializeBrowserVault(false)
      if (version !== generation.current) return
      setReady(true)
    } catch (e) { setError(e instanceof Error ? e.message : 'Falha no cofre local.') }
  }
  useEffect(() => {
    void load()
    const locked = () => { setReady(false); void load() }
    const storage = (event: StorageEvent) => {
      if (event.key === 'cathub.vault.lock.signal') locked()
      if (event.key === 'cathub.vault.configure.signal') void load()
    }
    window.addEventListener('cathub:vault-locked', locked)
    window.addEventListener('storage', storage)
    return () => { generation.current++; window.removeEventListener('cathub:vault-locked', locked); window.removeEventListener('storage', storage) }
  }, [])
  if (ready) return children
  return <div className="auth-screen auth-simple"><main className="auth-panel" style={{ maxWidth: 460, padding: 28 }}>
    <LockKeyhole size={32} /><h1>Cofre local</h1>
    <p>{status?.locked ? 'Suas notas estão criptografadas. Desbloqueie neste computador, sem internet.' : 'Verificando a proteção das suas notas…'}</p>
    {status?.locked && <form className="auth-form vault-unlock-form" onSubmit={async e => {
      e.preventDefault(); setBusy(true); setError('')
      try {
        const response = await fetch('/api/local-vault/unlock', { method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ secret, recovery }) })
        const data = await response.json()
        if (!response.ok) throw new Error(data.error || 'Falha ao desbloquear.')
        setSecret(''); await load()
      } catch (e) { setError(e instanceof Error ? e.message : 'Falha ao desbloquear.') }
      finally { setBusy(false) }
    }}>
      <label>{recovery ? 'Chave de recuperação' : 'Senha mestra'}<input type="password" autoComplete={recovery ? 'off' : 'current-password'} autoFocus required value={secret} onChange={e => setSecret(e.target.value)} disabled={busy} /></label>
      <label style={{ display: 'flex', flexDirection: 'row', gap: 8 }}><input type="checkbox" checked={recovery} onChange={e => { setRecovery(e.target.checked); setSecret('') }} /> Usar chave de recuperação offline</label>
      <button className="btn primary" disabled={busy}>{busy ? 'Desbloqueando…' : 'Desbloquear cofre'}</button>
    </form>}
    {error && <p role="alert">{error}</p>}
    {!status?.locked && error && <button type="button" className="btn" onClick={() => void load()}>Tentar novamente</button>}
    <p className="usm-hint">A senha e a chave não são enviadas a serviços externos.</p>
  </main></div>
}
