import { useState } from 'react'
import { Eye, EyeOff, Info, KeyRound, Lock, LockOpen, ShieldCheck, Trash2, X } from 'lucide-react'
import { api } from '../../api'
import type { PageMeta } from '../../types'
import { Dialog } from '../../components/Dialog'

export type FolderPasswordMode = 'unlock' | 'set' | 'change' | 'remove'

type Props = {
  folder: PageMeta
  mode: FolderPasswordMode
  onSuccess: () => void | Promise<void>
  onClose: () => void
}

export function FolderPasswordDialog({ folder, mode, onSuccess, onClose }: Props) {
  const [currentPassword, setCurrentPassword] = useState('')
  const [password, setPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [showPwd, setShowPwd] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const isDanger = mode === 'remove'
  const title =
    mode === 'unlock'
      ? `Desbloquear "${folder.title}"`
      : mode === 'set'
        ? `Proteger "${folder.title}"`
        : mode === 'change'
          ? `Alterar senha de "${folder.title}"`
          : `Remover senha de "${folder.title}"`

  const subtitle =
    mode === 'unlock'
      ? 'Digite a senha da pasta para visualizar seu conteúdo.'
      : mode === 'set'
        ? 'A proteção sincroniza automaticamente com seus outros dispositivos.'
        : mode === 'change'
          ? 'Confirme a senha atual e defina a nova senha.'
          : 'A pasta voltará a abrir sem pedir senha em todos os dispositivos.'

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError('')

    if (mode === 'set' || mode === 'change') {
      if (password.length < 4) {
        setError('A senha deve ter pelo menos 4 caracteres.')
        return
      }
      if (password !== confirmPassword) {
        setError('As senhas não coincidem.')
        return
      }
    }

    setBusy(true)
    try {
      if (mode === 'unlock') {
        await api(`/pages/${encodeURIComponent(folder.id)}/unlock`, {
          method: 'POST',
          body: JSON.stringify({ password })
        })
      } else if (mode === 'set') {
        await api(`/pages/${encodeURIComponent(folder.id)}/password`, {
          method: 'POST',
          body: JSON.stringify({ password })
        })
      } else if (mode === 'change') {
        await api(`/pages/${encodeURIComponent(folder.id)}/password`, {
          method: 'POST',
          body: JSON.stringify({ currentPassword, password })
        })
      } else {
        await api(`/pages/${encodeURIComponent(folder.id)}/password`, {
          method: 'DELETE',
          body: JSON.stringify({ currentPassword })
        })
      }
      await onSuccess()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível concluir a operação.')
    } finally {
      setBusy(false)
    }
  }

  const inputType = showPwd ? 'text' : 'password'

  return (
    <Dialog
      className="pm-dialog pm-dialog-sm"
      labelledBy="folder-pwd-dialog-title"
      busy={busy}
      onClose={onClose}
    >
      <form onSubmit={(e) => void handleSubmit(e)}>
        <header className={`pm-dialog-header ${isDanger ? 'is-danger' : ''}`}>
          <div className="pm-dialog-title-wrap">
            <div className={`pm-dialog-icon ${isDanger ? 'is-danger' : ''}`}>
              {mode === 'unlock' ? (
                <Lock size={20} />
              ) : mode === 'remove' ? (
                <LockOpen size={20} />
              ) : (
                <KeyRound size={20} />
              )}
            </div>
            <div className="pm-dialog-title-text">
              <h2 id="folder-pwd-dialog-title">{title}</h2>
              <p>{subtitle}</p>
            </div>
          </div>
          <button
            type="button"
            className="pm-dialog-close"
            aria-label="Fechar"
            disabled={busy}
            onClick={onClose}
          >
            <X size={17} />
          </button>
        </header>

        <div className="pm-dialog-body">
          {error && (
            <div className="hub-alert" role="alert">
              {error}
            </div>
          )}

          {(mode === 'set' || mode === 'change') && (
            <div className="pm-modal-section" style={{ padding: '10px 12px', fontSize: '0.78rem', color: 'var(--muted)', lineHeight: 1.45 }}>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, color: 'var(--text)', fontWeight: 620 }}>
                <Info size={13} /> Aviso de proteção
              </span>
              <span>
                A senha bloqueia o acesso à pasta e suas notas no CatHub (e sincroniza com outros dispositivos),
                com trancamento automático após 30 min de inatividade ou ao sair. Ela{' '}
                <strong>não criptografa</strong> o arquivo do banco SQLite em disco.
              </span>
            </div>
          )}

          <div className="pm-field-stack">
            {(mode === 'change' || mode === 'remove') && (
              <label className="pm-field-box">
                <span>Senha atual</span>
                <input
                  type={inputType}
                  required
                  autoFocus
                  autoComplete="current-password"
                  placeholder="Digite a senha atual…"
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                />
              </label>
            )}

            {(mode === 'unlock' || mode === 'set' || mode === 'change') && (
              <label className="pm-field-box">
                <span>{mode === 'change' ? 'Nova senha' : 'Senha'}</span>
                <input
                  type={inputType}
                  required
                  autoFocus={mode === 'unlock' || mode === 'set'}
                  autoComplete={mode === 'unlock' ? 'current-password' : 'new-password'}
                  placeholder={mode === 'unlock' ? 'Digite a senha da pasta…' : 'Mínimo de 4 caracteres…'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                />
              </label>
            )}

            {(mode === 'set' || mode === 'change') && (
              <label className="pm-field-box">
                <span>Confirmar senha</span>
                <input
                  type={inputType}
                  required
                  autoComplete="new-password"
                  placeholder="Repita a senha…"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                />
              </label>
            )}

            <button
              type="button"
              className="hub-btn sm"
              style={{ alignSelf: 'flex-start' }}
              onClick={() => setShowPwd((v) => !v)}
            >
              {showPwd ? <EyeOff size={13} /> : <Eye size={13} />}
              {showPwd ? 'Ocultar senha' : 'Mostrar senha'}
            </button>
          </div>
        </div>

        <footer className="pm-dialog-footer">
          <span className="pm-dialog-footer-hint">
            <ShieldCheck size={13} /> Hash scrypt · Sincronizável
          </span>
          <div className="pm-dialog-footer-actions">
            <button type="button" className="hub-btn sm" disabled={busy} onClick={onClose}>
              Cancelar
            </button>
            <button
              type="submit"
              className={`hub-btn sm ${isDanger ? 'pm-danger-btn' : 'primary'}`}
              disabled={busy}
            >
              {isDanger ? (
                <>
                  <Trash2 size={13} /> {busy ? 'Removendo…' : 'Remover senha'}
                </>
              ) : mode === 'unlock' ? (
                <>
                  <LockOpen size={13} /> {busy ? 'Verificando…' : 'Desbloquear'}
                </>
              ) : (
                <>
                  <Lock size={13} /> {busy ? 'Salvando…' : 'Salvar senha'}
                </>
              )}
            </button>
          </div>
        </footer>
      </form>
    </Dialog>
  )
}
