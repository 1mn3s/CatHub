import { useCallback, useEffect, useRef, useState } from 'react'
import {
  Check,
  CheckCircle2,
  Copy,
  Download,
  ExternalLink,
  Globe,
  History,
  Laptop,
  RefreshCw,
  Server,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Terminal,
  X
} from 'lucide-react'
import { api } from '../../api'
import { formatBytes } from '../library/docMetrics'
import { MarkdownMessage } from '../ai/MarkdownMessage'

declare global {
  interface Window {
    CatHubMobile?: {
      getAppVersion?: () => string
      isPlayStore?: () => boolean
      openServerPicker?: () => void
      openExternalUrl?: (url: string) => void
    }
  }
}

type UpdatePlatform = 'windows' | 'linux' | 'android' | 'macos' | 'web'
type UpdateChannel = 'stable' | 'prerelease'

type ReleaseAsset = {
  name: string
  kind: string
  platform: UpdatePlatform | 'all'
  label: string
  size: number
  downloadUrl: string
}

type UpdateConfig = {
  repo: string
  portalUrl: string
  autoCheckOnStart: boolean
  autoInstallOnStart: boolean
  channel: UpdateChannel
  hasGithubToken?: boolean
}

type UpdateConfigResponse = {
  config: UpdateConfig
  currentVersion: string
  platform: UpdatePlatform
  desktopRuntime: boolean
}

type RecentReleaseSummary = {
  tag: string
  version: string
  name: string
  prerelease: boolean
  publishedAt: string | null
  releaseUrl: string
  recommendedAsset: ReleaseAsset | null
  checksumAsset: ReleaseAsset | null
}

type UpdateCheckResult = {
  ok: boolean
  error?: string
  checkedAt: string
  source: 'portal' | 'github' | 'none'
  channel: UpdateChannel
  currentVersion: string
  latestVersion: string | null
  updateAvailable: boolean
  prerelease: boolean
  tag: string | null
  releaseName: string | null
  publishedAt: string | null
  releaseNotes: string
  releaseUrl: string
  portalUrl: string
  repo: string
  platform: UpdatePlatform
  desktopRuntime: boolean
  assets: ReleaseAsset[]
  recommendedAsset: ReleaseAsset | null
  checksumAsset: ReleaseAsset | null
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
  startedAt: string | null
}

function detectBrowserPlatform(): UpdatePlatform {
  if (typeof window !== 'undefined' && window.CatHubMobile) return 'android'
  if (typeof navigator === 'undefined') return 'web'
  const ua = navigator.userAgent.toLowerCase()
  if (ua.includes('android')) return 'android'
  if (ua.includes('windows')) return 'windows'
  if (ua.includes('linux')) return 'linux'
  if (ua.includes('mac os') || ua.includes('macintosh')) return 'macos'
  return 'web'
}

function platformLabel(p: UpdatePlatform): string {
  switch (p) {
    case 'windows':
      return 'Windows'
    case 'linux':
      return 'Linux'
    case 'android':
      return 'Android'
    case 'macos':
      return 'macOS'
    default:
      return 'Web'
  }
}

function formatDate(iso: string | null): string {
  if (!iso) return ''
  try {
    return new Intl.DateTimeFormat('pt-BR', {
      dateStyle: 'short',
      timeStyle: 'short'
    }).format(new Date(iso))
  } catch {
    return iso
  }
}

function openDownloadUrl(url: string) {
  if (typeof window !== 'undefined' && window.CatHubMobile?.openExternalUrl) {
    window.CatHubMobile.openExternalUrl(url)
    return
  }
  window.open(url, '_blank', 'noopener,noreferrer')
}

