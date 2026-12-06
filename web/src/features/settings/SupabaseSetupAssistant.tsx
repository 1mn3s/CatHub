import { useMemo, useState } from 'react'
import { Check, CheckCircle2, Copy, Database, ExternalLink, KeyRound, UserCheck } from 'lucide-react'
import migrationSql from '../../../../supabase/migrations/202612060001_personal_cloud.sql?raw'

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export function extractSupabaseRef(projectUrl: string): string | null {
  try {
    const u = new URL(projectUrl.trim())
    const m = /^([a-z0-9-]+)\.supabase\.co$/i.exec(u.hostname)
    return m ? m[1] : null
  } catch {
    return null
  }
}

export function SupabaseSetupAssistant({
  projectUrl,
  defaultOpen = false
}: {
  projectUrl: string
  defaultOpen?: boolean
}) {
  const [open, setOpen] = useState(defaultOpen)
  const [activeStep, setActiveStep] = useState<1 | 2 | 3>(1)
  const [ownerUuid, setOwnerUuid] = useState('')
  const [copied, setCopied] = useState<'migration' | 'owner' | null>(null)

  const projectRef = useMemo(() => extractSupabaseRef(projectUrl), [projectUrl])
  const cleanUuid = ownerUuid.trim()
  const uuidValid = UUID_RE.test(cleanUuid)

  const ownerSql = useMemo(() => {
    const value = uuidValid ? cleanUuid : 'COLE-AQUI-O-UUID-DA-SUA-CONTA-AUTH'
    return `insert into cathub_private.cloud_owners(owner_id)\nvalues ('${value}')\non conflict do nothing;`
  }, [cleanUuid, uuidValid])

  const copyText = async (kind: 'migration' | 'owner', text: string) => {
    try {
      await navigator.clipboard.writeText(text)
      setCopied(kind)
      window.setTimeout(() => setCopied((cur) => (cur === kind ? null : cur)), 2200)
    } catch {
      /* clipboard fallback handled by selectable code box */
    }
  }

  const dashBase = projectRef ? `https://supabase.com/dashboard/project/${projectRef}` : 'https://supabase.com/dashboard'

  return (
    <div className="supa-wizard">
      <div className="supa-wizard-head">
        <div>
          <strong>Assistente de montagem do Supabase</strong>
          <p className="usm-hint" style={{ margin: '2px 0 0' }}>
            Primeira vez configurando a nuvem? Siga os 3 passos abaixo com SQL pronto para copiar.
          </p>
        </div>
        <button
          type="button"
          className="btn secondary sm"
          aria-expanded={open}
          onClick={() => setOpen((v) => !v)}
        >
          {open ? 'Ocultar guia' : 'Como montar passo a passo'}
        </button>
      </div>

      {open && (
        <div className="supa-wizard-body">
          <div className="supa-steps-nav" role="tablist" aria-label="Passos de configuração do Supabase">
            <button
              type="button"
              role="tab"
              aria-selected={activeStep === 1}
              className={`supa-step-tab ${activeStep === 1 ? 'active' : ''}`}
              onClick={() => setActiveStep(1)}
            >
              <Database size={14} /> 1. Criar tabelas (SQL)
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeStep === 2}
              className={`supa-step-tab ${activeStep === 2 ? 'active' : ''}`}
              onClick={() => setActiveStep(2)}
            >
              <UserCheck size={14} /> 2. Autorizar conta
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeStep === 3}
              className={`supa-step-tab ${activeStep === 3 ? 'active' : ''}`}
              onClick={() => setActiveStep(3)}
            >
              <KeyRound size={14} /> 3. Pegar URL e chave
            </button>
          </div>

          {activeStep === 1 && (
            <div className="supa-step-panel">
              <p>
                No painel do Supabase, abra <strong>SQL Editor → New query</strong>, cole o SQL
                abaixo e clique em <strong>Run</strong>. Ele cria apenas as tabelas isoladas do
                CatHub (<code>cathub_cloud_*</code> e <code>cathub_private</code>), sem afetar
                outros projetos.
              </p>
              <div className="supa-step-actions">
                <button
                  type="button"
                  className="btn primary sm"
                  onClick={() => void copyText('migration', migrationSql)}
                >
                  {copied === 'migration' ? <Check size={14} /> : <Copy size={14} />}{' '}
                  {copied === 'migration' ? 'SQL copiado!' : 'Copiar SQL da migração'}
                </button>
                <a
                  className="btn secondary sm"
                  href={projectRef ? `${dashBase}/sql/new` : dashBase}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  <ExternalLink size={14} /> Abrir SQL Editor
                </a>
                <button
                  type="button"
                  className="btn quiet sm"
                  onClick={() => setActiveStep(2)}
                >
                  Próximo passo →
                </button>
              </div>
              <details className="supa-sql-preview">
                <summary>Ver SQL completo ({migrationSql.split('\n').length} linhas)</summary>
                <pre><code>{migrationSql}</code></pre>
              </details>
            </div>
          )}

          {activeStep === 2 && (
            <div className="supa-step-panel">
              <p>
                Em <strong>Authentication → Users → Add user</strong>, crie uma conta pessoal com
                e-mail e uma <strong>senha diferente da senha mestra do cofre</strong>. Depois,
                copie o <strong>User UID</strong> criado e cole abaixo para gerar o comando de
                autorização:
              </p>
              <label className="supa-uuid-field">
                <span>User UID da conta no Supabase</span>
                <input
                  type="text"
                  placeholder="ex.: 123e4567-e89b-12d3-a456-426614174000"
                  value={ownerUuid}
                  onChange={(e) => setOwnerUuid(e.target.value)}
                  spellCheck={false}
                />
                {cleanUuid && (
                  <small className={uuidValid ? 'supa-ok-text' : 'supa-warn-text'}>
                    {uuidValid ? (
                      <>
                        <CheckCircle2 size={12} style={{ verticalAlign: 'middle', marginRight: 4 }} />
                        UUID válido — comando SQL pronto para executar no SQL Editor.
                      </>
                    ) : (
                      'Formato de UUID inválido (esperado: 8-4-4-4-12 caracteres hexadecimais).'
                    )}
                  </small>
                )}
              </label>
              <pre className="supa-code-box"><code>{ownerSql}</code></pre>
              <div className="supa-step-actions">
                <button
                  type="button"
                  className="btn primary sm"
                  onClick={() => void copyText('owner', ownerSql)}
                >
                  {copied === 'owner' ? <Check size={14} /> : <Copy size={14} />}{' '}
                  {copied === 'owner' ? 'Comando copiado!' : 'Copiar SQL de autorização'}
                </button>
                <a
                  className="btn secondary sm"
                  href={projectRef ? `${dashBase}/auth/users` : dashBase}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  <ExternalLink size={14} /> Abrir Users no Supabase
                </a>
                <button
                  type="button"
                  className="btn quiet sm"
                  onClick={() => setActiveStep(3)}
                >
                  Próximo passo →
                </button>
              </div>
            </div>
          )}

          {activeStep === 3 && (
            <div className="supa-step-panel">
              <p>
                Em <strong>Project Settings → API</strong> (ou <em>Data API / API Keys</em>), copie:
              </p>
              <ul className="supa-bullets">
                <li>
                  <strong>Project URL</strong>: começa com <code>https://….supabase.co</code>
                </li>
                <li>
                  <strong>Chave pública</strong>: use <code>sb_publishable_…</code> ou{' '}
                  <code>anon public</code>. <strong>Nunca</strong> use <code>service_role</code> ou{' '}
                  <code>sb_secret_</code>.
                </li>
                <li>
                  Preencha o formulário logo abaixo com esses dados, o e-mail/senha da conta do
                  Passo 2 e a <strong>senha mestra do seu cofre</strong>.
                </li>
              </ul>
              <div className="supa-step-actions">
                <a
                  className="btn secondary sm"
                  href={projectRef ? `${dashBase}/settings/api` : dashBase}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  <ExternalLink size={14} /> Abrir configurações de API
                </a>
                <button
                  type="button"
                  className="btn primary sm"
                  onClick={() => setOpen(false)}
                >
                  Pronto, preencher conexão abaixo
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  )
}
