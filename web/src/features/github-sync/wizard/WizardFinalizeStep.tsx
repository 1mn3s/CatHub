import { useCallback, useEffect, useState } from 'react'
import {
  AlertTriangle,
  CheckCircle2,
  Loader2,
  Lock,
  RefreshCw,
  ShieldCheck
} from 'lucide-react'
import { githubSyncAdapter } from '../adapter'
import { maskClientId } from '../helpers'
import type { GitHubTestConnectionResponse } from '../types'
import type { WizardRepositorySelection } from './WizardRepositoryStep'

type Props = {
  username: string | null
  appSlug: string
  clientId: string
  selection: WizardRepositorySelection
  onActivated: () => Promise<void> | void
}

const MODE_LABELS = {
  initialize: 'Inicializar repositório vazio',
  import: 'Importar biblioteca existente',
  merge: 'Mesclar biblioteca local e remota'
} as const

export function WizardFinalizeStep({
  username,
  appSlug,
  clientId,
  selection,
  onActivated
}: Props) {
  const [testing, setTesting] = useState(true)
  const [testResult, setTestResult] = useState<GitHubTestConnectionResponse | null>(null)
  const [testError, setTestError] = useState<string | null>(null)
  const [activating, setActivating] = useState(false)
  const [activateError, setActivateError] = useState<string | null>(null)

  const runConnectionTest = useCallback(async (signal?: AbortSignal) => {
    setTesting(true)
    setTestError(null)
    setTestResult(null)
    try {
      const res = await githubSyncAdapter.testConnection(
        selection.repository.fullName,
        selection.repository.defaultBranch || 'main',
        signal
      )
      if (signal?.aborted) return
      setTestResult(res)
      if (!res.ok) {
        setTestError(
          res.preview?.warnings?.[0] ||
            'O teste de conexão identificou incompatibilidade no repositório selecionado.'
        )
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return
      setTestError(
        err instanceof Error
          ? err.message
          : 'Não foi possível testar a conexão com o repositório.'
      )
    } finally {
      if (!signal?.aborted) setTesting(false)
    }
  }, [selection.repository.fullName, selection.repository.defaultBranch])

  useEffect(() => {
    const ctrl = new AbortController()
    void runConnectionTest(ctrl.signal)
    return () => ctrl.abort()
  }, [runConnectionTest])

  const handleActivate = useCallback(async () => {
    if (!testResult?.ok || activating) return
    setActivating(true)
    setActivateError(null)
    try {
      await githubSyncAdapter.updateConfig({ syncImages: selection.syncImages })
      await githubSyncAdapter.connectRepository(
        selection.repository.fullName,
        selection.repository.defaultBranch || 'main',
        selection.mode
      )
      await onActivated()
    } catch (err) {
      setActivateError(
        err instanceof Error
          ? err.message
          : 'Não foi possível ativar a sincronização.'
      )
    } finally {
      setActivating(false)
    }
  }, [testResult, activating, selection, onActivated])

  const permissionsSummary = testResult
    ? `Contents: ${testResult.permissions.contents === 'write' ? 'leitura e escrita' : testResult.permissions.contents} · Metadata: ${
        testResult.permissions.metadata === 'read' ? 'somente leitura' : testResult.permissions.metadata
      }`
    : 'Contents: leitura e escrita · Metadata: somente leitura'

  return (
    <div className="ghs-wizard-stack">
      <p className="ghs-subtitle">
        Confira o resumo abaixo antes de ativar. Nenhum arquivo será enviado ou sobrescrito até você
        confirmar e iniciar a sincronização.
      </p>

      <div className="ghs-summary-card">
        <dl className="ghs-summary-list">
          <div className="ghs-summary-row">
            <dt>Conta autenticada</dt>
            <dd>{username ? `@${username}` : 'Conta GitHub'}</dd>
          </div>
          <div className="ghs-summary-row">
            <dt>GitHub App</dt>
            <dd>
              <code>{appSlug}</code>
              <span className="ghs-summary-sub"> ({maskClientId(clientId)})</span>
            </dd>
          </div>
          <div className="ghs-summary-row">
            <dt>Repositório selecionado</dt>
            <dd className="ghs-inline-value">
              <Lock size={12} aria-hidden="true" />
              <span>{selection.repository.fullName}</span>
              <span className="ghs-summary-sub">
                · Privado · {selection.repository.defaultBranch || 'main'}
              </span>
            </dd>
          </div>
          <div className="ghs-summary-row">
            <dt>Permissões verificadas</dt>
            <dd>{permissionsSummary}</dd>
          </div>
          <div className="ghs-summary-row">
            <dt>Estratégia inicial</dt>
            <dd>
              {MODE_LABELS[selection.mode]} ·{' '}
              {selection.syncImages ? 'com imagens elegíveis' : 'somente notas de texto'}
            </dd>
          </div>
          <div className="ghs-summary-row">
            <dt>Resultado da conexão</dt>
            <dd>
              {testing ? (
                <span className="ghs-inline-status">
                  <Loader2 size={13} className="spin" aria-hidden="true" />
                  Testando conexão via backend…
                </span>
              ) : testResult?.ok ? (
                <span className="ghs-state-indicator is-ok">
                  <CheckCircle2 size={14} aria-hidden="true" />
                  Conexão validada (nenhuma escrita realizada)
                </span>
              ) : (
                <span className="ghs-state-indicator is-error">
                  <AlertTriangle size={14} aria-hidden="true" />
                  Falha na verificação
                </span>
              )}
            </dd>
          </div>
        </dl>
      </div>

      {testError && (
        <div className="ghs-callout is-error" role="alert">
          <AlertTriangle size={16} aria-hidden="true" />
          <div>
            <strong>Teste de conexão não concluído</strong>
            <p>{testError}</p>
          </div>
        </div>
      )}

      {activateError && (
        <div className="ghs-callout is-error" role="alert">
          <AlertTriangle size={16} aria-hidden="true" />
          <div>
            <strong>Não foi possível ativar a sincronização</strong>
            <p>{activateError}</p>
          </div>
        </div>
      )}

      <div className="ghs-callout">
        <ShieldCheck size={16} aria-hidden="true" />
        <div>
          <strong>Seus dados locais permanecem protegidos</strong>
          <p>
            Ativar a sincronização apenas vincula este repositório privado. A primeira transferência
            só ocorre quando você clicar em <strong>Sincronizar agora</strong> no painel.
          </p>
        </div>
      </div>

      <div className="ghs-actions">
        <button
          type="button"
          className="btn primary"
          disabled={testing || !testResult?.ok || activating}
          onClick={() => void handleActivate()}
        >
          {activating ? (
            <Loader2 size={14} className="spin" aria-hidden="true" />
          ) : (
            <CheckCircle2 size={14} aria-hidden="true" />
          )}
          <span>{activating ? 'Ativando…' : 'Ativar sincronização'}</span>
        </button>

        <button
          type="button"
          className="btn secondary"
          disabled={testing || activating}
          onClick={() => void runConnectionTest()}
        >
          <RefreshCw size={13} className={testing ? 'spin' : ''} aria-hidden="true" />
          <span>Testar conexão novamente</span>
        </button>
      </div>
    </div>
  )
}