export function UpdatesSettingsPanel({ autoCheck = false }: { autoCheck?: boolean }) {
  const isAndroidShell = typeof window !== 'undefined' && Boolean(window.CatHubMobile)
  const isPlayStoreApp =
    typeof window !== 'undefined' && Boolean(window.CatHubMobile?.isPlayStore?.())
  const clientPlatform = detectBrowserPlatform()
  const mobileVersion =
    typeof window !== 'undefined' ? window.CatHubMobile?.getAppVersion?.() || '' : ''

  const [meta, setMeta] = useState<UpdateConfigResponse | null>(null)
  const [repo, setRepo] = useState('1mn3s/CatHub')
  const [portalUrl, setPortalUrl] = useState('')
  const [githubTokenInput, setGithubTokenInput] = useState('')
  const [hasGithubToken, setHasGithubToken] = useState(false)
  const [channel, setChannel] = useState<UpdateChannel>('stable')
  const [autoCheckOnStart, setAutoCheckOnStart] = useState(true)
  const [autoInstallOnStart, setAutoInstallOnStart] = useState(false)
  const [saving, setSaving] = useState(false)
  const [saveMessage, setSaveMessage] = useState('')
  const [saveError, setSaveError] = useState('')

  const [checking, setChecking] = useState(false)
  const [result, setResult] = useState<UpdateCheckResult | null>(null)
  const [history, setHistory] = useState<RecentReleaseSummary[]>([])
  const [historyOpen, setHistoryOpen] = useState(false)
  const [historyLoading, setHistoryLoading] = useState(false)
  const [copiedCmd, setCopiedCmd] = useState(false)

  const [installJob, setInstallJob] = useState<UpdateInstallState | null>(null)
  const [installError, setInstallError] = useState('')
  const pollTimer = useRef<number | undefined>(undefined)
  const autoCheckedRef = useRef(false)

  const effectiveVersion = mobileVersion || meta?.currentVersion || '1.0.0'
  const effectivePlatform: UpdatePlatform =
    isAndroidShell ? 'android' : meta?.desktopRuntime ? meta.platform : clientPlatform
  const canInAppInstall = effectivePlatform === 'windows' && Boolean(meta?.desktopRuntime)
  const isInstallActive =
    installJob?.status === 'downloading' ||
    installJob?.status === 'verifying' ||
    installJob?.status === 'launching'

  const stopPolling = useCallback(() => {
    window.clearInterval(pollTimer.current)
    pollTimer.current = undefined
  }, [])

  const pollInstallStatus = useCallback(() => {
    stopPolling()
    pollTimer.current = window.setInterval(() => {
      void api<UpdateInstallState>('/updates/install/status')
        .then((state) => {
          setInstallJob(state)
          if (state.status === 'error' && state.error) setInstallError(state.error)
          if (['idle', 'done', 'error', 'cancelled'].includes(state.status)) {
            stopPolling()
          }
        })
        .catch(() => {
          stopPolling()
        })
    }, 300)
  }, [stopPolling])

  useEffect(() => () => stopPolling(), [stopPolling])

  const runCheck = useCallback(
    async (overrideChannel?: UpdateChannel) => {
      setChecking(true)
      const targetChannel = overrideChannel || channel
      try {
        const qs = new URLSearchParams()
        qs.set('platform', effectivePlatform)
        qs.set('channel', targetChannel)
        if (mobileVersion) qs.set('currentVersion', mobileVersion)
        const data = await api<UpdateCheckResult>(`/updates/check?${qs.toString()}`)
        setResult(data)
      } catch (err) {
        setResult({
          ok: false,
          error: err instanceof Error ? err.message : 'Falha ao verificar atualizações.',
          checkedAt: new Date().toISOString(),
          source: 'none',
          channel: targetChannel,
          currentVersion: effectiveVersion,
          latestVersion: null,
          updateAvailable: false,
          prerelease: false,
          tag: null,
          releaseName: null,
          publishedAt: null,
          releaseNotes: '',
          releaseUrl: `https://github.com/${repo}/releases`,
          portalUrl,
          repo,
          platform: effectivePlatform,
          desktopRuntime: Boolean(meta?.desktopRuntime),
          assets: [],
          recommendedAsset: null,
          checksumAsset: null
        })
      } finally {
        setChecking(false)
      }
    },
    [channel, effectivePlatform, effectiveVersion, meta?.desktopRuntime, mobileVersion, portalUrl, repo]
  )

  const loadHistory = useCallback(async () => {
    setHistoryLoading(true)
    try {
      const res = await api<{ releases: RecentReleaseSummary[] }>(
        `/updates/releases?platform=${encodeURIComponent(effectivePlatform)}&limit=6`
      )
      setHistory(res.releases || [])
    } catch {
      setHistory([])
    } finally {
      setHistoryLoading(false)
    }
  }, [effectivePlatform])

  useEffect(() => {
    let active = true
    void api<UpdateConfigResponse>(`/updates/config?platform=${encodeURIComponent(clientPlatform)}`)
      .then((res) => {
        if (!active) return
        setMeta(res)
        setRepo(res.config.repo)
        setPortalUrl(res.config.portalUrl)
        setHasGithubToken(Boolean(res.config.hasGithubToken))
        setChannel(res.config.channel || 'stable')
        setAutoCheckOnStart(res.config.autoCheckOnStart)
        setAutoInstallOnStart(Boolean(res.config.autoInstallOnStart))
      })
      .catch(() => {})
    void api<UpdateInstallState>('/updates/install/status')
      .then((state) => {
        if (!active) return
        if (state.status !== 'idle') {
          setInstallJob(state)
          if (['downloading', 'verifying', 'launching'].includes(state.status)) {
            pollInstallStatus()
          }
        }
      })
      .catch(() => {})
    return () => {
      active = false
    }
  }, [clientPlatform, pollInstallStatus])

  useEffect(() => {
    if (!meta || !autoCheck || autoCheckedRef.current) return
    autoCheckedRef.current = true
    void runCheck(meta.config.channel)
  }, [meta, autoCheck, runCheck])

  const handleSaveConfig = async (e: React.FormEvent, clearToken = false) => {
    e.preventDefault()
    setSaving(true)
    setSaveMessage('')
    setSaveError('')
    try {
      const payload: Record<string, unknown> = {
        repo: repo.trim(),
        portalUrl: portalUrl.trim(),
        channel,
        autoCheckOnStart,
        autoInstallOnStart
      }
      if (clearToken) {
        payload.githubToken = ''
      } else if (githubTokenInput.trim()) {
        payload.githubToken = githubTokenInput.trim()
      }
      const res = await api<UpdateConfigResponse>('/updates/config', {
        method: 'PUT',
        body: JSON.stringify(payload)
      })
      setMeta(res)
      setRepo(res.config.repo)
      setPortalUrl(res.config.portalUrl)
      setHasGithubToken(Boolean(res.config.hasGithubToken))
      setGithubTokenInput('')
      setChannel(res.config.channel || 'stable')
      setAutoCheckOnStart(res.config.autoCheckOnStart)
      setAutoInstallOnStart(Boolean(res.config.autoInstallOnStart))
      setSaveMessage(clearToken ? 'Token removido e preferências salvas.' : 'Preferências salvas.')
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : 'Não foi possível salvar.')
    } finally {
      setSaving(false)
    }
  }

  const startInstall = async (params: {
    downloadUrl: string
    assetName?: string
    checksumUrl?: string
    version?: string
    mode: 'silent' | 'interactive'
  }) => {
    setInstallError('')
    try {
      const res = await api<{ ok: boolean; job: UpdateInstallState }>('/updates/install', {
        method: 'POST',
        body: JSON.stringify({
          downloadUrl: params.downloadUrl,
          assetName: params.assetName,
          checksumUrl: params.checksumUrl,
          version: params.version,
          mode: params.mode,
          async: true
        })
      })
      setInstallJob(res.job)
      pollInstallStatus()
    } catch (err) {
      setInstallError(
        err instanceof Error ? err.message : 'Falha ao iniciar atualização.'
      )
    }
  }

  const cancelInstall = async () => {
    try {
      const state = await api<UpdateInstallState>('/updates/install/cancel', { method: 'POST' })
      setInstallJob(state)
      stopPolling()
    } catch {
      /* ignore */
    }
  }

  const linuxInstallerAsset = result?.assets.find((a) => a.kind === 'linux-installer')
  const linuxOneLiner = linuxInstallerAsset
    ? `gh release download --repo ${result?.repo || repo} --pattern install-linux.sh --dir /tmp/cathub-install --clobber && bash /tmp/cathub-install/install-linux.sh`
    : ''

  if (isPlayStoreApp) {
    return (
      <div className="usm-stack">
        <section className="usm-card updates-hero">
          <div className="usm-row-between">
            <div>
              <h4>
                <Sparkles size={16} /> Atualizações do CatHub
              </h4>
            </div>
            <div className="updates-badges">
              <span className="updates-badge">v{effectiveVersion}</span>
              <span className="updates-badge muted">
                <Smartphone size={13} /> Android · Google Play
              </span>
            </div>
          </div>

          <p className="usm-hint" style={{ marginTop: 10 }}>
            As atualizações do aplicativo Android são gerenciadas diretamente pela Google Play Store.
          </p>

          <div className="theme-choices" style={{ marginTop: 10 }}>
            <button
              type="button"
              className="btn primary"
              onClick={() =>
                openDownloadUrl(
                  'https://play.google.com/store/apps/details?id=com.cathub.mobile'
                )
              }
            >
              <ExternalLink size={15} /> Abrir no Google Play
            </button>

            {window.CatHubMobile?.openServerPicker && (
              <button
                type="button"
                className="btn secondary"
                onClick={() => window.CatHubMobile?.openServerPicker?.()}
              >
                <Server size={15} /> Trocar servidor
              </button>
            )}
          </div>
        </section>
      </div>
    )
  }

  return (
    <div className="usm-stack">
      <section className="usm-card updates-hero">
        <div className="usm-row-between">
          <div>
            <h4>
              <Sparkles size={16} /> Atualizações do CatHub
            </h4>
          </div>
          <div className="updates-badges">
            <span className="updates-badge">v{effectiveVersion}</span>
            <span className="updates-badge muted">
              {effectivePlatform === 'android' ? <Smartphone size={13} /> : <Laptop size={13} />}{' '}
              {platformLabel(effectivePlatform)}
              {meta?.desktopRuntime ? ' · Desktop' : isAndroidShell ? ' · APK' : ''}
            </span>
          </div>
        </div>

        <div className="theme-choices" style={{ marginTop: 10 }}>
          <button
            type="button"
            className="btn primary"
            disabled={checking || isInstallActive}
            onClick={() => void runCheck()}
          >
            <RefreshCw size={15} className={checking ? 'spin' : ''} />{' '}
            {checking ? 'Verificando…' : 'Verificar agora'}
          </button>

          <div className="usm-segmented" role="group" aria-label="Canal de atualização">
            {(
              [
                ['stable', 'Estável'],
                ['prerelease', 'Beta']
              ] as const
            ).map(([ch, label]) => (
              <button
                key={ch}
                type="button"
                className={channel === ch ? 'active' : ''}
                disabled={checking || isInstallActive}
                onClick={() => {
                  setChannel(ch)
                  void api('/updates/config', {
                    method: 'PUT',
                    body: JSON.stringify({ channel: ch })
                  }).catch(() => {})
                }}
              >
                {label}
              </button>
            ))}
          </div>

          {portalUrl && (
            <button
              type="button"
              className="btn secondary"
              onClick={() => openDownloadUrl(portalUrl)}
            >
              <Globe size={15} /> Portal
            </button>
          )}

          <button
            type="button"
            className="btn secondary"
            onClick={() => openDownloadUrl(`https://github.com/${repo}/releases`)}
          >
            <ExternalLink size={15} /> Releases
          </button>

          {isAndroidShell && window.CatHubMobile?.openServerPicker && (
            <button
              type="button"
              className="btn secondary"
              onClick={() => window.CatHubMobile?.openServerPicker?.()}
            >
              <Server size={15} /> Trocar servidor
            </button>
          )}
        </div>
      </section>

      {installJob && installJob.status !== 'idle' && (
        <section className="usm-card updates-progress-card" aria-live="polite">
          <div className="usm-row-between">
            <strong>
              {installJob.status === 'downloading'
                ? `Baixando ${installJob.targetVersion || installJob.assetName}…`
                : installJob.status === 'verifying'
                  ? 'Verificando SHA-256…'
                  : installJob.status === 'launching'
                    ? 'Iniciando instalador…'
                    : installJob.status === 'done'
                      ? 'Atualização concluída'
                      : installJob.status === 'cancelled'
                        ? 'Download cancelado'
                        : 'Falha na atualização'}
            </strong>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              {installJob.verifiedSha256 && (
                <span className="updates-sha-ok">
                  <ShieldCheck size={13} /> SHA-256 OK
                </span>
              )}
              {(installJob.status === 'downloading' || installJob.status === 'verifying') && (
                <button
                  type="button"
                  className="btn quiet sm"
                  onClick={() => void cancelInstall()}
                >
                  <X size={14} /> Cancelar
                </button>
              )}
            </div>
          </div>

          {(isInstallActive || installJob.status === 'done') && (
            <>
              <div className="updates-progress-track">
                <div
                  className="updates-progress-fill"
                  style={{
                    width: `${
                      installJob.status === 'done'
                        ? 100
                        : installJob.percent !== null
                          ? installJob.percent
                          : 35
                    }%`
                  }}
                />
              </div>
              <div className="updates-progress-meta">
                <span>{installJob.message || installJob.assetName}</span>
                <span>
                  {installJob.downloadedBytes > 0
                    ? installJob.totalBytes > 0
                      ? `${formatBytes(installJob.downloadedBytes)} / ${formatBytes(installJob.totalBytes)} (${installJob.percent ?? 0}%)`
                      : formatBytes(installJob.downloadedBytes)
                    : ''}
                </span>
              </div>
            </>
          )}

          {(installError || installJob.error) && (
            <p role="alert" className="updates-alert error" style={{ marginTop: 8 }}>
              {installError || installJob.error}
            </p>
          )}
        </section>
      )}

      {result && (
        <section className="usm-card">
          {!result.ok ? (
            <p role="alert" className="updates-alert error">
              {result.error || 'Falha ao consultar atualizações.'}
            </p>
          ) : result.updateAvailable ? (
            <div className="updates-status-box available">
              <div className="usm-row-between">
                <div>
                  <strong>
                    Nova versão disponível: {result.tag || `v${result.latestVersion}`}
                  </strong>
                  <small className="usm-hint" style={{ display: 'block', marginTop: 2 }}>
                    v{result.currentVersion} → {result.tag}
                    {result.publishedAt ? ` · ${formatDate(result.publishedAt)}` : ''}
                  </small>
                </div>
                {result.recommendedAsset && (
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                    {canInAppInstall && result.recommendedAsset.kind === 'windows-setup' && (
                      <button
                        type="button"
                        className="btn primary"
                        disabled={isInstallActive}
                        onClick={() =>
                          void startInstall({
                            downloadUrl: result.recommendedAsset!.downloadUrl,
                            assetName: result.recommendedAsset!.name,
                            checksumUrl: result.checksumAsset?.downloadUrl,
                            version: result.tag || result.latestVersion || '',
                            mode: 'silent'
                          })
                        }
                      >
                        <Download size={15} />{' '}
                        {isInstallActive ? 'Baixando…' : 'Atualizar agora'}
                      </button>
                    )}
                    <button
                      type="button"
                      className={
                        canInAppInstall && result.recommendedAsset.kind === 'windows-setup'
                          ? 'btn secondary'
                          : 'btn primary'
                      }
                      disabled={isInstallActive}
                      onClick={() =>
                        canInAppInstall &&
                        ['windows-setup'].includes(result.recommendedAsset!.kind)
                          ? void startInstall({
                              downloadUrl: result.recommendedAsset!.downloadUrl,
                              assetName: result.recommendedAsset!.name,
                              checksumUrl: result.checksumAsset?.downloadUrl,
                              version: result.tag || result.latestVersion || '',
                              mode: 'interactive'
                            })
                          : openDownloadUrl(result.recommendedAsset!.downloadUrl)
                      }
                    >
                      <Download size={15} />{' '}
                      {canInAppInstall && result.recommendedAsset.kind === 'windows-setup'
                        ? 'Abrir instalador'
                        : `Baixar ${result.recommendedAsset.label}`}
                    </button>
                  </div>
                )}
              </div>
              {installError && !installJob && (
                <p role="alert" className="updates-alert error" style={{ marginTop: 10 }}>
                  {installError}
                </p>
              )}
            </div>
          ) : (
            <div className="updates-status-box up-to-date">
              <CheckCircle2 size={18} />
              <div>
                <strong>
                  {result.latestVersion
                    ? `Você está na versão mais recente (v${result.currentVersion})`
                    : 'Nenhuma release publicada ainda'}
                </strong>
                <small className="usm-hint" style={{ display: 'block' }}>
                  {result.latestVersion
                    ? `${result.tag} · ${result.source === 'portal' ? 'Portal' : 'GitHub'}`
                    : `Repositório: ${result.repo}`}
                </small>
              </div>
            </div>
          )}

          {effectivePlatform === 'linux' && linuxOneLiner && (
            <div className="updates-linux-cmd">
              <div className="usm-row-between">
                <span>
                  <Terminal size={13} /> Atualizar pelo terminal (Linux / Arch / EndeavourOS)
                </span>
                <button
                  type="button"
                  className="btn quiet sm"
                  onClick={() => {
                    void navigator.clipboard?.writeText(linuxOneLiner).then(() => {
                      setCopiedCmd(true)
                      window.setTimeout(() => setCopiedCmd(false), 1800)
                    })
                  }}
                >
                  {copiedCmd ? <Check size={13} /> : <Copy size={13} />}{' '}
                  {copiedCmd ? 'Copiado' : 'Copiar'}
                </button>
              </div>
              <code>{linuxOneLiner}</code>
            </div>
          )}

          {result.releaseNotes && (
            <div className="updates-notes">
              <h5>Novidades</h5>
              <div className="updates-md-notes">
                <MarkdownMessage content={result.releaseNotes} />
              </div>
            </div>
          )}

          {result.assets.length > 0 && (
            <div className="updates-assets">
              <h5>Pacotes ({result.tag})</h5>
              <div className="updates-assets-grid">
                {result.assets.map((asset) => {
                  const isRecommended = result.recommendedAsset?.name === asset.name
                  return (
                    <button
                      key={asset.name}
                      type="button"
                      className={`updates-asset-card ${isRecommended ? 'recommended' : ''}`}
                      onClick={() => openDownloadUrl(asset.downloadUrl)}
                    >
                      <div className="updates-asset-top">
                        <strong>{asset.label}</strong>
                        {isRecommended && <span className="updates-pill">Recomendado</span>}
                      </div>
                      <small>{asset.name}</small>
                      <span className="updates-asset-size">
                        {asset.kind === 'checksums' ? (
                          <ShieldCheck size={13} />
                        ) : (
                          <Download size={13} />
                        )}{' '}
                        {asset.size > 0 ? formatBytes(asset.size) : 'Download'}
                      </span>
                    </button>
                  )
                })}
              </div>
            </div>
          )}
        </section>
      )}

      <section className="usm-card">
        <div className="usm-row-between">
          <h4>
            <History size={16} /> Versões anteriores
          </h4>
          <button
            type="button"
            className="btn quiet sm"
            disabled={historyLoading}
            onClick={() => {
              const next = !historyOpen
              setHistoryOpen(next)
              if (next && !history.length) void loadHistory()
            }}
          >
            {historyLoading ? 'Carregando…' : historyOpen ? 'Ocultar' : 'Listar versões'}
          </button>
        </div>

        {historyOpen && (
          <div className="updates-history-list">
            {!history.length && !historyLoading ? (
              <p className="empty-mini" style={{ margin: 0 }}>
                Nenhuma versão encontrada.
              </p>
            ) : (
              history.map((rel) => {
                const isCurrent = rel.version === effectiveVersion
                return (
                  <div key={rel.tag} className="updates-history-row">
                    <div className="updates-history-meta">
                      <strong>
                        {rel.tag}
                        {isCurrent && <span className="updates-pill muted">Atual</span>}
                        {rel.prerelease && <span className="updates-pill muted">Beta</span>}
                      </strong>
                      <small>{formatDate(rel.publishedAt)}</small>
                    </div>
                    <div className="updates-history-actions">
                      {rel.recommendedAsset && !isCurrent && (
                        <button
                          type="button"
                          className="btn secondary sm"
                          disabled={isInstallActive}
                          onClick={() =>
                            canInAppInstall &&
                            ['windows-setup'].includes(
                              rel.recommendedAsset!.kind
                            )
                              ? void startInstall({
                                  downloadUrl: rel.recommendedAsset!.downloadUrl,
                                  assetName: rel.recommendedAsset!.name,
                                  checksumUrl: rel.checksumAsset?.downloadUrl,
                                  version: rel.tag,
                                  mode: 'silent'
                                })
                              : openDownloadUrl(rel.recommendedAsset!.downloadUrl)
                          }
                        >
                          <Download size={13} />{' '}
                          {canInAppInstall ? 'Instalar' : 'Baixar'}
                        </button>
                      )}
                      <button
                        type="button"
                        className="btn quiet sm"
                        onClick={() => openDownloadUrl(rel.releaseUrl)}
                      >
                        <ExternalLink size={13} />
                      </button>
                    </div>
                  </div>
                )
              })
            )}
          </div>
        )}
      </section>

      <section className="usm-card">
        <h4>Fonte de atualizações</h4>
        <form className="hybrid-form" onSubmit={(e) => void handleSaveConfig(e)}>
          <div className="usm-form-grid">
            <label>
              Repositório GitHub
              <input
                value={repo}
                placeholder="1mn3s/CatHub"
                onChange={(e) => setRepo(e.target.value)}
              />
            </label>
            <label>
              Portal Vercel (opcional)
              <input
                type="url"
                value={portalUrl}
                placeholder="https://cathub-downloads.vercel.app"
                onChange={(e) => setPortalUrl(e.target.value)}
              />
            </label>
          </div>

          <label style={{ marginTop: 6 }}>
            Token GitHub (opcional — para repositório privado)
            <input
              type="password"
              autoComplete="off"
              value={githubTokenInput}
              placeholder={
                hasGithubToken
                  ? 'Token salvo localmente (deixe vazio para manter)'
                  : 'ghp_... ou github_pat_...'
              }
              onChange={(e) => setGithubTokenInput(e.target.value)}
            />
            <small className="usm-hint">
              Se o repositório for privado, configure <code>GITHUB_TOKEN</code> na Vercel ou salve um
              token pessoal aqui (permissão <code>Contents: Read</code>).
            </small>
          </label>

          <label className="usm-check">
            <input
              type="checkbox"
              checked={autoCheckOnStart}
              onChange={(e) => {
                setAutoCheckOnStart(e.target.checked)
                if (!e.target.checked) setAutoInstallOnStart(false)
              }}
            />
            <span>Verificar atualizações ao abrir o app (aviso no canto da tela)</span>
          </label>

          {canInAppInstall && (
            <label className="usm-check">
              <input
                type="checkbox"
                checked={autoInstallOnStart}
                onChange={(e) => {
                  setAutoInstallOnStart(e.target.checked)
                  if (e.target.checked) setAutoCheckOnStart(true)
                }}
              />
              <span>Baixar e instalar automaticamente ao abrir (Windows Desktop)</span>
            </label>
          )}

          {saveError && <p role="alert">{saveError}</p>}
          {saveMessage && (
            <p role="status" className="settings-feedback">
              {saveMessage}
            </p>
          )}

          <div className="theme-choices" style={{ marginTop: 4 }}>
            <button type="submit" className="btn secondary" disabled={saving}>
              {saving ? 'Salvando…' : 'Salvar'}
            </button>
            {hasGithubToken && (
              <button
                type="button"
                className="btn quiet"
                disabled={saving}
                onClick={(e) => void handleSaveConfig(e, true)}
              >
                Remover token
              </button>
            )}
          </div>
        </form>
      </section>
    </div>
  )
}
