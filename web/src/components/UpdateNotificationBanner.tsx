import { useCallback, useEffect, useRef, useState } from 'react'
import { Download, ExternalLink, RefreshCw, Sparkles, X } from 'lucide-react'
import { api } from '../api'
import { formatBytes } from '../features/library/docMetrics'

type UpdateCheckPayload = {
  ok: boolean
  updateAvailable?: boolean
  tag?: string | null
  latestVersion?: string | null
  platform?: string
  desktopRuntime?: boolean
  releaseUrl?: string
  recommendedAsset?: {
    name: string
    kind: string
    size: number
    downloadUrl: string
  } | null
  checksumAsset?: {
    downloadUrl: string
  } | null
}

type UpdateInstallState = {
  status: 'idle' | 'downloading' | 'verifying' | 'launching' | 'done' | 'error' | 'cancelled'
  assetName: string
  targetVersion: string
  downloadedBytes: number
  totalBytes: number
  percent: number | null
  verifiedSha256: boolean | null
  message: string
  error: string
}

export function UpdateNotificationBanner({
  userId,
  onOpenDetails
}: {
  userId: string | null | undefined
  onOpenDetails: () => void
}) {
  const [update, setUpdate] = useState<UpdateCheckPayload | null>(null)
  const [dismissed, setDismissed] = useState(false)
  const [job, setJob] = useState<UpdateInstallState | null>(null)
  const [localError, setLocalError] = useState('')
  const checkedFor = useRef<string | null>(null)
  const pollRef = useRef<number | undefined>(undefined)

  const stopPolling = useCallback(() => {
    window.clearInterval(pollRef.current)
    pollRef.current = undefined
  }, [])

  const startPolling = useCallback(() => {
    stopPolling()
    pollRef.current = window.setInterval(() => {
      void api<UpdateInstallState>('/updates/install/status')
        .then((state) => {
          setJob(state)
          if (state.status === 'error' && state.error) setLocalError(state.error)
          if (['idle', 'done', 'error', 'cancelled'].includes(state.status)) {
            stopPolling()
          }
        })
        .catch(() => stopPolling())
    }, 350)
  }, [stopPolling])

  useEffect(() => () => stopPolling(), [stopPolling])

  const triggerDirectInstall = useCallback(
    async (check: UpdateCheckPayload) => {
      const asset = check.recommendedAsset
      if (!asset?.downloadUrl) return
      setLocalError('')
      try {
        const res = await api<{ ok: boolean; job: UpdateInstallState }>('/updates/install', {
          method: 'POST',
          body: JSON.stringify({
            downloadUrl: asset.downloadUrl,
            assetName: asset.name,
            checksumUrl: check.checksumAsset?.downloadUrl,
            version: check.tag || check.latestVersion || '',
            mode: 'silent',
            async: true
          })
        })
        setJob(res.job)
        startPolling()
      } catch (err) {
        setLocalError(err instanceof Error ? err.message : 'Falha ao iniciar atualização.')
      }
    },
    [startPolling]
  )

  useEffect(() => {
    if (!userId || checkedFor.current === userId) return
    checkedFor.current = userId
    let alive = true

    void (async () => {
      try {
        const cfgRes = await api<{
          config?: {
            autoCheckOnStart?: boolean
            autoInstallOnStart?: boolean
            channel?: string
          }
          platform?: string
          desktopRuntime?: boolean
        }>('/updates/config')
        if (!alive || !cfgRes?.config?.autoCheckOnStart) return

        const qs = new URLSearchParams()
        const mobileVer = (window as { CatHubMobile?: { getAppVersion?: () => string } })
          .CatHubMobile?.getAppVersion?.()
        if (mobileVer) {
          qs.set('platform', 'android')
          qs.set('currentVersion', mobileVer)
        }
        if (cfgRes.config.channel) {
          qs.set('channel', cfgRes.config.channel)
        }

        const check = await api<UpdateCheckPayload>(
          `/updates/check${qs.toString() ? `?${qs.toString()}` : ''}`
        )
        if (!alive || !check?.ok || !check.updateAvailable) return

        setUpdate(check)
        setDismissed(false)

        const canAutoInstall =
          Boolean(cfgRes.config.autoInstallOnStart) &&
          Boolean(check.desktopRuntime) &&
          check.platform === 'windows' &&
          Boolean(check.recommendedAsset) &&
          ['windows-setup', 'windows-portable'].includes(check.recommendedAsset?.kind || '')

        if (canAutoInstall) {
          await triggerDirectInstall(check)
        }
      } catch {
        // Silent fail on background startup check
      }
    })()

    return () => {
      alive = false
    }
  }, [userId, triggerDirectInstall])

  if (!update || dismissed) return null

  const label = update.tag || (update.latestVersion ? `v${update.latestVersion}` : 'nova versão')
  const asset = update.recommendedAsset
  const canInAppInstall =
    Boolean(update.desktopRuntime) &&
    update.platform === 'windows' &&
    Boolean(asset) &&
    ['windows-setup', 'windows-portable'].includes(asset?.kind || '')

  const isWorking =
    job?.status === 'downloading' || job?.status === 'verifying' || job?.status === 'launching'

  const handleCancel = async () => {
    try {
      const state = await api<UpdateInstallState>('/updates/install/cancel', { method: 'POST' })
      setJob(state)
      stopPolling()
    } catch {
      /* ignore */
    }
  }

  const handleOpenExternal = () => {
    const targetUrl = asset?.downloadUrl || update.releaseUrl
    if (!targetUrl) {
      onOpenDetails()
      return
    }
    const mobile = (window as { CatHubMobile?: { openExternalUrl?: (u: string) => void } })
      .CatHubMobile
    if (mobile?.openExternalUrl) {
      mobile.openExternalUrl(targetUrl)
    } else {
      window.open(targetUrl, '_blank', 'noopener,noreferrer')
    }
  }

  return (
    <aside className="update-corner-card" role="status" aria-live="polite" aria-label="Atualização disponível">
      <div className="update-corner-head">
        <span className="update-corner-title">
          <Sparkles size={15} />
          <strong>Nova versão disponível</strong>
          <span className="update-corner-pill">{label}</span>
        </span>
        {!isWorking && (
          <button
            type="button"
            className="icon-btn sm"
            aria-label="Fechar aviso de atualização"
            onClick={() => setDismissed(true)}
          >
            <X size={15} />
          </button>
        )}
      </div>

      {isWorking && job ? (
        <div className="update-corner-progress">
          <div className="update-corner-progress-row">
            <span>{job.message || 'Baixando atualização…'}</span>
            {job.percent !== null && <strong>{job.percent}%</strong>}
          </div>
          <div className="update-corner-bar">
            <div
              className="update-corner-bar-fill"
              style={{ width: `${Math.max(4, job.percent ?? 15)}%` }}
            />
          </div>
          <div className="update-corner-progress-foot">
            <small>
              {job.downloadedBytes > 0
                ? job.totalBytes > 0
                  ? `${formatBytes(job.downloadedBytes)} / ${formatBytes(job.totalBytes)}`
                  : formatBytes(job.downloadedBytes)
                : 'Preparando…'}
            </small>
            {job.status === 'downloading' && (
              <button type="button" className="btn quiet sm" onClick={() => void handleCancel()}>
                Cancelar
              </button>
            )}
          </div>
        </div>
      ) : job?.status === 'done' ? (
        <p className="update-corner-msg">{job.message || 'Atualização iniciada! Reiniciando…'}</p>
      ) : (
        <>
          <p className="update-corner-msg">
            {localError
              ? localError
              : canInAppInstall
                ? `Pronto para baixar e instalar automaticamente (${asset?.size ? formatBytes(asset.size) : 'Windows'}).`
                : 'Uma atualização mais recente do CatHub já está disponível.'}
          </p>
          <div className="update-corner-actions">
            {canInAppInstall ? (
              <button
                type="button"
                className="btn primary sm"
                onClick={() => void triggerDirectInstall(update)}
              >
                {localError ? <RefreshCw size={14} /> : <Download size={14} />}{' '}
                {localError ? 'Tentar novamente' : 'Atualizar agora'}
              </button>
            ) : (
              <button type="button" className="btn primary sm" onClick={handleOpenExternal}>
                <ExternalLink size={14} /> Baixar agora
              </button>
            )}
            <button
              type="button"
              className="btn secondary sm"
              onClick={() => {
                setDismissed(true)
                onOpenDetails()
              }}
            >
              Detalhes
            </button>
            <button type="button" className="btn quiet sm" onClick={() => setDismissed(true)}>
              Depois
            </button>
          </div>
        </>
      )}
    </aside>
  )
}
