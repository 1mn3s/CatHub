import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  ExternalLink,
  HardDrive,
  KeyRound,
  Loader2,
  Lock,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  X
} from 'lucide-react'
import {
  buildInstallationUrl,
  buildSuggestedAppName,
  extractGitHubAppSlug,
  validateClientIdInput
} from '../helpers'
import {
  CATHUB_HOMEPAGE_URL,
  CATHUB_SUGGESTED_DESCRIPTION,
  CATHUB_SUGGESTED_REPO_NAME,
  GITHUB_CREATE_APP_URL,
  GITHUB_CREATE_REPO_URL,
  GITHUB_MANAGE_APPS_URL,
  GITHUB_MANAGE_INSTALLATIONS_URL
} from '../types'
import { useGitHubSync } from '../useGitHubSync'
import { CopyableField } from './CopyableField'
import { WizardAuthStep } from './WizardAuthStep'
import { WizardFinalizeStep } from './WizardFinalizeStep'
import { WizardRepositoryStep } from './WizardRepositoryStep'
import type { WizardRepositorySelection } from './WizardRepositoryStep'

export type WizardStepNumber = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8

type StepMeta = {
  number: WizardStepNumber
  shortTitle: string
  title: string
}

const WIZARD_STEPS: StepMeta[] = [
  { number: 1, shortTitle: 'Introdução', title: 'Introdução ao GitHub Sync' },
  { number: 2, shortTitle: 'Criar App', title: 'Criar seu GitHub App privado' },
  { number: 3, shortTitle: 'Configurar', title: 'Configurar o aplicativo no CatHub' },
  { number: 4, shortTitle: 'Repositório', title: 'Criar repositório privado' },
  { number: 5, shortTitle: 'Instalar', title: 'Instalar a integração no repositório' },
  { number: 6, shortTitle: 'Autenticar', title: 'Autorizar este dispositivo' },
  { number: 7, shortTitle: 'Selecionar', title: 'Selecionar repositório privado' },
  { number: 8, shortTitle: 'Finalizar', title: 'Revisão e ativação' }
]

const APP_CHECKLIST_ITEMS = [
  {
    id: 'expire-tokens',
    setting: 'Expire user authorization tokens',
    expected: 'Habilitado',
    tone: 'on' as const,
    where: 'Seção Identifying and authorizing users'
  },
  {
    id: 'device-flow',
    setting: 'Enable Device Flow',
    expected: 'Habilitado',
    tone: 'on' as const,
    where: 'Seção Identifying and authorizing users'
  },
  {
    id: 'oauth-install',
    setting: 'Request user authorization (OAuth) during installation',
    expected: 'Desabilitado',
    tone: 'off' as const,
    where: 'Seção Identifying and authorizing users'
  },
  {
    id: 'webhook-active',
    setting: 'Webhook → Active',
    expected: 'Desabilitado',
    tone: 'off' as const,
    where: 'Seção Webhook (desmarque a caixa Active)'
  },
  {
    id: 'redirect-uri',
    setting: 'Callback URL / Redirect URI',
    expected: 'Vazio',
    tone: 'empty' as const,
    where: 'Deixe em branco (não usado pelo Device Flow)'
  },
  {
    id: 'setup-url',
    setting: 'Setup URL',
    expected: 'Vazio',
    tone: 'empty' as const,
    where: 'Seção Post installation (deixe em branco)'
  },
  {
    id: 'perm-contents',
    setting: 'Repository permissions → Contents',
    expected: 'Read and write',
    tone: 'perm' as const,
    where: 'Seção Permissions > Repository permissions'
  },
  {
    id: 'perm-metadata',
    setting: 'Repository permissions → Metadata',
    expected: 'Read-only',
    tone: 'perm' as const,
    where: 'Selecionado automaticamente ao ativar Contents'
  },
  {
    id: 'only-account',
    setting: 'Where can this GitHub App be installed?',
    expected: 'Only on this account',
    tone: 'perm' as const,
    where: 'Final da página de criação do GitHub App'
  }
]

type Props = {
  initialStep?: WizardStepNumber
  onClose: () => void
  onCompleted: () => Promise<void> | void
}

