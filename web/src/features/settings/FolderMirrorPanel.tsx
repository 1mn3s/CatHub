import { useCallback, useEffect, useState } from 'react'
import {
  AlertCircle,
  CheckCircle2,
  Cloud,
  FolderSync,
  HardDrive,
  History,
  Laptop,
  RefreshCw,
  RotateCcw
} from 'lucide-react'
import { api } from '../../api'
import { formatBytes } from '../library/docMetrics'

type MirrorHistoryEntry = {
  id: string
  at: string
  status: 'ok' | 'error'
  summary: string
  backupFile: string | null
}

type MirrorVersionEntry = {
  filename: string
  createdAt: string
  sizeBytes: number
  isLatest: boolean
  versionNumber: number
}

type MachineSyncInfo = {
  hostname: string
  platform: string
  platformLabel: string
  defaultSyncDir: string
  localIps: string[]
}

type MirrorConfig = {
  enabled: boolean
  targetDir: string
  includeNotesMd: boolean
  includeFlashcardsMd: boolean
  includeJsonBackup: boolean
  keepBackups: number
  autoMinutes: number
  lastRunAt: string | null
  lastStatus: 'idle' | 'ok' | 'error'
  lastSummary: string
  lastError: string
  history?: MirrorHistoryEntry[]
}

type CloudFolderSuggestion = {
  label: string
  provider: 'google-drive' | 'onedrive' | 'dropbox' | 'local'
  path: string
}

