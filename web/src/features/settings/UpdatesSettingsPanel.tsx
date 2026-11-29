import { useCallback, useEffect, useState } from 'react'
import {
  CheckCircle2,
  Download,
  ExternalLink,
  Globe,
  Laptop,
  RefreshCw,
  Server,
  ShieldCheck,
  Smartphone,
  Sparkles
} from 'lucide-react'
import { api } from '../../api'
import { formatBytes } from '../library/docMetrics'

declare global {
  interface Window {
    CatHubMobile?: {
      getAppVersion?: () => string
      openServerPicker?: () => void
      openExternalUrl?: (url: string) => void
    }
  }
}

type UpdatePlatform = 'windows' | 'linux' | 'android' | 'macos' | 'web'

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
}

type UpdateConfigResponse = {
  config: UpdateConfig
  currentVersion: string
  platform: UpdatePlatform
  desktopRuntime: boolean
}

type UpdateCheckResult = {
  ok: boolean
  error?: string
  checkedAt: string
  source: 'portal' | 'github' | 'none'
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
      dateStyle: 'medium',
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

export function UpdatesSettingsPanel() {
  const isAndroidShell = typeof window !== 'undefined' && Boolean(window.CatHubMobile)
  const clientPlatform = detectBrowserPlatform()
  const mobileVersion =
    typeof window !== 'undefined' ? window.CatHubMobile?.getAppVersion?.() || '' : ''

  const [meta, setMeta] = useState<UpdateConfigResponse | null>(null)
  const [repo, setRepo] = useState('1mn3s/CatHub')
  const [portalUrl, setPortalUrl] = useState('')
  const [autoCheckOnStart, setAutoCheckOnStart] = useState(false)
  const [saving, setSaving] = useState(false)
  const [saveMessage, setSaveMessage] = useState('')
  const [saveError, setSaveError] = useState('')

  const [checking, setChecking] = useState(false)
  const [installing, setInstalling] = useState(false)
  const [installFeedback, setInstallFeedback] = useState('')
  const [installError, setInstallError] = useState('')
  const [result, setResult] = useState<UpdateCheckResult | null>(null)

  const effectiveVersion = mobileVersion || meta?.currentVersion || '1.0.0'
  const effectivePlatform: UpdatePlatform =
    isAndroidShell ? 'android' : meta?.desktopRuntime ? meta.platform : clientPlatform

  const runCheck = useCallback(async () => {
    setChecking(true)
    try {
      const qs = new URLSearchParams()
      qs.set('platform', effectivePlatform)
      if (mobileVersion) qs.set('currentVersion', mobileVersion)
      const data = await api<UpdateCheckResult>(`/updates/check?${qs.toString()}`)
      setResult(data)
    } catch (err) {
      setResult({
        ok: false,
        error: err instanceof Error ? err.message : 'Falha ao verificar atualizações.',
        checkedAt: new Date().toISOString(),
        source: 'none',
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
        recommendedAsset: null
      })
    } finally {
      setChecking(false)
    }
  }, [effectivePlatform, effectiveVersion, meta?.desktopRuntime, mobileVersion, portalUrl, repo])

  useEffect(() => {
    let active = true
    void api<UpdateConfigResponse>(`/updates/config?platform=${encodeURIComponent(clientPlatform)}`)
      .then((res) => {
        if (!active) return
        setMeta(res)
        setRepo(res.config.repo)
        setPortalUrl(res.config.portalUrl)
        setAutoCheckOnStart(res.config.autoCheckOnStart)
      })
      .catch(() => {})
    return () => {
      active = false
    }
  }, [clientPlatform])

  const handleSaveConfig = async (e: React.FormEvent) => {
    e.preventDefault()
    setSaving(true)
    setSaveMessage('')
    setSaveError('')
    try {
      const res = await api<UpdateConfigResponse>('/updates/config', {
        method: 'PUT',
        body: JSON.stringify({
          repo: repo.trim(),
          portalUrl: portalUrl.trim(),
          autoCheckOnStart
        })
      })
      setMeta(res)
      setRepo(res.config.repo)
      setPortalUrl(res.config.portalUrl)
      setAutoCheckOnStart(res.config.autoCheckOnStart)
      setSaveMessage('Preferências de atualização salvas com sucesso.')
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : 'Não foi possível salvar.')
    } finally {
      setSaving(false)
    }
  }

  const handleInstallInApp = async (mode: 'silent' | 'interactive') => {
    if (!result?.recommendedAsset?.downloadUrl) return
    setInstalling(true)
    setInstallError('')
    setInstallFeedback(
      mode === 'silent'
        ? 'Baixando nova versão e aplicando atualização… o CatHub será reiniciado automaticamente.'
        : 'Baixando instalador com escolha de pastas…'
    )
    try {
      await api('/updates/install', {
        method: 'POST',
        body: JSON.stringify({
          downloadUrl: result.recommendedAsset.downloadUrl,
          mode
        })
      })
      setInstallFeedback(
        mode === 'silent'
          ? 'Atualizador iniciado! Aguarde alguns segundos enquanto o CatHub reinicia na nova versão.'
          : 'Instalador aberto! Escolha suas pastas e clique em Instalar CatHub.'
      )
    } catch (err) {
      setInstallFeedback('')
      setInstallError(err instanceof Error ? err.message : 'Falha ao iniciar atualização automática.')
    } finally {
      setInstalling(false)
    }
  }

  return (
    <div className="usm-stack">
      <section className="usm-card updates-hero">
        <div className="usm-row-between">
          <div>
            <h4>
              <Sparkles size={16} /> Versão e atualizações do CatHub
            </h4>
            <p className="usm-hint">
              Baixe novas versões direto do <strong>GitHub Releases</strong> ou pelo seu{' '}
              <strong>Portal de Downloads na Vercel</strong>. Nenhuma conexão externa é feita sem
              sua ação.
            </p>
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

        <div className="theme-choices" style={{ marginTop: 12 }}>
          <button
            type="button"
            className="btn primary"
            disabled={checking}
            onClick={() => void runCheck()}
          >
            <RefreshCw size={15} className={checking ? 'spin' : ''} />{' '}
            {checking ? 'Verificando…' : 'Verificar atualizações agora'}
          </button>

          {portalUrl && (
            <button
              type="button"
              className="btn secondary"
              onClick={() => openDownloadUrl(portalUrl)}
            >
              <Globe size={15} /> Abrir Portal na Vercel
            </button>
          )}

          <button
            type="button"
            className="btn secondary"
            onClick={() => openDownloadUrl(`https://github.com/${repo}/releases`)}
          >
            <ExternalLink size={15} /> GitHub Releases
          </button>

          {isAndroidShell && window.CatHubMobile?.openServerPicker && (
            <button
              type="button"
              className="btn secondary"
              onClick={() => window.CatHubMobile?.openServerPicker?.()}
            >
              <Server size={15} /> Trocar servidor CatHub
            </button>
          )}
        </div>
      </section>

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
                    Instalada: v{result.currentVersion} · Fonte:{' '}
                    {result.source === 'portal' ? 'Portal Vercel' : 'GitHub Releases'}
                    {result.publishedAt ? ` · ${formatDate(result.publishedAt)}` : ''}
                  </small>
                </div>
                {result.recommendedAsset && (
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                    {effectivePlatform === 'windows' &&
                      meta?.desktopRuntime &&
                      result.recommendedAsset.kind === 'windows-setup' && (
                        <button
                          type="button"
                          className="btn primary"
                          disabled={installing}
                          onClick={() => void handleInstallInApp('silent')}
                        >
                          <Download size={15} />{' '}
                          {installing ? 'Atualizando…' : 'Atualizar agora (1 clique)'}
                        </button>
                      )}
                    <button
                      type="button"
                      className={
                        effectivePlatform === 'windows' &&
                        meta?.desktopRuntime &&
                        result.recommendedAsset.kind === 'windows-setup'
                          ? 'btn secondary'
                          : 'btn primary'
                      }
                      disabled={installing}
                      onClick={() =>
                        effectivePlatform === 'windows' &&
                        meta?.desktopRuntime &&
                        result.recommendedAsset!.kind === 'windows-setup'
                          ? void handleInstallInApp('interactive')
                          : openDownloadUrl(result.recommendedAsset!.downloadUrl)
                      }
                    >
                      <Download size={15} />{' '}
                      {effectivePlatform === 'windows' &&
                      meta?.desktopRuntime &&
                      result.recommendedAsset.kind === 'windows-setup'
                        ? 'Abrir instalador'
                        : `Baixar ${result.recommendedAsset.label}`}
                    </button>
                  </div>
                )}
              </div>
              {installFeedback && (
                <p role="status" className="settings-feedback" style={{ marginTop: 10 }}>
                  {installFeedback}
                </p>
              )}
              {installError && (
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
                    : 'Nenhuma release publicada ainda no GitHub'}
                </strong>
                <small className="usm-hint" style={{ display: 'block' }}>
                  {result.latestVersion
                    ? `Última release encontrada: ${result.tag} via ${
                        result.source === 'portal' ? 'Portal Vercel' : 'GitHub Releases'
                      }.`
                    : `Publique uma tag git (ex.: v${result.currentVersion}) para gerar os instaladores automaticamente.`}
                </small>
              </div>
            </div>
          )}

          {result.releaseNotes && (
            <div className="updates-notes">
              <h5>Novidades da versão</h5>
              <pre>{result.releaseNotes}</pre>
            </div>
          )}

          {result.assets.length > 0 && (
            <div className="updates-assets">
              <h5>Instaladores disponíveis ({result.tag})</h5>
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
        <h4>Canal de atualizações (GitHub &amp; Vercel)</h4>
        <form className="hybrid-form" onSubmit={(e) => void handleSaveConfig(e)}>
          <div className="usm-form-grid">
            <label>
              Repositório GitHub (usuario/repositorio)
              <input
                value={repo}
                placeholder="1mn3s/CatHub"
                onChange={(e) => setRepo(e.target.value)}
              />
            </label>
            <label>
              URL do Portal na Vercel (opcional)
              <input
                type="url"
                value={portalUrl}
                placeholder="https://cathub-downloads.vercel.app"
                onChange={(e) => setPortalUrl(e.target.value)}
              />
            </label>
          </div>

          <label className="usm-check">
            <input
              type="checkbox"
              checked={autoCheckOnStart}
              onChange={(e) => setAutoCheckOnStart(e.target.checked)}
            />
            <span>
              Permitir aviso discreto de nova versão ao abrir o app (desligado por padrão para modo
              100% offline)
            </span>
          </label>

          {saveError && <p role="alert">{saveError}</p>}
          {saveMessage && (
            <p role="status" className="settings-feedback">
              {saveMessage}
            </p>
          )}

          <div>
            <button type="submit" className="btn secondary" disabled={saving}>
              {saving ? 'Salvando…' : 'Salvar canal de atualizações'}
            </button>
          </div>
        </form>
      </section>
    </div>
  )
}
