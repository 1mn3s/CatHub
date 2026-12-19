import { useCallback, useEffect, useState } from 'react'
import { Check, Cloud, Loader2 } from 'lucide-react'
import {
  getAttachmentSyncPolicy,
  isGitHubSyncUnavailableError,
  setAttachmentSyncPolicy
} from './api'
import type { GitHubAttachmentPolicyValue } from './types'

type Props = {
  attachmentId: string
  onChanged?: (policy: GitHubAttachmentPolicyValue) => void
}

const POLICY_OPTIONS: Array<{ value: GitHubAttachmentPolicyValue; label: string }> = [
  { value: 'inherit', label: 'Seguir configuração global' },
  { value: 'include', label: 'Sincronizar esta imagem' },
  { value: 'local-only', label: 'Manter somente neste dispositivo' }
]

export function GitHubAttachmentPolicy({ attachmentId, onChanged }: Props) {
  const [policy, setPolicy] = useState<GitHubAttachmentPolicyValue | null>(null)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [unavailable, setUnavailable] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [historyNotice, setHistoryNotice] = useState(false)

  useEffect(() => {
    const ctrl = new AbortController()
    setLoading(true)
    setError(null)
    setUnavailable(false)
    setHistoryNotice(false)

    void getAttachmentSyncPolicy(attachmentId, ctrl.signal)
      .then((res) => {
        if (!ctrl.signal.aborted) {
          setPolicy(res.policy || 'inherit')
        }
      })
      .catch((err) => {
        if (ctrl.signal.aborted) return
        if (isGitHubSyncUnavailableError(err)) {
          setUnavailable(true)
        } else {
          setError(
            err instanceof Error
              ? err.message
              : 'Não foi possível consultar a política de sincronização.'
          )
        }
      })
      .finally(() => {
        if (!ctrl.signal.aborted) setLoading(false)
      })

    return () => ctrl.abort()
  }, [attachmentId])

  const handleSelect = useCallback(
    async (next: GitHubAttachmentPolicyValue) => {
      if (saving || next === policy) return
      const previous = policy
      setSaving(true)
      setError(null)
      try {
        await setAttachmentSyncPolicy(attachmentId, next)
        setPolicy(next)
        if (next === 'local-only' && previous !== 'local-only') {
          setHistoryNotice(true)
        } else if (next !== 'local-only') {
          setHistoryNotice(false)
        }
        onChanged?.(next)
      } catch (err) {
        setError(
          err instanceof Error
            ? err.message
            : 'Não foi possível atualizar a política desta imagem.'
        )
      } finally {
        setSaving(false)
      }
    },
    [attachmentId, policy, saving, onChanged]
  )

  return (
    <div className="ghs-policy-section" role="group" aria-label="Sincronização">
      <div className="ghs-policy-heading">
        <Cloud size={12} aria-hidden="true" />
        <span>Sincronização</span>
        {(loading || saving) && <Loader2 size={11} className="spin" aria-hidden="true" />}
      </div>

      {unavailable ? (
        <div className="ghs-policy-notice">
          Sincronização com GitHub indisponível neste servidor.
        </div>
      ) : (
        <>
          {POLICY_OPTIONS.map((opt) => {
            const active = policy === opt.value
            return (
              <button
                key={opt.value}
                type="button"
                role="menuitemradio"
                aria-checked={active}
                disabled={loading || saving}
                onClick={() => void handleSelect(opt.value)}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 8
                }}
              >
                <span>{opt.label}</span>
                {active && <Check size={13} aria-hidden="true" />}
              </button>
            )
          })}

          {historyNotice && (
            <div className="ghs-policy-notice" role="status">
              Esta imagem ficará somente neste dispositivo. Versões anteriores já sincronizadas
              podem permanecer no histórico do repositório. O arquivo local não foi removido.
            </div>
          )}

          {error && (
            <div className="ghs-policy-notice" style={{ color: 'var(--danger, #dc2626)' }} role="alert">
              {error}
            </div>
          )}
        </>
      )}
    </div>
  )
}