function fmtDate(iso: string | null) {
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

export function FolderMirrorPanel({
  onRestored
}: {
  onRestored?: (summary: string) => void
}) {
  const [config, setConfig] = useState<MirrorConfig | null>(null)
  const [suggestions, setSuggestions] = useState<CloudFolderSuggestion[]>([])
  const [machine, setMachine] = useState<MachineSyncInfo | null>(null)
  const [versions, setVersions] = useState<MirrorVersionEntry[]>([])
  const [confirmRestore, setConfirmRestore] = useState<string | null>(null)
  const [restoringFile, setRestoringFile] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [running, setRunning] = useState(false)
  const [feedback, setFeedback] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null)

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const res = await api<{
        config: MirrorConfig
        suggestions: CloudFolderSuggestion[]
        machine?: MachineSyncInfo
        versions?: MirrorVersionEntry[]
      }>('/backup/mirror')
      const nextCfg: MirrorConfig = {
        ...res.config,
        // Pre-fill with real detected folder on this machine instead of leaving an empty/fake example
        targetDir: res.config.targetDir || res.machine?.defaultSyncDir || res.suggestions?.[0]?.path || '',
        keepBackups: Math.max(3, res.config.keepBackups || 5)
      }
      setConfig(nextCfg)
      setSuggestions(res.suggestions || [])
      setMachine(res.machine || null)
      setVersions(res.versions || [])
    } catch (err) {
      setFeedback({
        kind: 'err',
        text: err instanceof Error ? err.message : 'Falha ao carregar sincronização local.'
      })
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  const saveConfig = async (next: MirrorConfig, silent = false) => {
    setSaving(true)
    setFeedback(null)
    try {
      const keepCopies = Math.max(3, Math.min(20, Math.floor(next.keepBackups || 5)))
      const res = await api<{ config: MirrorConfig; versions?: MirrorVersionEntry[] }>(
        '/backup/mirror',
        {
          method: 'PUT',
          body: JSON.stringify({
            enabled: next.enabled,
            targetDir: next.targetDir,
            includeNotesMd: next.includeNotesMd,
            includeFlashcardsMd: next.includeFlashcardsMd,
            includeJsonBackup: next.includeJsonBackup,
            keepBackups: keepCopies,
            autoMinutes: next.autoMinutes
          })
        }
      )
      setConfig(res.config)
      if (res.versions) setVersions(res.versions)
      if (!silent) setFeedback({ kind: 'ok', text: 'Configuração desta máquina salva.' })
      return res.config
    } catch (err) {
      setFeedback({
        kind: 'err',
        text: err instanceof Error ? err.message : 'Falha ao salvar configuração.'
      })
      return null
    } finally {
      setSaving(false)
    }
  }

  const runNow = async () => {
    if (!config) return
    setRunning(true)
    setFeedback(null)
    try {
      const saved = await saveConfig(
        {
          ...config,
          enabled: true,
          includeJsonBackup: true,
          keepBackups: Math.max(3, config.keepBackups || 5)
        },
        true
      )
      if (!saved) return
      const res = await api<{
        ok: boolean
        config: MirrorConfig
        versions?: MirrorVersionEntry[]
        stats: { notesExported: number; flashcardsExported: number; backupFile: string | null }
      }>('/backup/mirror/run', { method: 'POST' })
      setConfig(res.config)
      if (res.versions) setVersions(res.versions)
      setFeedback({
        kind: 'ok',
        text: `Sincronizado nesta máquina: ${res.config.lastSummary}`
      })
    } catch (err) {
      setFeedback({
        kind: 'err',
        text: err instanceof Error ? err.message : 'Falha ao sincronizar pasta.'
      })
    } finally {
      setRunning(false)
    }
  }

  const restoreVersion = async (filename: string) => {
    setRestoringFile(filename)
    setFeedback(null)
    try {
      const res = await api<{
        ok: boolean
        restoredFrom: string
        safetyBackupFile: string | null
        versions: MirrorVersionEntry[]
        config: MirrorConfig
      }>('/backup/mirror/restore', {
        method: 'POST',
        body: JSON.stringify({ filename })
      })
      setVersions(res.versions || [])
      setConfig(res.config)
      setConfirmRestore(null)
      const msg = res.safetyBackupFile
        ? `Versão restaurada (${filename}). Uma cópia de segurança do estado anterior foi salva automaticamente.`
        : `Versão restaurada (${filename}).`
      setFeedback({ kind: 'ok', text: msg })
      onRestored?.(msg)
    } catch (err) {
      setFeedback({
        kind: 'err',
        text: err instanceof Error ? err.message : 'Não foi possível restaurar esta versão.'
      })
    } finally {
      setRestoringFile(null)
    }
  }

  if (loading || !config) {
    return (
      <section className="usm-card">
        <h4>
          <FolderSync size={16} /> Sincronização nesta Máquina &amp; Versões
        </h4>
        <p className="empty-mini">Detectando pastas reais do seu computador…</p>
      </section>
    )
  }

  const retentionCount = Math.max(3, config.keepBackups || 5)

  return (
    <div className="usm-stack">
      <section className="usm-card">
        <div className="usm-row-between">
          <div>
            <h4>
              <FolderSync size={16} /> Sincronização nesta Máquina &amp; Cópias Versionadas
            </h4>
            {machine && (
              <p className="usm-hint">
                <Laptop size={13} style={{ marginRight: 5, verticalAlign: '-2px' }} />
                Computador atual: <strong>{machine.hostname}</strong> ({machine.platformLabel})
              </p>
            )}
          </div>
          {config.lastRunAt && (
            <span
              className={`usm-mirror-badge ${config.lastStatus === 'error' ? 'is-err' : 'is-ok'}`}
            >
              {config.lastStatus === 'error' ? (
                <AlertCircle size={12} />
              ) : (
                <CheckCircle2 size={12} />
              )}
              <span>{fmtDate(config.lastRunAt)}</span>
            </span>
          )}
        </div>

        {suggestions.length > 0 && (
          <div className="usm-field-row">
            <span className="usm-field-label">Pastas reais detectadas neste computador</span>
            <div className="usm-mirror-chips" role="group" aria-label="Pastas detectadas">
              {suggestions.map((s) => (
                <button
                  key={s.path}
                  type="button"
                  className={`usm-mirror-chip ${config.targetDir === s.path ? 'is-active' : ''}`}
                  title={s.path}
                  onClick={() => setConfig({ ...config, targetDir: s.path, enabled: true })}
                >
                  {s.provider === 'local' ? <HardDrive size={13} /> : <Cloud size={13} />}
                  <span>{s.label}</span>
                </button>
              ))}
            </div>
          </div>
        )}

        <form
          className="usm-mirror-form"
          onSubmit={(e) => {
            e.preventDefault()
            void saveConfig(config)
          }}
        >
          <label>
            Pasta de destino nesta máquina
            <input
              aria-label="Caminho da pasta de backup"
              placeholder={machine?.defaultSyncDir || 'Informe uma pasta local ou sincronizada'}
              value={config.targetDir}
              onChange={(e) => setConfig({ ...config, targetDir: e.target.value })}
            />
          </label>

          <div className="usm-mirror-checks">
            <label className="usm-check">
              <input
                type="checkbox"
                checked={config.includeNotesMd}
                onChange={(e) => setConfig({ ...config, includeNotesMd: e.target.checked })}
              />
              <span>Notas em .md (com pastas)</span>
            </label>
            <label className="usm-check">
              <input
                type="checkbox"
                checked={config.includeFlashcardsMd}
                onChange={(e) => setConfig({ ...config, includeFlashcardsMd: e.target.checked })}
              />
              <span>Flashcards em .md</span>
            </label>
            <label className="usm-check">
              <input
                type="checkbox"
                checked={config.includeJsonBackup}
                onChange={(e) => setConfig({ ...config, includeJsonBackup: e.target.checked })}
              />
              <span>Cópias versionadas completas (.json)</span>
            </label>
          </div>

          <div className="usm-form-grid">
            <label>
              Frequência automática
              <select
                aria-label="Frequência do espelho automático"
                value={config.autoMinutes}
                onChange={(e) =>
                  setConfig({
                    ...config,
                    autoMinutes: Number(e.target.value),
                    enabled: Number(e.target.value) > 0 ? true : config.enabled
                  })
                }
              >
                <option value={0}>Manual</option>
                <option value={15}>A cada 15 minutos</option>
                <option value={30}>A cada 30 minutos</option>
                <option value={60}>A cada 1 hora</option>
                <option value={360}>A cada 6 horas</option>
                <option value={1440}>Diário</option>
              </select>
            </label>
            <div className="usm-field-row">
              <span className="usm-field-label">
                Cópias de histórico / versões (mín. 3)
              </span>
              <div className="usm-segmented">
                {[3, 5, 10, 20].map((count) => (
                  <button
                    key={count}
                    type="button"
                    disabled={!config.includeJsonBackup}
                    className={retentionCount === count ? 'active' : ''}
                    onClick={() => setConfig({ ...config, keepBackups: count })}
                  >
                    {count} versões
                  </button>
                ))}
              </div>
            </div>
          </div>

          <label className="usm-check">
            <input
              type="checkbox"
              checked={config.enabled}
              disabled={!config.targetDir.trim()}
              onChange={(e) => setConfig({ ...config, enabled: e.target.checked })}
            />
            <span>Ativar sincronização e cópias versionadas nesta pasta</span>
          </label>

          {config.lastSummary && !feedback && (
            <p className="empty-mini" style={{ margin: 0 }}>
              Última execução: {config.lastSummary}
            </p>
          )}

          {feedback && (
            <p
              role={feedback.kind === 'err' ? 'alert' : 'status'}
              className={`settings-feedback ${feedback.kind === 'err' ? 'is-error' : ''}`}
              style={{ margin: 0 }}
            >
              {feedback.text}
            </p>
          )}

          <div className="theme-choices">
            <button
              type="submit"
              className="btn secondary"
              disabled={saving || running || !config.targetDir.trim()}
            >
              {saving ? 'Salvando…' : 'Salvar configuração'}
            </button>
            <button
              type="button"
              className="btn primary"
              disabled={saving || running || !config.targetDir.trim()}
              onClick={() => void runNow()}
            >
              <RefreshCw size={15} className={running ? 'spin' : ''} />{' '}
              {running ? 'Sincronizando…' : 'Sincronizar e salvar versão agora'}
            </button>
          </div>
        </form>
      </section>

      <section className="usm-card">
        <div className="usm-row-between">
          <h4>
            <History size={16} /> Histórico de Versões e Cópias
          </h4>
          <span className="usm-pill is-ready">
            {versions.length} de {retentionCount} {versions.length === 1 ? 'cópia' : 'cópias'}
          </span>
        </div>

        {versions.length === 0 ? (
          <p className="usm-hint">
            Nenhuma cópia versionada ainda nesta pasta. Clique em{' '}
            <strong>Sincronizar e salvar versão agora</strong> acima para criar sua primeira cópia
            (o CatHub mantém automaticamente as últimas <strong>{retentionCount}</strong> versões).
          </p>
        ) : (
          <div className="usm-sync-history">
            {versions.map((ver) => (
              <div key={ver.filename} className="usm-sync-row">
                <div>
                  <strong>
                    Versão #{ver.versionNumber}{' '}
                    {ver.isLatest && <span className="usm-pill is-live">Mais recente</span>}
                  </strong>
                  <small>
                    {fmtDate(ver.createdAt)} · {formatBytes(ver.sizeBytes)} · {ver.filename}
                  </small>
                </div>
                <div className="usm-version-actions">
                  {confirmRestore === ver.filename ? (
                    <>
                      <button
                        type="button"
                        className="btn primary"
                        disabled={restoringFile !== null}
                        onClick={() => void restoreVersion(ver.filename)}
                      >
                        {restoringFile === ver.filename ? 'Restaurando…' : 'Confirmar'}
                      </button>
                      <button
                        type="button"
                        className="btn quiet"
                        disabled={restoringFile !== null}
                        onClick={() => setConfirmRestore(null)}
                      >
                        Cancelar
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      className="btn secondary"
                      disabled={restoringFile !== null || running}
                      onClick={() => setConfirmRestore(ver.filename)}
                    >
                      <RotateCcw size={13} /> Restaurar
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}

        {config.history && config.history.length > 0 && (
          <div className="usm-field-row" style={{ marginTop: 6 }}>
            <span className="usm-field-label">Registro recente de sincronizações</span>
            <div className="usm-sync-history">
              {config.history.slice(0, 6).map((item) => (
                <div
                  key={item.id}
                  className={`usm-sync-row ${item.status === 'error' ? 'is-err' : ''}`}
                >
                  <div>
                    <strong>{fmtDate(item.at)}</strong>
                    <small>{item.summary}</small>
                  </div>
                  <span className="usm-sync-pill">{item.status === 'ok' ? 'OK' : 'Erro'}</span>
                </div>
              ))}
            </div>
          </div>
        )}
      </section>
    </div>
  )
}
