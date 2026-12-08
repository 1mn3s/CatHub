import { useCallback, useEffect, useState } from 'react'
import {
  AlertTriangle,
  Archive,
  CheckCircle2,
  FolderOpen,
  Paperclip,
  RefreshCw,
  Search,
  Unplug
} from 'lucide-react'
import { api, ApiError } from '../../api'
import { FolderSyncConflictsDialog } from './FolderSyncConflictsDialog'

type DeviceInfo = {
  deviceId: string
  deviceName: string
  appVersion: string
  lastSyncAt: string
  latestSnapshotId: string | null
  pendingChanges: number
  unresolvedConflicts: number
  isCurrentDevice: boolean
  receivedLatest?: boolean
}

type SelectiveConfig = {
  modules: {
    notes: boolean
    flashcards: boolean
    planning: boolean
    preferences: boolean
  }
  excludedFolderIds: string[]
}

type Status = {
  connected: boolean
  targetDir: string
  autoSyncEnabled: boolean
  backendAutoSyncActive?: boolean
  syncAttachments?: boolean
  maxAttachmentMb?: number
  maxAttachmentsTotalMb?: number
  attachmentsCount?: number
  attachmentsBytesUsed?: number
  operationFiles?: number
  snapshotCount?: number
  archivedFiles?: number
  unresolvedConflicts?: number
  syncRevision?: number
  busy: boolean
  pendingChanges: number
  lastSyncAt: string | null
  lastStatus: string
  lastSummary: string
  localVaultEnabled: boolean
  selective?: SelectiveConfig
  devices?: DeviceInfo[]
  deliveryState?: 'idle' | 'written-to-folder' | 'confirmed-by-peer'
  confirmedPeers?: string[]
  suggestions?: Array<{ label: string; path: string }>
}

type FolderInspection = {
  mode: 'existing' | 'new'
  resolvedDir: string
  workspaceId: string | null
  protection: 'plain' | 'vault'
  compatible: boolean
  incompatibleReason: string | null
  deviceCount: number
  operationFiles: number
  snapshotCount: number
  archivedFiles: number
  attachmentsCount: number
  attachmentsBytes: number
}

function syncDate(value: string | null) {
  if (!value) return 'Aguardando primeira sincronização'
  const date = new Date(value)
  return Number.isNaN(date.getTime())
    ? 'Data indisponível'
    : new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short' }).format(date)
}

