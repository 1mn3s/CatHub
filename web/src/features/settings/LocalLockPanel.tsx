import { useCallback, useEffect, useState } from 'react'
import { CheckCircle2, LockKeyhole, ShieldCheck, Unlock } from 'lucide-react'
import { api } from '../../api'

type LockStatus = {
  enabled: boolean
  source: 'none' | 'app' | 'env' | 'account'
  canConfigure: boolean
  updatedAt: string | null
}

export function LocalLockPanel({ onLockNow }: { onLockNow: () => void }) {
  const [status, setStatus] = useState<LockStatus | null>(null)
  const [vaultEnabled, setVaultEnabled] = useState(false)
  const [currentPassword, setCurrentPassword] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')

  const load = useCallback(async () => {
    try {
      const [lockRes, vaultRes] = await Promise.all([
        api<LockStatus>('/auth/lock'),
        api<{ enabled: boolean }>('/local-vault/status').catch(() => ({ enabled: false }))
      ])
      setStatus(lockRes)
      setVaultEnabled(Boolean(vaultRes.enabled))
    } catch {
      setStatus(null)
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  const handleEnableOrChange = async (e: React.FormEvent) => {
    e.preventDefault()
    setMessage('')
    setError('')
    if (newPassword.length < 4) {
      setError('A senha deve ter pelo menos 4 caracteres.')
      return
    }
    if (newPassword !== confirmPassword) {
      setError('A confirmação de senha não confere.')
      return
    }
    setBusy(true)
    try {
      await api('/auth/lock', {
        method: 'PUT',
        body: JSON.stringify({
          enabled: true,
          password: newPassword,
          currentPassword: status?.enabled ? currentPassword : undefined
        })
      })
      setCurrentPassword('')
      setNewPassword('')
      setConfirmPassword('')
      setMessage(
        status?.enabled
          ? 'Senha local atualizada com sucesso.'
          : 'Trava por senha única ativada! Você já está autenticado nesta sessão.'
      )
      await load()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível salvar a senha.')
    } finally {
      setBusy(false)
    }
  }

  const handleDisable = async (e: React.FormEvent) => {
    e.preventDefault()
    setMessage('')
    setError('')
    setBusy(true)
    try {
      await api('/auth/lock', {
        method: 'PUT',
        body: JSON.stringify({ enabled: false, currentPassword })
      })
      setCurrentPassword('')
      setMessage('Trava removida. O CatHub volta a abrir direto sem tela de senha.')
      await load()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível remover a trava.')
    } finally {
      setBusy(false)
    }
  }

  if (!status) {
    return (
      <section className="usm-card">
        <p className="usm-hint">Carregando status da trava local…</p>
      </section>
    )
  }

  return (
    <div className="usm-stack">
      <section className="usm-card">
        <div className="usm-row-between">
          <div>
            <h4>
              {status.enabled || vaultEnabled ? <LockKeyhole size={16} /> : <Unlock size={16} />} Trava de abertura (opcional)
            </h4>
            <p className="usm-hint" style={{ marginTop: 4 }}>
              {status.enabled
                ? 'Sua biblioteca pede uma senha de tela na abertura (sem usuário nem cadastro).'
                : vaultEnabled
                  ? 'Seus dados já estão protegidos pelo Cofre criptografado acima (aberto nesta sessão). Esta trava de tela separada é opcional.'
                  : 'Sem senha na abertura: o CatHub abre direto neste computador sem pedir login nem senha.'}
            </p>
          </div>
          <span className={`hub-badge ${status.enabled || vaultEnabled ? 'ok' : ''}`}>
            {status.enabled
              ? 'Trava de tela ativa'
              : vaultEnabled
                ? 'Protegido pelo cofre'
                : 'Abertura sem senha'}
          </span>
        </div>

        {status.enabled && (
          <div style={{ marginTop: 12 }}>
            <button type="button" className="btn secondary" onClick={onLockNow}>
              <LockKeyhole size={15} /> Bloquear biblioteca agora
            </button>
          </div>
        )}
      </section>

      {!status.canConfigure ? (
        <section className="usm-card">
          <p className="usm-hint" style={{ margin: 0 }}>
            {status.source === 'env'
              ? 'A trava por senha está sendo forçada pela variável CATSTUDY_MODE=PERSONAL_PASSWORD no arquivo .env.'
              : 'Este servidor está rodando no modo multiusuário/remoto (AUTHENTICATED).'}
          </p>
        </section>
      ) : (
        <>
          <section className="usm-card">
            <h4>
              <ShieldCheck size={16} />{' '}
              {status.enabled ? 'Alterar senha única' : 'Ativar trava opcional por senha única'}
            </h4>
            <p className="usm-hint">
              Guarde sua senha em local seguro. Ela protege a abertura local sem exigir conta online.
            </p>
            <form className="hub-form" style={{ marginTop: 12 }} onSubmit={(e) => void handleEnableOrChange(e)}>
              {status.enabled && (
                <label className="hub-field">
                  Senha atual
                  <input
                    type="password"
                    required
                    value={currentPassword}
                    onChange={(e) => setCurrentPassword(e.target.value)}
                  />
                </label>
              )}
              <div className="hub-form-grid">
                <label className="hub-field">
                  {status.enabled ? 'Nova senha' : 'Definir senha'}
                  <input
                    type="password"
                    required
                    minLength={4}
                    placeholder="Mínimo 4 caracteres"
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                  />
                </label>
                <label className="hub-field">
                  Confirmar senha
                  <input
                    type="password"
                    required
                    minLength={4}
                    placeholder="Repita a senha"
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                  />
                </label>
              </div>
              {message && (
                <p role="status" className="settings-feedback" style={{ margin: 0 }}>
                  <CheckCircle2 size={14} style={{ verticalAlign: 'middle', marginRight: 5 }} />
                  {message}
                </p>
              )}
              {error && (
                <p role="alert" className="hub-alert" style={{ margin: 0 }}>
                  {error}
                </p>
              )}
              <div>
                <button type="submit" className="btn primary" disabled={busy}>
                  {busy ? 'Salvando…' : status.enabled ? 'Atualizar senha' : 'Ativar trava por senha'}
                </button>
              </div>
            </form>
          </section>

          {status.enabled && (
            <section className="usm-card">
              <h4>Remover trava por senha</h4>
              <p className="usm-hint">
                Volta a abrir o CatHub direto sem pedir senha neste computador.
              </p>
              <form className="hub-form" style={{ marginTop: 10 }} onSubmit={(e) => void handleDisable(e)}>
                <label className="hub-field">
                  Confirme sua senha atual para desativar
                  <input
                    type="password"
                    required
                    value={currentPassword}
                    onChange={(e) => setCurrentPassword(e.target.value)}
                  />
                </label>
                <div>
                  <button type="submit" className="btn secondary" disabled={busy}>
                    <Unlock size={15} /> Desativar senha local
                  </button>
                </div>
              </form>
            </section>
          )}
        </>
      )}
    </div>
  )
}
