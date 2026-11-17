import { useState } from 'react'
import type { FormEvent } from 'react'
import { Sparkles, AlertCircle, ArrowRight, ShieldCheck } from 'lucide-react'
import { api } from '../../api'
import type { User } from '../../api'
import { Logo } from '../../components/Logo'

type AuthResponse = { user: User }
export function Login({
  setupNeeded,
  onAuth
}: {
  setupNeeded: boolean
  onAuth: (user: User) => void
}) {
  const [username, setUsername] = useState(''),
    [password, setPassword] = useState(''),
    [confirm, setConfirm] = useState(''),
    [error, setError] = useState(''),
    [loading, setLoading] = useState(false)
  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setError('')
    if (setupNeeded && password !== confirm) {
      setError('As senhas não conferem.')
      return
    }
    setLoading(true)
    try {
      const res = await api<AuthResponse>(setupNeeded ? '/auth/setup' : '/auth/login', {
        method: 'POST',
        body: JSON.stringify({ username, password })
      })
      onAuth(res.user)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Erro inesperado')
    } finally {
      setLoading(false)
    }
  }
  return (
    <div className="auth-screen">
      <div className="auth-deco">
        <div className="deco-dot" />
        <div className="deco-ring" />
        <div className="deco-ring second" />
      </div>
      <section className="auth-panel">
        <Logo />
        <div className="auth-tag">
          <Sparkles size={14} /> Seu conhecimento, em um só lugar
        </div>
        <h1>
          {setupNeeded ? 'Sua nova central de estudos começa aqui.' : 'Bom ter você de volta.'}
        </h1>
        <p>
          {setupNeeded
            ? 'Crie a conta principal para proteger sua biblioteca. Uma única conta controla toda a plataforma.'
            : 'Entre para continuar construindo sua biblioteca pessoal.'}
        </p>
        <form onSubmit={submit} className="auth-form">
          <label htmlFor="username">Nome de usuário</label>
          <input
            id="username"
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            required
            minLength={3}
            maxLength={40}
            autoComplete="username"
            placeholder="ex.: lmnes"
          />
          <label htmlFor="password">Senha</label>
          <input
            id="password"
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
            minLength={setupNeeded ? 12 : 1}
            autoComplete={setupNeeded ? 'new-password' : 'current-password'}
            placeholder={setupNeeded ? 'Mínimo 12 caracteres' : 'Sua senha'}
          />
          {setupNeeded && (
            <>
              <label htmlFor="confirm">Confirmar senha</label>
              <input
                id="confirm"
                type="password"
                value={confirm}
                onChange={(e) => setConfirm(e.target.value)}
                minLength={12}
                required
                autoComplete="new-password"
                placeholder="Repita sua senha"
              />
            </>
          )}
          {error && (
            <div className="error-banner">
              <AlertCircle size={17} />
              {error}
            </div>
          )}
          <button className="btn primary auth-submit" disabled={loading} type="submit">
            {loading
              ? 'Verificando…'
              : setupNeeded
                ? 'Criar minha biblioteca'
                : 'Entrar no LM Study'}{' '}
            <ArrowRight size={17} />
          </button>
        </form>
        <span className="auth-foot">
          <ShieldCheck size={15} /> Seus dados ficam no servidor que você controlar.
        </span>
      </section>
      <section className="auth-story">
        <span className="caption-upper">LEARN · BUILD · REMEMBER</span>
        <h2>Um espaço para suas ideias virarem conhecimento de verdade.</h2>
        <p>
          Notas conectadas, documentação técnica, imagens, códigos, experiências e tudo o que você
          aprendeu ao longo do caminho.
        </p>
        <div className="story-stat">
          <span>
            <strong>01</strong> Escrever
          </span>
          <span>
            <strong>02</strong> Organizar
          </span>
          <span>
            <strong>03</strong> Evoluir
          </span>
        </div>
      </section>
    </div>
  )
}