export function GitHubSyncWizard({ initialStep = 1, onClose, onCompleted }: Props) {
  const { status, actionBusy, saveAppConfig, refreshStatus } = useGitHubSync()

  const [step, setStep] = useState<WizardStepNumber>(initialStep)
  const [skippedCreateApp, setSkippedCreateApp] = useState(initialStep >= 3)
  const [githubUserHint, setGithubUserHint] = useState('')
  const [checkedItems, setCheckedItems] = useState<Record<string, boolean>>({})

  // Step 3 form state (Client ID + App Slug — never credentials or secrets)
  const [clientIdInput, setClientIdInput] = useState(status.setup?.clientId || '')
  const [slugInput, setSlugInput] = useState(status.setup?.appSlug || '')
  const [extractedNotice, setExtractedNotice] = useState<string | null>(null)
  const [appConfigError, setAppConfigError] = useState<string | null>(null)
  const [savingApp, setSavingApp] = useState(false)

  // Step 7 selection carried to Step 8
  const [repoSelection, setRepoSelection] = useState<WizardRepositorySelection | null>(null)

  const authCancelHookRef = useRef<(() => Promise<void>) | null>(null)
  const stepperRef = useRef<HTMLOListElement>(null)
  const registerCancelHook = useCallback((fn: (() => Promise<void>) | null) => {
    authCancelHookRef.current = fn
  }, [])

  useEffect(() => {
    const activePill = stepperRef.current?.querySelector<HTMLElement>('.ghs-step-pill.is-current')
    activePill?.scrollIntoView({ inline: 'nearest', block: 'nearest' })
  }, [step])

  // Sync initial app metadata from backend if it arrives after mount
  useEffect(() => {
    if (!clientIdInput && status.setup?.clientId) {
      setClientIdInput(status.setup.clientId)
    }
    if (!slugInput && status.setup?.appSlug) {
      setSlugInput(status.setup.appSlug)
    }
  }, [status.setup?.clientId, status.setup?.appSlug, clientIdInput, slugInput])

  const clientValidation = useMemo(() => validateClientIdInput(clientIdInput), [clientIdInput])
  const slugExtraction = useMemo(() => extractGitHubAppSlug(slugInput), [slugInput])

  const effectiveSlug =
    (slugExtraction.valid ? slugExtraction.slug : '') || status.setup?.appSlug || ''
  const effectiveClientId =
    (clientValidation.valid ? clientValidation.clientId : '') || status.setup?.clientId || ''

  const installationUrl =
    (effectiveSlug && buildInstallationUrl(effectiveSlug)) ||
    status.setup?.installationUrl ||
    null

  const createAppUrl = status.setup?.createAppUrl || GITHUB_CREATE_APP_URL
  const createRepoUrl = status.setup?.createRepositoryUrl || GITHUB_CREATE_REPO_URL
  const manageAppsUrl = status.setup?.manageAppsUrl || GITHUB_MANAGE_APPS_URL

  const handleSlugInputChange = (value: string) => {
    setAppConfigError(null)
    const parsed = extractGitHubAppSlug(value)
    if (parsed.extractedFromUrl && parsed.valid) {
      setSlugInput(parsed.slug)
      setExtractedNotice(`Slug extraído automaticamente da URL: ${parsed.slug}`)
    } else {
      setSlugInput(value)
      setExtractedNotice(null)
    }
  }

  const handleCancelWizard = useCallback(async () => {
    if (authCancelHookRef.current) {
      await authCancelHookRef.current().catch(() => {})
    }
    onClose()
  }, [onClose])

  const handleSaveAppAndContinue = useCallback(async () => {
    setAppConfigError(null)
    const validatedClient = validateClientIdInput(clientIdInput)
    const validatedSlug = extractGitHubAppSlug(slugInput)

    if (!validatedClient.valid) {
      setAppConfigError(validatedClient.error || 'Informe um Client ID válido.')
      return
    }
    if (!validatedSlug.valid) {
      setAppConfigError(validatedSlug.error || 'Informe um slug de GitHub App válido.')
      return
    }

    setSavingApp(true)
    try {
      const res = await saveAppConfig({
        clientId: validatedClient.clientId,
        appSlug: validatedSlug.slug
      })
      setSlugInput(res.setup.appSlug || validatedSlug.slug)
      setClientIdInput(res.setup.clientId || validatedClient.clientId)
      if (res.changed) {
        setRepoSelection(null)
      }
      setStep(4)
    } catch (err) {
      setAppConfigError(
        err instanceof Error
          ? err.message
          : 'Não foi possível salvar a configuração do GitHub App.'
      )
    } finally {
      setSavingApp(false)
    }
  }, [clientIdInput, slugInput, saveAppConfig])

  const handleBack = () => {
    if (step === 3 && skippedCreateApp) {
      setStep(1)
      return
    }
    if (step > 1) {
      setStep((step - 1) as WizardStepNumber)
    }
  }

  const goToStep = useCallback((target: number) => {
    const clamped = Math.max(1, Math.min(8, target)) as WizardStepNumber
    setStep(clamped)
  }, [])

  const currentMeta = WIZARD_STEPS[step - 1]
  const progressPercent = Math.round((step / WIZARD_STEPS.length) * 100)
  const suggestedAppName = buildSuggestedAppName(githubUserHint)

  const canAdvanceFromStep7 = Boolean(
    repoSelection &&
      repoSelection.repository.private &&
      repoSelection.preview.compatible &&
      repoSelection.remoteReviewed
  )

  return (
    <div className="ghs-wizard" aria-label="Assistente de configuração do GitHub Sync">
      <div className="ghs-wizard-header">
        <div className="ghs-wizard-head-row">
          <div className="ghs-title-group">
            <span className="ghs-wizard-eyebrow">
              Etapa {step} de {WIZARD_STEPS.length}
            </span>
            <h3 className="ghs-wizard-title">{currentMeta.title}</h3>
          </div>
          <button
            type="button"
            className="btn quiet sm"
            onClick={() => void handleCancelWizard()}
          >
            <X size={14} aria-hidden="true" />
            <span>Cancelar</span>
          </button>
        </div>

        <div
          className="ghs-wizard-progress"
          role="progressbar"
          aria-label="Progresso da configuração"
          aria-valuemin={1}
          aria-valuemax={WIZARD_STEPS.length}
          aria-valuenow={step}
        >
          <div className="ghs-wizard-progress-fill" style={{ width: `${progressPercent}%` }} />
        </div>

        <ol ref={stepperRef} className="ghs-wizard-stepper" aria-label="Etapas do assistente">
          {WIZARD_STEPS.map((item) => {
            const isCurrent = item.number === step
            const isCompleted = item.number < step
            const isClickable = item.number < step
            return (
              <li key={item.number}>
                <button
                  type="button"
                  className={`ghs-step-pill ${isCurrent ? 'is-current' : ''} ${
                    isCompleted ? 'is-done' : ''
                  }`}
                  disabled={!isClickable}
                  aria-current={isCurrent ? 'step' : undefined}
                  onClick={() => isClickable && setStep(item.number)}
                >
                  <span className="ghs-step-num" aria-hidden="true">
                    {isCompleted ? <Check size={11} /> : item.number}
                  </span>
                  <span className="ghs-step-label">{item.shortTitle}</span>
                </button>
              </li>
            )
          })}
        </ol>
      </div>

      <div className="ghs-wizard-body">
        {/* ETAPA 1 — Introdução */}
        {step === 1 && (
          <div className="ghs-wizard-stack">
            <p className="ghs-subtitle">
              No CatHub, a sincronização segue uma arquitetura individual: você cria seu próprio
              GitHub App privado e conecta seu próprio repositório, sem servidores intermediários.
            </p>

            <ul className="ghs-feature-list">
              <li>
                <ShieldCheck size={15} aria-hidden="true" />
                <span>Você mantém controle total dos seus dados e da sua integração.</span>
              </li>
              <li>
                <KeyRound size={15} aria-hidden="true" />
                <span>É necessário possuir uma conta gratuita no GitHub.</span>
              </li>
              <li>
                <Sparkles size={15} aria-hidden="true" />
                <span>O GitHub Sync é totalmente opcional e gratuito.</span>
              </li>
              <li>
                <HardDrive size={15} aria-hidden="true" />
                <span>O CatHub continua funcionando normalmente offline a qualquer momento.</span>
              </li>
              <li>
                <Lock size={15} aria-hidden="true" />
                <span>A sincronização usa exclusivamente um repositório privado da sua conta.</span>
              </li>
            </ul>

            <div className="ghs-callout">
              <ShieldAlert size={15} aria-hidden="true" />
              <div>
                <strong>Sobre privacidade</strong>
                <p>
                  Um repositório privado restringe o acesso à sua conta do GitHub, mas não equivale
                  à criptografia de ponta a ponta. Você pode cancelar este assistente a qualquer
                  momento sem perder seus dados locais.
                </p>
              </div>
            </div>

            <div className="ghs-choice-grid">
              <button
                type="button"
                className="ghs-choice-card is-primary"
                onClick={() => {
                  setSkippedCreateApp(false)
                  setStep(2)
                }}
              >
                <strong>Configurar pela primeira vez</strong>
                <small>
                  Passo a passo guiado para criar seu GitHub App privado e um repositório de notas.
                </small>
                <span className="ghs-choice-cta">
                  Começar guia <ArrowRight size={13} aria-hidden="true" />
                </span>
              </button>

              <button
                type="button"
                className="ghs-choice-card"
                onClick={() => {
                  setSkippedCreateApp(true)
                  setStep(3)
                }}
              >
                <strong>Já possuo um GitHub App</strong>
                <small>
                  Pule a criação do App e informe diretamente o Client ID e o slug já existentes.
                </small>
                <span className="ghs-choice-cta">
                  Informar aplicativo <ArrowRight size={13} aria-hidden="true" />
                </span>
              </button>
            </div>
          </div>
        )}

        {/* ETAPA 2 — Criar GitHub App */}
        {step === 2 && (
          <div className="ghs-wizard-stack">
            <p className="ghs-subtitle">
              Abra a página oficial do GitHub para criar seu aplicativo pessoal e preencha os campos
              abaixo. Você pode copiar cada valor com um clique.
            </p>

            <div className="ghs-actions">
              <a
                className="btn primary"
                href={createAppUrl}
                target="_blank"
                rel="noopener noreferrer"
              >
                <ExternalLink size={14} aria-hidden="true" />
                <span>Abrir GitHub para criar App</span>
              </a>
            </div>

            <div className="ghs-field">
              <label htmlFor="ghs-username-hint">
                Seu nome de usuário do GitHub <span className="ghs-optional">(opcional, só para montar o nome sugerido)</span>
              </label>
              <input
                id="ghs-username-hint"
                type="text"
                className="input"
                value={githubUserHint}
                onChange={(e) => setGithubUserHint(e.target.value)}
                placeholder="ex: seu-usuario"
                autoComplete="off"
              />
            </div>

            <div className="ghs-copy-group">
              <CopyableField
                label="GitHub App name (sugerido)"
                value={suggestedAppName}
                hint="O nome precisa ser único no GitHub."
              />
              <CopyableField
                label="Homepage URL"
                value={CATHUB_HOMEPAGE_URL}
                mono
              />
              <CopyableField
                label="Description (sugerida)"
                value={CATHUB_SUGGESTED_DESCRIPTION}
              />
            </div>

            <div className="ghs-checklist-block">
              <div className="ghs-checklist-head">
                <strong>Checklist de configurações obrigatórias</strong>
                <small>Marque conforme for preenchendo no GitHub</small>
              </div>
              <div className="ghs-checklist" role="list">
                {APP_CHECKLIST_ITEMS.map((item) => {
                  const done = Boolean(checkedItems[item.id])
                  return (
                    <label
                      key={item.id}
                      role="listitem"
                      className={`ghs-check-item ${done ? 'is-done' : ''}`}
                    >
                      <input
                        type="checkbox"
                        checked={done}
                        onChange={(e) =>
                          setCheckedItems((prev) => ({ ...prev, [item.id]: e.target.checked }))
                        }
                      />
                      <span className="ghs-check-copy">
                        <span className="ghs-check-name">{item.setting}</span>
                        <small>{item.where}</small>
                      </span>
                      <span className={`ghs-check-value is-${item.tone}`}>{item.expected}</span>
                    </label>
                  )
                })}
              </div>
            </div>

            <details className="ghs-details">
              <summary>Onde encontrar cada configuração no formulário do GitHub</summary>
              <div className="ghs-details-body">
                <p>
                  <strong>1. Identifying and authorizing users:</strong> deixe{' '}
                  <em>Callback URL</em> vazio (se o GitHub exigir preenchimento por algum motivo,
                  utilize a mesma Homepage URL), mantenha{' '}
                  <em>Expire user authorization tokens</em> marcado, marque{' '}
                  <em>Enable Device Flow</em> e deixe{' '}
                  <em>Request user authorization (OAuth) during installation</em> desmarcado.
                </p>
                <p>
                  <strong>2. Post installation e Webhook:</strong> deixe <em>Setup URL</em> vazio e
                  desmarque <em>Active</em> na seção <em>Webhook</em> (nenhum evento precisa ser
                  assinado).
                </p>
                <p>
                  <strong>3. Permissions → Repository permissions:</strong> abra o grupo{' '}
                  <em>Repository permissions</em>, localize <em>Contents</em> e escolha{' '}
                  <strong>Read and write</strong>. O item <em>Metadata</em> será marcado
                  automaticamente como <strong>Read-only</strong>. Não ative nenhuma outra
                  permissão.
                </p>
                <p>
                  <strong>4. Instalação:</strong> no fim da página, escolha{' '}
                  <strong>Only on this account</strong> e clique em{' '}
                  <strong>Create GitHub App</strong>. Não gere Client Secret nem Private Key.
                </p>
              </div>
            </details>
          </div>
        )}

        {/* ETAPA 3 — Configurar aplicativo */}
        {step === 3 && (
          <div className="ghs-wizard-stack">
            <p className="ghs-subtitle">
              Na página do seu GitHub App recém-criado, copie o <strong>Client ID</strong> e o{' '}
              <strong>slug</strong> (ou cole diretamente a URL da página do App).
            </p>

            <div className="ghs-form-stack">
              <div className="ghs-field">
                <label htmlFor="ghs-client-id">Client ID do GitHub App</label>
                <input
                  id="ghs-client-id"
                  type="text"
                  className="input"
                  value={clientIdInput}
                  onChange={(e) => {
                    setClientIdInput(e.target.value)
                    setAppConfigError(null)
                  }}
                  placeholder="Ex: Iv23liExemplo12345678"
                  autoComplete="off"
                  spellCheck={false}
                  aria-invalid={Boolean(clientIdInput.trim() && !clientValidation.valid)}
                />
                <small className="ghs-field-help">
                  Encontrado em <em>About → Client ID</em> (começa com <code>Iv23li</code> ou{' '}
                  <code>Iv1.</code>). Não utilize o App ID numérico.
                </small>
                {clientIdInput.trim() && !clientValidation.valid && clientValidation.error && (
                  <small className="ghs-field-error" role="alert">
                    {clientValidation.error}
                  </small>
                )}
              </div>

              <div className="ghs-field">
                <label htmlFor="ghs-app-slug">GitHub App Slug (ou cole a URL do App)</label>
                <input
                  id="ghs-app-slug"
                  type="text"
                  className="input"
                  value={slugInput}
                  onChange={(e) => handleSlugInputChange(e.target.value)}
                  placeholder="Ex: cathub-sync-usuario ou https://github.com/apps/cathub-sync-usuario"
                  autoComplete="off"
                  spellCheck={false}
                  aria-invalid={Boolean(slugInput.trim() && !slugExtraction.valid)}
                />
                <small className="ghs-field-help">
                  O slug é o identificador final da URL do App (letras minúsculas, números e
                  hífens). Se você colar a URL completa, o slug é extraído automaticamente.
                </small>
                {extractedNotice && (
                  <small className="ghs-field-ok" role="status">
                    <CheckCircle2 size={12} aria-hidden="true" />
                    <span>{extractedNotice}</span>
                  </small>
                )}
                {slugInput.trim() && !slugExtraction.valid && slugExtraction.error && (
                  <small className="ghs-field-error" role="alert">
                    {slugExtraction.error}
                  </small>
                )}
              </div>
            </div>

            <div className="ghs-callout">
              <ShieldCheck size={15} aria-hidden="true" />
              <div>
                <strong>Apenas metadados públicos</strong>
                <p>
                  O CatHub nunca solicita Personal Access Token, Client Secret, Private Key ou sua
                  senha do GitHub. Nenhuma credencial é salva no navegador.
                </p>
              </div>
            </div>

            {appConfigError && (
              <div className="ghs-callout is-error" role="alert">
                <AlertTriangle size={16} aria-hidden="true" />
                <div>
                  <strong>Não foi possível salvar a configuração</strong>
                  <p>{appConfigError}</p>
                </div>
              </div>
            )}

            <details className="ghs-details">
              <summary>Onde encontrar o Client ID e o slug?</summary>
              <div className="ghs-details-body">
                <p>
                  Acesse{' '}
                  <a href={manageAppsUrl} target="_blank" rel="noopener noreferrer">
                    github.com/settings/apps
                  </a>{' '}
                  e clique em <strong>Edit</strong> no aplicativo que você criou. O{' '}
                  <strong>Client ID</strong> aparece no topo da página, logo abaixo do App ID. O{' '}
                  <strong>slug</strong> está na barra de endereço do navegador (por exemplo, em{' '}
                  <code>https://github.com/settings/apps/cathub-sync-usuario</code>, o slug é{' '}
                  <code>cathub-sync-usuario</code>).
                </p>
              </div>
            </details>
          </div>
        )}

        {/* ETAPA 4 — Criar repositório */}
        {step === 4 && (
          <div className="ghs-wizard-stack">
            <p className="ghs-subtitle">
              Crie um repositório <strong>privado e vazio</strong> dedicado exclusivamente às suas
              notas do CatHub. Se você já possui um repositório privado compatível, pode seguir
              diretamente com ele.
            </p>

            <div className="ghs-actions">
              <a
                className="btn primary"
                href={createRepoUrl}
                target="_blank"
                rel="noopener noreferrer"
              >
                <ExternalLink size={14} aria-hidden="true" />
                <span>Criar repositório no GitHub</span>
              </a>
            </div>

            <CopyableField
              label="Repository name (sugerido)"
              value={CATHUB_SUGGESTED_REPO_NAME}
              mono
            />

            <div className="ghs-spec-grid" aria-label="Configurações recomendadas do repositório">
              <div className="ghs-spec-item">
                <span>Visibility</span>
                <strong>Private</strong>
              </div>
              <div className="ghs-spec-item">
                <span>Add a README file</span>
                <strong>Desabilitado</strong>
              </div>
              <div className="ghs-spec-item">
                <span>Add .gitignore</span>
                <strong>None</strong>
              </div>
              <div className="ghs-spec-item">
                <span>Choose a license</span>
                <strong>None</strong>
              </div>
            </div>

            <p className="ghs-note">
              Criar o repositório sem README, licença ou .gitignore garante que ele comece vazio e
              pronto para receber sua biblioteca do CatHub sem conflitos.
            </p>
          </div>
        )}

        {/* ETAPA 5 — Instalar integração */}
        {step === 5 && (
          <div className="ghs-wizard-stack">
            <p className="ghs-subtitle">
              Agora instale o seu GitHub App (<code>{effectiveSlug || 'seu-app'}</code>) na sua
              conta e conceda acesso apenas ao repositório de notas.
            </p>

            <div className="ghs-callout is-highlight">
              <Lock size={16} aria-hidden="true" />
              <div>
                <strong>Selecione &ldquo;Only select repositories&rdquo;</strong>
                <p>
                  Na tela de instalação do GitHub, marque <strong>Only select repositories</strong>{' '}
                  e escolha <strong>exclusivamente</strong> o repositório privado criado para suas
                  notas (por exemplo, <code>{CATHUB_SUGGESTED_REPO_NAME}</code>). Não conceda
                  acesso a todos os repositórios da conta.
                </p>
              </div>
            </div>

            <div className="ghs-actions">
              {installationUrl ? (
                <a
                  className="btn primary"
                  href={installationUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  <ExternalLink size={14} aria-hidden="true" />
                  <span>Instalar GitHub App ({effectiveSlug})</span>
                </a>
              ) : (
                <button type="button" className="btn secondary" onClick={() => setStep(3)}>
                  Configurar slug do GitHub App primeiro
                </button>
              )}
            </div>

            <details className="ghs-details">
              <summary>Já instalou antes ou precisa alterar o repositório autorizado?</summary>
              <div className="ghs-details-body">
                <p>
                  Você pode revisar ou trocar o repositório autorizado a qualquer momento em{' '}
                  <a
                    href={GITHUB_MANAGE_INSTALLATIONS_URL}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    github.com/settings/installations
                  </a>
                  , clicando em <strong>Configure</strong> ao lado do seu GitHub App.
                </p>
              </div>
            </details>
          </div>
        )}

        {/* ETAPA 6 — Autenticação */}
        {step === 6 && (
          <WizardAuthStep
            authenticated={status.authenticated}
            username={status.username}
            appSlug={effectiveSlug}
            onAuthorized={async () => {
              await refreshStatus({ silent: true })
            }}
            onGoToStep={goToStep}
            onCancelWizard={() => void handleCancelWizard()}
            registerCancelHook={registerCancelHook}
          />
        )}

        {/* ETAPA 7 — Selecionar repositório */}
        {step === 7 && (
          <WizardRepositoryStep
            selection={repoSelection}
            defaultSyncImages={status.config.syncImages}
            maxImageMb={status.config.maxImageMb}
            installationUrl={installationUrl}
            onSelectChange={setRepoSelection}
            onGoToStep={goToStep}
          />
        )}

        {/* ETAPA 8 — Finalização */}
        {step === 8 && repoSelection && (
          <WizardFinalizeStep
            username={status.username}
            appSlug={effectiveSlug}
            clientId={effectiveClientId}
            selection={repoSelection}
            onActivated={onCompleted}
          />
        )}
      </div>

      {/* Footer navigation */}
      <div className="ghs-wizard-footer">
        <div>
          {step > 1 && (
            <button
              type="button"
              className="btn secondary"
              disabled={savingApp || actionBusy}
              onClick={handleBack}
            >
              <ArrowLeft size={14} aria-hidden="true" />
              <span>Voltar</span>
            </button>
          )}
        </div>

        <div className="ghs-actions">
          {step === 2 && (
            <button type="button" className="btn primary" onClick={() => setStep(3)}>
              <span>Já criei o GitHub App</span>
              <ArrowRight size={14} aria-hidden="true" />
            </button>
          )}

          {step === 3 && (
            <button
              type="button"
              className="btn primary"
              disabled={savingApp || actionBusy || !clientValidation.valid || !slugExtraction.valid}
              onClick={() => void handleSaveAppAndContinue()}
            >
              {savingApp ? (
                <Loader2 size={14} className="spin" aria-hidden="true" />
              ) : (
                <ArrowRight size={14} aria-hidden="true" />
              )}
              <span>{savingApp ? 'Salvando…' : 'Salvar e continuar'}</span>
            </button>
          )}

          {step === 4 && (
            <>
              <button type="button" className="btn secondary" onClick={() => setStep(5)}>
                Seguir com repositório existente
              </button>
              <button type="button" className="btn primary" onClick={() => setStep(5)}>
                <span>Continuar para instalação</span>
                <ArrowRight size={14} aria-hidden="true" />
              </button>
            </>
          )}

          {step === 5 && (
            <button
              type="button"
              className="btn primary"
              disabled={!effectiveSlug}
              onClick={() => setStep(6)}
            >
              <span>Continuar para autenticação</span>
              <ArrowRight size={14} aria-hidden="true" />
            </button>
          )}

          {step === 6 && (
            <button
              type="button"
              className="btn primary"
              disabled={!status.authenticated}
              onClick={() => setStep(7)}
            >
              <span>Selecionar repositório</span>
              <ArrowRight size={14} aria-hidden="true" />
            </button>
          )}

          {step === 7 && (
            <button
              type="button"
              className="btn primary"
              disabled={!canAdvanceFromStep7}
              onClick={() => setStep(8)}
            >
              <span>Revisar e testar conexão</span>
              <ArrowRight size={14} aria-hidden="true" />
            </button>
          )}
        </div>
      </div>
    </div>
  )
}
