import { useState } from 'react'
import { ArrowRight, AlertCircle, LockKeyhole } from 'lucide-react'
import { api } from '../../api'
import type { User } from '../../api'
import { Logo } from '../../components/Logo'
import './local-access.css'

export function LocalAccess({ onUnlock }: { onUnlock: (user: User) => void }) {
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  return (
    <main className="local-access">
      <section className="local-access-card" aria-labelledby="local-access-title">
        <Logo />
        <span className="local-access-icon">
          <LockKeyhole size={24} />
        </span>
        <h1 id="local-access-title">Seu espaço de estudos</h1>
        <p>Digite a senha para abrir sua biblioteca local.</p>
        <form
          className="auth-form"
          onSubmit={async (event) => {
            event.preventDefault()
            if (busy) return
            setBusy(true)
            setError('')
            try {
              const result = await api<{ user: User }>('/auth/login', {
                method: 'POST',
                body: JSON.stringify({ password })
              })
              onUnlock(result.user)
            } catch (error) {
              setError(
                error instanceof Error ? error.message : 'Não foi possível abrir a biblioteca.'
              )
            } finally {
              setBusy(false)
            }
          }}
        >
          <label htmlFor="local-password">Senha de acesso</label>
          <input
            id="local-password"
            type="password"
            value={password}
            required
            maxLength={1024}
            autoComplete="current-password"
            autoFocus
            disabled={busy}
            placeholder="Digite sua senha"
            aria-invalid={!!error}
            aria-describedby={error ? 'local-access-error' : undefined}
            onChange={(event) => setPassword(event.target.value)}
          />
          {error && (
            <div className="error-banner" id="local-access-error" role="alert">
              <AlertCircle size={17} />
              {error}
            </div>
          )}
          <button className="btn primary auth-submit" disabled={busy} type="submit">
            {busy ? 'Abrindo…' : 'Abrir biblioteca'} <ArrowRight size={17} />
          </button>
        </form>
        <small>Seus estudos ficam neste computador.</small>
      </section>
    </main>
  )
}