function formatMb(bytes = 0) {
  if (bytes <= 0) return '0 MB'
  const mb = bytes / (1024 * 1024)
  return mb < 0.1 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${mb.toFixed(1)} MB`
}

const WIZARD_STEPS = [
  { step: 1, label: 'Escolher pasta' },
  { step: 2, label: 'Identificar biblioteca' },
  { step: 3, label: 'Conectar e ativar' }
] as const

export function FolderSyncPanel({
  onSynced,
  onPrepare
}: {
  onSynced?: (summary: string) => void
  onPrepare?: () => Promise<boolean>
}) {
  const [status, setStatus] = useState<Status | null>(null)
  const [path, setPath] = useState('')
  const [inspection, setInspection] = useState<FolderInspection | null>(null)
  const [wizardAutoSync, setWizardAutoSync] = useState(true)
  const [wizardSyncAttachments, setWizardSyncAttachments] = useState(false)
  const [wizardMaxFileMb, setWizardMaxFileMb] = useState(15)
  const [wizardMaxTotalMb, setWizardMaxTotalMb] = useState(250)

  const [maxFileMb, setMaxFileMb] = useState(15)
  const [maxTotalMb, setMaxTotalMb] = useState(250)
  const [showConflicts, setShowConflicts] = useState(false)
  const [foldersList, setFoldersList] = useState<Array<{ id: string; title: string }>>([])

  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const [needsPassword, setNeedsPassword] = useState(false)
  const [password, setPassword] = useState('')

  const applyStatus = useCallback((value: Status) => {
    setStatus(value)
    setMaxFileMb(value.maxAttachmentMb ?? 15)
    setMaxTotalMb(value.maxAttachmentsTotalMb ?? 250)
  }, [])

  const load = useCallback(async () => {
    applyStatus(await api<Status>('/folder-sync/status?detailed=1'))
  }, [applyStatus])

  useEffect(() => {
    let alive = true
    const refresh = () => {
      void api<Status>('/folder-sync/status?detailed=1')
        .then((value) => {
          if (alive) {
            applyStatus(value)
            setMessage('')
            if (value.lastStatus === 'ok') setError('')
            if (value.lastStatus === 'password-required') setNeedsPassword(true)
          }
        })
        .catch((e) => {
          if (alive)
            setError(e instanceof Error ? e.message : 'Não foi possível consultar a pasta.')
        })
    }
    refresh()
    void Promise.all([
      api<{ pages: Array<{ id: string; title: string }> }>('/pages').catch(() => ({ pages: [] })),
      api<{ library?: Record<string, { kind?: string }>; metadata?: Record<string, { kind?: string }> }>(
        '/workspace/library'
      ).catch(() => ({
        library: {} as Record<string, { kind?: string }>,
        metadata: undefined
      }))
    ]).then(([pRes, mRes]) => {
      if (!alive) return
      const metaMap = mRes.library || mRes.metadata || {}
      setFoldersList(
        (pRes.pages || [])
          .filter((p) => metaMap[p.id]?.kind === 'folder')
          .map((p) => ({ id: p.id, title: p.title }))
      )
    })
    window.addEventListener('cathub:folder-synced', refresh)
    return () => {
      alive = false
      window.removeEventListener('cathub:folder-synced', refresh)
    }
  }, [applyStatus])

  async function run(action: () => Promise<void>) {
    setBusy(true)
    setError('')
    setMessage('')
    try {
      await action()
    } catch (e) {
      if (e instanceof ApiError && e.data?.folderPasswordRequired) setNeedsPassword(true)
      setError(e instanceof Error ? e.message : 'Não foi possível concluir. Tente novamente.')
    } finally {
      setBusy(false)
    }
  }

  async function inspect(target: string) {
    const trimmed = target.trim()
    if (!trimmed) {
      setInspection(null)
      return
    }
    const result = await api<FolderInspection>('/folder-sync/inspect', {
      method: 'POST',
      body: JSON.stringify({ targetDir: trimmed })
    })
    setInspection(result)
    if (result.attachmentsCount > 0) setWizardSyncAttachments(true)
  }

  async function sync() {
    if (onPrepare && !(await onPrepare()))
      throw new Error('Salve suas edições antes de sincronizar.')
    const result = await api<{ summary: string; status: Status }>('/folder-sync/now', {
      method: 'POST',
      body: JSON.stringify(password ? { password } : {})
    })
    applyStatus(result.status)
    setMessage(result.summary)
    setPassword('')
    setNeedsPassword(false)
    onSynced?.(result.summary)
  }

  const wizardStep = !path.trim() ? 1 : !inspection ? 2 : 3

  return (
    <section className="usm-card folder-sync-card" aria-labelledby="folder-sync-title">
      <div className="usm-row-between">
        <h4 id="folder-sync-title">
          <FolderOpen size={17} /> Sincronizar por pasta
        </h4>
        <span className={`hub-badge ${status?.connected ? 'ok' : ''}`}>
          {status?.connected ? 'Pasta conectada' : 'Somente neste computador'}
        </span>
      </div>

      {!status && !error && <p role="status">Carregando sua conexão…</p>}

      {status && !status.connected && (
        <div className="folder-sync-wizard" aria-label="Assistente de conexão por pasta">
          <ol className="folder-sync-steps" aria-label="Etapas de configuração">
            {WIZARD_STEPS.map(({ step, label }) => {
              const state =
                step === wizardStep ? 'is-active' : step < wizardStep ? 'is-done' : 'is-upcoming'
              return (
                <li
                  key={step}
                  className={`folder-sync-step ${state}`}
                  aria-current={step === wizardStep ? 'step' : undefined}
                >
                  <span className="folder-sync-step-num" aria-hidden="true">
                    {step}
                  </span>
                  <span className="folder-sync-step-label">{label}</span>
                </li>
              )
            })}
          </ol>

          <p className="folder-sync-step-lead">
            {wizardStep === 1 &&
              'Passo 1: escolha uma pasta do Google Drive, OneDrive ou Syncthing neste computador.'}
            {wizardStep === 2 &&
              'Passo 2: confirme a pasta selecionada para identificar se já existe uma biblioteca.'}
            {wizardStep === 3 &&
              'Passo 3: revise as opções e clique em Conectar e ativar.'}
          </p>

          <div className="folder-sync-primary-actions">
            <button
              type="button"
              className="btn primary"
              disabled={busy}
              onClick={() =>
                void run(async () => {
                  const result = await api<{ path: string }>('/folder-sync/pick', {
                    method: 'POST',
                    body: '{}'
                  })
                  if (result.path) {
                    setPath(result.path)
                    await inspect(result.path)
                  }
                })
              }
            >
              <FolderOpen size={16} /> Escolher pasta
            </button>
            {!!status.suggestions?.length && (
              <div className="theme-choices" aria-label="Pastas encontradas">
                {status.suggestions.map((s) => (
                  <button
                    key={s.path}
                    type="button"
                    className="btn secondary"
                    disabled={busy}
                    onClick={() => {
                      setPath(s.path)
                      void run(async () => {
                        await inspect(s.path)
                      })
                    }}
                  >
                    {s.label}
                  </button>
                ))}
              </div>
            )}
          </div>

          <form
            className="auth-form"
            onSubmit={(event) => {
              event.preventDefault()
              void run(async () => {
                if (!inspection) {
                  await inspect(path)
                  return
                }
                if (!inspection.compatible) {
                  throw new Error(
                    inspection.incompatibleReason || 'Esta pasta não é compatível com o modo atual.'
                  )
                }
                if (wizardAutoSync && onPrepare && !(await onPrepare())) {
                  throw new Error('Salve suas edições antes de conectar e ativar.')
                }
                const configured = await api<Status>('/folder-sync/config', {
                  method: 'PUT',
                  body: JSON.stringify({
                    targetDir: path,
                    autoSyncEnabled: wizardAutoSync,
                    syncAttachments: wizardSyncAttachments,
                    maxAttachmentMb: wizardMaxFileMb,
                    maxAttachmentsTotalMb: wizardMaxTotalMb
                  })
                })
                applyStatus(configured)
                setInspection(null)
                window.dispatchEvent(new Event('cathub:sync-config-changed'))
                if (wizardAutoSync) {
                  try {
                    const synced = await api<{ summary: string; status: Status }>(
                      '/folder-sync/now',
                      {
                        method: 'POST',
                        body: '{}'
                      }
                    )
                    applyStatus(synced.status)
                    setMessage(synced.summary)
                    onSynced?.(synced.summary)
                  } catch (e) {
                    if (e instanceof ApiError && e.data?.folderPasswordRequired) {
                      setNeedsPassword(true)
                      setError(e.message)
                    } else {
                      setMessage('Pasta conectada com sincronização automática ativa.')
                    }
                  }
                } else {
                  setMessage('Pasta conectada. Você pode ativar a sincronização automática quando quiser.')
                }
              })
            }}
          >
            <fieldset disabled={busy}>
              <label>
                Caminho da pasta
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  <input
                    type="text"
                    required
                    style={{ flex: '1 1 240px' }}
                    value={path}
                    onChange={(e) => {
                      setPath(e.target.value)
                      setInspection(null)
                    }}
                    placeholder="Escolha a pasta acima ou cole o caminho completo"
                    autoComplete="off"
                  />
                  <button
                    type="button"
                    className="btn secondary"
                    disabled={busy || !path.trim()}
                    onClick={() =>
                      void run(async () => {
                        await inspect(path)
                      })
                    }
                  >
                    <Search size={15} /> Identificar biblioteca
                  </button>
                </div>
              </label>

              {inspection && (
                <div role="status" className="folder-sync-inspect-box">
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <CheckCircle2 size={16} />
                    <strong>
                      {inspection.mode === 'existing'
                        ? 'Biblioteca existente encontrada'
                        : 'Nova biblioteca será criada'}
                    </strong>
                  </div>
                  <p className="usm-hint" style={{ margin: 0, overflowWrap: 'anywhere' }}>
                    Destino: <strong>{inspection.resolvedDir}</strong>
                  </p>
                  <p className="usm-hint" style={{ margin: 0 }}>
                    {inspection.mode === 'existing'
                      ? `${inspection.deviceCount} computador(es) · ${inspection.operationFiles} versão(ões) ativa(s)${inspection.snapshotCount ? ` · ${inspection.snapshotCount} snapshot(s)` : ''}${inspection.attachmentsCount ? ` · ${inspection.attachmentsCount} anexo(s) (${formatMb(inspection.attachmentsBytes)})` : ''} · Modo: ${inspection.protection === 'vault' ? 'Protegida por cofre' : 'Arquivos legíveis'}.`
                      : `Criará a subpasta CatHub Notas (${inspection.protection === 'vault' ? 'protegida por cofre' : 'arquivos legíveis'}).`}
                  </p>
                  {!inspection.compatible && inspection.incompatibleReason && (
                    <p role="alert" style={{ margin: 0 }}>
                      {inspection.incompatibleReason}
                    </p>
                  )}

                  <label style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer' }}>
                    <input
                      type="checkbox"
                      checked={wizardAutoSync}
                      onChange={(e) => setWizardAutoSync(e.target.checked)}
                    />
                    <span>Ativar sincronização automática em segundo plano ao conectar</span>
                  </label>

                  <label style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer' }}>
                    <input
                      type="checkbox"
                      checked={wizardSyncAttachments}
                      onChange={(e) => setWizardSyncAttachments(e.target.checked)}
                    />
                    <span>Sincronizar imagens, PDFs e anexos das notas</span>
                  </label>

                  {wizardSyncAttachments && (
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12 }}>
                      <label style={{ fontSize: 12.5 }}>
                        Limite por arquivo (MB)
                        <input
                          type="number"
                          min={1}
                          max={50}
                          value={wizardMaxFileMb}
                          onChange={(e) => setWizardMaxFileMb(Number(e.target.value) || 15)}
                          style={{ width: 90 }}
                        />
                      </label>
                      <label style={{ fontSize: 12.5 }}>
                        Limite total de anexos (MB)
                        <input
                          type="number"
                          min={10}
                          max={2048}
                          value={wizardMaxTotalMb}
                          onChange={(e) => setWizardMaxTotalMb(Number(e.target.value) || 250)}
                          style={{ width: 110 }}
                        />
                      </label>
                    </div>
                  )}
                </div>
              )}

              <button
                className="btn primary"
                disabled={!path.trim() || (inspection !== null && !inspection.compatible)}
              >
                {!inspection
                  ? 'Continuar'
                  : wizardAutoSync
                    ? 'Conectar e ativar'
                    : 'Conectar esta pasta'}
              </button>
            </fieldset>
          </form>
        </div>
      )}

      {status?.connected && (
        <>
          <p style={{ overflowWrap: 'anywhere', margin: '4px 0 8px' }}>
            <strong>{status.targetDir}</strong>
          </p>
          <dl>
            <div>
              <dt>Última sincronização</dt>
              <dd>{syncDate(status.lastSyncAt)}</dd>
            </div>
            <div>
              <dt>Alterações locais pendentes</dt>
              <dd>{status.pendingChanges}</dd>
            </div>
            <div>
              <dt>Histórico ativo</dt>
              <dd>
                {status.operationFiles ?? 0} arquivo(s)
                {status.snapshotCount ? ` · ${status.snapshotCount} snapshot(s)` : ''}
                {status.archivedFiles ? ` · ${status.archivedFiles} arquivado(s)` : ''}
              </dd>
            </div>
          </dl>

          {(status.unresolvedConflicts ?? 0) > 0 && (
            <div
              role="alert"
              style={{
                border: '1px solid var(--danger, #e11d48)',
                borderRadius: 10,
                padding: 10,
                marginBottom: 10,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 10,
                flexWrap: 'wrap'
              }}
            >
              <span style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <AlertTriangle size={16} />
                {status.unresolvedConflicts} conflito(s) de sincronização preservado(s) para revisão.
              </span>
              <button
                type="button"
                className="btn primary"
                onClick={() => setShowConflicts(true)}
              >
                Comparar e recuperar versões
              </button>
            </div>
          )}

          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
            <button
              className={`btn ${status.autoSyncEnabled ? 'secondary' : 'primary'}`}
              disabled={busy || status.busy}
              onClick={() =>
                void run(async () => {
                  if (!status.autoSyncEnabled && onPrepare && !(await onPrepare()))
                    throw new Error('Salve suas edições antes de ativar a sincronização.')
                  applyStatus(
                    await api<Status>('/folder-sync/config', {
                      method: 'PUT',
                      body: JSON.stringify({ enabled: !status.autoSyncEnabled })
                    })
                  )
                  window.dispatchEvent(new Event('cathub:sync-config-changed'))
                })
              }
            >
              {status.autoSyncEnabled
                ? 'Pausar sincronização automática'
                : 'Ativar sincronização automática'}
            </button>

            <button
              className="btn secondary"
              disabled={busy || status.busy}
              onClick={() => void run(sync)}
            >
              <RefreshCw size={15} className={busy ? 'spin' : ''} /> Sincronizar agora
            </button>
          </div>

          {needsPassword && (
            <label>
              Senha mestra do cofre usada no outro computador
              <input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                autoComplete="off"
              />
              <span className="usm-hint">
                Necessária apenas para uma pasta protegida pelo cofre. Ela permanece em memória
                durante esta sessão.
              </span>
            </label>
          )}

          <details style={{ marginTop: 8 }}>
            <summary>
              <Paperclip size={14} style={{ verticalAlign: 'text-bottom' }} /> Anexos (imagens, PDFs
              e arquivos): {status.syncAttachments ? 'Ativado' : 'Desativado'}
              {status.attachmentsCount
                ? ` · ${status.attachmentsCount} arquivo(s) (${formatMb(status.attachmentsBytesUsed)})`
                : ''}
            </summary>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10, paddingTop: 8 }}>
              <label style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  checked={!!status.syncAttachments}
                  disabled={busy || status.busy}
                  onChange={(e) =>
                    void run(async () => {
                      applyStatus(
                        await api<Status>('/folder-sync/config', {
                          method: 'PUT',
                          body: JSON.stringify({
                            syncAttachments: e.target.checked,
                            maxAttachmentMb: maxFileMb,
                            maxAttachmentsTotalMb: maxTotalMb
                          })
                        })
                      )
                    })
                  }
                />
                <span>Sincronizar imagens, PDFs e outros anexos referenciados nas notas</span>
              </label>

              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12, alignItems: 'flex-end' }}>
                <label style={{ fontSize: 12.5 }}>
                  Limite por arquivo (MB)
                  <input
                    type="number"
                    min={1}
                    max={50}
                    value={maxFileMb}
                    disabled={busy || status.busy}
                    onChange={(e) => setMaxFileMb(Number(e.target.value) || 15)}
                    style={{ width: 90 }}
                  />
                </label>
                <label style={{ fontSize: 12.5 }}>
                  Limite total na pasta (MB)
                  <input
                    type="number"
                    min={10}
                    max={2048}
                    value={maxTotalMb}
                    disabled={busy || status.busy}
                    onChange={(e) => setMaxTotalMb(Number(e.target.value) || 250)}
                    style={{ width: 110 }}
                  />
                </label>
                <button
                  type="button"
                  className="btn secondary"
                  disabled={busy || status.busy}
                  onClick={() =>
                    void run(async () => {
                      applyStatus(
                        await api<Status>('/folder-sync/config', {
                          method: 'PUT',
                          body: JSON.stringify({
                            maxAttachmentMb: maxFileMb,
                            maxAttachmentsTotalMb: maxTotalMb
                          })
                        })
                      )
                      setMessage('Limites de anexos atualizados.')
                    })
                  }
                >
                  Salvar limites
                </button>
              </div>
              <p className="usm-hint" style={{ margin: 0 }}>
                Uso atual na pasta: {formatMb(status.attachmentsBytesUsed)} de{' '}
                {status.maxAttachmentsTotalMb ?? 250} MB. Arquivos acima do limite continuam salvos
                localmente sem interromper a sincronização das notas.
              </p>
            </div>
          </details>

          <details style={{ marginTop: 8 }}>
            <summary>Central dos dispositivos ({status.devices?.length ?? 0})</summary>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginTop: 8 }}>
              <p className="usm-hint" style={{ margin: 0 }}>
                Estado de entrega:{' '}
                <strong>
                  {status.deliveryState === 'confirmed-by-peer'
                    ? `Recebimento confirmado em ${status.confirmedPeers?.join(', ')}`
                    : status.deliveryState === 'written-to-folder'
                      ? 'Arquivo gravado na pasta (aguardando confirmação de outro aparelho)'
                      : 'Aguardando primeira sincronização'}
                </strong>
              </p>
              {status.devices && status.devices.length > 0 ? (
                <div className="usm-sync-history">
                  {status.devices.map((dev) => (
                    <div key={dev.deviceId} className="usm-sync-row">
                      <div>
                        <strong>
                          {dev.deviceName} {dev.isCurrentDevice ? '(este aparelho)' : ''}
                        </strong>
                        <small>
                          Versão {dev.appVersion} · Última comunicação: {syncDate(dev.lastSyncAt)} ·{' '}
                          {dev.pendingChanges} pendente(s) · {dev.unresolvedConflicts} conflito(s)
                        </small>
                      </div>
                      <span className="usm-sync-pill">
                        {dev.isCurrentDevice
                          ? 'Este aparelho'
                          : dev.receivedLatest
                            ? 'Recebimento confirmado'
                            : 'Gravado na pasta'}
                      </span>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="usm-hint" style={{ margin: 0 }}>
                  Nenhum outro aparelho registrou comunicação nesta pasta ainda.
                </p>
              )}
            </div>
          </details>

          <details style={{ marginTop: 8 }}>
            <summary>Sincronização seletiva (módulos e pastas)</summary>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10, marginTop: 8 }}>
              <p className="usm-hint" style={{ margin: 0 }}>
                Escolha quais módulos e pastas participam da sincronização por pasta.
              </p>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12 }}>
                {(
                  [
                    ['notes', 'Notas'],
                    ['flashcards', 'Flashcards'],
                    ['planning', 'Planejamento'],
                    ['preferences', 'Preferências']
                  ] as const
                ).map(([key, label]) => {
                  const sel: SelectiveConfig = status.selective || {
                    modules: { notes: true, flashcards: false, planning: false, preferences: false },
                    excludedFolderIds: []
                  }
                  return (
                    <label key={key} className="usm-check" style={{ margin: 0 }}>
                      <input
                        type="checkbox"
                        checked={sel.modules[key]}
                        disabled={busy || status.busy}
                        onChange={(e) => {
                          const nextSelective: SelectiveConfig = {
                            ...sel,
                            modules: { ...sel.modules, [key]: e.target.checked }
                          }
                          void run(async () => {
                            applyStatus(
                              await api<Status>('/folder-sync/config', {
                                method: 'PUT',
                                body: JSON.stringify({ selective: nextSelective })
                              })
                            )
                            setMessage(`Módulo "${label}" atualizado na sincronização seletiva.`)
                          })
                        }}
                      />
                      <span>{label}</span>
                    </label>
                  )
                })}
              </div>
              {foldersList.length > 0 && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                  <small className="usm-hint" style={{ margin: 0 }}>
                    Pastas incluídas na sincronização de notas:
                  </small>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
                    {foldersList.map((f) => {
                      const sel: SelectiveConfig = status.selective || {
                        modules: {
                          notes: true,
                          flashcards: false,
                          planning: false,
                          preferences: false
                        },
                        excludedFolderIds: []
                      }
                      const included = !sel.excludedFolderIds.includes(f.id)
                      return (
                        <label key={f.id} className="usm-check" style={{ margin: 0 }}>
                          <input
                            type="checkbox"
                            checked={included}
                            disabled={busy || status.busy}
                            onChange={(e) => {
                              const nextExcluded = e.target.checked
                                ? sel.excludedFolderIds.filter((id) => id !== f.id)
                                : [...sel.excludedFolderIds, f.id]
                              void run(async () => {
                                applyStatus(
                                  await api<Status>('/folder-sync/config', {
                                    method: 'PUT',
                                    body: JSON.stringify({
                                      selective: { ...sel, excludedFolderIds: nextExcluded }
                                    })
                                  })
                                )
                                setMessage(
                                  e.target.checked
                                    ? `Pasta "${f.title}" incluída na sincronização.`
                                    : `Pasta "${f.title}" excluída da sincronização.`
                                )
                              })
                            }}
                          />
                          <span>{f.title}</span>
                        </label>
                      )
                    })}
                  </div>
                </div>
              )}
            </div>
          </details>

          <details style={{ marginTop: 8 }}>
            <summary>
              <Archive size={14} style={{ verticalAlign: 'text-bottom' }} /> Compactação e histórico
            </summary>
            <p className="usm-hint">
              A compactação gera um snapshot das versões atuais e move versões antigas superadas
              para a subpasta <code>archive/</code>, mantendo a recuperação histórica e acelerando
              os próximos ciclos.
            </p>
            <button
              type="button"
              className="btn secondary"
              disabled={busy || status.busy}
              onClick={() =>
                void run(async () => {
                  const res = await api<{
                    compacted: boolean
                    archivedOperations: number
                    status: Status
                  }>('/folder-sync/compact', {
                    method: 'POST',
                    body: JSON.stringify(password ? { password } : {})
                  })
                  applyStatus(res.status)
                  setMessage(
                    res.compacted
                      ? `${res.archivedOperations} versão(ões) antiga(s) compactada(s) em snapshot.`
                      : 'O histórico já está compacto.'
                  )
                })
              }
            >
              <Archive size={15} /> Compactar histórico agora
            </button>
          </details>

          {status.lastSummary && !message && (
            <p
              role={
                status.lastStatus === 'error' || status.lastStatus === 'password-required'
                  ? 'alert'
                  : 'status'
              }
            >
              {status.lastSummary}
            </p>
          )}

          <details style={{ marginTop: 8 }}>
            <summary>Desconectar esta pasta</summary>
            <p>
              Interrompe a troca neste computador. Suas notas locais e os arquivos da pasta são
              preservados.
            </p>
            <button
              className="btn secondary"
              disabled={busy || status.busy}
              onClick={() =>
                void run(async () => {
                  await api('/folder-sync/disconnect', { method: 'POST', body: '{}' })
                  await load()
                  setPassword('')
                  setNeedsPassword(false)
                  window.dispatchEvent(new Event('cathub:sync-config-changed'))
                })
              }
            >
              <Unplug size={15} /> Desconectar pasta
            </button>
          </details>
        </>
      )}

      <details className="folder-sync-learn-more">
        <summary>Saiba mais</summary>
        <div className="folder-sync-learn-more-body">
          <p className="usm-hint">
            Com Google Drive ou OneDrive, os arquivos usam a sua própria conta em nuvem (mantenha a
            pasta disponível offline). Com Syncthing, dispensa conta na nuvem, mas os dispositivos
            precisam estar conectados ao mesmo tempo para transferir.
          </p>
          <p className="usm-hint">
            Uma subpasta chamada <strong>CatHub Notas</strong> guarda as versões. A sincronização
            automática roda no serviço local em segundo plano enquanto o CatHub estiver aberto e
            desbloqueado, mesmo com a janela minimizada ou oculta.
          </p>
          <p className="usm-hint">
            {status?.localVaultEnabled
              ? 'Com o cofre ativo, os arquivos desta pasta são criptografados. Use a mesma senha mestra nos outros computadores.'
              : 'Sem o cofre local, os arquivos desta pasta contêm o texto das notas e podem ser lidos por quem tem acesso a ela. Use uma pasta privada ou compartilhada apenas entre seus dispositivos.'}
          </p>
          <p className="usm-hint">
            Sincroniza notas, pastas e links (e anexos opcionalmente). Exclusões também são
            sincronizadas; mantenha cópias independentes em Dados &amp; Backup.
          </p>
        </div>
      </details>

      {error && <p role="alert">{error}</p>}
      {message && <p role="status">{message}</p>}

      {showConflicts && (
        <FolderSyncConflictsDialog
          onClose={() => setShowConflicts(false)}
          onResolved={() => {
            void load()
            onSynced?.('Conflito resolvido.')
          }}
        />
      )}
    </section>
  )
}
