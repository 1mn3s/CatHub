import { useCallback, useEffect, useState } from 'react'
import { CheckCircle2, Cloud, FolderSync, HardDrive, RefreshCw, AlertCircle } from 'lucide-react'
import { api } from '../../api'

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

export function FolderMirrorPanel() {
  const [config, setConfig] = useState<MirrorConfig | null>(null)
  const [suggestions, setSuggestions] = useState<CloudFolderSuggestion[]>([])
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [running, setRunning] = useState(false)
  const [feedback, setFeedback] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null)

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const res = await api<{ config: MirrorConfig; suggestions: CloudFolderSuggestion[] }>(
        '/backup/mirror'
      )
      setConfig(res.config)
      setSuggestions(res.suggestions || [])
    } catch (err) {
      setFeedback({
        kind: 'err',
        text: err instanceof Error ? err.message : 'Falha ao carregar pasta de backup.'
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
      const res = await api<{ config: MirrorConfig }>('/backup/mirror', {
        method: 'PUT',
        body: JSON.stringify({
          enabled: next.enabled,
          targetDir: next.targetDir,
          includeNotesMd: next.includeNotesMd,
          includeFlashcardsMd: next.includeFlashcardsMd,
          includeJsonBackup: next.includeJsonBackup,
          keepBackups: next.keepBackups,
          autoMinutes: next.autoMinutes
        })
      })
      setConfig(res.config)
      if (!silent) setFeedback({ kind: 'ok', text: 'Pasta de espelho salva.' })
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
        { ...config, enabled: true },
        true
      )
      if (!saved) return
      const res = await api<{
        ok: boolean
        config: MirrorConfig
        stats: { notesExported: number; flashcardsExported: number; backupFile: string | null }
      }>('/backup/mirror/run', { method: 'POST' })
      setConfig(res.config)
      setFeedback({
        kind: 'ok',
        text: `Espelhado: ${res.config.lastSummary}`
      })
    } catch (err) {
      setFeedback({
        kind: 'err',
        text: err instanceof Error ? err.message : 'Falha ao espelhar pasta.'
      })
    } finally {
      setRunning(false)
    }
  }

  if (loading || !config) {
    return (
      <section className="usm-card">
        <h4>
          <FolderSync size={16} /> Pasta de Backup &amp; Espelho (.md)
        </h4>
        <p className="empty-mini">Carregando…</p>
      </section>
    )
  }

  return (
    <section className="usm-card">
      <div className="usm-row-between">
        <h4>
          <FolderSync size={16} /> Pasta de Backup &amp; Espelho (.md)
        </h4>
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

      <p className="usm-hint">
        Espelha notas e flashcards em <code>.md</code> + backup <code>.json</code> para Google
        Drive, OneDrive, Dropbox ou pasta local.
      </p>

      {suggestions.length > 0 && (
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
      )}

      <form
        className="usm-mirror-form"
        onSubmit={(e) => {
          e.preventDefault()
          void saveConfig(config)
        }}
      >
        <label>
          Caminho da pasta
          <input
            aria-label="Caminho da pasta de backup"
            placeholder="Ex.: G:\Meu Drive\CatHub"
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
            <span>Backup completo (.json)</span>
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
          <label>
            Manter backups (.json)
            <input
              type="number"
              min={1}
              max={20}
              disabled={!config.includeJsonBackup}
              value={config.keepBackups}
              onChange={(e) =>
                setConfig({
                  ...config,
                  keepBackups: Math.max(1, Math.min(20, Number(e.target.value) || 5))
                })
              }
            />
          </label>
        </div>

        <label className="usm-check">
          <input
            type="checkbox"
            checked={config.enabled}
            disabled={!config.targetDir.trim()}
            onChange={(e) => setConfig({ ...config, enabled: e.target.checked })}
          />
          <span>Ativar espelhamento nesta pasta</span>
        </label>

        {config.lastSummary && !feedback && (
          <p className="empty-mini" style={{ margin: 0 }}>
            Último espelho: {config.lastSummary}
          </p>
        )}

        {feedback && (
          <p
            role={feedback.kind === 'err' ? 'alert' : 'status'}
            className={feedback.kind === 'err' ? 'error-banner' : 'settings-feedback'}
            style={{ margin: 0 }}
          >
            {feedback.text}
          </p>
        )}

        <div className="theme-choices">
          <button
            type="submit"
            className="btn secondary"
            disabled={saving || running}
          >
            {saving ? 'Salvando…' : 'Salvar pasta'}
          </button>
          <button
            type="button"
            className="btn primary"
            disabled={saving || running || !config.targetDir.trim()}
            onClick={() => void runNow()}
          >
            <RefreshCw size={15} className={running ? 'spin' : ''} />{' '}
            {running ? 'Espelhando…' : 'Espelhar agora'}
          </button>
        </div>
      </form>
    </section>
  )
}
